# LGPD: operação do dia a dia

Guia prático para quem opera o QR PIX. Complementa a Política de privacidade (`privacidade.html`). Não é aconselhamento jurídico: revise com um advogado de proteção de dados.

**Controlador:** Victor Alerrandrov Tavares Tavares, pessoa natural. **Canal do titular:** v.alerrandro.t@gmail.com.
O CPF do controlador **não** é publicado no site nem no repositório; fica com o controlador e é informado a quem tiver direito de pedir (ANPD, advogado, juiz).

## 1. Inventário dos dados (registro simplificado das operações)

| Dado | Onde fica | Base legal | Retenção |
|---|---|---|---|
| Chaves PIX salvas, valores, estilo do QR, preferências | Só no aparelho do usuário | Execução do serviço (art. 7º, V) | Até o usuário apagar |
| Aceite dos Termos (versão e data) | Só no aparelho | Exercício regular de direitos (art. 7º, VI) | Até o usuário apagar |
| Identificador anônimo (uid) | Firebase Authentication | Execução do serviço | Até a conta ser excluída |
| E-mail e nome da conta Google | Firebase Authentication | Execução do serviço | Até a conta ser excluída |
| Loja: nome, cidade, bio, foto, WhatsApp, Instagram, @, produtos | Firestore `stores/…` | **Consentimento** (publicar) | Enquanto publicada |
| Chave PIX na loja | Firestore `stores/…` | **Consentimento específico** (“Aceitar PIX na loja”) | Enquanto ativada |
| Registro de dono do @ | Firestore `owners/{uid}` | Execução do serviço / segurança | Enquanto a loja existir |
| Autorização (token) do Mercado Pago do vendedor | Servidor de pagamentos (D1), criptografada | Execução do serviço | Até desconectar ou excluir a conta |
| E-mail do cliente que paga online e código PIX | Servidor de pagamentos (`orders`) | Execução do serviço (compra) | 180 dias (rotina diária) |
| Produto, valor e situação do pedido | Servidor de pagamentos (`orders`) | Execução do serviço | Enquanto a conta do vendedor existir |
| IP e registros técnicos | Google (Firebase, Fonts) e jsDelivr | Legítimo interesse (segurança) | Política de cada provedor |

Operadores: Google LLC (Firebase). Confirme no console do Google Cloud que os *Data Processing and Security Terms* estão aceitos e **registre aqui a região do banco** (Firestore → Configurações): `____________`.

## 2. Atender um pedido de titular (prazo: 15 dias, LGPD art. 19, II)

1. **Confirmar quem pede.** Peça só o necessário: o e-mail da conta Google vinculada ou o @ da loja, e que o pedido venha de um desses meios. Não peça documentos que não precisa.
2. **Registrar** data, pedido e resposta (uma planilha serve).
3. **Executar:**
   - *Acesso / portabilidade:* Firebase console → Firestore → `stores/{@}` (e `products`) e Authentication → Users; exporte em JSON e envie ao e-mail da conta.
   - *Correção:* o titular corrige em Perfil → Editar perfil.
   - *Cliente de uma loja (e-mail do pedido):* localize pelo número do pedido (8 primeiros caracteres do id) e apague o e-mail: `npx wrangler d1 execute qrpix-payments --remote --command "UPDATE orders SET payer_email = NULL WHERE id LIKE '<prefixo>%'"` (dentro de `payments/`).
   - *Eliminação:* o titular usa Perfil → Conta → **Excluir minha conta** (apaga também pedidos e a autorização do Mercado Pago). Se não conseguir: Firestore → apagar `stores/{@}` (com a subcoleção `products`) e `owners/{uid}`; Authentication → Users → excluir o usuário.
   - *Revogar consentimento:* Perfil → desligar “Publicar loja” ou “Aceitar PIX na loja”.
4. **Responder** por e-mail dentro do prazo.
5. Se negar o pedido, explique o motivo (por exemplo, não foi possível confirmar a titularidade).

## 3. Apagar a coleção antiga `profiles` (v1.0)

A v1.0 gravava nome, cidade, banco, **chave PIX** e foto em `profiles`, com leitura pública. Para perfis sem @, o ID do documento era a chave PIX em base64. Desde esta versão as regras **fecham** a coleção (ninguém lê nem escreve), mas os dados continuam no banco até serem apagados. **Apague-os:**

- Firebase console → Firestore → `profiles` → ⋮ → **Excluir coleção**; ou
- `npx firebase-tools firestore:delete profiles -r --project alerrandrov-qr-pix` (depois de `firebase login`).

Não há como o usuário apagar esses dados sozinho, e eles não têm conta associada. A exclusão é irreversível: não guarde cópia fora do banco.

## 4. Incidente de segurança (LGPD art. 48)

1. **Conter:** tirar o app do ar ou fechar as regras (`allow read, write: if false`), revogar chaves e sessões.
2. **Avaliar:** quais dados, quantos titulares, que risco (fraude, exposição de CPF/telefone).
3. **Registrar** tudo (linha do tempo, decisões).
4. **Comunicar** a ANPD e os titulares afetados quando houver risco ou dano relevante. Confira na Resolução CD/ANPD nº 15/2024 o prazo vigente (3 dias úteis, na data desta redação).
5. **Corrigir e testar** (`tests/rules`) antes de reabrir.

## 5. Rotinas periódicas

- **A cada 6 meses:** revisar lojas sem atualização há mais de 12 meses (`updatedAt`) e removê-las, conforme a Política de privacidade; revisar quem tem acesso ao Firebase e ao GitHub (com verificação em duas etapas).
- **A cada mudança de funcionalidade:** repetir `docs/SEGURANCA.md` e atualizar a política, a versão e a data dela.
- **Antes de ligar Analytics, reCAPTCHA/App Check ou qualquer rastreador:** atualizar a política e criar consentimento prévio e revogável.

## 6. Antes de divulgar lojas

- [ ] Regras publicadas (`firestore.rules`) e testes passando (`tests/rules`).
- [ ] Coleção `profiles` apagada.
- [ ] Logins Anônimo e Google ativados; domínio autorizado.
- [ ] Chave de API restrita ao domínio; App Check ligado (opcional, recomendado).
- [ ] Região do banco registrada acima; termos de dados do Google aceitos.
- [ ] Política e Termos revisados por um advogado.
