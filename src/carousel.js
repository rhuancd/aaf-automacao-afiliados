const CATEGORY_RULES = [
  ['Tecnologia', /celular|iphone|smartphone|notebook|mouse|teclado|fone|carregador|eletr[oô]nic|inform[aá]tica|game/i],
  ['Casa e Cozinha', /cozinha|panela|air fryer|liquidificador|cafeteira|pote|marmita|torneira|casa|m[oó]ve/i],
  ['Beleza e Cuidados', /beleza|perfume|cosm[eé]tico|cabelo|maquiagem|creme|body splash/i],
  ['Fitness e Saúde', /creatina|fitness|treino|academia|suplemento|sa[uú]de|esporte/i],
  ['Moda', /t[eê]nis|camisa|roupa|cal[cç]ado|bolsa|rel[oó]gio|moda/i],
  ['Ferramentas e Construção', /furadeira|parafusadeira|ferramenta|constru[cç][aã]o|lavadora|chuveiro/i],
  ['Pets', /pet|cachorro|gato|ra[cç][aã]o/i],
  ['Bebês e Crianças', /beb[eê]|fralda|brinquedo|crian[cç]a/i]
];

export function productCategory(product) {
  if (product.category && !/recomenda|mais vendidos|ganhos extras/i.test(product.category)) {
    return String(product.category).replace(/^Categoria:\s*/i, '').trim();
  }
  const text = `${product.title || ''} ${product.visibleCardText || ''}`;
  return CATEGORY_RULES.find(([, pattern]) => pattern.test(text))?.[0] || 'Achadinhos variados';
}

export function priceDetails(product) {
  const raw = String(product.visibleCardText || '').replace(/\s+/g, ' ').trim();
  const discountMatch = raw.match(/(\d{1,2})%\s*OFF/i);
  const priceArea = discountMatch
    ? raw.slice(0, discountMatch.index)
    : raw.replace(/\b(?:em\s+)?\d{1,2}x\s+(?:de\s+)?R\$.*$/i, '');
  const prices = [...priceArea.matchAll(/R\$\s*(\d[\d.]*)(?:\s*,\s*(\d{2}))?/g)]
    .map((match) => `R$ ${match[1]}${match[2] ? `,${match[2]}` : ''}`);
  const discount = discountMatch?.[1];
  const installment = raw.match(/(\d{1,2})x\s*(?:de\s*)?R\$\s*(\d[\d.]*)\s*,\s*(\d{2})(?:\s*sem juros)?/i);
  const rating = raw.match(/Classifica[^.]*?([0-5][.,]\d)\s+de\s+5/i)?.[1]?.replace(',', '.');
  return {
    originalPrice: prices.length >= 2 ? prices[0] : null,
    price: prices.length >= 2 ? prices[1] : prices[0] || null,
    discount: discount ? `${discount}% OFF` : null,
    installment: installment ? `${installment[1]}x de R$ ${installment[2]},${installment[3]}${/sem juros/i.test(installment[0]) ? ' sem juros' : ''}` : null,
    rating: rating ? `${rating}/5` : null
  };
}

export function chooseCarouselProducts(products, limit = 5) {
  const groups = new Map();
  for (const product of products) {
    const category = productCategory(product);
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(product);
  }
  const [category, candidates] = [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length)[0] || ['Achadinhos variados', []];
  const selected = candidates.slice(0, limit);
  if (selected.length < limit) {
    for (const product of products) {
      if (selected.length >= limit) break;
      if (!selected.some((item) => String(item.id) === String(product.id))) selected.push(product);
    }
    if (selected.some((product) => productCategory(product) !== category)) {
      return { category: 'Achadinhos variados', products: selected };
    }
  }
  return { category, products: selected };
}

export function buildCarouselCaption(category, products, telegramUrl, platform) {
  const lines = [
    `🔥 ${products.length} ofertas de ${category} que valem a pena conferir!`,
    '',
    ...products.map((product, index) => {
      const price = priceDetails(product);
      const value = price.price ? ` — ${price.price}` : '';
      const discount = price.discount ? ` (${price.discount})` : '';
      return `${index + 1}. ${product.title}${value}${discount}`;
    }),
    ''
  ];
  if (platform === 'instagram') {
    lines.push('📲 Links e ofertas atualizadas no nosso Telegram.', 'Acesse pelo link da bio: @ProdutosAuline');
  } else {
    lines.push('📲 Entre no nosso canal para receber os links e novas ofertas:', telegramUrl);
  }
  lines.push('', '#Achadinhos #OfertaDoDia #Promocao #Desconto #MercadoLivre #ComprasOnline');
  return lines.join('\n');
}

export function prepareCarouselItem(product) {
  const prices = priceDetails(product);
  return {
    id: String(product.id),
    title: product.title,
    category: productCategory(product),
    imageUrl: product.imageUrl,
    instagramImageUrl: `https://images.weserv.nl/?url=${encodeURIComponent(String(product.imageUrl || '').replace(/^https?:\/\//i, ''))}&output=jpg&q=90&filename=produto.jpg`,
    affiliateLink: product.affiliateLink,
    ...prices
  };
}
