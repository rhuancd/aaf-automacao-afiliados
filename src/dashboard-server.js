import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rootDir } from './logger.js';

const host = '127.0.0.1';
const port = Number(process.env.DASHBOARD_PORT || 3333);
const publicDir = path.join(rootDir, 'dashboard');
const dataDir = path.join(rootDir, 'data');
const timeZone = 'America/Santiago';
const processes = new Map();
const activity = [];

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

async function readJson(filename, fallback) {
  try {
    return JSON.parse(await fs.readFile(path.join(dataDir, filename), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function todayKey(value = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(value));
}

function addActivity(type, message) {
  activity.unshift({ type, message, at: new Date().toISOString() });
  activity.splice(80);
}

function runTask(name, script) {
  if (processes.has(name)) throw new Error(`${name} já está em execução.`);
  const child = spawn(process.execPath, [path.join(rootDir, 'src', script)], {
    cwd: rootDir,
    env: process.env,
    windowsHide: true
  });
  processes.set(name, child);
  addActivity('info', `${name} iniciado.`);
  const capture = (type) => (chunk) => {
    const lines = String(chunk).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (const line of lines) addActivity(type, line.slice(0, 300));
  };
  child.stdout.on('data', capture('success'));
  child.stderr.on('data', capture('error'));
  child.on('exit', (code) => {
    processes.delete(name);
    addActivity(code === 0 ? 'success' : 'warning', `${name} encerrado (código ${code ?? 'desconhecido'}).`);
  });
  return child;
}

async function statusPayload() {
  const [products, delivery, carouselState] = await Promise.all([
    readJson('collected-products.json', []),
    readJson('delivery-state.json', { sent: {}, partial: {} }),
    readJson('carousel-state.json', { sent: {}, partial: null })
  ]);
  const sent = delivery.sent || {};
  const partial = delivery.partial || {};
  const today = todayKey();
  const todayRecords = Object.values(sent).filter((record) => record?.sentAt && todayKey(record.sentAt) === today);
  const todayCarousels = Object.values(carouselState.sent || {})
    .filter((record) => record?.sentAt && todayKey(record.sentAt) === today);
  const queuedProducts = products.filter((product) => !sent[String(product.id)]);
  const queue = queuedProducts.length;
  const platformCount = (platform) => todayRecords.filter((record) =>
    record?.platforms?.includes(platform) || Boolean(record?.[`${platform}PostId`])
  ).length;
  return {
    running: processes.has('Automação'),
    queue,
    collected: products.length,
    partial: Object.keys(partial).length,
    today: /^(1|true|yes|sim)$/i.test(String(process.env.CAROUSEL_MODE || 'false'))
      ? todayCarousels.length : todayRecords.length,
    limit: /^(1|true|yes|sim)$/i.test(String(process.env.CAROUSEL_MODE || 'false'))
      ? Number(process.env.CAROUSELS_PER_DAY || 4)
      : Number(process.env.AUTO_DAILY_POST_LIMIT || 20),
    schedule: {
      start: Number(process.env.AUTO_START_HOUR || 9),
      end: Number(process.env.AUTO_END_HOUR || 21),
      delay: Number(process.env.AUTO_POST_DELAY_MINUTES || 30)
    },
    platforms: {
      facebook: platformCount('facebook'),
      instagram: platformCount('instagram'),
      telegram: platformCount('telegram')
    },
    featured: queuedProducts.slice(0, 6).map((product) => ({
      id: String(product.id),
      title: product.title,
      imageUrl: product.imageUrl,
      summary: String(product.visibleCardText || '').replace(/\s+/g, ' ').trim().slice(0, 180)
    })),
    activity: activity.slice(0, 16)
  };
}

function json(response, status, data) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

async function handleApi(request, response, pathname) {
  if (request.method === 'GET' && pathname === '/api/status') {
    return json(response, 200, await statusPayload());
  }
  if (request.method === 'POST' && pathname === '/api/start') {
    runTask('Automação', 'auto.js');
    return json(response, 202, { ok: true, message: 'Automação iniciada.' });
  }
  if (request.method === 'POST' && pathname === '/api/stop') {
    const child = processes.get('Automação');
    if (!child) return json(response, 200, { ok: true, message: 'A automação já estava parada.' });
    child.kill('SIGTERM');
    return json(response, 200, { ok: true, message: 'Solicitação de parada enviada.' });
  }
  if (request.method === 'POST' && pathname === '/api/collect') {
    runTask('Coleta manual', 'collect.js');
    return json(response, 202, { ok: true, message: 'Coleta iniciada.' });
  }
  if (request.method === 'POST' && pathname === '/api/send-next'
      && /^(1|true|yes|sim)$/i.test(String(process.env.CAROUSEL_MODE || 'false'))) {
    runTask('Carrossel manual', 'send-carousel.js');
    return json(response, 202, { ok: true, message: 'Próximo carrossel em processamento.' });
  }
  if (request.method === 'POST' && pathname === '/api/send-next') {
    runTask('Publicação manual', 'send-next.js');
    return json(response, 202, { ok: true, message: 'Próxima oferta em processamento.' });
  }
  return json(response, 404, { ok: false, message: 'Rota não encontrada.' });
}

async function serveFile(response, pathname) {
  const requested = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(publicDir, requested);
  if (!resolved.startsWith(path.resolve(publicDir))) {
    response.writeHead(403).end('Acesso negado');
    return;
  }
  try {
    const content = await fs.readFile(resolved);
    response.writeHead(200, { 'content-type': contentTypes[path.extname(resolved)] || 'application/octet-stream' });
    response.end(content);
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end('Arquivo não encontrado');
  }
}

const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, `http://${host}:${port}`).pathname;
  try {
    if (pathname.startsWith('/api/')) await handleApi(request, response, pathname);
    else await serveFile(response, pathname);
  } catch (error) {
    addActivity('error', error.message);
    json(response, 400, { ok: false, message: error.message });
  }
});

server.listen(port, host, () => {
  console.log(`Painel disponível em http://${host}:${port}`);
  console.log('Mantenha esta janela aberta enquanto usar o painel.');
});

function shutdown() {
  for (const child of processes.values()) child.kill('SIGTERM');
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
