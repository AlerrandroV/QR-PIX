# Reforma da interface (v2.0) — design aprovado em 21/12/2026

**Por quê:** cobrar exigia passos demais (Início → chave → valor → QR), tudo tinha o mesmo peso visual
e as telas vazias diziam pouco a quem abria o app pela primeira vez.

## Decisões
- **Cobrar é a primeira tela** (`index.html`): recebedor (última chave usada), valor, teclado e "Gerar QR Code".
- **Primeiro uso:** sem chave salva, `index.html` mostra o formulário da chave ali mesmo.
- **Três abas:** Cobrar (`index.html`), Loja (`profile.html`), Conta (`settings.html`).
- **QR Code:** valor e recebedor acima do código, para mostrar no balcão.
- **Loja pública:** fotos maiores e preço em destaque. Cores, fontes e layouts do vendedor continuam valendo.
- **Visual:** fundo claro, menos caixas, azul da marca só em ações, números grandes, Plus Jakarta Sans. Tema escuro equivalente.

## Não muda
Material Web, dados salvos, consentimentos, páginas legais e **todos os endereços**:
`set-value.html` redireciona para Cobrar (com os parâmetros), `generate-invoice.html` vira "Minhas chaves",
`catalog.html` vira "Produtos" dentro de Loja, e `profile.html?payments=` segue recebendo o retorno do Mercado Pago.

## Alternativas descartadas
- *Só trocar cores e fonte:* não resolve o excesso de passos.
- *Reescrever com framework:* risco alto e nenhum ganho para quem usa.
- *Paleta sugerida pelo ui-ux-pro-max (escuro, dourado e roxo):* não combina com a marca. Do resultado foram usados o estilo suíço/minimalista, a Plus Jakarta Sans e o checklist de acessibilidade.
