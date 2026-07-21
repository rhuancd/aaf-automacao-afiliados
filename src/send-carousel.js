import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logger, rootDir } from './logger.js';
import {
  buildCarouselCaption,
  chooseCarouselProducts,
  prepareCarouselItem,
  priceDetails
} from './carousel.js';

const facebookWebhookUrl = String(process.env.N8N_FACEBOOK_CAROUSEL_WEBHOOK_URL || '').trim();
const instagramWebhookUrl = String(process.env.N8N_INSTAGRAM_CAROUSEL_WEBHOOK_URL || '').trim();
const telegramWebhookUrl = String(process.env.N8N_TELEGRAM_WEBHOOK_URL || '').trim();
const telegramUrl = String(process.env.TELEGRAM_CHANNEL_URL || 'https://t.me/ProdutosAuline').trim();
const productsPath = path.join(rootDir, 'data', 'collected-products.json');
const deliveryPath = path.join(rootDir, 'data', 'delivery-state.json');
const carouselPath = path.join(rootDir, 'data', 'carousel-state.json');
const itemLimit = Math.min(Math.max(Number(process.env.CAROUSEL_ITEMS || 5), 3), 10);
const facebookCarouselEnabled = /^(1|true|yes|sim)$/i.test(
  String(process.env.FACEBOOK_CAROUSEL_ENABLED || 'false')
);

async function readJson(filePath, fallback) {
  try { return JSON.parse(await fs.readFile(filePath, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

async function writeJson(filePath, value) {
  await fs.writeFile(filePath, JSON.stringify(value, null, 2), 'utf8');
}

function responseId(data) {
  return data?.id || data?.post_id || data?.data?.id || data?.result?.message_id
    || data?.facebookPostId || data?.instagramPostId || data?.telegramPostId;
}

async function send(url, platform, body) {
  if (!/^https:\/\//i.test(url)) throw new Error(`Webhook de ${platform} não configurado.`);
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${platform}: n8n respondeu HTTP ${response.status}: ${text}`);
  let data;
  try { data = JSON.parse(text); }
  catch { throw new Error(`${platform}: o n8n não devolveu JSON: ${text}`); }
  const id = responseId(data);
  if (!id) throw new Error(`${platform}: o n8n não confirmou o ID da publicação.`);
  return String(id);
}

function telegramProduct(product) {
  const price = priceDetails(product);
  const lines = ['🔥 Oferta encontrada!', '', product.title];
  if (price.originalPrice && price.price) lines.push('', `💰 De ${price.originalPrice} por ${price.price}${price.discount ? ` — ${price.discount}` : ''}`);
  else if (price.price) lines.push('', `💰 ${price.price}`);
  if (price.installment) lines.push(`💳 ${price.installment}`);
  lines.push('', 'Confira a oferta:', product.affiliateLink, '', '#Oferta #MercadoLivre');
  return { ...product, telegramCaption: lines.join('\n') };
}

const [products, delivery, carouselState] = await Promise.all([
  readJson(productsPath, []),
  readJson(deliveryPath, { sent: {}, partial: {} }),
  readJson(carouselPath, { sent: {}, partial: null })
]);
delivery.sent ||= {};
delivery.partial ||= {};
carouselState.sent ||= {};

let partial = carouselState.partial;
if (!partial) {
  const pending = products.filter((product) => !delivery.sent[String(product.id)]);
  if (!pending.length) {
    console.log('A fila está vazia. Colete novos produtos antes de montar outro carrossel.');
    process.exit(2);
  }
  const chosen = chooseCarouselProducts(pending, itemLimit);
  const key = `${Date.now()}-${chosen.products.map((product) => product.id).join('-')}`;
  partial = {
    key,
    category: chosen.category,
    productIds: chosen.products.map((product) => String(product.id)),
    startedAt: new Date().toISOString(),
    facebookPostId: null,
    instagramPostId: null,
    telegramPostIds: {}
  };
  carouselState.partial = partial;
  await writeJson(carouselPath, carouselState);
}

const selected = partial.productIds
  .map((id) => products.find((product) => String(product.id) === String(id)))
  .filter(Boolean);
if (!selected.length) throw new Error('Os produtos do carrossel pendente não estão mais no histórico.');

const items = selected.map(prepareCarouselItem);
const common = { source: 'aaf', type: 'carousel', category: partial.category, items };

try {
  if (facebookCarouselEnabled && !partial.facebookPostId) {
    logger.info('Enviando carrossel ao Facebook.', { category: partial.category, items: items.length });
    partial.facebookPostId = await send(facebookWebhookUrl, 'facebook', {
      ...common,
      platform: 'facebook',
      caption: buildCarouselCaption(partial.category, selected, telegramUrl, 'facebook')
    });
    await writeJson(carouselPath, carouselState);
  }
  if (!partial.instagramPostId) {
    logger.info('Enviando carrossel ao Instagram.', { category: partial.category, items: items.length });
    partial.instagramPostId = await send(instagramWebhookUrl, 'instagram', {
      ...common,
      platform: 'instagram',
      caption: buildCarouselCaption(partial.category, selected, telegramUrl, 'instagram')
    });
    await writeJson(carouselPath, carouselState);
  }
  if (/^https:\/\//i.test(telegramWebhookUrl)) {
    for (const product of selected) {
      const id = String(product.id);
      if (partial.telegramPostIds[id]) continue;
      logger.info('Enviando oferta do carrossel ao Telegram.', { id, title: product.title });
      partial.telegramPostIds[id] = await send(telegramWebhookUrl, 'telegram', {
        source: 'aaf', type: 'offer', platform: 'telegram', product: telegramProduct(product)
      });
      await writeJson(carouselPath, carouselState);
    }
  }

  const sentAt = new Date().toISOString();
  for (const product of selected) {
    delivery.sent[String(product.id)] = {
      sentAt,
      carouselKey: partial.key,
      platforms: [
        ...(facebookCarouselEnabled ? ['facebook'] : []),
        'instagram',
        ...(/^https:\/\//i.test(telegramWebhookUrl) ? ['telegram'] : [])
      ],
      facebookPostId: partial.facebookPostId,
      instagramPostId: partial.instagramPostId,
      telegramPostId: partial.telegramPostIds[String(product.id)] || null
    };
  }
  carouselState.sent[partial.key] = { ...partial, sentAt };
  carouselState.partial = null;
  await Promise.all([writeJson(deliveryPath, delivery), writeJson(carouselPath, carouselState)]);

  console.log(`\nCarrossel publicado: ${partial.category}`);
  console.log(`Produtos: ${selected.length}`);
  console.log(`Facebook: ${facebookCarouselEnabled ? partial.facebookPostId : 'modo individual'}`);
  console.log(`Instagram: ${partial.instagramPostId}`);
  console.log(`Telegram: ${Object.keys(partial.telegramPostIds).length} ofertas`);
} catch (error) {
  carouselState.partial = partial;
  await writeJson(carouselPath, carouselState);
  logger.error('Falha no carrossel. A próxima tentativa continuará somente do canal pendente.', error);
  process.exitCode = 1;
}
