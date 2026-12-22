/* =================================================================
   qr-styles.js — modelos prontos de QR Code e desenhos minimalistas
   dos formatos (window.QrStyles). Sem dependências: também roda no Node.

   Os desenhos são SVG próprios, leves, que imitam as regras do
   qr-code-styling (cantos arredondam só onde não há ponto vizinho).
================================================================= */
(function (root) {
  'use strict';

  const DOTS = {
    square: 'Quadrado', rounded: 'Arredondado', 'extra-rounded': 'Fluido',
    dots: 'Bolinhas', classy: 'Folha', 'classy-rounded': 'Folha suave',
  };
  const CORNERS = { '': 'Igual aos pontos', square: 'Quadrado', 'extra-rounded': 'Arredondado', dot: 'Círculo' };
  const CENTERS = { '': 'Igual aos pontos', square: 'Quadrado', dot: 'Círculo' };

  // Todos com contraste ≥ 4,5:1 e pontos escuros em fundo claro (o que os leitores esperam)
  const m = (label, dotsType, cornerSqType, cornerDotType, dots, corner = dots, center = corner, bg = '#ffffff') => ({
    label,
    style: { dotsType, cornerSqType, cornerDotType, dotsColor: dots, cornerSqColor: corner, cornerDotColor: center, bgColor: bg },
  });
  const MODELS = {
    classico:  m('Clássico',  'square', 'square', 'square', '#000000'),
    suave:     m('Suave',     'rounded', 'extra-rounded', 'dot', '#1f2937'),
    oceano:    m('Oceano',    'extra-rounded', 'extra-rounded', 'dot', '#006493', '#003f5e'),
    bolinhas:  m('Bolinhas',  'dots', 'dot', 'dot', '#5b21b6', '#5b21b6', '#9d174d'),
    folha:     m('Folha',     'classy', 'extra-rounded', 'square', '#1b5e20', '#1b5e20', '#4d7c0f'),
    cafe:      m('Café',      'rounded', 'extra-rounded', 'dot', '#4e342e', '#4e342e', '#9a3412', '#fff8ef'),
    doce:      m('Doce',      'dots', 'extra-rounded', 'dot', '#ad1457', '#6d1240', '#ad1457', '#fff3f7'),
    urbano:    m('Urbano',    'classy-rounded', 'square', 'square', '#111827', '#b91c1c', '#111827'),
    laranja:   m('Laranja',   'extra-rounded', 'extra-rounded', 'dot', '#b23c00', '#7c2d12', '#b23c00'),
  };

  /** Id do modelo igual ao estilo atual, ou '' (logo, margem e resistência não contam). */
  function matchModel(cfg) {
    // "Igual aos pontos" com pontos quadrados é o mesmo desenho de "Quadrado"
    const val = (k) => String(cfg[k] || (cfg.dotsType === 'square' ? 'square' : '')).toLowerCase();
    return Object.keys(MODELS).find((id) => Object.entries(MODELS[id].style).every(([k, v]) => val(k) === v)) || '';
  }

  // Último estilo próprio (fora dos modelos): fica guardado para dar para voltar a ele
  const MINE = 'pixkey_qr_mine';
  const LOOK = Object.keys(MODELS.classico.style);
  const look = (cfg) => Object.fromEntries(LOOK.map((k) => [k, cfg[k]]));
  function rememberMine(cfg) {
    if (matchModel(cfg)) return;
    try { localStorage.setItem(MINE, JSON.stringify(look(cfg))); } catch {}
  }
  function mine() {
    try {
      const raw = JSON.parse(localStorage.getItem(MINE));
      return raw ? look(root.PixUtils.qrSettings.sanitize(raw)) : null;
    } catch { return null; }
  }

  // ── Desenho ───────────────────────────────────────────────────
  // Quadrado 1×1 em (x,y) com raios por canto: superior-esq., superior-dir., inferior-dir., inferior-esq.
  function cell(x, y, [a, b, c, d]) {
    return `M${x + a} ${y}H${x + 1 - b}` + (b ? `A${b} ${b} 0 0 1 ${x + 1} ${y + b}` : '') +
      `V${y + 1 - c}` + (c ? `A${c} ${c} 0 0 1 ${x + 1 - c} ${y + 1}` : '') +
      `H${x + d}` + (d ? `A${d} ${d} 0 0 1 ${x} ${y + 1 - d}` : '') +
      `V${y + a}` + (a ? `A${a} ${a} 0 0 1 ${x + a} ${y}` : '') + 'Z';
  }

  function modules(rows, type, ox = 0, oy = 0) {
    const on = (x, y) => rows[y]?.[x] === '#';
    let d = '';
    rows.forEach((row, y) => [...row].forEach((c, x) => {
      if (c !== '#') return;
      const L = on(x - 1, y), R = on(x + 1, y), T = on(x, y - 1), B = on(x, y + 1);
      const n = L + R + T + B;
      let r = [0, 0, 0, 0];
      const big = n === 2 ? 1 : 0.5;    // curva cheia nas quinas dos estilos "fluidos"
      if (type === 'dots') r = [0.5, 0.5, 0.5, 0.5];
      else if (type === 'rounded' || type === 'extra-rounded') {
        const k = type === 'rounded' ? 0.5 : big;
        r = [!L && !T, !R && !T, !R && !B, !L && !B].map((v) => (v ? k : 0));
      } else if (type === 'classy' || type === 'classy-rounded') {
        const k = type === 'classy' ? 0.5 : big;
        r = [!L && !T ? k : 0, 0, !R && !B ? k : 0, 0];
      }
      d += cell(x + ox, y + oy, r);
    }));
    return d;
  }

  const RING = ['#######', '#     #', '#     #', '#     #', '#     #', '#     #', '#######'];
  const CORE = ['###', '###', '###'];

  function ring(x, y, cfg, color) {
    const t = cfg.cornerSqType;
    if (!t) return `<path fill="${color}" d="${modules(RING, cfg.dotsType, x, y)}"/>`;
    if (t === 'dot') return `<circle cx="${x + 3.5}" cy="${y + 3.5}" r="3" fill="none" stroke="${color}"/>`;
    return `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="${t === 'extra-rounded' ? 2 : 0}" fill="none" stroke="${color}"/>`;
  }
  function core(x, y, cfg, color) {
    const t = cfg.cornerDotType;
    if (!t) return `<path fill="${color}" d="${modules(CORE, cfg.dotsType, x + 2, y + 2)}"/>`;
    if (t === 'dot') return `<circle cx="${x + 3.5}" cy="${y + 3.5}" r="1.5" fill="${color}"/>`;
    return `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="${color}"/>`;
  }
  const svg = (w, h, body) => `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false">${body}</svg>`;

  // Trecho com ponto isolado, linha, quina e bloco: mostra bem a diferença entre os formatos
  const SAMPLE = ['## # ', ' # ##', '#    ', '## ##', ' ### '];
  const dotsSvg = (type) => svg(5, 5, `<path fill="currentColor" d="${modules(SAMPLE, type)}"/>`);
  const cornerSvg = (type, cfg) => svg(7, 7, ring(0, 0, { ...cfg, cornerSqType: type }, 'currentColor') +
    `<g opacity=".25">${core(0, 0, { cornerDotType: 'square' }, 'currentColor')}</g>`);
  const centerSvg = (type, cfg) => svg(7, 7, `<g opacity=".25">${ring(0, 0, { cornerSqType: 'square' }, 'currentColor')}</g>` +
    core(0, 0, { ...cfg, cornerDotType: type }, 'currentColor'));

  // QR em miniatura: três cantos e poucos pontos
  const MINI = [
    '        #        ', '         #       ', '        ##       ', '                 ', '         #       ', '        #        ', '        ##       ',
    '                 ',
    ' ## # ## ## # ## ', '#  ##  #   ##  # ',
    '         ##  # ##', '        #   ##   ', '         # # #  #', '        ##    ## ', '           ## #  ', '        # #   ###', '         ## # #  ',
  ];
  function miniSvg(style) {
    const eyes = [[0, 0], [10, 0], [0, 10]];
    return svg(21, 21, `<rect width="21" height="21" fill="${style.bgColor}"/><g transform="translate(2 2)">` +
      `<path fill="${style.dotsColor}" d="${modules(MINI, style.dotsType)}"/>` +
      eyes.map(([x, y]) => ring(x, y, style, style.cornerSqColor) + core(x, y, style, style.cornerDotColor)).join('') + '</g>');
  }

  // ── Leitura: contraste entre o código e o fundo ───────────────
  function luminance(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  }
  const FG = ['dotsColor', 'cornerSqColor', 'cornerDotColor'];
  const MIN = 3;   // abaixo disso, câmeras simples começam a falhar

  /** 'ok' | 'inverted' (código mais claro que o fundo) | 'low' (pouco contraste) */
  function readability(cfg) {
    const bg = luminance(cfg.bgColor);
    if (FG.some((k) => contrast(cfg[k], cfg.bgColor) < MIN)) return 'low';
    return FG.some((k) => luminance(cfg[k]) > bg) ? 'inverted' : 'ok';
  }
  /** Mantém o tom das cores e corrige só o necessário para o código ser lido. */
  function fixColors(cfg) {
    const out = { ...cfg };
    // Código claro em fundo escuro: inverter preserva as duas cores escolhidas
    if (luminance(cfg.dotsColor) > luminance(cfg.bgColor)) {
      out.bgColor = cfg.dotsColor;
      for (const k of FG) if (luminance(cfg[k]) > luminance(cfg.bgColor)) out[k] = cfg.bgColor;
    }
    if (luminance(out.bgColor) < 0.6) out.bgColor = '#ffffff';
    for (const k of FG) {
      let rgb = [1, 3, 5].map((i) => parseInt(out[k].slice(i, i + 2), 16));
      const hex = () => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
      while (contrast(hex(), out.bgColor) < 4.5) rgb = rgb.map((v) => v * 0.92);
      out[k] = hex();
    }
    return out;
  }

  const api = { DOTS, CORNERS, CENTERS, MODELS, matchModel, rememberMine, mine, dotsSvg, cornerSvg, centerSvg, miniSvg, contrast, readability, fixColors };
  root.QrStyles = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
