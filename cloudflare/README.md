# Barbearia no Cloudflare

## Pagamento pausado e comprovante (27/11/2026)

O sinal está temporariamente desativado no servidor por `PAYMENTS_PAUSED=true`
em `lib/booking.js`, mesmo que `PAYMENT_ENABLED=true` permaneça no Cloudflare.
Novos agendamentos são confirmados imediatamente, com entrada zero e pagamento
integral no atendimento. Os pagamentos anteriores e seus webhooks são preservados.
Para retomar o sinal, alterar a constante para `false` e publicar novamente;
as variáveis de pagamento abaixo continuam necessárias.

Após confirmação, o navegador gera e baixa um comprovante PDF com número da
reserva, cliente, WhatsApp, serviço, profissional, data, horário, duração e valor.
O botão de download permite repetir o download na confirmação e no último
agendamento salvo neste navegador. O documento comprova a reserva, não pagamento.
A biblioteca jsPDF 4.2.1 está incluída em `vendor/` com sua licença MIT.

Validação: `node --test tests/booking.test.mjs tests/receipt.test.cjs tests/calendar.test.cjs`.

O agendamento usa abas próprias de serviço, horário e dados. Serviço e calendário
são botões do site, sem select ou seletor de data nativo do navegador. Em celular,
o formulário ocupa a tela, com cabeçalho fixo e ações acessíveis durante a rolagem.
O calendário mantém a temporada de dezembro, terça a sábado, exceto 25/12, e não
oferece datas passadas. A navegação por teclado fica dentro da janela aberta.

O site roda no Cloudflare Pages (`barbearia-7pe.pages.dev`), com as APIs em `functions/` e o banco D1 `barbearia-db`.

## Recursos

1. Projeto Cloudflare Pages conectado a este repositório.
2. Banco D1 com binding no Pages chamado exatamente `DB`.
3. Variáveis em **Settings → Variables and secrets**:

| Nome | Tipo | Valor |
|---|---|---|
| `ADMIN_PIN` | Secret | PIN da área do barbeiro (obrigatório; sem ele a área fica fechada). Use **8 dígitos ou mais** |
| `MP_ACCESS_TOKEN` | Secret | Access Token do Mercado Pago (o longo, não a Public Key) |
| `MP_WEBHOOK_SECRET` | Secret | Assinatura secreta do webhook do Mercado Pago |
| `PAYMENT_PROVIDER` | Text | `mercadopago` |
| `PAYMENT_ENABLED` | Text | `true` para cobrar o sinal, `false` para desligar |

Mudanças de variáveis só valem no próximo deploy (Deployments → ⋯ → Retry deployment).

## Banco de dados

- Banco novo: rodar `cloudflare/schema.sql`.
- Banco existente: rodar **uma vez** `cloudflare/migrations/0001_pagamento_mercadopago.sql`
  **antes** de publicar o código com pagamento. Pelo painel: D1 → `barbearia-db` → Console, colar o arquivo e executar.
  Ou: `npx wrangler d1 execute barbearia-db --remote --file=cloudflare/migrations/0001_pagamento_mercadopago.sql`

## Fluxo do sinal (Mercado Pago Checkout Pro)

1. Cliente escolhe serviço/data/horário e clica em **Pagar sinal**.
2. `POST /api` reserva a vaga como `aguardando_pagamento` (por 50 min) e cria a cobrança de 50% no Mercado Pago.
3. O cliente paga (Pix ou cartão) no Mercado Pago; o link expira em 40 min (o Pix exige no mínimo 30 min).
4. O Mercado Pago avisa `POST /payment-webhook` e o cliente volta para `/?pagamento=...`, que chama `POST /payment` (`action=confirm`).
   Nos dois casos o pagamento é consultado direto na API do Mercado Pago antes de marcar `Entrada paga`.
5. Se não pagar a tempo, a vaga é liberada automaticamente (`expirado`).

Com `PAYMENT_ENABLED=false` o agendamento é confirmado na hora, sem cobrança.

## Rotas

- `GET /api?date=AAAA-MM-DD`: disponibilidade.
- `POST /api`: cria agendamento (e a cobrança, se o pagamento estiver ligado).
- `POST /api` com `action=admin-list | complete | cancel | clear-all` e `pin`: área do barbeiro.
- `POST /api` com `action=admin-edit`, `pin`, `id`, `name`, `phone`, `service`, `date`, `time`: edita uma reserva mantendo seu status e conferindo a capacidade sem contar a própria reserva.
- `POST /api` com `action=admin-delete`, `pin` e `id`: apaga somente a reserva escolhida. A interface exige confirmação individual e atualiza a lista e os totais.
- Edição e exclusão estão disponíveis também para concluídos e cancelados. Agendamentos com histórico de pagamento mantêm o serviço e os valores desse histórico.
- Proteção do PIN contra tentativa e erro (`lib/admin-guard.js`): 5 PINs errados bloqueiam o IP por 15 min;
  20 errados em 1 h (somando todos os IPs) bloqueiam a área para todos por 15 min (resposta 429).
  As tentativas ficam na tabela `admin_attempts` do D1, criada automaticamente.
- `GET /payment`: configuração pública do pagamento.
- `POST /payment` com `action=confirm`: confere o pagamento na volta do checkout.
- `POST /payment-webhook`: notificações do Mercado Pago.

## Webhook no Mercado Pago

Suas integrações → aplicação → Webhooks → Configurar notificações:
URL `https://barbearia-7pe.pages.dev/payment-webhook`, evento **Pagamentos**.
Copie a assinatura secreta para o secret `MP_WEBHOOK_SECRET`.
