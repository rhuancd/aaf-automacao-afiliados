import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logger, rootDir } from './logger.js';

const facebookWebhookUrl = String(process.env.N8N_WEBHOOK_URL || '').trim();
const instagramWebhookUrl = String(process.env.N8N_INSTAGRAM_WEBHOOK_URL || '').trim();
const telegramWebhookUrl = String(process.env.N8N_TELEGRAM_WEBHOOK_URL || '').trim();
const productsPath = path.join(rootDir, 'data', 'collected-products.json');
const statePath = path.join(rootDir, 'data', 'delivery-state.json');

function buildFacebookCaption(product) {
  const raw = String(product.visibleCardText || '').replace(/\s+/g, ' ').trim();
  const prices = [...raw.matchAll(/R\$\s*(\d[\d.]*)\s*,\s*(\d{2})/g)]
    .map((match) => `R$ ${match[1]},${match[2]}`);
  const discount = raw.match(/(\d{1,2})%\s*OFF/i)?.[1];
  const installment = raw.match(/(\d{1,2})x\s*R\$\s*(\d[\d.]*)\s*,\s*(\d{2})(?:\s*sem juros)?/i);
  const rating = raw.match(/Classifica[^.]*?([0-5][.,]\d)\s+de\s+5/i)?.[1]?.replace(',', '.');
  const sold = raw.match(/Mais de\s+([\d.,]+\s*(?:mil|milh(?:ão|ões))?)\s+produtos vendidos/i)?.[1];
  const lines = ['🔥 Oferta imperdível!', '', product.title, ''];

  if (discount && prices.length >= 2) lines.push(`💰 De ${prices[0]} por ${prices[1]} — ${discount}% OFF`);
  else if (prices.length) lines.push(`💰 Por ${prices[0]}`);
  if (/no Pix/i.test(raw) && prices.length >= 2) lines.push('💵 Preço especial no Pix');
  if (installment) {
    const interestFree = /sem juros/i.test(installment[0]) ? ' sem juros' : '';
    lines.push(`💳 ${installment[1]}x de R$ ${installment[2]},${installment[3]}${interestFree}`);
  }
  if (rating || sold) {
    lines.push([rating ? `⭐ ${rating}/5` : '', sold ? `+${sold} vendidos` : ''].filter(Boolean).join(' • '));
  }
  lines.push('', 'Confira a oferta:', product.affiliateLink, '', '#MercadoLivre #Ofertas');
  return lines.join('\n');
}

function instagramHashtags(product) {
  const text = `${product.title || ''} ${product.visibleCardText || ''}`.toLowerCase();
  const base = ['#Achadinhos', '#OfertaDoDia', '#Promocao', '#Desconto', '#MercadoLivre', '#AchadosDoMercadoLivre'];
  const groups = [
    [/air fryer|liquidificador|panela|cozinha|pote|marmita|torneira/, ['#Cozinha', '#CasaECozinha', '#UtilidadesDomesticas', '#DicasParaCasa']],
    [/mouse|carregador|fone|iphone|celular|notebook|eletron/, ['#Tecnologia', '#Eletronicos', '#Tech', '#Gadgets']],
    [/creatina|fitness|treino|academia|suplemento/, ['#Fitness', '#Academia', '#Treino', '#VidaSaudavel']],
    [/guarda roupa|chuveiro|lavadora|parafusadeira|furadeira|escada|casa/, ['#Casa', '#Lar', '#Ferramentas', '#Organizacao']],
    [/beleza|perfume|body splash|cosmetico|cabelo/, ['#Beleza', '#CuidadosPessoais', '#Perfumaria', '#Autocuidado']],
    [/roupa|camisa|cueca|calcado|tenis|moda/, ['#Moda', '#LookDoDia', '#Estilo', '#ModaOnline']]
  ];
  const category = groups.find(([pattern]) => pattern.test(text))?.[1]
    || ['#ComprasOnline', '#PrecoBaixo', '#Economize', '#Imperdivel'];
  return [...new Set([...base, ...category])].slice(0, 10).join(' ');
}

function buildInstagramCaption(product) {
  const caption = buildFacebookCaption(product)
    .replace(/\nConfira a oferta:\nhttps?:\/\/\S+/i, '\n\n🔗 Confira a oferta no link da bio!')
    .replace(/\n#MercadoLivre #Ofertas\s*$/, '')
    .trim();
  return `${caption}\n\n${instagramHashtags(product)}`;
}

function buildTelegramCaption(product) {
  return buildFacebookCaption(product);
}

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function writeState(state) {
  await fs.writeFile(statePath, JSON.stringify(state, null, 2), 'utf8');
}

function responseId(data) {
  return data?.id
    || data?.message_id
    || data?.post_id
    || data?.data?.id
    || data?.data?.message_id
    || data?.result?.message_id
    || data?.facebookPostId
    || data?.instagramPostId
    || data?.telegramPostId;
}

async function sendToWebhook(url, platform, product) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      source: 'ml-afiliados-bot',
      test: false,
      queue: true,
      platform,
      product
    })
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${platform}: n8n respondeu HTTP ${response.status}: ${text}`);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${platform}: o n8n não devolveu JSON de confirmação: ${text}`);
  }
  const id = responseId(data);
  if (!id) throw new Error(`${platform}: o n8n não confirmou o ID da publicação.`);
  return String(id);
}

if (!/^https:\/\//i.test(facebookWebhookUrl) || !/^https:\/\//i.test(instagramWebhookUrl)) {
  console.error('As URLs dos webhooks do Facebook e Instagram precisam estar configuradas no arquivo .env.');
  process.exit(1);
}

const products = await readJson(productsPath, []);
const state = await readJson(statePath, { sent: {}, partial: {} });
state.sent ||= {};
state.partial ||= {};

const product = products.find((item) => state.partial[item.id])
  || products.find((item) => !state.sent[item.id]);
if (!product) {
  console.log('A fila está vazia. Todos os produtos coletados já foram enviados.');
  console.log('Execute npm.cmd run collect para procurar novos produtos.');
  process.exit(2);
}

const preparedProduct = {
  ...product,
  facebookCaption: buildFacebookCaption(product),
  instagramCaption: buildInstagramCaption(product),
  telegramCaption: buildTelegramCaption(product),
  instagramImageUrl: `https://images.weserv.nl/?url=${encodeURIComponent(product.imageUrl.replace(/^https?:\/\//i, ''))}&output=jpg&q=90&filename=produto.jpg`
};
const partial = state.partial[product.id] || {
  startedAt: new Date().toISOString(),
  facebookPostId: null,
  instagramPostId: null,
  telegramPostId: null
};

logger.info('Processando o próximo produto da fila.', { id: product.id, title: product.title });

try {
  if (!partial.facebookPostId) {
    logger.info('Enviando produto ao Facebook.', { id: product.id });
    partial.facebookPostId = await sendToWebhook(facebookWebhookUrl, 'facebook', preparedProduct);
    state.partial[product.id] = partial;
    await writeState(state);
    logger.info('Facebook confirmado.', { id: product.id, facebookPostId: partial.facebookPostId });
  }

  if (!partial.instagramPostId) {
    logger.info('Enviando produto ao Instagram.', { id: product.id });
    partial.instagramPostId = await sendToWebhook(instagramWebhookUrl, 'instagram', preparedProduct);
    state.partial[product.id] = partial;
    await writeState(state);
    logger.info('Instagram confirmado.', { id: product.id, instagramPostId: partial.instagramPostId });
  }

  if (/^https:\/\//i.test(telegramWebhookUrl) && !partial.telegramPostId) {
    logger.info('Enviando produto ao Telegram.', { id: product.id });
    partial.telegramPostId = await sendToWebhook(telegramWebhookUrl, 'telegram', preparedProduct);
    state.partial[product.id] = partial;
    await writeState(state);
    logger.info('Telegram confirmado.', { id: product.id, telegramPostId: partial.telegramPostId });
  }

  state.sent[product.id] = {
    sentAt: new Date().toISOString(),
    platforms: /^https:\/\//i.test(telegramWebhookUrl)
      ? ['facebook', 'instagram', 'telegram']
      : ['facebook', 'instagram'],
    facebookPostId: partial.facebookPostId,
    instagramPostId: partial.instagramPostId,
    telegramPostId: partial.telegramPostId
  };
  delete state.partial[product.id];
  await writeState(state);

  console.log('\nPublicações confirmadas nas duas redes.');
  console.log(`Produto: ${product.title}`);
  console.log(`Facebook: ${partial.facebookPostId}`);
  console.log(`Instagram: ${partial.instagramPostId}`);
  if (partial.telegramPostId) console.log(`Telegram: ${partial.telegramPostId}`);
  console.log(`Restantes na fila: ${products.filter((item) => !state.sent[item.id]).length}`);
} catch (error) {
  state.partial[product.id] = partial;
  await writeState(state);
  logger.error('Falha na entrega. Na próxima tentativa, somente a rede pendente será processada.', error);
  process.exitCode = 1;
}
