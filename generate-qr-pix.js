/* =================================================================
   generate-qr-pix.js — QR Code + Pix Copia e Cola
================================================================= */
(function () {
  'use strict';
  const { tx, KEY_TYPES, formatCurrency, qrSettings, buildQrOptions } = window.PixUtils;
  const UI = window.QrUI;
  const $ = (id) => document.getElementById(id);

  const t = tx.read();
  if (!t.key) { location.replace('index.html'); return; }
  tx.set(t);

  // Cliente vindo de uma loja pública: "concluir" volta para a loja
  if (t.store) {
    const storeHref = 'store.html?u=' + encodeURIComponent(t.store);
    $('btn-home').setAttribute('href', storeHref);
    $('btn-home').setAttribute('aria-label', 'Voltar para a loja');
    $('btn-home').querySelector('md-icon').textContent = 'storefront';
    document.querySelector('[data-nav="back"]').dataset.fallback = storeHref;
  }

  const payload = window.PixPayload.generatePixPayload({
    keyType: t.keyType,
    key: t.key,
    name: t.name,
    city: t.city || 'BRASILIA',
    value: t.value || 0,
  });

  // ── Dados ─────────────────────────────────────────────────────
  $('info-value').textContent = t.value ? formatCurrency(t.value) : 'Valor livre';
  $('info-to').textContent = t.value ? `para ${t.name}` : `${t.name} · o cliente digita o valor`;
  $('info-name').textContent = t.name;
  $('info-bank').textContent = t.bank || '—';
  $('info-bank-icon').innerHTML = window.Brands.avatar(t.bank, { icon: 'account_balance' });
  $('info-key-type').textContent = 'Chave PIX · ' + (KEY_TYPES[t.keyType]?.label || t.keyType);
  $('info-key').textContent = t.key;
  $('copypaste-code').textContent = payload;
  $('qr-output').setAttribute('aria-label',
    `QR Code PIX para ${t.name}${t.value ? ', valor ' + formatCurrency(t.value) : ', valor livre'}. O mesmo código, em texto, está na seção Pix Copia e Cola logo abaixo.`);

  // ── QR Code ───────────────────────────────────────────────────
  let cfg = qrSettings.load();
  const frame = $('qr-output');
  const qrSize = Math.max(200, Math.min(340, window.innerWidth - 48, Math.floor(window.innerHeight * 0.44)));
  frame.style.setProperty('--qr-size', qrSize + 'px');
  // Canvas em 2× a área visível: nítido em telas de alta densidade
  const screenQr = () => buildQrOptions(cfg, { data: payload, size: qrSize * 2, type: 'canvas' });
  const qr = new QRCodeStyling(screenQr());
  qr.append(frame);

  const fileQr = (size) => new QRCodeStyling(buildQrOptions(cfg, { data: payload, size, type: 'canvas' }));
  const fileName = 'qrpix-' + (t.name || 'cobranca').toLowerCase().normalize('NFD').replace(/[^\w]+/g, '-');

  // ── Estilo: um toque muda o QR desta cobrança e das próximas ───
  const S = window.QrStyles;
  let told = false;
  function renderStyles() {
    const mine = S.mine();
    const selected = S.matchModel(cfg) || 'mine';
    const tile = (id, label, style) => `
      <label class="choice">
        <input type="radio" name="style" autocomplete="off" value="${id}" aria-label="${UI.escapeHtml(label)}" ${id === selected ? 'checked' : ''} />
        <span class="choice__body" aria-hidden="true">${S.miniSvg(style)}<span>${UI.escapeHtml(label)}</span></span>
      </label>`;
    const tiles = Object.entries(S.MODELS).map(([id, m]) => tile(id, m.label, m.style));
    if (!cfg.logoDataUrl) {
      tiles.splice(1, 0, `
        <a class="choice" href="qr-customize.html?c=1#sec-logo" aria-label="Colocar sua logo">
          <span class="choice__body" aria-hidden="true"><span class="choice__add"><span class="icon">add_photo_alternate</span></span><span>Sua logo</span></span>
        </a>`);
    }
    if (mine) tiles.unshift(tile('mine', 'Seu estilo', mine));
    $('style-shelf').innerHTML = tiles.join('');
  }
  if (!t.store) {
    S.rememberMine(cfg);
    renderStyles();
    $('styles').hidden = false;
    const shelf = $('style-shelf');
    const checked = shelf.querySelector('input:checked')?.parentElement;
    if (checked) shelf.scrollLeft = checked.offsetLeft - shelf.offsetLeft - 80;
    shelf.addEventListener('change', (e) => {
      const style = e.target.value === 'mine' ? S.mine() : S.MODELS[e.target.value].style;
      cfg = { ...cfg, ...style };
      qr.update(screenQr());
      let saved = true;
      try { qrSettings.save(cfg); } catch { saved = false; }
      if (!told || !saved) UI.snackbar(saved ? 'Estilo salvo para as próximas cobranças' : 'Estilo usado só nesta cobrança: sem espaço no aparelho');
      told = true;
    });
    // Voltando do editor com a página ainda na memória do navegador
    window.addEventListener('pageshow', (e) => {
      if (!e.persisted) return;
      cfg = qrSettings.load();
      qr.update(screenQr());
      renderStyles();
    });
  }

  // ── Copiar ────────────────────────────────────────────────────
  async function copy() {
    try {
      await navigator.clipboard.writeText(payload);
    } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: payload });
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    UI.snackbar('Código copiado');
  }
  $('btn-copy').addEventListener('click', copy);

  // ── Baixar ────────────────────────────────────────────────────
  $('btn-download').addEventListener('click', () => {
    fileQr(1024).download({ name: fileName, extension: 'png' });
    UI.snackbar('Imagem salva');
  });

  // ── Compartilhar ──────────────────────────────────────────────
  $('btn-share').addEventListener('click', async () => {
    const text = (t.value ? `Cobrança de ${formatCurrency(t.value)} — ${t.name}` : `PIX para ${t.name}`) +
      '\n\nPix Copia e Cola:\n' + payload;
    if (!navigator.share) { await copy(); return; }
    try {
      const blob = await fileQr(720).getRawData('png');
      const file = new File([blob], fileName + '.png', { type: 'image/png' });
      const data = { title: 'QR Code PIX', text };
      if (navigator.canShare && navigator.canShare({ files: [file] })) data.files = [file];
      await navigator.share(data);
    } catch (err) {
      if (err.name !== 'AbortError') { try { await navigator.share({ title: 'QR Code PIX', text }); } catch {} }
    }
  });
})();
