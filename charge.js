/* =================================================================
   charge.js — tela Cobrar (primeira tela do app)
     • com chave salva: recebedor + valor + "Gerar QR Code"
     • sem chave: formulário da primeira chave, ali mesmo
     • index.html?key=…&name=… (links antigos de set-value): usa a chave
       do link sem salvá-la no aparelho
================================================================= */
(function () {
  'use strict';
  const { keys, tx, qrSettings, KEY_TYPES, formatCents, initials } = window.PixUtils;
  const $ = (id) => document.getElementById(id);
  const MAX_DIGITS = 10;

  const fromLink = new URLSearchParams(location.search).has('key') ? tx.read() : null;
  let current = null;
  let digits = '';
  let welcomeForm = null;

  // ── Recebedor ─────────────────────────────────────────────────
  function setCurrent(k) {
    current = k;
    $('payee-initials').innerHTML = window.Brands.avatar(k.bank, { text: initials(k.name) });
    $('payee-name').textContent = k.name || 'Recebedor';
    $('payee-meta').textContent = [k.bank, `${KEY_TYPES[k.keyType]?.label || ''} ${k.key}`.trim()].filter(Boolean).join(' · ');
  }

  // ── Valor ─────────────────────────────────────────────────────
  function renderAmount() {
    const cents = parseInt(digits || '0', 10);
    $('amount-value').textContent = formatCents(cents);
    $('amount').classList.toggle('is-set', cents > 0);
    $('amount').classList.toggle('is-long', digits.length > 6);
    $('amount-hint').style.visibility = cents ? 'hidden' : '';
  }

  function press(k) {
    if (k === 'del') digits = digits.slice(0, -1);
    else if (k === 'clear') digits = '';
    else if (!digits && (k === '0' || k === '00')) return;
    else digits = (digits + k).slice(0, MAX_DIGITS);
    if (navigator.vibrate) navigator.vibrate(8);
    renderAmount();
  }

  document.querySelectorAll('.numpad__key').forEach((b) => b.addEventListener('click', () => press(b.dataset.key)));

  // Teclado físico
  document.addEventListener('keydown', (e) => {
    if ($('charge').hidden || $('keys-sheet').open || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
    else if (e.key === 'Delete' || e.key === 'Escape') press('clear');
    else if (e.key === 'Enter' && !e.target.closest('button, a, md-filled-button, md-filled-tonal-button')) submit();
  });

  function submit() {
    if (!current) { welcomeForm?.submit(); return; }
    const { bank, name, keyType, key, city } = current;
    tx.set({ bank, name, keyType, key, city, value: parseInt(digits || '0', 10) });
    if (current.id) keys.touch(current.id);
    location.href = 'generate-qr-pix.html';
  }
  $('btn-main').addEventListener('click', submit);

  // ── Escolha da chave ──────────────────────────────────────────
  const sheet = $('keys-sheet');
  $('payee').addEventListener('click', () => {
    window.KeysList.mount($('sheet-list'), {
      selectedId: current?.id,
      onPick(k) { setCurrent(k); sheet.close(); },
    });
    sheet.showModal();
  });
  $('sheet-close').addEventListener('click', () => sheet.close());
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });   // toque fora

  // ── Estado da tela ────────────────────────────────────────────
  function show() {
    const all = keys.all();
    const next = fromLink || all.find((k) => k.id === current?.id) || all[0] || null;
    current = null;
    if (next) setCurrent(next);
    $('charge').hidden = !next;
    $('style-mini').innerHTML = window.QrStyles.miniSvg(qrSettings.load());
    $('welcome').hidden = !!next;
    $('btn-main-label').textContent = next ? 'Gerar QR Code' : 'Salvar e cobrar';
    $('btn-main').disabled = !next && !welcomeForm?.isValid();
    if (!next && !welcomeForm) {
      welcomeForm = window.KeyForm.mountNewKey($('welcome-fields'), {
        onChange(valid) { if (!current) $('btn-main').disabled = !valid; },
        onSaved: show,
      });
      $('welcome').addEventListener('submit', (e) => { e.preventDefault(); welcomeForm.submit(); });
    }
  }

  // Voltando do QR Code, o valor continua ali para corrigir; uma cobrança nova começa do zero
  const back = performance.getEntriesByType('navigation')[0]?.type === 'back_forward';
  const last = tx.get();
  const draft = back ? history.state?.draft : null;      // foi ao editor de estilo e voltou
  $('style-link').addEventListener('click', () => history.replaceState({ draft: { digits, id: current?.id } }, ''));
  if (draft) { digits = String(draft.digits); current = { id: draft.id }; }
  else if (fromLink?.value) digits = String(fromLink.value);
  else if (back && last.value) digits = String(last.value).slice(0, MAX_DIGITS);

  show();
  renderAmount();
  window.addEventListener('pageshow', (e) => { if (e.persisted) { sheet.close(); show(); } });
})();
