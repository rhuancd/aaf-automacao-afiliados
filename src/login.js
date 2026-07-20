import 'dotenv/config';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { chromium } from 'playwright';
import { logger, rootDir } from './logger.js';

export async function openPersistentBrowser() {
  const profileDir = path.join(rootDir, 'data', 'browser-profile');
  logger.info('Abrindo o Chromium visível com perfil local persistente.');

  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    viewport: null,
    locale: 'pt-BR',
    args: ['--start-maximized']
  });

  context.setDefaultTimeout(Number(process.env.PAGE_TIMEOUT_MS || 60000));
  return context;
}

export async function manualLogin(context) {
  const page = context.pages()[0] || await context.newPage();
  const loginUrl = process.env.ML_LOGIN_URL || 'https://www.mercadolivre.com.br/';

  logger.info(`Abrindo a página inicial: ${loginUrl}`);
  await page.goto(loginUrl, { waitUntil: 'domcontentloaded' });

  console.log('\nEntre na sua conta manualmente na janela aberta.');
  console.log('Resolva CAPTCHA ou confirmação em duas etapas somente pela interface oficial.');
  console.log('Quando a conta estiver aberta, volte a esta janela.\n');

  const rl = readline.createInterface({ input, output });
  await rl.question('Pressione ENTER para continuar... ');
  rl.close();

  logger.info('Login manual confirmado pelo usuário.');
  return page;
}

async function runLoginOnly() {
  const context = await openPersistentBrowser();
  try {
    await manualLogin(context);
    console.log('Sessão salva apenas em data/browser-profile neste computador.');
  } finally {
    await context.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/(.:)/, '$1'))) {
  runLoginOnly().catch((error) => {
    logger.error('Falha durante o login.', error);
    process.exitCode = 1;
  });
}
