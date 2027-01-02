# QR PIX como maquininha (v3.0) — design

**Estado:** aguardando aprovação do texto. A direção foi aprovada em 02/01/2027.

## Por quê
O app deixa de atender clientes e passa a servir só ao vendedor. Ele cobra um valor digitado ou escolhe produtos,
o app soma, o cliente paga e o aparelho confirma. Sem lojas públicas, caem também a exposição de dados e o risco
de anúncios de terceiros em nome do projeto.

## Objetivos
- Cobrar por **valor** ou por **produtos**, com soma automática.
- Produtos bem especificados, com opções definidas pela **categoria**.
- Estoque com baixa só quando a venda é paga.
- Catálogo e vendas privados, com cópia na nuvem para trocar de aparelho.

## Fora desta versão
Dois aparelhos vendendo ao mesmo tempo, dinheiro e cartão, desconto, produto vendido por peso (kg),
código de barras, entrega, nota fiscal (ver a parte 4).

**Não pode acontecer:** dar baixa sem pagamento, perder o catálogo na atualização, mostrar dados a terceiros.

## Abordagens
| | Troca | Decisão |
|---|---|---|
| **Um aparelho + cópia privada na nuvem** | Funciona sem internet e recupera tudo com o Google; não serve para dois vendedores juntos | **Escolhida pelo usuário** |
| Vários aparelhos, estoque no servidor | Estoque sempre certo entre vendedores; depende de internet e é bem maior | Descartada agora |
| Só no aparelho | Mais simples; perdeu o celular, perdeu tudo | Descartada |

## Telas
Abas: **Cobrar · Produtos · Vendas · Conta**.

- **Cobrar:** alternador Valor / Produtos. Em Produtos: busca, filtro por categoria e lista. Produto sem opções entra com um
  toque; com opções, abre uma folha para escolher variação, adicionais e quantidade. Rodapé com total e **Cobrar**.
  Tocar no total abre a lista de itens para mudar quantidade ou remover. O carrinho resiste a recarregar a página.
- **Recebedor:** chave PIX ou **Mercado Pago (confirma sozinho)**. O último usado fica escolhido.
- **Cobrança:** QR Code e valor. Mercado Pago confirma sozinho; chave PIX mostra **Recebi** e avisa para conferir no banco.
- **Produtos:** lista com categoria, preço e estoque; filtros "Acabando" e "Esgotado".
- **Vendas:** histórico com itens e situação; total do dia e do mês. Reembolsadas não somam.
- **Conta:** login, chaves, conexão do Mercado Pago (vem da antiga aba Loja), cópia na nuvem, backup, aparência, textos legais.

## Categorias
A categoria é o **primeiro passo** do cadastro e só mostra campos que fazem sentido.

| Categoria | Variações sugeridas | Adicionais | Estoque |
|---|---|---|---|
| Lanches e comidas | tamanho | sim | desligado |
| Bebidas | volume, sabor | sim | ligado |
| Roupas | cor, tamanho (PP a XGG) | não | ligado |
| Calçados | cor, numeração (33 a 46) | não | ligado |
| Eletrônicos | cor, modelo | não | ligado |
| Beleza | tom, volume | não | ligado |
| Mercado e limpeza | peso ou volume | não | ligado |
| Serviços | duração | sim | não existe |
| Outros | o vendedor cria | sim | desligado |

Todas têm nome, foto, descrição e, quando couber, marca. Uma variação só aparece se o vendedor a usar.
Trocar a categoria de um produto pronto avisa o que será perdido.

## Dados
```
produto  { id, name, category, brand, description, imageDataUrl, active, priceCents,
           options:  [{ id, name, values: [{ id, label }] }]          até 3 opções, 20 valores cada
           variants: [{ key, priceCents|null, stock|null, active }]   até 100 combinações
           addons:   [{ id, name, priceCents, max }]                  até 30
           trackStock, stock|null, lowStock }
venda    { id, createdAt, paidAt, method: 'mercadopago'|'pix',
           status: 'pending'|'paid'|'expired'|'cancelled'|'refunded',
           lines: [{ productId, variantKey, name, detail, addons, qty, unitCents }],
           totalCents, chargeId|null, stockApplied }
```
- Dinheiro sempre em centavos inteiros. Variação sem preço usa o do produto.
- Linha = (preço da variação + soma dos adicionais) × quantidade. Total = soma das linhas.
- A venda guarda nome e preço **da hora**; editar o produto não muda vendas antigas.
- **Estoque:** baixa única por venda (`stockApplied`), quando ela vira paga. Pode ficar negativo se o estoque mudou no meio:
  a venda já foi paga, então o app registra e avisa. Ao montar o carrinho, o app impede passar do disponível.
- **Reembolso:** muda a situação e pergunta se os itens voltam ao estoque. Nunca volta sozinho.

## Cobrança pelo Mercado Pago
- `POST /v1/charges`, **com login**: recebe `{ id, amountCents }`. O id da venda evita cobrança em dobro.
  Os itens da venda **não** vão ao servidor.
- O vendedor define o valor: o dinheiro vai para a conta dele. Limites: R$ 1,00 a R$ 1.000.000,00 e 60 cobranças a cada 10 min por conta.
- Webhook, reconsulta e conferências de valor continuam iguais. `GET /v1/charges/{id}` exige login e dono.
- Se o app fechar antes da confirmação, ele consulta as vendas pendentes ao reabrir e então dá baixa.
- Sai o `POST /v1/checkout` e a leitura do Firestore pelo servidor.

**Risco a resolver primeiro:** a API de pagamentos usada hoje recebe o e-mail do pagador, e a maquininha não deve pedi-lo.
1. Testar com um endereço técnico fixo do projeto (`cobranca@qrpix.site`), num pagamento real de R$ 1,00.
   O e-mail da própria conta que recebe não serve: dá "Você não pode pagar a si mesmo" (mercadopago.com.br/ajuda/36988).
   O endereço precisa não ter conta no Mercado Pago.
2. Se um endereço único para todos os vendedores for recusado ou bloqueado, cada vendedor informa, uma vez só, **outro** e-mail dele,
   sem conta no Mercado Pago. Fica guardado só para gerar as cobranças.
3. Se nada disso funcionar, usar a API de QR Code presencial. Ela exige cadastrar loja com endereço e
   coordenadas, e a documentação diz que **essas lojas aparecem no mapa do Mercado Pago**. Por isso não é a primeira opção.

## Cópia na nuvem
- `vaults/{uid}` e as subcoleções `products` e `sales`. Só o dono lê e grava, e só com **login Google** (conta anônima não recupera nada).
- Validação de campos, tamanhos e imagens nas regras, com testes de ataque, como hoje.
- Sobe em segundo plano; sem internet, fica pendente. Ao entrar em outro aparelho, oferece recuperar.
- Se a cópia foi alterada por outro aparelho, o app **pergunta** qual manter. Nunca mistura nem sobrescreve calado.
- As vendas ficam na nuvem até o vendedor apagar. Não guardam dados do cliente.
- Privacidade: outros usuários não veem, mas quem administra o Firebase tecnicamente consegue. O texto dirá isso.

## Retirada da loja
Ordem, para ninguém perder nada:
1. Publicar o app novo. Ele copia os produtos para o formato novo, na categoria **Outros**, e mantém as fotos.
2. O app apaga da nuvem a loja pública daquele vendedor.
3. Publicar as regras novas: `stores` deixa de ser pública; o dono ainda lê e apaga a sua. Isso tira **todas** as lojas do ar,
   inclusive de quem nunca mais abrir o app.
4. `store.html` e `checkout.html` viram uma página curta dizendo que as lojas foram encerradas.

Sai também: @, aparência da loja, WhatsApp e Instagram da loja, link de pagamento. Backups antigos continuam importando os produtos.
O modo de teste dos pagamentos continua até o usuário decidir liberar para todos.

## Entregas
Cada parte tem testes, PR próprio e aprovação do usuário para o merge.
1. **Sai a loja, entra a cópia privada.** Abas novas, migração, regras, textos legais.
2. **Produtos:** categorias, variações, adicionais, estoque.
3. **Cobrança:** soma, cobrança com login, baixa de estoque, Vendas e **recibo**.
4. **Nota fiscal:** projeto separado, abaixo.

## Recibo e nota fiscal
**Na parte 3:** recibo com itens e total, para compartilhar, com a frase "Recibo sem valor fiscal"; e exportação das vendas em planilha,
para o vendedor ou o contador.

**Nota de verdade (parte 4):** possível e legal, emitida **em nome do vendedor**. Exige CNPJ, inscrição estadual para produtos, certificado
digital e credenciamento na Secretaria da Fazenda, dados fiscais em cada produto e um serviço emissor, em geral pago.
Guardar certificados de terceiros aumentaria muito o risco do projeto.
Caminho proposto: o vendedor contrata o emissor e conecta a conta dele; o QR PIX nunca guarda o certificado.
Antes de decidir: confirmar as normas no texto oficial e com um contador, preços e demanda real.

## Decidido por quem constrói
Organização dos arquivos, componentes, textos finais e índices. Manter: Material Web, acessibilidade, tema escuro, uso sem internet.
