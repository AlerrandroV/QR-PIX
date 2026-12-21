/* =================================================================
   store-theme.js — aparência da loja pública (window.StoreTheme)
   -----------------------------------------------------------------
   O vendedor escolhe: paleta (ou uma cor própria), fonte, layout do
   catálogo e estilo do cabeçalho. Este módulo:
     • valida a escolha (o dado vem do vendedor/nuvem: NÃO confiável);
     • gera as cores do tema claro e escuro a partir de UMA cor-semente,
       no espaço OKLCH, e CORRIGE o contraste até atingir WCAG AA
       (texto ≥ 4,5:1; bordas de componentes ≥ 3:1) — o vendedor não
       consegue criar uma loja ilegível;
     • aplica tudo na página (ou numa prévia).
   Funciona no navegador e no Node (testes em tests/theme).
================================================================= */
(function (root) {
  'use strict';

  // ── Catálogo de opções (única fonte da verdade; as regras do Firestore espelham estas listas) ──
  const PALETTES = {
    padrao:   { label: 'Padrão',   seed: null },          // cores do próprio QR PIX
    verde:    { label: 'Verde',    seed: '#2e7d32' },
    vermelho: { label: 'Vermelho', seed: '#c62828' },
    laranja:  { label: 'Laranja',  seed: '#ef6c00' },
    rosa:     { label: 'Rosa',     seed: '#c2185b' },
    roxo:     { label: 'Roxo',     seed: '#6a1b9a' },
    cafe:     { label: 'Café',     seed: '#6d4c41' },
    grafite:  { label: 'Grafite',  seed: '#455a64' },
    custom:   { label: 'Sua cor',  seed: null },
  };

  const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const SERIF = 'Georgia, "Times New Roman", serif';
  // Fontes do Google Fonts (licença SIL Open Font License; Roboto: Apache 2.0)
  const FONTS = {
    padrao:     { label: 'Padrão',      sample: 'Plus Jakarta Sans', body: `"Plus Jakarta Sans", ${SANS}`, heading: `"Plus Jakarta Sans", ${SANS}`, css: null },
    moderna:    { label: 'Moderna',     sample: 'Inter',            body: `"Inter", ${SANS}`,   heading: `"Inter", ${SANS}`,            css: 'Inter:wght@400;500;700' },
    arredondada:{ label: 'Arredondada', sample: 'Nunito',           body: `"Nunito", ${SANS}`,  heading: `"Nunito", ${SANS}`,           css: 'Nunito:wght@400;600;700' },
    geometrica: { label: 'Geométrica',  sample: 'Poppins',          body: `"Poppins", ${SANS}`, heading: `"Poppins", ${SANS}`,          css: 'Poppins:wght@400;500;600' },
    elegante:   { label: 'Elegante',    sample: 'Playfair Display', body: `"Roboto", ${SANS}`,  heading: `"Playfair Display", ${SERIF}`, css: 'Playfair+Display:wght@500;700&family=Roboto:wght@400;500;700' },
    classica:   { label: 'Clássica',    sample: 'Lora',             body: `"Lora", ${SERIF}`,   heading: `"Lora", ${SERIF}`,            css: 'Lora:wght@400;500;700' },
  };

  const CATALOGS = {
    grade:   { label: 'Grade',   icon: 'grid_view' },
    lista:   { label: 'Lista',   icon: 'view_list' },
    vitrine: { label: 'Vitrine', icon: 'view_agenda' },
  };

  const HEADERS = {
    centralizado: { label: 'Centralizado', icon: 'vertical_align_center' },
    capa:         { label: 'Capa',         icon: 'gradient' },
    compacto:     { label: 'Compacto',     icon: 'short_text' },
  };

  const DEFAULT = Object.freeze({ palette: 'padrao', font: 'padrao', catalog: 'grade', header: 'centralizado' });
  const HEX_RE = /^#[0-9a-f]{6}$/;

  /** Valida e normaliza. Devolve null quando tudo é padrão (documento menor). */
  function sanitize(t) {
    if (!t || typeof t !== 'object') return null;
    const pick = (v, table, def) => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(table, v) ? v : def);
    const out = {
      palette: pick(t.palette, PALETTES, DEFAULT.palette),
      font: pick(t.font, FONTS, DEFAULT.font),
      catalog: pick(t.catalog, CATALOGS, DEFAULT.catalog),
      header: pick(t.header, HEADERS, DEFAULT.header),
    };
    if (out.palette === 'custom') {
      const c = typeof t.color === 'string' ? t.color.trim().toLowerCase() : '';
      if (HEX_RE.test(c)) out.color = c; else out.palette = DEFAULT.palette;
    }
    const isDefault = Object.keys(DEFAULT).every((k) => out[k] === DEFAULT[k]);
    return isDefault ? null : out;
  }
  const withDefaults = (t) => ({ ...DEFAULT, ...(sanitize(t) || {}) });

  // ── Cor: sRGB ↔ OKLab/OKLCH (Björn Ottosson) e contraste WCAG ─────────────
  const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const toGam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
  }

  function hexToOklch(hex) {
    const [r, g, b] = hexToRgb(hex).map(toLin);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return { L, C: Math.hypot(A, B), h: (Math.atan2(B, A) * 180) / Math.PI };
  }

  function oklchToLinear(L, C, h) {
    const a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
  }

  // Converte para hex reduzindo o croma até caber no gamut sRGB (mantém luz e matiz)
  function toneHex({ L, C, h }) {
    L = Math.min(1, Math.max(0, L));
    const inGamut = (c) => oklchToLinear(L, c, h).every((v) => v >= -1e-4 && v <= 1 + 1e-4);
    let lo = 0, hi = C;
    if (!inGamut(hi)) { for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inGamut(mid)) lo = mid; else hi = mid; } C = lo; }
    return rgbToHex(oklchToLinear(L, C, h).map(toGam));
  }

  function luminance(hex) {
    const [r, g, b] = hexToRgb(hex).map(toLin);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  // ── Paleta a partir da semente ───────────────────────────────────────────
  // Pares verificados: [frente, fundo, mínimo, qual token ajustar]. O ajuste mexe só na
  // LUZ do token indicado (mais escuro sobre fundo claro, mais claro sobre fundo escuro).
  const SURFACES = ['surface', 'surface-container-lowest', 'surface-container-low', 'surface-container', 'surface-container-high', 'surface-container-highest'];
  const CHECKS = [
    ...SURFACES.map((s) => ['on-surface', s, 4.5]),
    ...SURFACES.map((s) => ['on-surface-variant', s, 4.5]),
    ...SURFACES.map((s) => ['primary', s, 4.5]),        // títulos de seção, links, botões de texto
    ...SURFACES.map((s) => ['outline', s, 3]),          // bordas de campos e chips
    ['on-primary', 'primary', 4.5, 'bg'],               // botão preenchido
    ['on-primary-container', 'primary-container', 4.5],
    ['on-secondary-container', 'secondary-container', 4.5],
    ['secondary', 'surface', 4.5],
    ['inverse-on-surface', 'inverse-surface', 4.5],     // snackbar
    ['inverse-primary', 'inverse-surface', 4.5],
  ];

  function buildScheme(seed, mode) {
    const s = hexToOklch(seed);
    const h = s.h;
    const Cp = Math.min(s.C, 0.16);                     // croma do primário
    const Cn = Math.min(Cp * 0.12, 0.012);              // neutros levemente tingidos
    const Cv = Math.min(Cp * 0.22, 0.022);
    const Cs = Math.min(Cp * 0.4, 0.045);
    const dark = mode === 'dark';
    const T = (L, C) => ({ L, C, h });

    const spec = dark ? {
      primary: T(0.80, Math.min(Cp, 0.13)), 'on-primary': T(0.25, Math.min(Cp, 0.08)),
      'primary-container': T(0.36, Math.min(Cp, 0.09)), 'on-primary-container': T(0.92, Math.min(Cp, 0.05)),
      secondary: T(0.80, Cs), 'on-secondary': T(0.25, Cs),
      'secondary-container': T(0.34, Cs), 'on-secondary-container': T(0.92, Cs),
      surface: T(0.17, Cn), 'surface-container-lowest': T(0.14, Cn), 'surface-container-low': T(0.20, Cn),
      'surface-container': T(0.22, Cn), 'surface-container-high': T(0.26, Cn), 'surface-container-highest': T(0.30, Cn),
      'surface-variant': T(0.32, Cv), 'on-surface': T(0.92, Cn), 'on-surface-variant': T(0.80, Cv),
      outline: T(0.62, Cv), 'outline-variant': T(0.38, Cv),
      'inverse-surface': T(0.92, Cn), 'inverse-on-surface': T(0.28, Cn), 'inverse-primary': T(0.45, Cp),
    } : {
      primary: T(0.48, Cp), 'on-primary': T(1, 0),
      'primary-container': T(0.92, Math.min(Cp, 0.07)), 'on-primary-container': T(0.28, Math.min(Cp, 0.09)),
      secondary: T(0.48, Cs), 'on-secondary': T(1, 0),
      'secondary-container': T(0.92, Cs), 'on-secondary-container': T(0.28, Cs),
      surface: T(0.985, Cn), 'surface-container-lowest': T(1, 0), 'surface-container-low': T(0.965, Cn),
      'surface-container': T(0.945, Cn), 'surface-container-high': T(0.925, Cn), 'surface-container-highest': T(0.905, Cn),
      'surface-variant': T(0.90, Cv), 'on-surface': T(0.23, Cn), 'on-surface-variant': T(0.42, Cv),
      outline: T(0.56, Cv), 'outline-variant': T(0.82, Cv),
      'inverse-surface': T(0.30, Cn), 'inverse-on-surface': T(0.95, Cn), 'inverse-primary': T(0.80, Cp),
    };

    // Corrige até tudo passar (poucas iterações; limite de segurança)
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (const [fg, bg, min, which] of CHECKS) {
        const key = which === 'bg' ? bg : fg;
        const other = which === 'bg' ? fg : bg;
        for (let i = 0; i < 120 && contrast(toneHex(spec[fg]), toneHex(spec[bg])) < min; i++) {
          const otherLight = luminance(toneHex(spec[other])) > 0.18;
          spec[key].L = Math.min(1, Math.max(0, spec[key].L + (otherLight ? -0.01 : 0.01)));
          changed = true;
        }
      }
      if (!changed) break;
    }

    const out = {};
    for (const [k, v] of Object.entries(spec)) out[k] = toneHex(v);
    out.background = out.surface;
    out['on-background'] = out['on-surface'];
    return out;
  }

  const cache = new Map();
  function scheme(theme, mode) {
    const t = withDefaults(theme);
    const seed = t.palette === 'custom' ? t.color : PALETTES[t.palette].seed;
    if (!seed) return null;                              // "padrão": usa as cores do app
    const key = seed + mode;
    if (!cache.has(key)) cache.set(key, buildScheme(seed, mode));
    return cache.get(key);
  }

  // ── Aplicação ────────────────────────────────────────────────────────────
  const cssVars = (obj) => Object.entries(obj).map(([k, v]) => `--md-sys-color-${k}:${v};`).join('');

  function fontVars(theme) {
    const f = FONTS[withDefaults(theme).font];
    return { '--font-brand': f.body, '--font-heading': f.heading, '--md-ref-typeface-brand': f.heading, '--md-ref-typeface-plain': f.body };
  }

  function loadFont(id, doc) {
    const f = FONTS[id];
    if (!f || !f.css || !doc) return;
    const linkId = 'store-font-' + id;
    if (doc.getElementById(linkId)) return;
    const link = doc.createElement('link');
    link.id = linkId;
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${f.css}&display=swap`;
    doc.head.appendChild(link);
  }

  /**
   * Aplica o tema à página inteira. Respeita o tema claro/escuro do visitante e, se ele usa
   * "proteção ocular", mantém as cores quentes dele (preferência de acessibilidade vence).
   * Devolve { catalog, header } para a página montar o layout.
   */
  function apply(theme, doc = root.document) {
    const t = withDefaults(theme);
    let style = doc.getElementById('store-theme-style');
    if (!style) { style = doc.createElement('style'); style.id = 'store-theme-style'; doc.head.appendChild(style); }
    const light = scheme(t, 'light'), dark = scheme(t, 'dark');
    const fonts = Object.entries(fontVars(t)).map(([k, v]) => `${k}:${v};`).join('');
    style.textContent =
      (light ? `:root[data-theme="light"]:not([data-eyecare]),:root:not([data-theme]):not([data-eyecare]){${cssVars(light)}}` +
               `:root[data-theme="dark"]:not([data-eyecare]){${cssVars(dark)}}` : '') +
      `:root{${fonts}}`;
    loadFont(t.font, doc);
    if (root.QrUI && root.QrUI.applyAppearance) root.QrUI.applyAppearance();   // atualiza a cor da barra do sistema
    return { catalog: t.catalog, header: t.header };
  }

  /** Variáveis para aplicar num elemento (prévia do editor). */
  function previewVars(theme, mode) {
    const s = scheme(theme, mode);
    const vars = fontVars(theme);
    if (s) for (const [k, v] of Object.entries(s)) vars['--md-sys-color-' + k] = v;
    return vars;
  }

  // Todas as fontes de uma vez (para o editor mostrar cada opção na própria fonte)
  function loadAllFonts(doc = root.document) { Object.keys(FONTS).forEach((id) => loadFont(id, doc)); }

  const api = {
    PALETTES, FONTS, CATALOGS, HEADERS, DEFAULT,
    sanitize, withDefaults, scheme, apply, previewVars, loadAllFonts,
    // expostos para testes
    _contrast: contrast, _hexToOklch: hexToOklch, _toneHex: toneHex, _CHECKS: CHECKS,
  };
  root.StoreTheme = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
