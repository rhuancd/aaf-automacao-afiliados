import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { rootDir } from './logger.js';
import { buildCarouselCaption, chooseCarouselProducts, prepareCarouselItem } from './carousel.js';

const webhookUrl = String(process.env.CAROUSEL_TEST_WEBHOOK_URL || '').trim();
const platform = String(process.env.CAROUSEL_TEST_PLATFORM || 'instagram').trim().toLowerCase();
if (!/^https:\/\//i.test(webhookUrl)) {
  console.error('Defina CAROUSEL_TEST_WEBHOOK_URL no PowerShell antes de executar este teste.');
  process.exit(1);
}

const productsPath = path.join(rootDir, 'data', 'collected-products.json');
const products = JSON.parse(await fs.readFile(productsPath, 'utf8').catch(() => '[]'));
if (products.length < 3) {
  console.error('São necessários pelo menos três produtos coletados para testar o carrossel.');
  process.exit(1);
}

const chosen = chooseCarouselProducts(products.slice(-15).reverse(), 3);
const body = {
  source: 'aaf',
  type: 'carousel-test',
  platform,
  category: chosen.category,
  caption: buildCarouselCaption(chosen.category, chosen.products, 'https://t.me/ProdutosAuline', platform),
  items: chosen.products.map(prepareCarouselItem)
};

console.log(`Enviando carrossel de teste ao ${platform} com ${body.items.length} produtos de ${body.category}.`);
const response = await fetch(webhookUrl, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});
const text = await response.text();
if (!response.ok) {
  console.error(`O n8n respondeu HTTP ${response.status}: ${text}`);
  process.exit(1);
}
console.log('Teste recebido e processado pelo n8n.');
console.log(text);
