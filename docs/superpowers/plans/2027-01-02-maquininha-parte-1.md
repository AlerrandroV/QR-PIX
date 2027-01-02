# Maquininha, parte 1: sai a loja, entra a cópia privada — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** tirar do app e da nuvem tudo que é público e guardar o catálogo do vendedor numa cópia privada, sem perder produtos.

**Architecture:** o aparelho (IndexedDB) continua sendo a fonte da verdade. `vault.js` decide o que enviar ou recuperar e não conhece o Firebase; `firebase.js` só lê e grava. As regras validam um envelope (`id`, `updatedAt`, `data`, `image`), e o app higieniza o conteúdo ao recuperar. Assim as partes 2 e 3 não exigem colar regras de novo.

**Tech Stack:** HTML/CSS/JS sem build, Material Web, Firebase 10.12.2 (Auth + Firestore), `node --test`, emulador do Firestore, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-02-maquininha-design.md`

## Global Constraints
- Nenhum produto do aparelho pode ser perdido ou alterado na migração, além de ganhar `category: 'outros'`.
- Só o dono lê e grava sua cópia, e só com conta Google vinculada.
- Conflito entre aparelhos: o app **pergunta**; nunca mistura nem sobrescreve calado.
- Chaves PIX **não** vão para a nuvem. Continuam no aparelho e no backup.
- O app funciona sem internet e sem login. Sem login, nada é enviado.
- O servidor de pagamentos (`payments/`) não muda nesta parte.
- Textos em português simples; tema claro e escuro; sem rolagem lateral em 320 px.
- Versão `3.0.0` em `app-version.js` e `manifest.json`. CPF do responsável nunca é publicado.
- Sem PR nem merge sem pedido do usuário.

## Diferenças em relação ao projeto
- Três abas agora (**Cobrar, Produtos, Conta**). **Vendas** entra na parte 3, quando tiver conteúdo; até lá, os pedidos antigos abrem por Conta → Mercado Pago.
- Entre a parte 1 e a 3, o pagamento com confirmação automática fica indisponível. Só o aparelho de teste o usava. O QR PIX comum não muda.

## Review Focus
1. **Limpou o navegador e entrou de novo:** catálogo vazio não pode apagar a cópia; o app oferece recuperar. (Tarefa 2)
2. **Apagou o último produto de propósito:** a cópia também fica vazia e ele não volta. (Tarefa 2)
3. **Entrou com outra conta Google no mesmo aparelho:** os produtos da primeira pessoa não sobem para a segunda sem pergunta. (Tarefa 2)
4. **Internet caiu no meio do envio:** nada some da cópia e o próximo envio termina o trabalho. (Tarefa 2)
5. **Estava sem internet ao atualizar o app:** a loja pública é retirada quando a conexão voltar. (Tarefa 4)

## Arquivos
| Ação | Arquivos |
|---|---|
| Criar | `vault.js`, `payments-account.js`, `closed.js`, `tests/vault/vault.test.js`, `tests/data/data.test.js` |
| Alterar | `firestore.rules`, `tests/rules/rules.test.js`, `firebase.js`, `data.js`, `account.js`, `settings.html`, `settings.js`, `catalog.html`, `product-edit.js`, `ui.js`, `orders.html`, `generate-qr-pix.js`, `sw.js`, `manifest.json`, `app-version.js`, `payments-config.js`, textos legais, `docs/` |
| Virar aviso de encerramento | `store.html`, `checkout.html` |
| Virar redirecionamento | `profile.html` → `settings.html` (mantém `?…` e `#…`); `create-profile.html`, `profile-edit.html`, `store-theme.html` → `catalog.html` |
| Apagar | `store.js`, `checkout.js`, `profile.js`, `create-profile.js`, `profile-edit.js`, `profile-form.js`, `store-theme.js`, `store-theme-editor.js`, `tests/theme/` |

---

### Task 1: Regras do Firestore

**Files:** Modify `firestore.rules`, `tests/rules/rules.test.js`

**Interfaces — Produces:**
- `vaults/{uid}`: `{ revision: int, deviceId: string≤40, pending: bool, productCount: int 0..1000, updatedAt: request.time }`
- `vaults/{uid}/products/{id}` e `vaults/{uid}/sales/{id}`: `{ id, updatedAt: number, data: string 2..60000, image: null|data URL ≤250000 }`; `id` em `^[A-Za-z0-9]{1,40}$`; em `sales`, `image` é sempre `null`.

- [ ] **Step 1: testes que devem falhar.** Contexto Google: `env.authenticatedContext(uid, { firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['1'] } } })`. Lojas antigas são semeadas com `env.withSecurityRulesDisabled`.
  - `cópia: dono com Google cria, lê, lista e apaga` → sucesso em `products` e `sales`
  - `cópia: outro usuário, anônimo e sem login não leem, listam nem gravam` → falha
  - `cópia: revision só avança de 1 em 1` → criar com 1 ok, com 5 falha; 1→2 ok; 2→2 e 2→4 falham
  - `cópia: envelope` → falha com campo extra, `data` de 60001, `id` diferente do caminho, `id` com 41 letras, imagem externa, imagem em `sales`
  - `cópia: coleção diferente de products e sales é recusada`
  - `loja: ninguém além do dono lê, nem por @` → sem login e outro usuário falham em `get`, `list` e produtos
  - `loja: não dá mais para criar nem atualizar`
  - `loja: o dono ainda lê a sua, lista os produtos e apaga tudo num lote`
- [ ] **Step 2:** `cd tests/rules && npm test` → os novos falham.
- [ ] **Step 3: implementar.** `hasGoogle()`: `signedIn() && 'google.com' in request.auth.token.firebase.identities` (usar `identities`, pois `sign_in_provider` pode continuar `anonymous` logo após vincular). Em `stores`: `create, update: if false`; `get, list, delete` só do dono; produtos lidos só se `get(loja).data.ownerUid == me()`. `owners`: só leitura e exclusão. Remover `validStore`, `validTheme`, `validUsername`, `reserved` e os testes deles.
- [ ] **Step 4:** `npm test` → todos passam.
- [ ] **Step 5:** commit `Regras: loja fechada e cópia privada`.

### Task 2: Lógica da cópia (`vault.js`)

**Files:** Create `vault.js`, `tests/vault/vault.test.js`

**Interfaces**
- Consumes (injetados):
  - `local`: `products(): Promise<Product[]>`, `replaceProducts(list)`, `getState()`, `setState(s)`
  - `remote`: `account(): {kind, uid}`, `readVault(): Meta|null`, `writeVaultMeta(meta)`, `listVault(kind): Envelope[]`, `writeVaultItems(kind, sets, deletes)`, `deleteVault()`
- Produces: `window.QrVault.create({ local, remote, newId, now }) → { sync(), choose('local'|'cloud'), status() }`
  - `sync()` → `{ state: 'off'|'synced'|'restorable'|'conflict'|'error', cloudCount?, error? }`
  - estado salvo: `{ deviceId, uid, revision, sent: { [productId]: updatedAt } }`
- `toEnvelope(product)` → `{ id, updatedAt, data: JSON sem imageDataUrl, image }`; `fromEnvelope(e)` → produto ou `null` se o JSON for inválido.

**Regras de decisão**, nesta ordem:
1. Conta que não é Google → `off`, sem nenhuma chamada de escrita.
2. Sem estado para este `uid` (aparelho novo, limpo ou outra conta): cópia com produtos e aparelho vazio → `restorable`; os dois com produtos → `conflict`; aparelho com produtos que já foram de **outro** `uid` → `conflict`, mesmo com a nuvem vazia; só o aparelho tem produtos e nunca houve outro `uid` → envia.
3. `meta.revision !== state.revision` e `meta.deviceId !== state.deviceId` → `conflict`.
4. Senão, envia só o que mudou (`updatedAt` diferente de `sent[id]`) e apaga o que sumiu do aparelho.

**Ordem do envio:** meta `{revision+1, pending:true}` → salvar estado → gravações → exclusões → meta `{revision+1, pending:false}` → salvar estado. Exclusões por último: uma queda nunca deixa a cópia com menos do que deveria.

- [ ] **Step 1: testes que devem falhar**, com `remote` e `local` falsos em memória:
  - `sem Google: off e zero escritas`
  - `primeiro envio: manda tudo, termina com pending false e revision 2`
  - `segundo envio sem mudanças: nenhuma escrita`
  - `editar um de três: um único item enviado`
  - `aparelho limpo + cópia com 3: restorable, e a cópia continua com 3`
  - `apagar o último produto depois de sincronizar: a cópia fica com 0`
  - `outra conta no mesmo aparelho: conflict, e nada é enviado antes de choose`
  - `outro aparelho gravou: conflict; choose('cloud') substitui o aparelho; choose('local') substitui a cópia`
  - `falha no meio das gravações: error, nada apagado; o próximo sync completa`
  - `JSON corrompido na cópia: o item é ignorado e os outros voltam`
  - `duas chamadas juntas a sync(): um único envio`
- [ ] **Step 2:** `node --test tests/vault/` → falham.
- [ ] **Step 3:** implementar. O arquivo funciona no navegador (`window`) e no Node (`globalThis.window = {}` no teste, como em `tests/qr-styles`).
- [ ] **Step 4:** rodar de novo → passam.
- [ ] **Step 5:** commit `Cópia privada: lógica de envio e recuperação`.

### Task 3: Adaptador do Firebase

**Files:** Modify `firebase.js`

**Interfaces — Produces:** as seis funções de `remote` da Task 2 e, da loja antiga, `fetchMyStore()` e `unpublishStore(username)`. Mantém `getAccount` (agora com `uid`), `signInWithGoogle`, `signOutAccount`, `getIdToken`, `deleteAccount`.

- [ ] **Step 1:** remover `isUsernameAvailable`, `publishStore`, `RESERVED`.
- [ ] **Step 2:** implementar as funções; `updatedAt` da meta com `serverTimestamp()`; lotes de 20 itens (limite de 10 MB por lote). `getAccount` **não** cria conta anônima.
- [ ] **Step 3:** `signInWithGoogle` chama `getIdToken(true)` ao vincular, para o token já trazer o Google.
- [ ] **Step 4:** `deleteAccount` apaga a cópia, depois a loja antiga, depois o login.
- [ ] **Step 5: teste no emulador**, em `tests/rules/rules.test.js`: `mesma sequência do app: meta, 45 itens em lotes de 20, exclusões, meta final` e `excluir a conta apaga cópia e loja antiga` → sucesso.
- [ ] **Step 6:** commit `Firebase: cópia privada no lugar da publicação`.

### Task 4: Dados locais e migração

**Files:** Modify `data.js`; Create `tests/data/data.test.js`

**Interfaces — Produces (`window.QrData`):**
- `products`: `all, get, save, remove, restore` (iguais); produto ganha `category`, padrão `'outros'`
- `account`: `available, get, signInWithGoogle, signOut, idToken, deleteAccount`
- `cloud`: `sync(), choose(which), status()`; evento `qrdata:sync`
- `legacy.cleanup(): Promise<'none'|'done'|'pending'>`; `importAll({ products })`; `wipeLocal()`
- Saem: `profile`, `fetchPublicStore`, `isUsernameAvailable`, `storeUrl` e os ajudantes de WhatsApp e Instagram.

**Migração:** ao abrir qualquer tela, se houver `profile` salvo: (a) grava `category: 'outros'` nos produtos sem categoria; (b) se havia loja publicada, chama `unpublishStore`; (c) só após o sucesso, apaga o `profile`. Falhou → mantém e tenta de novo ao voltar a conexão. Conta Google sem cópia, mas com loja antiga: importa os produtos da loja **antes** de tirá-la do ar.

- [ ] **Step 1: testes que devem falhar.** `indexedDB` falso em memória, só com o que `data.js` usa; adaptador falso por `window.QRPIX_TEST_ADAPTER`, aceito apenas fora do navegador.
  - `migração: 3 produtos continuam com nome, preço e foto, na categoria outros`
  - `migração sem internet: profile permanece, e a loja sai na tentativa seguinte`
  - `sem profile e sem login: o Firebase nem é carregado`
  - `aparelho novo + loja antiga: produtos importados antes de unpublishStore` (confere a ordem das chamadas)
  - `backup da versão 2 com perfil: importa os produtos e ignora o perfil`
- [ ] **Step 2:** `node --test tests/data/` → falham.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar de novo → passam.
- [ ] **Step 5:** commit `Dados: migração da loja para o catálogo privado`.

### Task 5: Telas

**Files:** os de tela listados em **Arquivos**.

**Interfaces — Consumes:** `QrData.cloud`, `QrData.account`, `Payments` (sem mudança).

- [ ] **Step 1: abas** em `ui.js`: `charge`, `products` (`catalog.html`, ícone `inventory_2`, "Produtos"), `account`. `catalog.html` vira aba: sem voltar, com a barra de baixo.
- [ ] **Step 2: Conta.** Linha **Cópia na nuvem** com os textos:
  - `off`: "Entre com o Google para recuperar seus produtos se trocar de celular."
  - `synced`: "Produtos guardados · há X"
  - `restorable`: "Recuperar N produtos" (botão)
  - `conflict`: diálogo "Qual versão manter?" com "A deste aparelho" e "A da nuvem", dizendo quantos produtos há em cada uma
  - `error`: "Não foi possível guardar agora. Toque para tentar de novo."

  Abaixo do login: "Ao entrar, você aceita os Termos de Uso. Outros usuários não veem seus produtos."
- [ ] **Step 3: `payments-account.js`.** Mover de `profile.js` a seção do Mercado Pago: conectar, "É esta a conta certa?", desconectar e retorno (`confirm` e `error`). Sai o interruptor "Aceitar pagamento online na loja".
- [ ] **Step 4:** redirecionamentos e aviso de encerramento: "As lojas do QR PIX foram encerradas. Fale direto com o vendedor." Sem consulta à rede.
- [ ] **Step 5:** `generate-qr-pix.js` sem o parâmetro `store`; `product-edit.js` sem textos sobre publicar; apagar os arquivos da lista; `sw.js` e `manifest.json` sem eles; link "Desligar" do modo de teste aponta para `settings.html?pagamentos=off`.
- [ ] **Step 6: conferir sobras.** `grep -rnE "store\.html|create-profile|profile-edit|store-theme|QrData\.profile|showPix|acceptsOnline" --include=*.js --include=*.html . --exclude-dir=node_modules --exclude-dir=payments` → só os redirecionamentos e a migração em `data.js`.
- [ ] **Step 7: roteiro no Playwright** (360 px claro e escuro, 320 px claro), sem erro de página: criar produto; recarregar; migrar um perfil antigo; `restorable`; `conflict` com as duas escolhas; `profile.html?payments=confirm#code=a&state=b` chega à Conta e conclui; links antigos mostram o aviso; gerar QR de R$ 10,00 como antes.
- [ ] **Step 8:** commit `Telas: Produtos e Conta no lugar da Loja`.

### Task 6: Textos, documentação e revisão final

**Files:** `privacidade.html`, `termos.html`, `sobre.html`, `docs/*.md`, `manifest.json`, `app-version.js`

- [ ] **Step 1: privacidade.** Sai a loja pública e os dados de clientes; entra a cópia privada: o que guarda, para quê, por quanto tempo (até o vendedor apagar), quem acessa ("outros usuários não; quem administra o serviço tecnicamente consegue") e como excluir. Os pedidos antigos seguem com a regra de 180 dias.
- [ ] **Step 2: termos.** O QR PIX é ferramenta de cobrança do vendedor; saem as seções de loja e denúncia de loja; nova data.
- [ ] **Step 3:** `FIREBASE.md` (colar as regras), `ARQUITETURA-DADOS.md`, `SEGURANCA.md`, `LGPD-OPERACAO.md`, `PAGAMENTOS.md` (confirmação automática volta na parte 3). Versão `3.0.0`.
- [ ] **Step 4: tudo de novo, em paralelo:** regras, `payments` (43), `tests/{vault,data,brands,qr-styles,payments}` e o roteiro do Playwright → zero falhas.
- [ ] **Step 5:** revisão da branch inteira com um revisor novo; corrigir o que for real.
- [ ] **Step 6:** commit `v3.0.0: QR PIX para vendedores` e push. Parar e pedir o ok para o PR.

## Publicação (com o ok do usuário)
1. Exportar um backup no aparelho do usuário (Conta → Backup).
2. Merge; esperar o site chegar à 3.0.0.
3. O usuário abre o app: produtos em "Outros" e loja fora do ar.
4. O usuário cola as regras novas no Firebase. Isso fecha **todas** as lojas. Até esse passo, a cópia na nuvem mostra o aviso de erro, e os produtos seguem no aparelho.
5. Conferir daqui, sem login: ler uma loja → 403; ler uma cópia → 403.
6. O usuário entra com o Google e vê "Produtos guardados".

**Voltar atrás:** reverter o merge traz as telas de volta, mas a loja retirada precisaria ser publicada de novo. Os produtos ficam no aparelho nos dois casos.
