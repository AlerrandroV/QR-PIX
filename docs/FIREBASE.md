# Firebase: configuração e segurança

O QR PIX é código aberto, **inclusive a `apiKey` e as regras do banco**. Isso é seguro: a `apiKey` do Firebase só identifica o projeto; quem protege os dados são as **regras de segurança** (`firestore.rules`) e o login. Qualquer pessoa pode ler as regras e conferir o que é permitido.

## O que o Firebase faz hoje

| Parte | Serviço | Arquivo |
|---|---|---|
| Identidade do vendedor | Authentication (anônimo + Google) | `firebase.js` |
| Vitrine pública (loja e produtos) | Firestore | `firebase.js`, `firestore.rules` |

Tudo passa por `firebase.js`, o único arquivo que conhece o Firebase (ver `docs/ARQUITETURA-DADOS.md`).

## Configuração (uma vez só)

No [console do Firebase](https://console.firebase.google.com) do projeto:

1. **Authentication → Sign-in method → Anônimo → Ativar.** Cada aparelho recebe uma conta própria, sem pedir nada ao vendedor.
2. **Authentication → Sign-in method → Google → Ativar**, escolhendo um e-mail de suporte do projeto. É por aqui que o vendedor protege a loja e a recupera em outro aparelho.
3. **Authentication → Settings → Authorized domains:** adicionar `qrpix.site` (e `www.qrpix.site`, se usar). O `localhost` já vem autorizado.
4. **Firestore → Regras:** colar o conteúdo de `firestore.rules` e publicar. Ou, pela linha de comando:
   ```
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules
   ```
   O projeto padrão está em `.firebaserc`.
5. **Restringir a chave de API ao seu domínio** (seção abaixo).
6. **Orçamento com alerta** (seção abaixo).
7. **App Check** (seção abaixo).

> Sem o passo 4, as regras do projeto continuam sendo as antigas. Se estiverem no "modo de teste" do Firebase, qualquer pessoa poderá apagar ou sobrescrever dados. Publique as regras **antes** de divulgar o link das lojas.

## Medidas de precaução (recomendadas)

Dependem da sua conta do Google Cloud; o app não consegue fazê-las sozinho. Faça nesta ordem e teste o login e a publicação depois de cada uma.

### A. Restringir a chave de API ao seu domínio
Impede que outros sites usem a chave do projeto e gastem a sua cota.

Pelo console: [Google Cloud](https://console.cloud.google.com) → **APIs e serviços → Credenciais** → a chave "Browser key" criada pelo Firebase → **Restrições de aplicativos → Referenciadores HTTP** e adicione:
```
https://qrpix.site/*
https://www.qrpix.site/*
https://alerrandrov-qr-pix.firebaseapp.com/*
http://localhost:*/*
```
O `firebaseapp.com` precisa estar na lista: é dele que vem a janela de login do Google. Sem ele, o login quebra. Não mexa na lista de APIs permitidas da chave.

Pela linha de comando (depois de `gcloud auth login`):
```
gcloud services api-keys list --project=alerrandrov-qr-pix
gcloud services api-keys update ID_DA_CHAVE --project=alerrandrov-qr-pix \
  --allowed-referrers="https://qrpix.site/*,https://www.qrpix.site/*,https://alerrandrov-qr-pix.firebaseapp.com/*,http://localhost:*/*"
```
Confira as flags com `gcloud services api-keys update --help`, porque podem mudar.

### B. Orçamento com alerta
- **Plano Spark (gratuito):** não existe cobrança. Quando a cota acaba, o serviço para até o dia seguinte. Aqui o risco é a loja sair do ar, não ter prejuízo.
- **Plano Blaze (pago):** crie um orçamento, por exemplo de R$ 50 por mês, com alertas em 50%, 90% e 100%. Console: Google Cloud → **Faturamento → Orçamentos e alertas → Criar orçamento**. O orçamento **só alerta, não bloqueia** os gastos.

### C. App Check (reCAPTCHA v3)
Faz o Firebase recusar chamadas que não vêm do site oficial.

1. Em [google.com/recaptcha/admin](https://www.google.com/recaptcha/admin), crie uma chave **reCAPTCHA v3** com os domínios `qrpix.site` e `www.qrpix.site`. Copie a **chave do site** (a pública).
2. Firebase console → **App Check → Apps** → seu app web → **reCAPTCHA** → cole a **chave secreta** (a privada) e salve. A chave secreta fica só no console, nunca no código.
3. Em `firebase.js`, preencha `APP_CHECK_SITE_KEY` com a chave do site e publique o app.
4. **Em localhost:** abra o app com o console do navegador aberto, copie o "debug token" que aparece e cadastre-o em App Check → Apps → Gerenciar tokens de depuração.
5. Espere alguns dias e veja em App Check → **Solicitações** se quase todas aparecem como "verificadas".
6. Só então clique em **Aplicar** (enforce) para **Firestore** e **Authentication**. Se aplicar antes, quem ainda estiver com uma versão antiga do app em cache fica sem conseguir publicar.

Enquanto a chave estiver vazia, o App Check fica desligado e o app funciona como hoje.

## Modelo de dados

```
stores/{username}                  vitrine pública (leitura livre)
stores/{username}/products/{id}    produtos
owners/{uid}                       qual @ pertence a cada conta (privado)
profiles/{id}                      legado da v1.0 (FECHADO; apagar: docs/LGPD-OPERACAO.md)
```

## O que as regras garantem

- Só o dono (`ownerUid`) altera ou apaga a própria loja e os produtos dela.
- **Uma loja por conta.** O registro `owners/{uid}` guarda o @ da conta, e trocar de @ exige apagar a loja antiga no mesmo lote. Isso impede reservar @ em massa com uma conta só.
- Campos validados em tipo e tamanho (nome até 60 caracteres, foto do perfil até 120 KB, foto de produto até 250 KB, preço inteiro e não negativo…). Campos desconhecidos são recusados.
- Nomes reservados (`admin`, `qrpix`, `suporte`…) não podem ser usados.
- Ninguém lê `owners/{uid}` de outra conta.
- **Não é possível listar lojas de terceiros**: só buscar uma loja pelo @. Isso impede varrer o banco para coletar WhatsApp e chaves PIX. O dono lista apenas as próprias.
- A coleção antiga `profiles` (v1.0) está fechada: ninguém lê nem escreve. **Apague-a** (veja `docs/LGPD-OPERACAO.md`).

## O que as regras **não** garantem

- **Várias contas anônimas.** Um atacante pode criar muitas contas anônimas, e cada uma pode reservar um @. O App Check (seção C) encarece esse ataque. Um limite por IP exigiria algo fora do Firestore.
- **Volume de leitura.** As lojas são públicas; alguém pode lê-las em massa. Mitigação: orçamento com alerta e restrição da chave.
- **Conteúdo ilegal ou ofensivo.** Precisa de denúncia e moderação (a fazer).
- **Quantidade de produtos por loja.** As regras não conseguem contar documentos.

## Login com Google

- O botão está em **Perfil → Conta**.
- Quem já publicou como anônimo e entra com o Google mantém a loja: o Firebase **vincula** o Google à conta anônima, e o `uid` não muda.
- Se esse Google já estava ligado a outra conta (por exemplo, usado em outro aparelho), o app passa a usar essa conta e oferece **recuperar a loja** dela (ou manter os dados deste aparelho).
- **Sair da conta** não apaga a loja do servidor, mas o aparelho vira uma conta anônima nova: a loja só pode ser editada entrando de novo com o mesmo Google.
- O e-mail e o nome da conta Google ficam apenas no Firebase Authentication. Eles não são gravados na loja pública.

## Testar as regras

Os testes rodam no emulador do Firestore (precisa de Java 11+):

```
cd tests/rules
npm install
npm test
```

Eles cobrem a publicação (inclusive um catálogo de 20 produtos), a troca de @, o ato de tirar do ar e as tentativas de ataque: editar ou apagar loja alheia, tomar @ de outro, gravar produto em loja alheia, acumular lojas, campos inválidos e acesso sem login.
