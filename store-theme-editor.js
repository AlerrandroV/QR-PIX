/* =================================================================
   store-theme-editor.js — editor da aparência da loja, com prévia ao vivo
================================================================= */
(async function () {
  'use strict';
  const UI = window.QrUI;
  const D = window.QrData;
  const TH = window.StoreTheme;
  const { formatCurrency } = window.PixUtils;
  const esc = UI.escapeHtml;
  const $ = (id) => document.getElementById(id);

  const profile = await D.profile.get();
  if (!profile?.name) { location.replace('create-profile.html'); return; }
  const products = (await D.products.all()).filter((p) => p.available !== false).slice(0, 3);

  let saved = TH.withDefaults(profile.theme);
  let state = { ...saved };
  if (state.palette === 'custom') $('custom-color').value = state.color;
  TH.loadAllFonts();   // cada opção de fonte aparece na própria fonte

  // ── Opções ──────────────────────────────────────────────────────
  function radios(container, name, table, render) {
    container.innerHTML = Object.entries(table).map(([id, o]) => `
      <label class="choice">
        <input type="radio" name="${name}" value="${id}" aria-label="${esc(o.label)}" />
        <span class="choice__body" aria-hidden="true">${render(id, o)}</span>
      </label>`).join('');
    container.querySelectorAll('input').forEach((inp) => inp.addEventListener('change', () => {
      state[name] = inp.value;
      if (name === 'palette' && inp.value === 'custom') state.color = $('custom-color').value;
      update();
    }));
  }

  const appPrimary = getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary').trim();
  radios($('opt-palette'), 'palette', TH.PALETTES, (id, o) => {
    const bg = id === 'custom' ? 'conic-gradient(#e53935, #fdd835, #43a047, #1e88e5, #8e24aa, #e53935)' : (o.seed || appPrimary);
    return `<span class="choice__swatch" style="background:${bg}">${id === 'custom' ? '<span class="icon">colorize</span>' : ''}</span>${esc(o.label)}`;
  });
  radios($('opt-font'), 'font', TH.FONTS, (id, o) =>
    `<span class="choice__sample" style="font-family:${esc(o.heading)}">Aa</span>${esc(o.label)}<span class="choice__hint">${esc(o.sample)}</span>`);
  radios($('opt-catalog'), 'catalog', TH.CATALOGS, (id, o) => `<span class="icon">${o.icon}</span>${esc(o.label)}`);
  radios($('opt-header'), 'header', TH.HEADERS, (id, o) => `<span class="icon">${o.icon}</span>${esc(o.label)}`);

  $('custom-color').addEventListener('input', () => { state.palette = 'custom'; state.color = $('custom-color').value; update(); });

  // ── Prévia ──────────────────────────────────────────────────────
  const sample = products.length ? products : [
    { name: 'Produto exemplo', priceCents: 2500 }, { name: 'Outro produto', priceCents: 4990 }, { name: 'Sob encomenda', priceCents: 0 },
  ];
  function renderPreview() {
    const pv = $('preview');
    pv.innerHTML = `
      <div class="store-preview__bar"><span class="brand__mark" aria-hidden="true"></span><span class="brand__name">QR-PIX</span></div>
      <div class="store-preview__page">
        <div class="card card--center hero ${state.header !== 'centralizado' ? 'hero--' + state.header : ''}">
          <span class="hero__avatar">${UI.imgTag(profile.avatarDataUrl) || '<span class="icon">storefront</span>'}</span>
          <p class="headline">${esc(profile.name)}</p>
          <p class="body muted" id="pv-username">${profile.username ? '@' + esc(profile.username) : ''}</p>
          ${profile.city ? `<span class="badge"><span class="icon icon--sm">location_on</span><span>${esc(profile.city)}</span></span>` : ''}
          <div class="contact-row"><md-filled-tonal-button tabindex="-1">${window.Brands.icon('whatsapp', { slot: 'icon' })}WhatsApp</md-filled-tonal-button></div>
        </div>
        <div class="section__header"><span class="section__title">Catálogo</span></div>
        <div class="product-grid ${state.catalog !== 'grade' ? 'product-grid--' + state.catalog : ''}">
          ${sample.map((x) => `<div class="product-card">
            <span class="product-card__media">${UI.imgTag(x.imageDataUrl) || '<span class="icon">image</span>'}</span>
            <span class="product-card__body">
              <span class="product-card__name">${esc(x.name)}</span>
              ${x.priceCents ? `<span class="product-card__price">${formatCurrency(x.priceCents)}</span>` : '<span class="product-card__price product-card__price--muted">Sob consulta</span>'}
            </span></div>`).join('')}
        </div>
      </div>`;
    pv.removeAttribute('style');
    const mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    for (const [k, v] of Object.entries(TH.previewVars(state, mode))) pv.style.setProperty(k, v);
  }

  // ── Estado ──────────────────────────────────────────────────────
  const clean = () => TH.sanitize(state);
  const isDirty = () => JSON.stringify(clean()) !== JSON.stringify(TH.sanitize(saved));

  function update() {
    for (const name of ['palette', 'font', 'catalog', 'header']) {
      document.querySelectorAll(`input[name="${name}"]`).forEach((i) => { i.checked = i.value === state[name]; });
    }
    $('custom-row').hidden = state.palette !== 'custom';
    renderPreview();
    const L = (table, id) => table[id].label;
    $('summary').textContent = `Prévia: cores ${L(TH.PALETTES, state.palette)}${state.palette === 'custom' ? ' (' + state.color + ')' : ''}, fonte ${L(TH.FONTS, state.font)}, catálogo em ${L(TH.CATALOGS, state.catalog).toLowerCase()}, cabeçalho ${L(TH.HEADERS, state.header).toLowerCase()}.`;
    $('btn-save').disabled = !isDirty();
  }

  async function save() {
    await D.profile.save({ theme: clean() });
    saved = { ...state };
    update();
    UI.snackbar(profile.published ? 'Aparência salva. A loja será atualizada em instantes.' : 'Aparência salva. Ela aparece quando você publicar a loja.');
    return true;
  }
  $('btn-save').addEventListener('click', save);

  $('btn-reset').addEventListener('click', async () => {
    const ok = await UI.confirm({ icon: 'restart_alt', title: 'Voltar à aparência padrão?', body: 'Cores, fonte e layout voltam ao visual padrão do QR PIX. Você ainda precisa salvar.', confirmLabel: 'Restaurar' });
    if (!ok) return;
    state = { ...TH.DEFAULT };
    update();
  });

  UI.setBeforeBack(async () => {
    if (!isDirty()) return true;
    const choice = await UI.dialog({
      icon: 'edit_note', title: 'Salvar aparência?', body: 'Você mudou a aparência da loja e ainda não salvou.',
      actions: [{ label: 'Descartar', value: 'discard' }, { label: 'Salvar', value: 'save', variant: 'filled' }],
    });
    if (choice === 'save') { await save(); return true; }
    return choice === 'discard';
  });
  $('btn-full').addEventListener('click', (e) => {
    if (isDirty()) { e.preventDefault(); UI.snackbar('Salve a aparência para vê-la na loja inteira.'); }
  });

  update();
})();
