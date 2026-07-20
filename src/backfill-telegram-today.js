import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { rootDir } from './logger.js';

const webhookUrl = String(process.env.N8N_TELEGRAM_WEBHOOK_URL || '').trim();
const productsPath = path.join(rootDir, 'data', 'collected-products.json');
const deliveryPath = path.join(rootDir, 'data', 'delivery-state.json');
const backfillPath = path.join(rootDir, 'data', 'telegram-backfill-state.json');
const timeZone = 'America/Santiago';

const dayKey = (value) => new Intl.DateTimeFormat('en-CA', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(new Date(value));

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function buildCaption(product) {
  const raw = String(product.visibleCardText || '').replace(/\s+/g, ' ').trim();
  const prices = [...raw.matchAll(/R\$\s*(\d[\d.]*)\s*,\s*(\d{2})/g)]
    .map((match) => `R$ ${match[1]},${match[2]}`);
  const discount = raw.match(/(\d{1,2})%\s*OFF/i)?.[1];
  const lines = ['🔥 Oferta imperdível!', '', product.title, ''];
  if (discount && prices.length >= 2) lines.push(`💰 De ${prices[0]} por ${prices[1]} — ${discount}% OFF`);
  else if (prices.length) lines.push(`💰 Por ${prices[0]}`);
  lines.push('', 'Confira a oferta:', product.affiliateLink, '', '#MercadoLivre #Ofertas #Achadinhos');
  return lines.join('\n');
}

if (!/^https:\/\//i.test(webhookUrl)) {
  console.error('A URL do webhook do Telegram não está configurada no arquivo .env.');
  process.exit(1);
}

const [products, delivery, backfill] = await Promise.all([
  readJson(productsPath, []),
  readJson(deliveryPath, { sent: {} }),
  readJson(backfillPath, { sent: {} })
]);
backfill.sent ||= {};

const today = dayKey(new Date());
const productsById = new Map(products.map((product) => [String(product.id), product]));
const queue = Object.entries(delivery.sent || {})
  .filter(([, record]) => record?.sentAt && dayKey(record.sentAt) === today)
  .map(([id]) => productsById.get(String(id)))
  .filter(Boolean)
  .filter((product) => !backfill.sent[String(product.id)]);

if (!queue.length) {
  console.log('Nenhuma publicação de hoje está pendente para o Telegram.');
  process.exit(0);
}

console.log(`Enviando ${queue.length} publicações de hoje ao Telegram.`);
for (let index = 0; index < queue.length; index += 1) {
  const product = queue[index];
  const imageUrl = `https://images.weserv.nl/?url=${encodeURIComponent(String(product.imageUrl).replace(/^https?:\/\//i, ''))}&output=jpg&q=90&filename=produto.jpg`;
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      source: 'ml-afiliados-bot',
      test: false,
      backfill: true,
      platform: 'telegram',
      product: { ...product, imageUrl, telegramCaption: buildCaption(product) }
    })
  });
  const body = await response.text();
  if (!response.ok) {
    console.error(`Falha no item ${index + 1}/${queue.length}: ${product.title}`);
    console.error(`n8n respondeu HTTP ${response.status}: ${body}`);
    console.error('Os itens já confirmados foram registrados. Execute o mesmo comando para continuar.');
    process.exit(1);
  }
  backfill.sent[String(product.id)] = { sentAt: new Date().toISOString(), day: today };
  await fs.writeFile(backfillPath, JSON.stringify(backfill, null, 2), 'utf8');
  console.log(`[${index + 1}/${queue.length}] Enviado: ${product.title}`);
  if (index < queue.length - 1) await sleep(3000);
}

console.log('Todas as publicações de hoje foram enviadas ao Telegram.');
