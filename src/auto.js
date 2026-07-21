import 'dotenv/config';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logger, rootDir } from './logger.js';

const intervalMinutes = Math.max(Number(process.env.AUTO_INTERVAL_MINUTES || 60), 30);
const postsPerCycle = Math.min(Math.max(Number(process.env.AUTO_POSTS_PER_CYCLE || 10), 1), 20);
const delayBetweenPostsMinutes = Math.max(Number(process.env.AUTO_POST_DELAY_MINUTES || 30), 1);
const dailyPostLimit = Math.min(Math.max(Number(process.env.AUTO_DAILY_POST_LIMIT || 20), 1), 100);
const startHour = Math.min(Math.max(Number(process.env.AUTO_START_HOUR || 9), 0), 23);
const endHour = Math.min(Math.max(Number(process.env.AUTO_END_HOUR || 21), 1), 24);
const carouselMode = /^(1|true|yes|sim)$/i.test(String(process.env.CAROUSEL_MODE || 'false'));
const carouselItems = Math.min(Math.max(Number(process.env.CAROUSEL_ITEMS || 5), 3), 10);
const carouselDailyLimit = Math.min(Math.max(Number(process.env.CAROUSELS_PER_DAY || 4), 3), 4);
const facebookIndividualEnabled = /^(1|true|yes|sim)$/i.test(
  String(process.env.FACEBOOK_INDIVIDUAL_ENABLED || 'true')
);
const effectiveDailyLimit = carouselMode ? carouselDailyLimit : dailyPostLimit;
const effectiveIntervalMinutes = carouselMode
  ? Math.max(Number(process.env.CAROUSEL_INTERVAL_MINUTES || 180), 120)
  : intervalMinutes;
let stopping = false;
let wakeWaitingLoop = null;

async function countPendingProducts() {
  const productsPath = path.join(rootDir, 'data', 'collected-products.json');
  const statePath = path.join(rootDir, 'data', 'delivery-state.json');
  const products = JSON.parse(await fs.readFile(productsPath, 'utf8').catch(() => '[]'));
  const state = JSON.parse(await fs.readFile(statePath, 'utf8').catch(() => '{"sent":{}}'));
  const sent = state.sent || {};
  return products.filter((product) => !sent[product.id]).length;
}

async function countPostsSentToday() {
  if (carouselMode) {
    const carouselPath = path.join(rootDir, 'data', 'carousel-state.json');
    const state = JSON.parse(await fs.readFile(carouselPath, 'utf8').catch(() => '{"sent":{}}'));
    const today = new Date().toDateString();
    return Object.values(state.sent || {}).filter((entry) =>
      entry.sentAt && new Date(entry.sentAt).toDateString() === today).length;
  }
  const statePath = path.join(rootDir, 'data', 'delivery-state.json');
  const state = JSON.parse(await fs.readFile(statePath, 'utf8').catch(() => '{"sent":{}}'));
  const today = new Date().toDateString();
  return Object.values(state.sent || {}).filter((entry) => {
    if (!entry.sentAt) return false;
    return new Date(entry.sentAt).toDateString() === today;
  }).length;
}

function wait(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      wakeWaitingLoop = null;
      resolve();
    }, ms);
    wakeWaitingLoop = () => {
      clearTimeout(timer);
      wakeWaitingLoop = null;
      resolve();
    };
  });
}

function runScript(file, envOverrides = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(rootDir, 'src', file)], {
      cwd: rootDir,
      stdio: 'inherit',
      windowsHide: false,
      env: { ...process.env, ...envOverrides }
    });
    child.once('exit', (code) => resolve(code ?? 1));
    child.once('error', (error) => {
      logger.error(`Falha ao iniciar ${file}.`, error);
      resolve(1);
    });
  });
}

function insideWindow(date = new Date()) {
  const hour = date.getHours();
  return hour >= startHour && hour < endHour;
}

function millisecondsUntilWindow(date = new Date()) {
  const next = new Date(date);
  next.setMinutes(0, 0, 0);
  if (date.getHours() < startHour) {
    next.setHours(startHour);
  } else {
    next.setDate(next.getDate() + 1);
    next.setHours(startHour);
  }
  return Math.max(next.getTime() - date.getTime(), 60_000);
}

async function cycle() {
  const sentToday = await countPostsSentToday();
  const allowedThisCycle = Math.min(carouselMode ? 1 : postsPerCycle, Math.max(effectiveDailyLimit - sentToday, 0));
  if (allowedThisCycle === 0) {
    logger.info(`Limite diário de ${effectiveDailyLimit} publicações já atingido.`);
    return;
  }
  if (carouselMode) {
    logger.info(`Iniciando ciclo de carrossel com até ${carouselItems} produtos.`);
    const pending = await countPendingProducts();
    const missing = Math.max(carouselItems - pending, 0);
    if (missing > 0) {
      logger.info(`Fila com ${pending}/${carouselItems}. Buscando mais ${missing} produtos.`);
      const collectCode = await runScript('collect.js', { MAX_PRODUCTS: String(missing) });
      if (collectCode !== 0) logger.warn('A coleta falhou; tentando montar o carrossel com a fila existente.');
    }
    if (await countPendingProducts() === 0) {
      logger.info('Nenhum produto disponível para o próximo carrossel.');
      return;
    }
    const sendCode = await runScript('send-carousel.js');
    if (sendCode !== 0 && sendCode !== 2) logger.warn('O carrossel permanecerá pendente para retomada.');
    else logger.info('Ciclo de carrossel concluído.');
    if (facebookIndividualEnabled) {
      const facebookCode = await runScript('send-facebook-next.js');
      if (facebookCode === 2) logger.info('Fila individual do Facebook vazia.');
      else if (facebookCode !== 0) logger.warn('A publicacao individual do Facebook permanecera pendente.');
    }
    return;
  }
  logger.info(`Iniciando ciclo automático: coletar e publicar até ${allowedThisCycle} produtos.`);
  const pendingBeforeCollection = await countPendingProducts();
  const missingProducts = Math.max(allowedThisCycle - pendingBeforeCollection, 0);
  if (missingProducts > 0) {
    logger.info(`Fila com ${pendingBeforeCollection}/${allowedThisCycle}. Buscando mais ${missingProducts} produtos.`);
    const collectCode = await runScript('collect.js', { MAX_PRODUCTS: String(missingProducts) });
    if (collectCode !== 0) logger.warn('A coleta falhou; tentando usar a fila existente.');
  }

  const pendingProducts = await countPendingProducts();
  if (pendingProducts === 0) {
    logger.info('Nenhum produto novo disponível depois da busca. Este ciclo será encerrado sem publicações.');
    return;
  }

  const publishCount = Math.min(allowedThisCycle, pendingProducts);
  if (publishCount < allowedThisCycle) {
    logger.info(`Fila com ${publishCount}/${allowedThisCycle} produtos. Publicando os disponíveis sem esperar completar o lote.`);
  }

  for (let index = 0; index < publishCount && !stopping && insideWindow(); index += 1) {
    const sendCode = await runScript('send-next.js');
    if (sendCode === 2) {
      logger.info('A fila terminou. Encerrando este lote antes do limite.');
      break;
    }
    if (sendCode !== 0) {
      logger.warn('A publicação falhou e permanecerá na fila. Encerrando este lote para evitar repetições.');
      break;
    }
    if (index < publishCount - 1 && !stopping && insideWindow()) {
      logger.info(`Aguardando ${delayBetweenPostsMinutes} minutos antes da próxima publicação.`);
      await wait(delayBetweenPostsMinutes * 60_000);
    }
  }
  logger.info('Ciclo automático concluído.');
}

async function loop() {
  console.log('\nML Afiliados Bot — modo automático');
  console.log(`Horário: ${String(startHour).padStart(2, '0')}:00–${String(endHour).padStart(2, '0')}:00`);
  console.log(`Lote: até ${postsPerCycle} publicações, separadas por ${delayBetweenPostsMinutes} minutos`);
  console.log(`Limite diário: ${effectiveDailyLimit} publicações`);
  if (carouselMode) console.log(`Formato: carrossel com até ${carouselItems} produtos`);
  if (carouselMode && facebookIndividualEnabled) console.log('Facebook: 1 publicacao individual por ciclo');
  console.log(`Novo ciclo: ${effectiveIntervalMinutes} minutos depois do fim do lote`);
  console.log('Mantenha esta janela aberta. Pressione Ctrl+C para encerrar.\n');

  while (!stopping) {
    if (insideWindow()) {
      await cycle();
      if (stopping) break;
      const next = new Date(Date.now() + effectiveIntervalMinutes * 60_000);
      console.log(`\nPróximo ciclo previsto: ${next.toLocaleString('pt-BR')}\n`);
      await wait(effectiveIntervalMinutes * 60_000);
    } else {
      const waitMs = millisecondsUntilWindow();
      const next = new Date(Date.now() + waitMs);
      console.log(`Fora do horário. Próximo início: ${next.toLocaleString('pt-BR')}`);
      await wait(waitMs);
    }
  }
}

process.on('SIGINT', () => {
  stopping = true;
  wakeWaitingLoop?.();
  console.log('\nEncerrando após a ação atual...');
});

loop().catch((error) => {
  logger.error('O modo automático foi interrompido por erro.', error);
  process.exitCode = 1;
});
