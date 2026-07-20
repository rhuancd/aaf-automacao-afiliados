import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { rootDir } from './logger.js';

const webhookUrl = String(process.env.N8N_TELEGRAM_WEBHOOK_URL || '').trim();
if (!/^https:\/\//i.test(webhookUrl)) {
  console.error('A URL do webhook do Telegram não está configurada no arquivo .env.');
  process.exit(1);
}

const productsPath = path.join(rootDir, 'data', 'collected-products.json');
const products = JSON.parse(await fs.readFile(productsPath, 'utf8'));
const product = products.at(-1);
if (!product) {
  console.error('Nenhum produto coletado está disponível para o teste.');
  process.exit(1);
}

const telegramCaption = [
  '🔥 Oferta imperdível!',
  '',
  product.title,
  '',
  'Confira preço e condições:',
  product.affiliateLink,
  '',
  '#MercadoLivre #Ofertas #Achadinhos'
].join('\n');

const imageUrl = `https://images.weserv.nl/?url=${encodeURIComponent(String(product.imageUrl).replace(/^https?:\/\//i, ''))}&output=jpg&q=90&filename=produto.jpg`;
const response = await fetch(webhookUrl, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    source: 'ml-afiliados-bot',
    test: true,
    platform: 'telegram',
    product: { ...product, imageUrl, telegramCaption }
  })
});
const body = await response.text();
if (!response.ok) {
  console.error(`Falha no teste do Telegram. n8n respondeu HTTP ${response.status}: ${body}`);
  process.exit(1);
}

console.log('Teste enviado ao Telegram com sucesso.');
console.log(`Produto: ${product.title}`);
