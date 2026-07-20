import 'dotenv/config';
import { logger } from './logger.js';
import { manualLogin, openPersistentBrowser } from './login.js';
import { inspectCurrentPage } from './inspect.js';

const context = await openPersistentBrowser();

try {
  const page = await manualLogin(context);
  const adsUrl = process.env.ML_ADS_URL || 'https://www.mercadolivre.com.br/afiliados';
  logger.info(`Abrindo a Central de Anúncios configurada: ${adsUrl}`);
  await page.goto(adsUrl, { waitUntil: 'domcontentloaded' });
  const result = await inspectCurrentPage(page);

  console.log('\nPronto. A página foi fotografada e inspecionada.');
  console.log(`Screenshot: ${result.screenshotPath}`);
  console.log('Relatórios: data/page-report.json e data/page-report.md');
} catch (error) {
  logger.error('Não foi possível concluir a execução.', error);
  process.exitCode = 1;
} finally {
  await context.close();
}
