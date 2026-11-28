/* =================================================================
   orders.js — pedidos pagos online (visão do vendedor)
================================================================= */
(function () {
  'use strict';
  const UI = window.QrUI;
  const P = window.Payments;
  const esc = UI.escapeHtml;
  const { formatCurrency } = window.PixUtils;
  const $ = (id) => document.getElementById(id);

  const STATUS = {
    paid: { label: 'Pago', icon: 'check_circle', cls: 'badge--primary' },
    pending: { label: 'Aguardando', icon: 'hourglass_top', cls: '' },
    expired: { label: 'Expirado', icon: 'timer_off', cls: '' },
    cancelled: { label: 'Cancelado', icon: 'cancel', cls: '' },
    refunded: { label: 'Reembolsado', icon: 'undo', cls: '' },
  };

  const when = (ms) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  function empty(icon, title, text) {
    $('list').classList.remove('card--list');
    $('list').innerHTML = `<div class="empty"><span class="empty__icon"><span class="icon">${icon}</span></span>
      <p class="empty__title">${esc(title)}</p>${text ? `<p class="empty__text">${esc(text)}</p>` : ''}</div>`;
  }

  async function load() {
    if (!P.enabled()) return empty('payments', 'Pagamentos online desligados', 'O servidor de pagamentos ainda não foi configurado.');
    $('btn-refresh').disabled = true;
    try {
      const orders = await P.orders();
      $('count').textContent = orders.length ? `${orders.length} pedido(s)` : '';
      if (!orders.length) return empty('receipt_long', 'Nenhum pedido ainda', 'Quando um cliente pagar online, o pedido aparece aqui.');
      $('list').classList.add('card--list');
      $('list').innerHTML = orders.map((o) => {
        const st = STATUS[o.status] || STATUS.pending;
        return `<div class="list-item list-item--two-line">
          <span class="list-item__leading ${o.status === 'paid' ? 'list-item__leading--primary' : ''}"><span class="icon">${st.icon}</span></span>
          <span class="list-item__content">
            <span class="list-item__headline">${esc(o.productName)}</span>
            <span class="list-item__supporting">${formatCurrency(o.amountCents)} · ${esc(when(o.paidAt || o.createdAt))}</span>
            ${o.payerEmail ? `<span class="list-item__supporting selectable">${esc(o.payerEmail)}</span>` : ''}
          </span>
          <span class="list-item__trailing"><span class="badge ${st.cls}">${st.label}</span></span>
        </div>`;
      }).join('');
    } catch (e) {
      empty('cloud_off', 'Não foi possível carregar', P.message(e));
    } finally { $('btn-refresh').disabled = false; }
  }

  $('btn-refresh').addEventListener('click', load);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  load();
})();
