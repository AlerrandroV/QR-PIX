# Pagamentos online (Mercado Pago)

> **Estado:** implementado e testado com **simuladores** (36 testes no servidor, mais os roteiros do app). **Não foi validado contra o Mercado Pago real**: a documentação e a API estavam bloqueadas no ambiente de desenvolvimento. Antes de ligar para clientes de verdade, siga o [checklist de verificação](#5-checklist-de-verificação-contra-a-documentação-e-o-sandbox) e o teste no sandbox.
>
> O recurso nasce **desligado**: enquanto `payments-config.js` estiver vazio, nenhuma tela de pagamento aparece.

## 1. O que faz

- O vendedor **conecta a própria conta do Mercado Pago** (autorização OAuth) em Loja → Pagamentos online.
- O cliente toca em **Pagar online** num produto da loja, informa o e-mail e recebe um **PIX** (QR Code e Copia e Cola).
- Quando o Mercado Pago confirma, o pedido vira **Pago** e aparece em Loja → Pedidos. A tela do cliente confirma sozinha.
- **O dinheiro cai direto na conta do vendedor.** O QR PIX nunca recebe, guarda nem repassa valores.

O que **não** faz (ainda): cartão e boleto, carrinho com vários itens ou quantidades, reembolso pela tela (use o painel do Mercado Pago), comissão da plataforma, notificação por e-mail ao vendedor, Bitcoin (veja a seção 8).

## 2. Arquitetura

```
 Cliente (qrpix.site)                 Servidor de pagamentos                 Mercado Pago
 ───────────────────                  (Cloudflare Worker + D1)               ────────────
 store.html → checkout.html ──POST /v1/checkout──►  1. lê loja e PREÇO no Firestore
                                                    2. cria pedido (pendente)
                                                    3. cria PIX com o token do vendedor ──────►
                          ◄── QR PIX + id do pedido ◄────────────────────────────────────────
 checkout.html  ──GET /v1/orders/{id} (a cada 4 s)──►
                                                    ◄──────── webhook (assinado) ◄──────────
                                                    4. valida a assinatura
                                                    5. RECONSULTA o pagamento na API ─────────►
                                                    6. confere referência, valor e moeda
                                                    7. marca o pedido como pago (atômico)
 profile.html / orders.html ──(login Firebase)──►  conexão, pedidos, exclusão de conta
```

- **Segredos só no servidor** (`wrangler secret`): `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_WEBHOOK_SECRET`, `ENCRYPTION_KEY`, `STATE_SECRET`. O app nunca vê nenhum deles.
- **Login do vendedor:** o app envia o ID token do Firebase; o servidor o valida (assinatura RS256, projeto, emissor, validade).
- **Catálogo:** o servidor lê loja e produto do Firestore por REST (leitura pública permitida pelas regras). Se o **App Check** for aplicado ao Firestore, essas leituras sem credencial deixam de funcionar, e o arquivo `payments/src/catalog.js` terá de usar credenciais de serviço.

## 3. Segurança: ameaça → defesa → teste

| Ameaça | Defesa | Teste (`payments/test`) |
|---|---|---|
| Cliente altera o preço | O valor vem do Firestore, nunca do pedido do cliente | `checkout: … preço do SERVIDOR` |
| Webhook falso ("pagou" sem pagar) | Assinatura HMAC obrigatória + reconsulta do pagamento na API com o token do vendedor | `webhook: assinatura inválida…`, `valor ou referência diferentes…` |
| Mesmo webhook duas vezes | Atualização atômica (`WHERE status IN (…)`), sem duplicar | `repetir não duplica` |
| Replay de webhook antigo | Tolerância de 15 min no `ts` + reconsulta | `assinatura antiga demais` |
| Pagamento de outro pedido ou valor menor | Confere `external_reference`, valor em centavos e moeda | `valor ou referência diferentes…` |
| Vazamento do banco | Tokens do Mercado Pago em AES-256-GCM, amarrados ao vendedor (AAD) | `criptografia: …` |
| Fluxo OAuth de outra pessoa (CSRF) | `state` assinado, de uso único e com validade de 10 min | `OAuth: … replay, adulterado` |
| Vendedor vê pedido de outro | Toda consulta filtra por `seller_uid` do login | `isolamento` |
| Spam de cobranças | Limite por IP (8 a cada 10 min) e por loja (60 por hora); IP guardado só em HMAC | `limite por IP` |
| Site de terceiros chamando a API | CORS restrito ao `APP_ORIGIN` | `CORS` |
| Vazamento de detalhes em erros | Respostas só com um código; tokens removidos dos logs | `se o Mercado Pago falha…` |

Fora do alcance desta versão: CAPTCHA (Cloudflare Turnstile) no checkout, alerta de fraude, bloqueio por país.

## 4. Como publicar

### 4.1 Servidor (Cloudflare)

```bash
cd payments
npm install                                   # instala o wrangler
npx wrangler login
npx wrangler d1 create qrpix-payments         # copie o database_id para wrangler.toml
npm run migrate                               # cria as tabelas
# segredos (cole o valor quando pedir; gere os dois últimos com: openssl rand -base64 32)
npx wrangler secret put MP_CLIENT_ID
npx wrangler secret put MP_CLIENT_SECRET
npx wrangler secret put MP_WEBHOOK_SECRET
npx wrangler secret put ENCRYPTION_KEY
npx wrangler secret put STATE_SECRET
npm run deploy
```

Depois associe um domínio ao Worker (por exemplo `pagamentos.qrpix.site`) no painel da Cloudflare e confira `WORKER_ORIGIN` e `APP_ORIGIN` em `wrangler.toml`. Rotina diária (expirar pedidos e apagar e-mails com mais de 180 dias) já está agendada no mesmo arquivo.

### 4.2 Mercado Pago

1. Em "Suas integrações" no painel de desenvolvedores, **crie uma aplicação**.
2. **URL de redirecionamento (OAuth):** `https://<WORKER>/v1/connections/mercadopago/callback`
3. **Webhooks:** URL `https://<WORKER>/v1/webhooks/mercadopago`, evento **Pagamentos**. Copie a **assinatura secreta** para `MP_WEBHOOK_SECRET`.
4. Copie o **Client ID** e o **Client Secret** para os segredos acima.

O retorno (`callback`) não grava nada: devolve o código ao app, que conclui em `POST /v1/connections/mercadopago/finish` com o login de quem começou.

Ao concluir, o app mostra qual conta foi ligada (nome e e-mail mascarado, de `/users/me`, sem guardar) e oferece **Usar outra conta**: o Mercado Pago não pergunta, usa a que está aberta no navegador. Se a consulta falhar, aparece só o número da conta.

### 4.3 App

Preencha `payments-config.js`:

```js
window.QRPIX_PAYMENTS_API = 'https://pagamentos.qrpix.site';
```

e publique o site. Cada vendedor conecta a conta em **Loja → Pagamentos online** e liga "Aceitar pagamento online na loja".

**Modo de teste:** com o endereço vazio, abra `https://qrpix.site/profile.html?pagamentos=teste` para ligar os pagamentos só naquele aparelho (`?pagamentos=off` desliga). As outras pessoas não veem nada.

### 4.4 Teste no sandbox (obrigatório antes de usar de verdade)

Use credenciais e **usuários de teste** do Mercado Pago (um vendedor e um comprador). Percorra: conectar → ligar na loja → pagar um produto → ver o pedido virar **Pago** → reembolsar no painel e ver **Reembolsado** → desconectar. Veja nos logs do Worker (`npx wrangler tail`) qualquer `401 invalid_signature`: ele indica que o formato da assinatura (item 5.4) difere do que o código assume.

## 5. Checklist de verificação contra a documentação e o sandbox

O código foi escrito **sem acesso à documentação oficial**. Cada item abaixo é uma suposição a conferir. Se algo divergir, ajuste só `payments/src/mercadopago.js` (e `firebase-auth.js` no item 7) e os testes correspondentes.

1. **OAuth:** `POST https://api.mercadopago.com/oauth/token`, corpo em formulário (`application/x-www-form-urlencoded`; a API também aceita JSON, conferido), com `client_id`, `client_secret`, `grant_type` (`authorization_code` ou `refresh_token`), `code`, `redirect_uri`; resposta com `access_token`, `refresh_token`, `user_id`, `expires_in`. URL de autorização `https://auth.mercadopago.com.br/authorization` com `client_id`, `response_type=code`, `platform_id=mp`, `state`, `redirect_uri`.
2. **Validade do token** (assumida em torno de 180 dias) e se o `refresh_token` troca a cada uso.
3. **Criar PIX:** `POST /v1/payments` com `transaction_amount`, `description`, `payment_method_id: "pix"`, `payer.email`, `external_reference`, `notification_url`, `date_of_expiration` (formato ISO com `-03:00`; a documentação exige de 30 minutos a 30 dias, por isso vai com 2 minutos de folga sobre o prazo do pedido) e cabeçalho `X-Idempotency-Key`. Resposta com `id` e `point_of_interaction.transaction_data.qr_code`. **Confirmar se `payer.email` basta** (ou se pedem nome e documento) e o **valor mínimo** do PIX.
4. **Webhook:** cabeçalho `x-signature` no formato `ts=…,v1=…`; manifesto `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` (partes ausentes omitidas, `data.id` em minúsculas se alfanumérico); HMAC-SHA256 com a assinatura secreta; unidade do `ts` (o código aceita segundos e milissegundos). **Se estiver errado, o webhook é recusado (falha segura) e nenhum pedido vira pago.**
5. **Consulta:** `GET /v1/payments/{id}` com `status`, `external_reference`, `transaction_amount`, `currency_id`; e os significados de `approved`, `pending`, `in_process`, `cancelled`, `rejected`, `refunded`, `charged_back`.
6. **`notification_url` por pagamento** é respeitada (em vez de só a configurada no painel).
7. **Chaves do Firebase:** URL `https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com` (formato JWK) para validar o ID token.
8. A conta do vendedor **precisa ter chave PIX cadastrada** no Mercado Pago para receber por PIX, e a tarifa cobrada.

## 6. Dados pessoais

| Dado | Onde | Retenção |
|---|---|---|
| Tokens do Mercado Pago do vendedor | D1, criptografados | Até desconectar ou excluir a conta |
| E-mail do cliente e código PIX | D1 (`orders`) | Apagados após 180 dias (rotina diária) |
| Produto, valor e situação do pedido | D1 (`orders`) | Enquanto a conta do vendedor existir |
| IP | Só como HMAC, no limitador | Apagado em até 1 dia |

**Excluir minha conta** (Conta) chama `DELETE /v1/account` no servidor de pagamentos antes de apagar o login, removendo conexão, pedidos e estados. Pedido de cliente para apagar o e-mail: veja `docs/LGPD-OPERACAO.md`.

## 7. Operação

- **Logs:** `npx wrangler tail`. Tokens são mascarados; procure `[security]` (pagamento que não confere com o pedido) e `[oauth]`.
- **Rotação da chave de criptografia:** os tokens começam com `v1.`, o que permite introduzir `v2` sem quebrar os antigos. Ao trocar `ENCRYPTION_KEY` sem migrar, os vendedores precisam reconectar.
- **Revogar:** o vendedor pode revogar a autorização também no painel do Mercado Pago; o próximo pagamento falha com `seller_reconnect_required`.
- **Banco:** `npx wrangler d1 execute qrpix-payments --remote --command "SELECT status, COUNT(*) FROM orders GROUP BY status"`.

## 8. Bitcoin (Blink): ainda não implementado

Não li a documentação da Blink (bloqueada no ambiente), então **nada foi escrito**. O desenho previsto, a confirmar contra a documentação:

- Mesma arquitetura: o vendedor conecta a **própria** conta Blink (chave de API **somente de recebimento**, nunca com permissão de envio, guardada criptografada) e o dinheiro cai direto com ele.
- Fatura **Lightning** com valor convertido de reais para satoshis **no momento do checkout**, cotação travada e validade curta (por exemplo 10 minutos), para o vendedor não assumir volatilidade além da janela.
- Confirmação por webhook/consulta à API, com as mesmas regras: reconsultar antes de marcar como pago, atomicidade e idempotência.
- **Sem estorno** em Bitcoin: deixar isso claro ao cliente e nos Termos. Pode haver obrigações fiscais para o vendedor (consulte um contador).
- A camada `payments/src` foi escrita com o Mercado Pago isolado em `mercadopago.js`; a Blink entra como um segundo módulo de provedor, reaproveitando pedidos, limitador, criptografia e login.
