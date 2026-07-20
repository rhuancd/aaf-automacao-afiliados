import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logger, rootDir } from './logger.js';
import { openPersistentBrowser } from './login.js';

const clean = (value, max = 500) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

async function inspectSharePanel(page) {
  const shareButtons = page.getByRole('button', { name: 'Compartilhar', exact: true });
  const count = await shareButtons.count();

  if (count === 0) {
    throw new Error('Nenhum botão Compartilhar foi encontrado na página atual.');
  }

  logger.info(`${count} botões Compartilhar encontrados. Abrindo somente o primeiro.`);
  await shareButtons.first().scrollIntoViewIfNeeded();
  await shareButtons.first().click();
  await page.waitForTimeout(1500);

  const details = await page.evaluate(() => {
    const visible = (el) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
    };
    const text = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    const roots = Array.from(document.querySelectorAll('[role="dialog"], dialog, [aria-modal="true"]')).filter(visible);
    const scope = roots.length ? roots : [document.body];
    const query = (selector) => scope.flatMap((root) => Array.from(root.querySelectorAll(selector)))
      .filter(visible);

    return {
      url: location.href,
      title: document.title,
      dialogFound: roots.length > 0,
      dialogText: roots.map(text),
      fields: query('input, textarea').map((el) => ({
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') || '',
        ariaLabel: el.getAttribute('aria-label') || '',
        placeholder: el.getAttribute('placeholder') || '',
        value: el.value || ''
      })),
      buttons: query('button, [role="button"]').map((el) => ({
        text: text(el),
        ariaLabel: el.getAttribute('aria-label') || '',
        title: el.getAttribute('title') || ''
      })),
      links: query('a').map((el) => ({
        text: text(el),
        href: el.href || ''
      }))
    };
  });

  const normalized = {
    ...details,
    generatedAt: new Date().toISOString(),
    title: clean(details.title),
    dialogText: details.dialogText.map((value) => clean(value)),
    fields: details.fields.map((field) => ({ ...field, value: clean(field.value, 2000) }))
  };

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const screenshotPath = path.join(rootDir, 'screenshots', `compartilhar-${stamp}.png`);
  const reportPath = path.join(rootDir, 'data', 'share-report.json');
  await page.screenshot({ path: screenshotPath, fullPage: false });
  await fs.writeFile(reportPath, JSON.stringify(normalized, null, 2), 'utf8');

  logger.info('Painel de compartilhamento inspecionado.', { screenshotPath, reportPath });
  return { screenshotPath, reportPath };
}

const context = await openPersistentBrowser();
try {
  const page = context.pages()[0] || await context.newPage();
  const adsUrl = process.env.ML_ADS_URL || 'https://www.mercadolivre.com.br/afiliados';
  logger.info(`Abrindo a Central de Anúncios: ${adsUrl}`);
  await page.goto(adsUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const result = await inspectSharePanel(page);

  console.log('\nPronto. O primeiro painel Compartilhar foi aberto e analisado.');
  console.log(`Screenshot: ${result.screenshotPath}`);
  console.log(`Relatório: ${result.reportPath}`);
} catch (error) {
  logger.error('Falha ao inspecionar o painel Compartilhar.', error);
  process.exitCode = 1;
} finally {
  await context.close();
}
