// Endereço do servidor de pagamentos (Cloudflare Worker). VAZIO = pagamentos online desligados:
// nenhuma tela de pagamento aparece. Preencha depois de publicar o Worker (docs/PAGAMENTOS.md),
// por exemplo: 'https://pagamentos.qrpix.site'
window.QRPIX_PAYMENTS_API = window.QRPIX_PAYMENTS_API ?? '';
