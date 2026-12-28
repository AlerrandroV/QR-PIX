// Endereço do servidor de pagamentos (Cloudflare Worker). VAZIO = pagamentos online desligados:
// nenhuma tela de pagamento aparece. Preencha depois de publicar o Worker (docs/PAGAMENTOS.md).
window.QRPIX_PAYMENTS_API = window.QRPIX_PAYMENTS_API ?? '';

// Modo de teste: liga os pagamentos SÓ neste aparelho, enquanto o endereço acima está vazio.
//   ligar: profile.html?pagamentos=teste   ·   desligar: profile.html?pagamentos=off
// Não dá acesso a nada: o servidor exige login e confere tudo. O endereço é fixo aqui, nunca vem do link.
(function () {
  'use strict';
  const TEST_API = 'https://qrpix-payments.v-alerrandro-t.workers.dev';
  const KEY = 'qrpix_payments_test';
  let on = false;
  try {
    const cmd = new URLSearchParams(location.search).get('pagamentos');
    if (cmd === 'teste') localStorage.setItem(KEY, '1');
    if (cmd === 'off') localStorage.removeItem(KEY);
    on = localStorage.getItem(KEY) === '1';
  } catch { /* sem armazenamento: modo de teste indisponível */ }
  if (!on || window.QRPIX_PAYMENTS_API) return;

  window.QRPIX_PAYMENTS_API = TEST_API;
  document.addEventListener('DOMContentLoaded', () => {
    const page = document.querySelector('.app-main .page') || document.querySelector('main');
    if (!page) return;
    const box = document.createElement('section');
    box.className = 'banner banner--info';
    box.id = 'payments-test-banner';
    box.innerHTML = '<span class="icon" aria-hidden="true">science</span><span class="body">Pagamentos em modo de teste, só neste aparelho. <a href="profile.html?pagamentos=off">Desligar</a></span>';
    page.prepend(box);
  });
})();
