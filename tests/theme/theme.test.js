// Testes da aparência da loja: contraste garantido para QUALQUER cor e validação da entrada.
//   node --test tests/theme/theme.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const T = require('../../store-theme.js');

const MODES = ['light', 'dark'];

function checkScheme(s, label) {
  for (const [fg, bg, min] of T._CHECKS) {
    const c = T._contrast(s[fg], s[bg]);
    assert.ok(c >= min - 0.001, `${label}: ${fg} sobre ${bg} = ${c.toFixed(2)}:1 (mínimo ${min})`);
  }
  for (const [k, v] of Object.entries(s)) assert.match(v, /^#[0-9a-f]{6}$/, `${label}: ${k} = ${v}`);
}

test('paletas prontas: todo par de texto ≥ 4,5:1 e bordas ≥ 3:1, no claro e no escuro', () => {
  for (const [id, p] of Object.entries(T.PALETTES)) {
    if (!p.seed) continue;
    for (const m of MODES) checkScheme(T.scheme({ palette: id }, m), `${id}/${m}`);
  }
});

test('cor personalizada: 400 cores aleatórias + casos extremos sempre passam no contraste', () => {
  let seed = 42;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
  const colors = ['#000000', '#ffffff', '#ffff00', '#00ff00', '#00ffff', '#ff00ff', '#ff0000', '#0000ff', '#808080', '#fefefe', '#010101', '#ffeb3b', '#c0ffee'];
  for (let i = 0; i < 400; i++) colors.push('#' + Math.floor(rand() * 0xffffff).toString(16).padStart(6, '0'));
  for (const color of colors) for (const m of MODES) checkScheme(T.scheme({ palette: 'custom', color }, m), `${color}/${m}`);
});

test('a cor escolhida continua reconhecível (mesmo matiz) no primário', () => {
  for (const color of ['#2e7d32', '#c62828', '#6a1b9a', '#ef6c00']) {
    const seedH = T._hexToOklch(color).h;
    const primH = T._hexToOklch(T.scheme({ palette: 'custom', color }, 'light').primary).h;
    const diff = Math.abs(((primH - seedH + 540) % 360) - 180);
    assert.ok(diff < 12, `${color}: matiz mudou ${diff.toFixed(1)}°`);
  }
});

test('"padrão" não substitui as cores do app', () => {
  assert.equal(T.scheme(null, 'light'), null);
  assert.equal(T.scheme({ palette: 'padrao' }, 'dark'), null);
});

test('sanitize: só valores conhecidos; cor só no formato #rrggbb; tudo padrão vira null', () => {
  assert.equal(T.sanitize(null), null);
  assert.equal(T.sanitize({}), null);
  assert.equal(T.sanitize({ palette: 'padrao', font: 'padrao', catalog: 'grade', header: 'centralizado' }), null);
  assert.deepEqual(T.sanitize({ palette: 'verde', font: 'elegante', catalog: 'lista', header: 'capa', extra: 'x' }),
    { palette: 'verde', font: 'elegante', catalog: 'lista', header: 'capa' });
  assert.deepEqual(T.sanitize({ palette: 'custom', color: '#ABCDEF' }), { palette: 'custom', font: 'padrao', catalog: 'grade', header: 'centralizado', color: '#abcdef' });
  // tentativas de injeção de CSS ou valores inesperados
  for (const bad of ['red;}body{display:none', 'url(//evil)', '#fff', 'javascript:alert(1)', '#12345g', 123, null]) {
    assert.equal(T.sanitize({ palette: 'custom', color: bad }), null, String(bad));
  }
  assert.equal(T.sanitize({ palette: '__proto__' }), null);
  assert.equal(T.sanitize({ palette: 'constructor', font: 'toString' }), null);
  assert.deepEqual(T.sanitize({ font: 'moderna', catalog: 'carrossel', header: '<script>' }), { palette: 'padrao', font: 'moderna', catalog: 'grade', header: 'centralizado' });
});

test('prévia: variáveis de cor e de fonte só com valores gerados (nunca o texto do vendedor)', () => {
  const v = T.previewVars({ palette: 'custom', color: '#336699', font: 'classica' }, 'light');
  assert.match(v['--md-sys-color-primary'], /^#[0-9a-f]{6}$/);
  assert.match(v['--font-heading'], /Lora/);
  const evil = T.previewVars({ palette: 'custom', color: 'red;}x{', font: '"; }' }, 'light');
  assert.equal(evil['--md-sys-color-primary'], undefined);
  assert.match(evil['--font-brand'], /Plus Jakarta Sans/);
});
