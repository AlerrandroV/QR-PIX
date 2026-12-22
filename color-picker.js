/* =================================================================
   color-picker.js — seletor de cores do app (window.ColorPicker)
     ColorPicker.open({ title, value, suggestions, onInput(hex) }) → Promise<hex>
   Mostra as últimas cores usadas (guardadas só neste aparelho), sugestões
   e, para quem quiser, controles de tom, intensidade e brilho.
   onInput é chamado a cada mudança, para a tela atualizar a prévia.
================================================================= */
(function () {
  'use strict';
  const STORAGE = 'pixkey_recent_colors';
  const MAX_RECENT = 7;
  const HEX = /^#[0-9a-f]{6}$/;

  const NAMES = {
    '#000000': 'Preto', '#1f2937': 'Grafite', '#0b3d91': 'Azul-marinho', '#006493': 'Azul', '#00695c': 'Verde-água',
    '#1b5e20': 'Verde', '#5b21b6': 'Roxo', '#ad1457': 'Rosa', '#b91c1c': 'Vermelho', '#b23c00': 'Laranja', '#7a5200': 'Mostarda', '#4e342e': 'Café',
    '#ffffff': 'Branco', '#f3f4f6': 'Cinza-claro', '#eaf4fb': 'Azul-claro', '#eaf7ee': 'Verde-claro', '#fff8ef': 'Creme', '#fff3f7': 'Rosa-claro', '#f5f0ff': 'Lilás', '#fffbe0': 'Amarelo-claro',
  };
  const ALL = Object.keys(NAMES);
  const DARK = ALL.slice(0, 12);
  const LIGHT = ALL.slice(12);

  function recent() {
    try {
      const v = JSON.parse(localStorage.getItem(STORAGE));
      return Array.isArray(v) ? v.filter((c) => typeof c === 'string' && HEX.test(c)).slice(0, MAX_RECENT) : [];
    } catch { return []; }
  }
  function remember(hex) {
    try { localStorage.setItem(STORAGE, JSON.stringify([hex, ...recent().filter((c) => c !== hex)].slice(0, MAX_RECENT))); } catch {}
  }

  // HSV: "intensidade" e "brilho" se comportam como as pessoas esperam
  function toHsv(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    let h = 0;
    if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: Math.round(h * 60), s: max ? Math.round((d / max) * 100) : 0, v: Math.round(max * 100) };
  }
  function toHex({ h, s, v }) {
    const f = (n) => {
      const k = (n + h / 60) % 6;
      const c = (v / 100) * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1)));
      return Math.round(c * 255).toString(16).padStart(2, '0');
    };
    return '#' + f(5) + f(3) + f(1);
  }

  const swatch = (c) => `<button type="button" class="color-dot" data-color="${c}" style="--c:${c}" aria-label="${NAMES[c] || 'Cor ' + c}"></button>`;

  function open({ title, value, suggestions = DARK, onInput }) {
    return new Promise((resolve) => {
      let color = HEX.test(value) ? value : '#000000';
      const start = color;
      let hsv = toHsv(color);
      const used = recent();

      const dlg = document.createElement('dialog');
      dlg.className = 'sheet sheet--color';
      dlg.setAttribute('aria-labelledby', 'cp-title');
      dlg.innerHTML = `
        <div class="sheet__header">
          <h2 class="title-lg" id="cp-title"></h2>
          <md-filled-button data-done>Pronto</md-filled-button>
        </div>
        ${used.length ? `<div class="section"><h3 class="label muted">Últimas usadas</h3><div class="color-dots">${used.map(swatch).join('')}</div></div>` : ''}
        <div class="section"><h3 class="label muted">Sugestões</h3><div class="color-dots">${suggestions.map(swatch).join('')}</div></div>
        <details class="color-custom">
          <summary><span class="icon">tune</span>Criar outra cor<span class="icon">expand_more</span></summary>
          <label class="color-range"><span>Tom</span><input type="range" data-k="h" min="0" max="359" /></label>
          <label class="color-range"><span>Intensidade</span><input type="range" data-k="s" min="0" max="100" /></label>
          <label class="color-range"><span>Brilho</span><input type="range" data-k="v" min="0" max="100" /></label>
          <md-outlined-text-field data-hex label="Código da cor" autocomplete="off" spellcheck="false"></md-outlined-text-field>
        </details>`;
      dlg.querySelector('#cp-title').textContent = title;
      document.body.appendChild(dlg);
      const hexField = dlg.querySelector('[data-hex]');
      const ranges = [...dlg.querySelectorAll('[data-k]')];

      function paint(skipHex) {
        dlg.querySelectorAll('.color-dot').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.color === color)));
        ranges.forEach((r) => { r.value = hsv[r.dataset.k]; });
        dlg.style.setProperty('--hue', toHex({ h: hsv.h, s: 100, v: 100 }));
        dlg.style.setProperty('--pale', toHex({ ...hsv, s: 0 }));
        dlg.style.setProperty('--vivid', toHex({ ...hsv, s: 100 }));
        dlg.style.setProperty('--bright', toHex({ ...hsv, v: 100 }));
        if (!skipHex) { hexField.value = color; hexField.error = false; }
      }
      function set(next, { keepHsv, skipHex } = {}) {
        color = next;
        if (!keepHsv) hsv = toHsv(color);
        paint(skipHex);
        onInput && onInput(color);
      }

      dlg.querySelectorAll('.color-dot').forEach((b) => b.addEventListener('click', () => set(b.dataset.color)));
      ranges.forEach((r) => r.addEventListener('input', () => {
        hsv = { ...hsv, [r.dataset.k]: Number(r.value) };
        set(toHex(hsv), { keepHsv: true });     // sem isso, o tom se perderia ao passar por preto ou cinza
      }));
      hexField.addEventListener('input', () => {
        const v = '#' + hexField.value.trim().replace(/^#/, '').toLowerCase();
        const ok = HEX.test(v);
        hexField.error = !ok && v.length >= 7;
        hexField.errorText = 'Use o formato #1b5e20';
        if (ok) set(v, { skipHex: true });
      });
      dlg.querySelector('details').addEventListener('toggle', (e) => {
        if (e.target.open) e.target.scrollIntoView({ block: 'nearest' });
      });
      dlg.querySelector('[data-done]').addEventListener('click', () => dlg.close());
      dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
      dlg.addEventListener('close', () => {
        if (color !== start) remember(color);
        dlg.remove();
        resolve(color);
      });
      paint();
      dlg.showModal();
    });
  }

  window.ColorPicker = { open, recent, DARK, LIGHT, NAMES };
})();
