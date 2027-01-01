/* =================================================================
   payments.js — cliente do servidor de pagamentos (window.Payments)
   O app NUNCA fala com o Mercado Pago: só com o nosso servidor, que guarda as
   credenciais, recalcula o preço e confirma pagamentos por webhook.
================================================================= */
(function () {
  'use strict';
  const base = () => String(window.QRPIX_PAYMENTS_API || '').replace(/\/+$/, '');
  const enabled = () => !!base();

  async function api(path, { method = 'GET', body, auth = false } = {}) {
    if (!enabled()) throw Object.assign(new Error('payments_disabled'), { code: 'payments_disabled' });
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (auth) headers.Authorization = 'Bearer ' + (await window.QrData.account.idToken());
    let res;
    try {
      res = await fetch(base() + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch {
      throw Object.assign(new Error('network'), { code: 'network' });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'error'), { code: data.error || 'error', status: res.status });
    return data;
  }

  // Mensagens para o usuário (os códigos vêm do servidor)
  const MESSAGES = {
    payments_disabled: 'Esta loja não aceita pagamento online no momento.',
    seller_not_connected: 'A loja ainda não conectou a conta de pagamento.',
    seller_reconnect_required: 'A loja precisa reconectar a conta de pagamento. Fale com ela.',
    product_unavailable: 'Este produto não está disponível.',
    store_not_found: 'Loja não encontrada.',
    invalid_email: 'Confira o e-mail digitado.',
    invalid_price: 'Este produto não tem um preço válido para pagamento online.',
    wrong_account: 'Esta autorização foi iniciada em outra conta. Toque em Conectar e tente de novo.',
    rate_limited: 'Muitas tentativas. Espere alguns minutos e tente de novo.',
    network: 'Sem conexão. Tente de novo.',
  };
  const message = (e) => MESSAGES[e && e.code] || 'Não foi possível concluir agora. Tente de novo.';

  window.Payments = {
    enabled, message,
    api,
    // vendedor
    async startMercadoPago() { return api('/v1/connections/mercadopago/start', { method: 'POST', auth: true }); },
    async finishMercadoPago({ code, state }) { return api('/v1/connections/mercadopago/finish', { method: 'POST', auth: true, body: { code, state } }); },
    async connections() { return api('/v1/connections', { auth: true }); },
    async disconnectMercadoPago() { return api('/v1/connections/mercadopago', { method: 'DELETE', auth: true }); },
    async orders() { return (await api('/v1/orders', { auth: true })).orders; },
    async deleteMyData() { return api('/v1/account', { method: 'DELETE', auth: true }); },
    // cliente
    async checkout({ store, productId, email }) { return api('/v1/checkout', { method: 'POST', body: { store, productId, email } }); },
    async order(id) { return api('/v1/orders/' + encodeURIComponent(id)); },
  };
})();
