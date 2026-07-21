import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logger, rootDir } from './logger.js';
import { priceDetails } from './carousel.js';

const webhookUrl = String(process.env.N8N_WEBHOOK_URL || '').trim();
const productsPath = path.join(rootDir, 'data', 'collected-products.json');
const statePath = path.join(rootDir, 'data', 'facebook-individual-state.json');
const deliveryPath = path.join(rootDir, 'data', 'delivery-state.json');

async function readJson(filePath, fallback) {
  try { return JSON.parse(await fs.readFile(filePath, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

async function writeState(state) {
  await fs.writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

function buildCaption(product) {
  const price = priceDetails(product);
  const lines = ['🔥 Oferta imperdível!', '', product.title];
  if (price.originalPrice && price.price) {
    lines.push('', `💰 De ${price.originalPrice} por ${price.price}${price.discount ? ` — ${price.discount}` : ''}`);
  } else if (price.price) {
    lines.push('', `💰 Por ${price.price}`);
  }
  if (price.installment) lines.push(`💳 ${price.installment}`);
  if (price.rating) lines.push(`⭐ ${price.rating}`);
  lines.push('', 'Confira a oferta:', product.affiliateLink, '', '#MercadoLivre #Ofertas #Achadinhos');
  return lines.join('\n');
}

function responseId(data) {
  return data?.id || data?.post_id || data?.facebookPostId || data?.data?.id;
}

if (!/^https:\/\//i.test(webhookUrl)) throw new Error('N8N_WEBHOOK_URL não está configurada.');

const products = await readJson(productsPath, []);
const state = await readJson(statePath, { sent: {}, partial: null, initialized: false });
state.sent ||= {};
if (!state.initialized) {
  const delivery = await readJson(deliveryPath, { sent: {} });
  for (const [id, record] of Object.entries(delivery.sent || {})) {
    if (record.facebookPostId) {
      state.sent[id] = { postId: String(record.facebookPostId), sentAt: record.sentAt, imported: true };
    }
  }
  state.initialized = true;
  await writeState(state);
}
const product = state.partial
  ? products.find((item) => String(item.id) === String(state.partial.productId))
  : products.find((item) => !state.sent[String(item.id)]);

if (!product) {
  console.log('A fila individual do Facebook está vazia.');
  process.exitCode = 2;
} else {
  state.partial ||= { productId: String(product.id), startedAt: new Date().toISOString() };
  await writeState(state);
  const prepared = { ...product, facebookCaption: buildCaption(product) };
  logger.info('Enviando publicação individual ao Facebook.', { id: product.id, title: product.title });
  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'aaf', queue: true, platform: 'facebook', product: prepared })
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`n8n respondeu HTTP ${response.status}: ${text}`);
    const data = JSON.parse(text);
    const postId = responseId(data);
    if (!postId) throw new Error(`O n8n não confirmou o ID: ${text}`);
    state.sent[String(product.id)] = { postId: String(postId), sentAt: new Date().toISOString() };
    state.partial = null;
    await writeState(state);
    console.log(`Facebook publicado: ${product.title}`);
    console.log(`ID: ${postId}`);
  } catch (error) {
    await writeState(state);
    logger.error('Falha na publicação individual do Facebook; ela continuará pendente.', error);
    process.exitCode = 1;
  }
}
