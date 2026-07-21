# AAF — Automação Multicanal de Ofertas

Painel e robô de automação para coleta e distribuição de ofertas afiliadas. O projeto usa **Node.js**, **Playwright** e **n8n** para organizar uma fila, evitar duplicidades e publicar conteúdo no Facebook, Instagram e Telegram.

> Projeto de portfólio desenvolvido para demonstrar automação de processos, integração de APIs, tolerância a falhas e construção de uma interface operacional.

## Principais recursos

- coleta assistida de ofertas com navegador persistente;
- login manual, sem armazenar usuário ou senha no código;
- geração e captura de links afiliados pela interface oficial;
- navegação por categorias e controle de produtos repetidos;
- fila com retomada após falhas parciais;
- publicação independente no Facebook, Instagram e Telegram;
- conversão de imagens para formatos compatíveis;
- agendamento, janela de funcionamento e limite diário;
- painel visual local com métricas, status e controles;
- logs e relatórios para diagnóstico.

## Arquitetura

```text
Central de ofertas
       │
       ▼
Playwright ──► Coleta e fila local
                       │
                       ▼
                Orquestrador Node.js
                  │      │      │
                  ▼      ▼      ▼
             Facebook Instagram Telegram
                  └──── n8n Cloud ────┘
```

Cada canal possui controle de entrega próprio. Se apenas uma rede falhar, a próxima tentativa continua nela sem repetir as publicações já confirmadas.

## Painel visual

O painel apresenta:

- automação ativa ou parada;
- total publicado no dia e limite configurado;
- quantidade de produtos na fila;
- entregas por canal;
- pendências em retomada;
- atividade recente;
- ações para coletar ofertas e publicar o próximo item.

Para iniciar:

```powershell
npm.cmd run dashboard
```

Abra `http://127.0.0.1:3333` no navegador. O servidor aceita conexões apenas do próprio computador.

## Tecnologias

- Node.js 20+
- Playwright
- JavaScript moderno (ES Modules)
- HTML e CSS responsivos
- n8n Cloud
- Facebook e Instagram Graph API
- Telegram Bot API
- Cloudinary

## Instalação no Windows

1. Instale o Node.js 20 ou mais recente.
2. Clone ou baixe este repositório.
3. Abra o PowerShell dentro da pasta.
4. Instale as dependências e o navegador:

```powershell
npm.cmd install
npm.cmd run install-browser
```

5. Crie a configuração local:

```powershell
Copy-Item .env.example .env
```

6. Preencha somente as URLs dos seus webhooks no `.env`. Nunca envie esse arquivo ao GitHub.

## Comandos

| Comando | Função |
|---|---|
| `npm.cmd run dashboard` | Abre o painel de controle local |
| `npm.cmd run login` | Realiza o login manual inicial |
| `npm.cmd run collect` | Coleta novos produtos para a fila |
| `npm.cmd run send-next` | Publica o próximo produto pendente |
| `npm.cmd run auto` | Inicia coleta e publicação automáticas |
| `npm.cmd run inspect-categories` | Remapeia as categorias disponíveis |

## Configuração da automação

Os valores abaixo podem ser personalizados no `.env`:

```text
AUTO_POST_DELAY_MINUTES=30
AUTO_DAILY_POST_LIMIT=20
AUTO_START_HOUR=9
AUTO_END_HOUR=21
```

## Segurança e privacidade

Este repositório não deve conter:

- `.env` e URLs privadas de webhook;
- tokens de APIs ou do Telegram;
- cookies e perfil persistente do navegador;
- logs de execução;
- links afiliados e histórico real de produtos;
- capturas de tela com dados pessoais.

O projeto não tenta contornar CAPTCHA, autenticação em duas etapas ou mecanismos de segurança. A sessão inicial é autorizada manualmente pelo proprietário da conta.

## Decisões técnicas demonstradas

- separação entre coleta, fila e distribuição;
- idempotência por produto e por plataforma;
- persistência de progresso para recuperação após erros;
- integração de serviços com respostas e formatos diferentes;
- interface local sem expor credenciais ao navegador;
- automação com limites operacionais para reduzir comportamento de spam.

## Uso responsável

Antes de utilizar este projeto, revise os termos de uso das plataformas envolvidas e as regras do programa de afiliados. A automação deve operar apenas em contas autorizadas pelo usuário.

## Modo carrossel

O AAF também pode agrupar ofertas relacionadas em carrosséis no Instagram, manter os links afiliados individuais no Telegram e publicar uma oferta individual no Facebook a cada ciclo. Esse modo oferece:

- até cinco produtos por carrossel no Instagram;
- uma publicação individual no Facebook a cada três horas;
- agrupamento automático por categoria;
- preços, desconto, parcelamento e avaliação no payload;
- chamada para o Telegram sem URL na legenda do Instagram;
- limite recomendado de até quatro carrosséis por dia;
- retomada por canal sem duplicar publicações já confirmadas.

Consulte [a configuração dos carrosséis](docs/CARROSSEIS.md) antes de ativar esse modo.

## Licença

Distribuído sob a licença MIT. Consulte `LICENSE`.
