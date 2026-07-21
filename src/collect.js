import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logger, rootDir } from './logger.js';
import { openPersistentBrowser } from './login.js';

const clean = (value, max = 4000) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const historyPath = path.join(rootDir, 'data', 'collected-products.json');
const categoryReportPath = path.join(rootDir, 'data', 'categories-report.json');
const categoryCursorPath = path.join(rootDir, 'data', 'category-cursor.json');

async function loadHistory() {
  try {
    const data = JSON.parse(await fs.readFile(historyPath, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function productFromButton(button) {
  return button.evaluate((element) => {
    let card = element.parentElement;
    while (card && card !== document.body) {
      const link = card.querySelector('a[href*="sid=affiliates"], a[href*="polycard_client=affiliates"]');
      const image = card.querySelector('img');
      if (link && image) {
        const url = new URL(link.href);
        const wid = url.searchParams.get('wid');
        const itemFilter = url.searchParams.get('pdp_filters') || '';
        const itemMatch = itemFilter.match(/item_id:([A-Z0-9]+)/i);
        const pathMatch = url.pathname.match(/MLB-?(\d+)/i);
        return {
          id: wid || itemMatch?.[1] || (pathMatch ? `MLB${pathMatch[1]}` : link.href),
          title: (link.innerText || image.alt || '').replace(/\s+/g, ' ').trim(),
          productPageUrl: link.href,
          imageUrl: image.currentSrc || image.src || '',
          imageAlt: image.alt || '',
          visibleCardText: (card.innerText || '').replace(/\s+/g, ' ').trim()
        };
      }
      card = card.parentElement;
    }
    throw new Error('Cartão correspondente não encontrado.');
  });
}

async function affiliateLinkFromButton(page, button) {
  await button.scrollIntoViewIfNeeded();
  await button.click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Compartilhe para ganhar dinheiro' });
  await dialog.waitFor({ state: 'visible' });
  await dialog.getByRole('button', { name: 'Copiar link', exact: true }).click();
  await page.waitForTimeout(400);
  const affiliateLink = await page.evaluate(() => navigator.clipboard.readText());
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  if (!/^https?:\/\//i.test(affiliateLink)) throw new Error('O Mercado Livre não copiou um link válido.');
  return affiliateLink;
}

const context = await openPersistentBrowser();
try {
  const page = context.pages()[0] || await context.newPage();
  page.setDefaultTimeout(Math.max(Number(process.env.PAGE_ACTION_TIMEOUT_MS || 8000), 3000));
  const adsUrl = process.env.ML_ADS_URL || 'https://www.mercadolivre.com.br/afiliados';
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(adsUrl).origin });
  logger.info(`Abrindo a Central de Anúncios: ${adsUrl}`);
  await page.goto(adsUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  const history = await loadHistory();
  const knownIds = new Set(history.map((item) => item.id));
  const maxProducts = Math.min(Math.max(Number(process.env.MAX_PRODUCTS || 10), 1), 20);
  const delay = Math.max(Number(process.env.COLLECTION_DELAY_MS || 1500), 750);
  const maxCategoryAttempts = Math.min(Math.max(Number(process.env.MAX_CATEGORY_ATTEMPTS || 27), 1), 30);
  const collectionDeadline = Date.now() + Math.max(Number(process.env.COLLECTION_MAX_MINUTES || 6), 2) * 60_000;
  const added = [];

  async function collectCurrentView(viewName, category = viewName) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(1200);
    const buttons = page.getByRole('button', { name: 'Compartilhar', exact: true });
    const available = await buttons.count();
    logger.info(`${available} produtos encontrados na seção ${viewName}.`);
    for (let index = 0; index < available && added.length < maxProducts; index += 1) {
      if (Date.now() >= collectionDeadline) {
        logger.warn('Tempo máximo de coleta atingido. Encerrando a busca atual.');
        break;
      }
      const button = buttons.nth(index);
      try {
        const visible = await productFromButton(button);
        if (knownIds.has(visible.id)) continue;
        const affiliateLink = await affiliateLinkFromButton(page, button);
        const product = {
          id: visible.id,
          collectedAt: new Date().toISOString(),
          title: clean(visible.title || visible.imageAlt),
          productPageUrl: visible.productPageUrl,
          affiliateLink,
          imageUrl: visible.imageUrl,
          visibleCardText: clean(visible.visibleCardText),
          category: clean(category, 120)
        };
        added.push(product);
        history.push(product);
        knownIds.add(product.id);
        await fs.writeFile(historyPath, JSON.stringify(history, null, 2), 'utf8');
        logger.info(`Produto ${added.length}/${maxProducts} coletado: ${product.title}`);
        await sleep(delay);
      } catch (error) {
        logger.warn(`Não foi possível coletar o produto visível ${index + 1}.`, error.message);
        const openDialog = page.getByRole('dialog').filter({ hasText: 'Compartilhe para ganhar dinheiro' });
        if (await openDialog.count()) {
          const close = openDialog.getByRole('button', { name: 'Fechar', exact: true });
          if (await close.count()) await close.click().catch(() => {});
        }
      }
    }
  }

  await collectCurrentView('Recomendações');
  for (const filterName of ['Mais vendidos', 'Ganhos extras']) {
    if (added.length >= maxProducts) break;
    const filter = page.getByRole('button', { name: filterName, exact: true });
    if (await filter.count()) {
      try {
        const target = filter.first();
        const disabled = await target.evaluate((element) =>
          element.hasAttribute('disabled')
          || element.getAttribute('aria-disabled') === 'true'
          || element.classList.contains('andes-tag--disabled'));
        if (disabled) {
          logger.warn(`O filtro ${filterName} está bloqueado nesta combinação; seguindo para a próxima busca.`);
          continue;
        }
        logger.info(`Procurando novos produtos em ${filterName}.`);
        await target.click({ timeout: 5000 });
        await page.waitForTimeout(1800);
        await collectCurrentView(filterName);
        if (added.length < maxProducts) {
          await target.evaluate((element) => element.click()).catch(() => {});
          await page.waitForTimeout(700);
        }
      } catch (error) {
        logger.warn(`Não foi possível usar o filtro ${filterName}; continuando para Categorias.`, error.message);
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
  }

  let mappedCategoryNames = [
    'Casa, Móveis e Decoração', 'Acessórios para Veículos', 'Calçados, Roupas e Bolsas',
    'Esportes e Fitness', 'Beleza e Cuidado Pessoal', 'Eletrodomésticos', 'Ferramentas',
    'Indústria e Comércio', 'Construção', 'Saúde', 'Informática', 'Celulares e Telefones',
    'Arte, Papelaria e Armarinho', 'Brinquedos e Hobbies', 'Bebês',
    'Eletrônicos, Áudio e Vídeo', 'Games', 'Agro', 'Pet Shop', 'Joias e Relógios',
    'Instrumentos Musicais', 'Câmeras e Acessórios', 'Festas e Lembrancinhas',
    'Antiguidades e Coleções', 'Livros, Revistas e Comics', 'Música, Filmes e Seriados'
  ];
  try {
    const mappedReport = JSON.parse(await fs.readFile(categoryReportPath, 'utf8'));
    const fromReport = (mappedReport.categories || [])
      .filter((item) => item.status === 'mapped' && item.category !== 'Recomendações' && item.shareButtonCount > 0)
      .map((item) => item.category);
    if (fromReport.length) mappedCategoryNames = fromReport;
  } catch (error) {
    if (error.code !== 'ENOENT') logger.warn('Não foi possível ler o mapa de categorias; usando o mapa interno.', error.message);
  }
  let categoryStart = 0;
  try {
    const cursor = JSON.parse(await fs.readFile(categoryCursorPath, 'utf8'));
    categoryStart = Math.max(Number(cursor.nextIndex || 0), 0) % mappedCategoryNames.length;
  } catch (error) {
    if (error.code !== 'ENOENT') logger.warn('Não foi possível ler a posição das categorias; começando pela primeira.', error.message);
  }
  const categoryNames = mappedCategoryNames.map((_, index) =>
    mappedCategoryNames[(categoryStart + index) % mappedCategoryNames.length]);
  logger.info(`Mapa carregado com ${mappedCategoryNames.length} categorias. Próxima: ${categoryNames[0]}.`);

  async function clickVisibleText(text) {
    const matches = page.getByText(text, { exact: true });
    const count = await matches.count();
    for (let index = 0; index < count; index += 1) {
      const candidate = matches.nth(index);
      if (await candidate.isVisible().catch(() => false)) {
        await candidate.click({ timeout: 5000 });
        return true;
      }
    }
    return false;
  }

  async function clickMappedCategory(categoryName) {
    const categoryDialog = page.getByRole('dialog').filter({ hasText: 'Eletrônicos, Áudio e Vídeo' });
    if (!await categoryDialog.count()) return false;
    const option = categoryDialog.last().locator('label').filter({ hasText: new RegExp(`^${categoryName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) });
    if (!await option.count()) return false;
    await option.first().click({ timeout: 5000 });
    return true;
  }

  const categoriesToTry = categoryNames.slice(0, maxCategoryAttempts);
  for (let categoryIndex = 0; categoryIndex < categoriesToTry.length; categoryIndex += 1) {
    const categoryName = categoriesToTry[categoryIndex];
    if (added.length >= maxProducts || Date.now() >= collectionDeadline) break;
    try {
      logger.info(`Fila ainda incompleta. Tentando a categoria ${categoryName}.`);
      const categoriesButton = page.getByRole('button', { name: 'Categorias', exact: true });
      if (await categoriesButton.count()) await categoriesButton.last().click({ timeout: 5000 });
      else if (!await clickVisibleText('Categorias')) {
        logger.warn('O botão Categorias não está disponível nesta tela. Encerrando a busca por categorias.');
        break;
      }
      await page.waitForTimeout(600);
      if (!await clickMappedCategory(categoryName)) {
        logger.warn(`A opção mapeada ${categoryName} não apareceu no menu; seguindo para a próxima.`);
        await page.keyboard.press('Escape').catch(() => {});
        continue;
      }
      await page.waitForTimeout(1800);
      await collectCurrentView(`Categoria: ${categoryName}`, categoryName);
    } catch (error) {
      logger.warn(`Não foi possível pesquisar a categoria ${categoryName}; seguindo adiante.`, error.message);
      await page.keyboard.press('Escape').catch(() => {});
    } finally {
      const absoluteIndex = (categoryStart + categoryIndex + 1) % mappedCategoryNames.length;
      await fs.writeFile(categoryCursorPath, JSON.stringify({
        nextIndex: absoluteIndex,
        nextCategory: mappedCategoryNames[absoluteIndex],
        updatedAt: new Date().toISOString()
      }, null, 2), 'utf8');
    }
  }

  console.log('\nColeta em lote concluída.');
  console.log(`Novos produtos: ${added.length}`);
  console.log(`Total no histórico: ${history.length}`);
  console.log(`Arquivo: ${historyPath}`);
  if (added.length === 0) console.log('Nenhum produto novo foi encontrado nas seções e categorias pesquisadas.');
  else if (added.length < maxProducts) console.log(`A busca terminou com ${added.length}/${maxProducts} produtos; o ciclo publicará os disponíveis.`);
} catch (error) {
  logger.error('Falha na coleta em lote.', error);
  process.exitCode = 1;
} finally {
  await context.close();
}
