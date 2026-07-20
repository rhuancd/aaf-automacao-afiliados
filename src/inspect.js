import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logger, rootDir } from './logger.js';
import { openPersistentBrowser } from './login.js';

function clean(value, max = 300) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export async function inspectCurrentPage(page) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(2000);

  // Consulta somente categorias HTML genéricas. Não presume a estrutura do site.
  const report = await page.evaluate(() => {
    const visible = (el) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
    };
    const text = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const describe = (el) => ({
      tag: el.tagName.toLowerCase(),
      text: text(el),
      ariaLabel: el.getAttribute('aria-label') || '',
      role: el.getAttribute('role') || '',
      name: el.getAttribute('name') || '',
      type: el.getAttribute('type') || '',
      href: el instanceof HTMLAnchorElement ? el.href : ''
    });
    const take = (selector, limit = 100) => Array.from(document.querySelectorAll(selector))
      .filter(visible).slice(0, limit).map(describe);

    return {
      generatedAt: new Date().toISOString(),
      url: location.href,
      title: document.title,
      headings: take('h1, h2, h3, h4, h5, h6'),
      links: take('a'),
      buttons: take('button, [role="button"]'),
      formControls: take('input, select, textarea'),
      images: Array.from(document.images).filter(visible).slice(0, 100).map((img) => ({
        alt: img.alt || '',
        src: img.currentSrc || img.src || '',
        width: img.naturalWidth,
        height: img.naturalHeight
      }))
    };
  });

  const normalized = {
    ...report,
    title: clean(report.title),
    headings: report.headings.map((item) => ({ ...item, text: clean(item.text) })),
    links: report.links.map((item) => ({ ...item, text: clean(item.text) })),
    buttons: report.buttons.map((item) => ({ ...item, text: clean(item.text) }))
  };

  const dataDir = path.join(rootDir, 'data');
  const screenshotDir = path.join(rootDir, 'screenshots');
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(screenshotDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const screenshotPath = path.join(screenshotDir, `central-anuncios-${stamp}.png`);
  await page.screenshot({ path: screenshotPath, fullPage: true });
  await fs.writeFile(path.join(dataDir, 'page-report.json'), JSON.stringify(normalized, null, 2), 'utf8');

  const markdown = [
    '# Relatório de inspeção da página',
    '',
    `- Gerado em: ${normalized.generatedAt}`,
    `- Título: ${normalized.title}`,
    `- Endereço: ${normalized.url}`,
    `- Títulos visíveis: ${normalized.headings.length}`,
    `- Links visíveis: ${normalized.links.length}`,
    `- Botões visíveis: ${normalized.buttons.length}`,
    `- Campos visíveis: ${normalized.formControls.length}`,
    `- Imagens visíveis: ${normalized.images.length}`,
    '',
    'O arquivo page-report.json contém os detalhes. Nenhum seletor específico foi presumido.'
  ].join('\n');
  await fs.writeFile(path.join(dataDir, 'page-report.md'), markdown, 'utf8');

  logger.info('Inspeção concluída.', { screenshotPath });
  return { report: normalized, screenshotPath };
}

async function runInspectOnly() {
  const context = await openPersistentBrowser();
  try {
    const page = context.pages()[0] || await context.newPage();
    const adsUrl = process.env.ML_ADS_URL || 'https://www.mercadolivre.com.br/afiliados';
    await page.goto(adsUrl, { waitUntil: 'domcontentloaded' });
    await inspectCurrentPage(page);
    console.log('Relatório criado em data/page-report.json e data/page-report.md.');
  } finally {
    await context.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/(.:)/, '$1'))) {
  runInspectOnly().catch((error) => {
    logger.error('Falha durante a inspeção.', error);
    process.exitCode = 1;
  });
}
