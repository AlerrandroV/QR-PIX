/* =================================================================
   qr-customize.js — tela Estilo do QR Code
   Do simples ao detalhado: modelos → cores → logo → formatos → avançado.
   Formatos e modelos vêm de qr-styles.js; as cores, de color-picker.js.
   Sliders: [data-option="chave"], com as chaves de PixUtils.QR_DEFAULTS.
================================================================= */
(function () {
  'use strict';
  const { qrSettings, buildQrOptions, QR_DEFAULTS } = window.PixUtils;
  const UI = window.QrUI;
  const $ = (id) => document.getElementById(id);

  let saved = qrSettings.load();
  let current = { ...saved };

  const S = window.QrStyles;
  const esc = UI.escapeHtml;
  const CORNER_KEYS = ['cornerSqColor', 'cornerDotColor'];
  const hasSplit = (c) => CORNER_KEYS.some((k) => c[k] !== c.dotsColor);
  let split = hasSplit(current);          // cantos com cor diferente dos pontos

  const FORMAT = {
    margin: (v) => v + ' px',
    logoMargin: (v) => v + ' px',
    logoSize: (v) => Math.round(v * 100) + '%',
    eccLevel: (v) => ['Básica', 'Média', 'Alta', 'Máxima'][v],
  };

  const isDirty = () => JSON.stringify(current) !== JSON.stringify(saved);

  // ── Preview ───────────────────────────────────────────────────
  // Vindo de uma cobrança (?c=1), a prévia é o QR dela e salvar volta para lá
  const { tx } = window.PixUtils;
  const charge = new URLSearchParams(location.search).has('c') ? tx.get() : {};
  const data = charge.key
    ? window.PixPayload.generatePixPayload({ ...charge, city: charge.city || 'BRASILIA', value: charge.value || 0 })
    : 'https://qrpix.site';
  const preview = new QRCodeStyling(buildQrOptions(current, { data, size: 336, type: 'canvas' }));
  preview.append($('qr-canvas'));

  function refresh() {
    preview.update(buildQrOptions(current, { data, size: 336, type: 'canvas' }));
    $('btn-save').disabled = !isDirty();
    const state = S.readability(current);
    $('contrast').hidden = state === 'ok';
    $('contrast-text').textContent = state === 'low'
      ? 'As cores estão parecidas demais: alguns celulares podem não ler o código.'
      : state === 'inverted' ? 'O código está mais claro que o fundo: alguns bancos não leem assim.' : '';
  }

  // ── Sincroniza controles com o estado ─────────────────────────
  function syncControls() {
    renderShapes();
    const model = S.matchModel(current);
    document.querySelectorAll('input[name="model"]').forEach((r) => { r.checked = r.value === model; });
    $('main-color-label').textContent = split ? 'Cor dos pontos' : 'Cor do QR Code';
    document.querySelectorAll('.color-row').forEach((row) => {
      const c = current[colorKey(row)];
      row.querySelector('.color-chip').style.background = c;
      row.setAttribute('aria-label', `${row.textContent.trim()}: ${window.ColorPicker.NAMES[c] || c}`);
    });
    $('split-switch').selected = split;
    $('split-colors').hidden = !split;
    document.querySelectorAll('md-slider[data-option]').forEach((s) => { s.value = current[s.dataset.option]; });
    document.querySelectorAll('[data-display]').forEach((el) => {
      const k = el.dataset.display;
      el.textContent = FORMAT[k] ? FORMAT[k](current[k]) : current[k];
    });
    const hasLogo = !!current.logoDataUrl;
    $('btn-clear-logo').hidden = !hasLogo;
    document.querySelectorAll('[data-logo-only]').forEach((el) => { el.hidden = !hasLogo; });
    $('logo-preview').innerHTML = UI.imgTag(current.logoDataUrl) || '<span class="icon">image</span>';
    if (!hasLogo) $('logo-name').textContent = 'Nenhuma imagem';
    else if ($('logo-name').textContent === 'Nenhuma imagem') $('logo-name').textContent = 'Logo salvo';
  }

  function set(key, value) {
    current[key] = value;
    syncControls();
    refresh();
  }

  // ── Bind controles ────────────────────────────────────────────
  const tile = (name, id, label, drawing) => `
    <label class="choice">
      <input type="radio" name="${name}" autocomplete="off" value="${id}" aria-label="${esc(label)}" />
      <span class="choice__body" aria-hidden="true">${drawing}<span>${esc(label)}</span></span>
    </label>`;

  // Modelos: trocam formatos e cores; a logo e os ajustes finos ficam
  $('opt-model').innerHTML = Object.entries(S.MODELS).map(([id, m]) => tile('model', id, m.label, S.miniSvg(m.style))).join('');
  $('opt-model').addEventListener('change', (e) => {
    current = { ...current, ...S.MODELS[e.target.value].style };
    split = hasSplit(current);
    syncControls();
    refresh();
  });

  // Formatos: o desenho de "Igual aos pontos" acompanha o formato dos pontos
  const SHAPES = [
    ['dotsType', S.DOTS, S.dotsSvg],
    ['cornerSqType', S.CORNERS, S.cornerSvg],
    ['cornerDotType', S.CENTERS, S.centerSvg],
  ];
  SHAPES.forEach(([key, table, draw]) => {
    const box = $('opt-' + key);
    box.innerHTML = Object.entries(table).map(([id, label]) => tile(key, id, label, draw(id, current))).join('');
    box.addEventListener('change', (e) => set(key, e.target.value));
  });
  function renderShapes() {
    SHAPES.forEach(([key, , draw]) => $('opt-' + key).querySelectorAll('input').forEach((inp) => {
      inp.checked = inp.value === String(current[key]);
      if (inp.value === '') inp.nextElementSibling.querySelector('svg').outerHTML = draw('', current);
    }));
  }

  // Cores
  function colorKey(row) { return row.dataset.color === 'main' ? 'dotsColor' : row.dataset.color; }
  function setColor(key, hex) {
    current[key] = hex;
    if (key === 'dotsColor' && !split) CORNER_KEYS.forEach((k) => { current[k] = hex; });
    syncControls();
    refresh();
  }
  document.querySelectorAll('.color-row').forEach((row) => row.addEventListener('click', () => {
    const key = colorKey(row);
    window.ColorPicker.open({
      title: row.querySelector('.list-item__headline').textContent,
      value: current[key],
      suggestions: key === 'bgColor' ? window.ColorPicker.LIGHT : window.ColorPicker.DARK,
      onInput: (hex) => setColor(key, hex),
    });
  }));
  $('split-switch').addEventListener('change', (e) => {
    split = e.target.selected;
    if (!split) CORNER_KEYS.forEach((k) => { current[k] = current.dotsColor; });
    syncControls();
    refresh();
  });
  $('btn-fix').addEventListener('click', () => {
    current = S.fixColors(current);
    syncControls();
    refresh();
    UI.snackbar('Cores ajustadas para leitura');
  });

  document.querySelectorAll('md-slider[data-option]').forEach((s) => {
    s.addEventListener('input', () => set(s.dataset.option, Number(s.value)));
  });

  // ── Logo ──────────────────────────────────────────────────────
  const logoInput = $('logo-input');
  $('btn-upload-logo').addEventListener('click', () => logoInput.click());
  logoInput.addEventListener('change', () => {
    const file = logoInput.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { UI.snackbar('A imagem deve ter no máximo 2 MB'); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (!UI.safeImageUrl(ev.target.result)) { UI.snackbar('Formato de imagem não suportado'); return; }
      $('logo-name').textContent = file.name;
      // Logos maiores pedem correção de erro mais alta
      if (current.eccLevel < 2) current.eccLevel = 2;
      set('logoDataUrl', ev.target.result);
    };
    reader.readAsDataURL(file);
    logoInput.value = '';
  });
  $('btn-clear-logo').addEventListener('click', () => set('logoDataUrl', null));

  // ── Salvar / restaurar ────────────────────────────────────────
  function save() {
    try {
      qrSettings.save(current);
      S.rememberMine(current);
      saved = { ...current };
      refresh();
      UI.snackbar('Estilo salvo');
      return true;
    } catch {
      UI.snackbar('Não foi possível salvar. Tente uma imagem de logo menor.');
      return false;
    }
  }
  $('btn-save').addEventListener('click', async () => {
    if (S.readability(current) === 'low') {
      const ok = await UI.confirm({
        icon: 'warning', title: 'Salvar mesmo assim?',
        body: 'As cores estão parecidas demais e o banco do cliente pode não conseguir ler o código.',
        confirmLabel: 'Salvar assim', cancelLabel: 'Voltar',
      });
      if (!ok) return;
    }
    if (save() && charge.key) UI.goBack('generate-qr-pix.html');
  });

  $('btn-reset').addEventListener('click', async () => {
    const ok = await UI.confirm({
      icon: 'restart_alt',
      title: 'Restaurar estilo padrão?',
      body: 'Cores, formatos e logo voltam ao QR Code preto e branco tradicional.',
      confirmLabel: 'Restaurar',
    });
    if (!ok) return;
    current = { ...QR_DEFAULTS };
    split = false;
    syncControls();
    refresh();
  });

  // ── Sair sem salvar ───────────────────────────────────────────
  UI.setBeforeBack(async () => {
    if (!isDirty()) return true;
    const choice = await UI.dialog({
      icon: 'edit_note',
      title: 'Salvar alterações?',
      body: 'Você alterou o estilo do QR Code e ainda não salvou.',
      actions: [
        { label: 'Descartar', value: 'discard' },
        { label: 'Salvar', value: 'save', variant: 'filled' },
      ],
    });
    if (choice === 'save') return save();
    if (choice === 'discard') { current = { ...saved }; return true; }
    return false;
  });
  window.addEventListener('beforeunload', (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });

  // ── Init (após os web components existirem) ───────────────────
  Promise.all(['md-switch', 'md-slider'].map((t) => customElements.whenDefined(t)))
    .then(syncControls);
  syncControls();
  refresh();
})();
