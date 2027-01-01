# Segurança do QR PIX

Revisão feita com base na lista de 14 verificações de um vídeo sobre segurança de apps criados com IA. Cada item foi **conferido no código**, e os que podiam ser explorados foram testados.

Legenda: ✅ protegido · 🔧 corrigido nesta revisão · ➖ ainda não existe no app (com a regra a seguir quando existir) · ⏳ depende de configuração no console

| # | Verificação | Situação | Como está |
|---|---|---|---|
| 1 | Digitar `/admin` na URL | ➖ | Não há painel nem rota de admin: o site é estático. **Quando existir:** a permissão de admin deve ser checada no servidor (claim ou política do banco), nunca só escondendo a página |
| 2 | Trocar o ID na URL | ✅ | `store.html?u=` é público por desenho e só aceita um @ válido (`[a-z0-9_.]{3,20}`). `product-edit.html?id=` só lê o IndexedDB do próprio aparelho. No servidor, só o dono altera ou apaga a loja (regras testadas) |
| 3 | Achar a chave de API no navegador | ✅ ⏳ | A `apiKey` do Firebase é pública por desenho: identifica o projeto e não dá acesso. O que protege é o conjunto regras + restrição da chave + App Check. As regras estão testadas; restrição e App Check dependem do console (`docs/FIREBASE.md`) |
| 4 | Mudar o preço no carrinho | ✅ | No pagamento online o preço vem **sempre do servidor** (lido do Firestore); o cliente só informa o produto e o e-mail (teste `preço do SERVIDOR`). No QR simples, o valor da URL é limitado a 0–R$ 99.999.999,99 e só muda quanto o cliente paga **ao próprio vendedor** |
| 5 | Comprar −1 item | ➖ ✅ | Não há quantidade. Preço negativo é recusado na tela (máscara só de dígitos), no valor da URL (vira 0) e nas regras do Firestore (`priceCents` inteiro ≥ 0) |
| 6 | Fingir que o Pix foi pago | ✅ | O QR simples **nunca marca nada como pago** (a tela avisa para conferir no banco). No pagamento online, um pedido só vira pago com webhook **assinado** + **reconsulta** do pagamento à API + conferência de referência e valor, e a transição é atômica e idempotente (`docs/PAGAMENTOS.md`, validar no sandbox) |
| 7 | Usar o mesmo cupom 100 vezes | ➖ | Não há cupons. **Quando existir:** contador e limite no servidor, em transação atômica |
| 8 | Liberar o premium sem pagar | ➖ | Não há plano premium. **Quando existir:** o direito vive no servidor e só o webhook de pagamento o grava. Nunca em `localStorage`, que o usuário edita |
| 9 | Virar admin no cadastro | ✅ | Não há papéis. As regras recusam qualquer campo fora da lista (`hasOnly`) e não deixam trocar o `ownerUid` (teste automatizado) |
| 10 | Adivinhar o código de login | ➖ | Não há códigos próprios: o login é do Google/Firebase Auth. **Se entrar SMS:** manter limite de tentativas e ligar o App Check |
| 11 | Mandar a IA ignorar instruções | ➖ | Não há IA no app. **Quando houver:** texto de loja ou cliente é dado, nunca instrução; a IA com o menor poder possível |
| 12 | Script no nome de usuário (XSS) | 🔧 | Veja abaixo |
| 13 | Senhas no GitHub | ✅ ⏳ | Varredura do código e de todo o histórico: **nenhum segredo**, só a `apiKey` pública. `.gitignore` criado. Chaves privadas (segredo do reCAPTCHA, tokens de pagamento) ficam só no console ou em segredos de servidor. Recomendado: ativar *Secret scanning* e *Push protection* no GitHub (Settings → Code security) |
| 14 | Banco aberto por falta de RLS | ✅ ➖ | No Firestore, as regras estão publicadas **no repositório** e cobertas por 19 testes no emulador. Ainda não há Supabase; **ao migrar**, todo `create table` deve vir com `enable row level security` e políticas (modelo em `docs/ARQUITETURA-DADOS.md`), testadas com a chave pública |

## Item 12 em detalhe: o que foi encontrado

Nomes, descrições e textos já eram escapados corretamente na tela. O problema real estava nas **imagens**: quatro lugares montavam `<img src="${...}">` sem escapar, com dados que podem vir de um **arquivo de backup** ou da nuvem. Foi possível provar, com um backup malicioso, que o código do atacante rodava dentro do app:

- ao abrir **Editar perfil** (foto do perfil);
- ao abrir **Editar produto** (foto do produto);
- ao abrir **Estilo do QR Code** (logo).

Quem recebesse um "backup.json" de outra pessoa e o importasse poderia ter a conta controlada: um script dentro do app lê os dados locais e fala com o Firebase como o vendedor.

**O que foi feito**

- `QrUI.safeImageUrl` / `QrUI.imgTag`: imagem só como data URL de `png/jpeg/webp/gif/svg`, em base64. Todos os pontos de tela passaram a usar isso.
- **Importação de backup e restauração da nuvem** passam por higienização (tipo, tamanho, formato de chave PIX, cores `#rrggbb`, estilos de lista fechada). Um backup importado **nunca publica a loja sozinho**: volta como "não publicada".
- **Regras do Firestore:** imagem só como data URL (nada de URL externa, que permitiria rastrear quem abre a loja).
- O `rel="noopener"` nos links externos e uma política de segurança básica (`object-src 'none'`, `base-uri`, `form-action`) em todas as páginas.
- O diálogo de importação agora avisa para restaurar apenas arquivos que o próprio usuário exportou.

**O que continua aberto:** uma política de segurança de conteúdo completa (restringir de onde carregam os scripts) não foi aplicada. O app usa scripts inline e carrega o Material Web de uma CDN, e uma regra errada quebraria o login do Google sem que eu pudesse testar com o Firebase real. O caminho seguro é empacotar o Material Web no repositório e depois adotar essa política.

## Outros achados desta revisão

- 🔧 **`server.js`** (servidor local de desenvolvimento) deixava ler arquivos fora do projeto e a pasta `.git`. Agora valida o caminho e bloqueia pastas ocultas. Não afetava o site publicado.
- ⚠️ **Dependência de CDN:** o Material Web é carregado de `esm.run`, e esse script roda com todo o poder do app. Empacotá-lo no repositório elimina esse risco e ainda ajuda o modo offline.

## Revisão das regras e dos pagamentos (v2.2.2)

Cada falha foi provada com um teste de ataque antes da correção; os testes ficaram no repositório.

| Falha | O que permitia | Correção |
|---|---|---|
| Produtos órfãos | Liberar um @ deixando produtos: quem o assumisse ficava com itens de outro na vitrine, sem poder apagar | O dono atual apaga; app e servidor ignoram produto de outro dono |
| Conexão do Mercado Pago sem conferir a conta | Link de autorização enviado a outra pessoa ligaria a conta dela à loja do atacante | A conexão só conclui com o login de quem começou (`/finish`) |
| Imagem com conteúdo livre | Guardar aspas e HTML no campo de imagem (o app já filtrava na tela) | As regras exigem base64 puro |
| Id do webhook lido do corpo | O corpo não é assinado (a reconsulta já impedia fraude) | Vale só o id assinado |
| Início de conexão sem limite | Encher o banco com contas anônimas | Limite por IP, contando o bloco IPv6 |
| Id de produto livre | Ids enormes ou com símbolos | Só letras e números, até 40 |

**Limites conhecidos:** não há teto de produtos por loja nas regras; o limite de pedidos por loja (60/h) pode ser gasto por quem usar vários IPs; o App Check, se ligado no Firestore, exige trocar a leitura do catálogo no servidor.

## O que só você pode fazer (conta e console)

1. Publicar as regras (`firestore.rules`) e ativar os logins. Veja `docs/FIREBASE.md`.
2. Restringir a chave de API ao domínio e ligar o App Check.
3. Ativar *Secret scanning* e *Push protection* no GitHub, e verificação em duas etapas nas contas do Google, do GitHub e do Firebase.
4. Ativar o Dependabot no GitHub (alertas de dependências).

## Como reproduzir os testes

- Regras do Firestore: `cd tests/rules && npm install && npm test`.
- Ao adicionar uma funcionalidade nova, repita a lista acima, em especial: *o que um usuário mal-intencionado consegue mudar sozinho?* E sempre decida isso no servidor, nunca só no app.
