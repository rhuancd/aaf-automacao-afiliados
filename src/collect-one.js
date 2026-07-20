import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logger, rootDir } from './logger.js';
import { openPersistentBrowser } from './login.js';

const clean = (value, max = 4000) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

async function readFirstProduct(page) {
  const shareButton = page.getByRole('button', { name: 'Compartilhar', exact: true }).first();
  await shareButton.waitFor({ state: 'visible' });
  await shareButton.scrollIntoViewIfNeeded();

  return shareButton.evaluate((button) => {
    let card = button.parentElement;
    while (card && card !== document.body) {
      const productLink = card.querySelector('a[href*="sid=affiliates"], a[href*="polycard_client=affiliates"]');
      const image = card.querySelector('img');
      if (productLink && image) {
        return {
          title: (productLink.innerText || image.alt || '').replace(/\s+/g, ' ').trim(),
          productPageUrl: productLink.href,
          imageUrl: image.currentSrc || image.src || '',
          imageAlt: image.alt || '',
          cardText: (card.innerText || '').replace(/\s+/g, ' ').trim()
        };
      }
      card = card.parentElement;
    }
    throw new Error('Não foi possível relacionar o botão ao cartão do produto.');
  });
}

async function copyAffiliateLink(page) {
  await page.getByRole('button', { name: 'Compartilhar', exact: true }).first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Compartilhe para ganhar dinheiro' });
  await dialog.waitFor({ state: 'visible' });

  const copyButton = dialog.getByRole('button', { name: 'Copiar link', exact: true });
  await copyButton.click();
  await page.waitForTimeout(500);

  const link = await page.evaluate(() => navigator.clipboard.readText());
  if (!/^https?:\/\//i.test(link)) {
    throw new Error('O conteúdo copiado não parece ser um link válido.');
  }
  return link;
}

const context = await openPersistentBrowser();
try {
  const page = context.pages()[0] || await context.newPage();
  const adsUrl = process.env.ML_ADS_URL || 'https://www.mercadolivre.com.br/afiliados';
  const origin = new URL(adsUrl).origin;
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });

  logger.info(`Abrindo a Central de Anúncios: ${adsUrl}`);
  await page.goto(adsUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  const visibleData = await readFirstProduct(page);
  const affiliateLink = await copyAffiliateLink(page);
  const product = {
    collectedAt: new Date().toISOString(),
    title: clean(visibleData.title || visibleData.imageAlt),
    productPageUrl: visibleData.productPageUrl,
    affiliateLink,
    imageUrl: visibleData.imageUrl,
    visibleCardText: clean(visibleData.cardText)
  };

  const outputPath = path.join(rootDir, 'data', 'product-sample.json');
  await fs.writeFile(outputPath, JSON.stringify(product, null, 2), 'utf8');
  logger.info('Produto de teste coletado com link afiliado.', { outputPath, title: product.title });

  console.log('\nProduto de teste coletado com sucesso.');
  console.log(`Título: ${product.title}`);
  console.log(`Arquivo: ${outputPath}`);
  console.log('O link afiliado foi salvo localmente no arquivo.');
} catch (error) {
  logger.error('Falha ao coletar o produto de teste.', error);
  process.exitCode = 1;
} finally {
  await context.close();
}
