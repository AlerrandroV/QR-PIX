/* =================================================================
   checkout.js — pagamento online do cliente (PIX via Mercado Pago)
     checkout.html?u=loja&p=produto   → pede o e-mail e gera o PIX
     checkout.html?order=ID           → acompanha o pagamento (sobrevive a recarregar a página)
   O valor SEMPRE vem do servidor; esta tela só exibe o que ele devolve.
================================================================= */
(function () {
  'use strict';
  const UI = window.QrUI;
  const P = window.Payments;
  const D = window.QrData;
  const { formatCurrency, qrSettings, buildQrOptions, QR_DEFAULTS } = window.PixUtils;
  const $ = (id) => document.getElementById(id);

  const qp = new URLSearchParams(location.search);
  let storeId = (qp.get('u') || '').toLowerCase();
  let productId = qp.get('p') || '';
  const orderId = qp.get('order') || '';

  let order = null;
  let pollTimer = null;
  let tickTimer = null;

  function show(id, on) { $(id).hidden = !on; }
  function showError(msg) { $('error-text').textContent = msg; show('error', !!msg); }
  const storeHref = () => (order ? 'store.html?u=' + encodeURIComponent(order.store) : storeId ? 'store.html?u=' + encodeURIComponent(storeId) : 'index.html');

  function setStatus({ icon, title, text, retry = false, store = true }) {
    $('status-icon').textContent = icon;
    $('status-title').textContent = title;
    $('status-text').textContent = text || '';
    show('btn-retry', retry);
    show('btn-store', store);
    show('status', true);
  }

  // ── Passo 1: resumo + e-mail ────────────────────────────────────
  async function showForm() {
    stopTimers();
    show('step-pay', false); show('status', false); showError('');
    if (!/^[a-z0-9_.]{3,20}$/.test(storeId) || !/^[A-Za-z0-9]{1,40}$/.test(productId)) return showError('Link de pagamento incompleto.');
    let data;
    try { data = await D.fetchPublicStore(storeId); } catch { return showError(P.message({ code: 'network' })); }
    const item = data && data.products.find((x) => x.id === productId);
    if (!data || !data.profile.acceptsOnline) return showError(P.message({ code: 'payments_disabled' }));
    if (!item || item.available === false) return showError(P.message({ code: 'product_unavailable' }));
    window.StoreTheme.apply(data.profile.theme);
    $('co-store').textContent = data.profile.name;
    $('co-product').textContent = item.name;
    $('co-price').textContent = item.priceCents ? formatCurrency(item.priceCents) : 'Preço sob consulta';
    show('step-form', true); show('footer', true);
  }

  $('btn-generate').addEventListener('click', async () => {
    const field = $('co-email');
    const email = (field.value || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      field.error = true; field.errorText = 'Confira o e-mail'; field.focus();
      return;
    }
    const btn = $('btn-generate');
    btn.disabled = true;
    showError('');
    try {
      order = await P.checkout({ store: storeId, productId, email });
      history.replaceState(null, '', 'checkout.html?order=' + order.id);
      showPay();
    } catch (e) {
      showError(P.message(e));
    } finally { btn.disabled = false; }
  });
  $('co-email').addEventListener('input', () => { $('co-email').error = false; });

  // ── Passo 2: QR + acompanhamento ────────────────────────────────
  function stopTimers() { clearTimeout(pollTimer); clearInterval(tickTimer); }

  function showPay() {
    show('step-form', false); show('footer', false);
    $('pay-product').textContent = order.productName;
    $('pay-price').textContent = formatCurrency(order.amountCents);
    $('pay-code').textContent = order.qrCode || '';
    if (order.qrCode) {
      const frame = $('pay-qr');
      frame.innerHTML = '';
      const size = 480;
      frame.style.setProperty('--qr-size', '280px');
      // Para o cliente, QR padrão (preto no branco): leitura mais segura
      new QRCodeStyling(buildQrOptions({ ...QR_DEFAULTS, margin: 8 }, { data: order.qrCode, size, type: 'canvas' })).append(frame);
    }
    show('step-pay', true);
    setStatus({ icon: 'hourglass_top', title: 'Aguardando o pagamento', text: 'Abra o app do seu banco, escolha PIX e leia o QR Code ou cole o código. Esta tela confirma sozinha.', store: false });
    tickTimer = setInterval(tick, 1000); tick();
    poll();
  }

  function tick() {
    if (!order || order.status !== 'pending') return;
    const left = Math.max(0, order.expiresAt - Date.now());
    const m = Math.floor(left / 60000), s = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
    $('pay-expires').textContent = left > 0 ? `O código vale por mais ${m}:${s}` : 'O código expirou';
  }

  async function poll() {
    clearTimeout(pollTimer);
    try {
      order = await P.order(order.id);
    } catch (e) {
      if (e.status === 404) return finish('gone');
      pollTimer = setTimeout(poll, 8000);       // sem conexão: tenta de novo mais devagar
      return;
    }
    if (order.status === 'pending') { pollTimer = setTimeout(poll, 4000); return; }
    finish(order.status);
  }

  function finish(status) {
    stopTimers();
    show('step-pay', false);
    if (status === 'paid') {
      setStatus({ icon: 'check_circle', title: 'Pagamento confirmado!', text: `${order.productName} — ${formatCurrency(order.amountCents)}. A loja já foi avisada. Guarde o número do pedido: ${order.id.slice(0, 8).toUpperCase()}.` });
    } else if (status === 'refunded') {
      setStatus({ icon: 'undo', title: 'Pagamento reembolsado', text: 'O valor foi devolvido. Fale com a loja se precisar de ajuda.' });
    } else {
      setStatus({ icon: 'timer_off', title: status === 'gone' ? 'Pedido não encontrado' : 'Este PIX não está mais válido', text: 'Se você já pagou, fale com a loja informando o número do pedido. Para pagar, gere um novo PIX.', retry: status !== 'gone' });
    }
  }

  $('btn-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(order.qrCode); UI.snackbar('Código copiado'); }
    catch { UI.snackbar('Não foi possível copiar. Selecione o código e copie.'); }
  });
  $('btn-retry').addEventListener('click', () => {
    // Pode ter aberto direto no pedido (?order=): reaproveita a loja e o produto dele
    storeId = (order && order.store) || storeId;
    productId = (order && order.productId) || productId;
    history.replaceState(null, '', `checkout.html?u=${encodeURIComponent(storeId)}&p=${encodeURIComponent(productId)}`);
    order = null;
    showForm();
  });
  $('btn-store').addEventListener('click', () => { location.href = storeHref(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && order && order.status === 'pending') poll(); });

  // ── Início ──────────────────────────────────────────────────────
  if (!P.enabled()) { showError(P.message({ code: 'payments_disabled' })); return; }
  if (/^[0-9a-f]{32}$/.test(orderId)) {
    order = { id: orderId };
    P.order(orderId).then((o) => {
      order = o;
      D.fetchPublicStore(o.store).then((d) => d && window.StoreTheme.apply(d.profile.theme)).catch(() => {}); o.status === 'pending' ? showPay() : (show('step-form', false), finish(o.status)); })
      .catch((e) => (e.status === 404 ? finish('gone') : showError(P.message(e))));
  } else {
    showForm();
  }
})();
