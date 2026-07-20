import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logger, rootDir } from './logger.js';

const webhookUrl = String(process.env.N8N_WEBHOOK_URL || '').trim();
if (!/^https:\/\//i.test(webhookUrl)) {
  console.error('N8N_WEBHOOK_URL não foi configurada no arquivo .env.');
  console.error('Copie a Production URL do Webhook no n8n e cole depois do sinal =.');
  process.exit(1);
}

const historyPath = path.join(rootDir, 'data', 'collected-products.json');
const products = JSON.parse(await fs.readFile(historyPath, 'utf8'));
if (!Array.isArray(products) || products.length === 0) {
  console.error('Nenhum produto foi coletado. Execute npm.cmd run collect primeiro.');
  process.exit(1);
}

const product = products[0];
logger.info('Enviando um produto de teste ao n8n.', { id: product.id, title: product.title });

try {
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      source: 'ml-afiliados-bot',
      test: true,
      product
    })
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`n8n respondeu HTTP ${response.status}: ${body}`);

  logger.info('Produto de teste recebido pelo n8n.', { status: response.status });
  console.log('\nConexão confirmada.');
  console.log(`Produto enviado: ${product.title}`);
  console.log(`Resposta do n8n: HTTP ${response.status}`);
} catch (error) {
  logger.error('Falha ao enviar o teste ao n8n.', error);
  process.exitCode = 1;
}
