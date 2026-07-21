# Publicação em carrosséis

O modo de carrossel reduz o volume para até quatro ciclos diários. O Instagram reúne até cinco ofertas relacionadas em um carrossel, o Telegram recebe os links afiliados individuais e o Facebook publica uma única oferta individual por ciclo.

## Payload enviado pelo AAF

Os webhooks de Facebook e Instagram recebem:

```json
{
  "source": "aaf",
  "type": "carousel",
  "platform": "instagram",
  "category": "Tecnologia",
  "caption": "Legenda pronta",
  "items": [
    {
      "id": "MLB123",
      "title": "Produto",
      "imageUrl": "https://...",
      "instagramImageUrl": "https://.../produto.jpg",
      "affiliateLink": "https://meli.la/...",
      "originalPrice": "R$ 199,90",
      "price": "R$ 99,90",
      "discount": "50% OFF",
      "installment": "10x de R$ 9,99 sem juros",
      "rating": "4.8/5"
    }
  ]
}
```

## Fluxo do Instagram no n8n

1. Webhook `POST` recebe o payload.
2. Split Out separa `body.items`.
3. Para cada imagem, a Graph API cria um contêiner em `/{instagram-user-id}/media` com:
   - `image_url`: `{{$json.instagramImageUrl}}`
   - `is_carousel_item`: `true`
4. Aggregate reúne os IDs criados.
5. A Graph API cria o contêiner principal em `/{instagram-user-id}/media` com:
   - `media_type`: `CAROUSEL`
   - `children`: IDs dos contêineres filhos
   - `caption`: legenda recebida pelo webhook
6. Wait aguarda o processamento.
7. `/{instagram-user-id}/media_publish` publica usando o `creation_id` principal.
8. Respond to Webhook devolve `{ "instagramPostId": "..." }`.

## Fluxo do Facebook no n8n

O Facebook continua usando o webhook individual configurado em `N8N_WEBHOOK_URL`. O AAF envia somente um produto a cada ciclo de três horas, com imagem, preço total, parcelamento e link afiliado.

## Configuração local

Adicione ao `.env`:

```text
CAROUSEL_MODE=true
CAROUSEL_ITEMS=5
N8N_FACEBOOK_CAROUSEL_WEBHOOK_URL=https://SEU-N8N/webhook/...
N8N_INSTAGRAM_CAROUSEL_WEBHOOK_URL=https://SEU-N8N/webhook/...
TELEGRAM_CHANNEL_URL=https://t.me/ProdutosAuline
FACEBOOK_CAROUSEL_ENABLED=false
FACEBOOK_INDIVIDUAL_ENABLED=true
AUTO_INTERVAL_MINUTES=180
AUTO_POSTS_PER_CYCLE=1
AUTO_DAILY_POST_LIMIT=4
```

Não ative `CAROUSEL_MODE` antes de os dois webhooks de carrossel responderem com os IDs das publicações.

## Retomada após falhas

O arquivo local `data/carousel-state.json` registra o progresso. Se uma rede falhar depois de outra ter publicado, a próxima tentativa continua apenas na etapa pendente, sem duplicar o carrossel confirmado.
