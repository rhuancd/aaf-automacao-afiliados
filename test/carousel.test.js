import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCarouselCaption,
  chooseCarouselProducts,
  priceDetails,
  productCategory
} from '../src/carousel.js';

test('identifica categoria pelo título', () => {
  assert.equal(productCategory({ title: 'Mouse sem fio para notebook' }), 'Tecnologia');
  assert.equal(productCategory({ title: 'Panela elétrica para cozinha' }), 'Casa e Cozinha');
});

test('extrai preço e desconto do texto do cartão', () => {
  const result = priceDetails({ visibleCardText: 'R$ 199 , 90 R$ 99 , 90 50% OFF 10x R$ 9 , 99 sem juros' });
  assert.equal(result.originalPrice, 'R$ 199,90');
  assert.equal(result.price, 'R$ 99,90');
  assert.equal(result.discount, '50% OFF');
  assert.equal(result.installment, '10x de R$ 9,99 sem juros');
});

test('não confunde o valor da parcela com o preço do produto', () => {
  const result = priceDetails({
    visibleCardText: 'GANHOS 5% R$ 2.149 R$ 1.500 30% OFF no Pix ou R$ 1.579 em 10x R$ 157 , 99 sem juros'
  });
  assert.equal(result.originalPrice, 'R$ 2.149');
  assert.equal(result.price, 'R$ 1.500');
  assert.equal(result.installment, '10x de R$ 157,99 sem juros');
});

test('extrai corretamente o preço do Playstation sem usar a parcela', () => {
  const result = priceDetails({
    visibleCardText: 'GANHOS 12% R$ 4.599 R$ 3.894 15% OFF no Pix ou R$ 4.099 em 10x R$ 409 , 90 sem juros'
  });
  assert.equal(result.originalPrice, 'R$ 4.599');
  assert.equal(result.price, 'R$ 3.894');
  assert.equal(result.installment, '10x de R$ 409,90 sem juros');
});

test('prioriza produtos da mesma categoria', () => {
  const products = [
    { id: '1', title: 'Mouse gamer' },
    { id: '2', title: 'Carregador de celular' },
    { id: '3', title: 'Fone de ouvido' },
    { id: '4', title: 'Panela elétrica' }
  ];
  const chosen = chooseCarouselProducts(products, 3);
  assert.equal(chosen.category, 'Tecnologia');
  assert.deepEqual(chosen.products.map((item) => item.id), ['1', '2', '3']);
});

test('completa o carrossel até o limite solicitado', () => {
  const products = [
    { id: '1', title: 'Mouse gamer' },
    { id: '2', title: 'Teclado gamer' },
    { id: '3', title: 'Fone bluetooth' },
    { id: '4', title: 'Panela elétrica' },
    { id: '5', title: 'Tênis esportivo' }
  ];
  const chosen = chooseCarouselProducts(products, 5);
  assert.equal(chosen.category, 'Achadinhos variados');
  assert.equal(chosen.products.length, 5);
});

test('legenda do Instagram não inclui URL clicável', () => {
  const caption = buildCarouselCaption('Tecnologia', [{ title: 'Mouse' }], 'https://t.me/ProdutosAuline', 'instagram');
  assert.match(caption, /link da bio/i);
  assert.doesNotMatch(caption, /https:\/\//i);
});

test('legenda do Facebook inclui o canal público', () => {
  const caption = buildCarouselCaption('Tecnologia', [{ title: 'Mouse' }], 'https://t.me/ProdutosAuline', 'facebook');
  assert.match(caption, /https:\/\/t\.me\/ProdutosAuline/);
});
