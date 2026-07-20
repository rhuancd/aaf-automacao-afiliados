import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logger, rootDir } from './logger.js';
import { openPersistentBrowser } from './login.js';

const safeName = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/gi, '-')
  .replace(/^-|-$/g, '')
  .toLowerCase();

const context = await openPersistentBrowser();
try {
  const page = context.pages()[0] || await context.newPage();
  page.setDefaultTimeout(10000);
  const adsUrl = process.env.ML_ADS_URL || 'https://www.mercadolivre.com.br/afiliados';
  const dataDir = path.join(rootDir, 'data');
  const screenshotDir = path.join(rootDir, 'screenshots', 'categorias');
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(screenshotDir, { recursive: true });

  logger.info(`Abrindo a Central de Anúncios para remapear todas as categorias: ${adsUrl}`);
  await page.goto(adsUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  async function openCategoriesMenu() {
    const existingDialog = page.getByRole('dialog').filter({ hasText: 'Eletrônicos, Áudio e Vídeo' });
    if (await existingDialog.count() && await existingDialog.last().isVisible().catch(() => false)) {
      return existingDialog.last();
    }
    const button = page.getByRole('button', { name: 'Categorias', exact: true });
    if (!await button.count()) throw new Error('O botão Categorias não foi encontrado.');
    await button.last().scrollIntoViewIfNeeded();
    await button.last().click({ timeout: 5000 });
    const dialog = page.getByRole('dialog').filter({ hasText: 'Eletrônicos, Áudio e Vídeo' });
    await dialog.last().waitFor({ state: 'visible' });
    return dialog.last();
  }

  const initialDialog = await openCategoriesMenu();
  const categoryNames = await initialDialog.locator('label.radio-list__label').allTextContents();
  const categories = [...new Set(categoryNames.map((text) => text.replace(/\s+/g, ' ').trim()).filter(Boolean))];
  if (!categories.length) throw new Error('Nenhuma opção de categoria foi encontrada no menu.');
  logger.info(`${categories.length} categorias disponíveis serão verificadas uma por uma.`);
  await page.keyboard.press('Escape').catch(() => {});

  const mapped = [];
  for (let index = 0; index < categories.length; index += 1) {
    const categoryName = categories[index];
    try {
      logger.info(`Mapeando categoria ${index + 1}/${categories.length}: ${categoryName}`);
      const dialog = await openCategoriesMenu();
      const option = dialog.locator('label.radio-list__label').filter({
        hasText: new RegExp(`^${categoryName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
      });
      if (!await option.count()) throw new Error('Opção não encontrada após reabrir o menu.');
      await option.first().click({ timeout: 5000 });
      await page.waitForTimeout(1800);

      const result = await page.evaluate(() => {
        const shareButtons = Array.from(document.querySelectorAll('button'))
          .filter((button) => (button.innerText || '').trim() === 'Compartilhar');
        const products = Array.from(document.querySelectorAll('a[href*="sid=affiliates"], a[href*="polycard_client=affiliates"]'))
          .map((link) => ({
            title: (link.innerText || link.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim(),
            href: link.href
          }))
          .filter((product) => product.title)
          .filter((product, productIndex, all) => all.findIndex((item) => item.href === product.href) === productIndex)
          .slice(0, 50);
        return { shareButtonCount: shareButtons.length, products };
      });

      const screenshotPath = path.join(
        screenshotDir,
        `${String(index + 1).padStart(2, '0')}-${safeName(categoryName) || 'categoria'}.png`
      );
      await page.screenshot({ path: screenshotPath, fullPage: false });
      mapped.push({
        order: index + 1,
        category: categoryName,
        status: 'mapped',
        url: page.url(),
        screenshotPath,
        ...result
      });
    } catch (error) {
      logger.warn(`Falha ao mapear ${categoryName}; seguindo para a próxima.`, error.message);
      mapped.push({
        order: index + 1,
        category: categoryName,
        status: 'error',
        error: error.message
      });
      await page.keyboard.press('Escape').catch(() => {});
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    sourceUrl: adsUrl,
    totalCategories: categories.length,
    mappedCategories: mapped.filter((item) => item.status === 'mapped').length,
    failedCategories: mapped.filter((item) => item.status === 'error').length,
    categories: mapped
  };
  const reportPath = path.join(dataDir, 'categories-report.json');
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');

  logger.info('Remapeamento completo de categorias concluído.', {
    total: report.totalCategories,
    mapped: report.mappedCategories,
    failed: report.failedCategories,
    reportPath
  });
  console.log('\nTodas as categorias disponíveis foram percorridas.');
  console.log(`Mapeadas: ${report.mappedCategories}/${report.totalCategories}`);
  console.log(`Falhas: ${report.failedCategories}`);
  console.log(`Relatório: ${reportPath}`);
  console.log(`Capturas: ${screenshotDir}`);
  console.log('Nenhum produto foi coletado ou publicado.');
} catch (error) {
  logger.error('Falha ao remapear todas as categorias.', error);
  process.exitCode = 1;
} finally {
  await context.close();
}
