// node --test tests/qr-styles/
const test = require('node:test');
const assert = require('node:assert');
const S = require('../../qr-styles.js');
const FG = ['dotsColor', 'cornerSqColor', 'cornerDotColor'];

test('modelos usam só formatos conhecidos e cores legíveis', () => {
  for (const [id, { style }] of Object.entries(S.MODELS)) {
    assert.ok(style.dotsType in S.DOTS && style.cornerSqType in S.CORNERS && style.cornerDotType in S.CENTERS, id);
    FG.forEach((k) => assert.ok(S.contrast(style[k], style.bgColor) >= 4.5, `${id} ${k}`));
    assert.strictEqual(S.readability(style), 'ok', id);
    assert.strictEqual(S.matchModel(style), id);
  }
});

test('o estilo padrão do app é reconhecido como Clássico', () => {
  assert.strictEqual(S.matchModel({ ...S.MODELS.classico.style, cornerSqType: '', cornerDotType: '' }), 'classico');
  assert.strictEqual(S.matchModel({ ...S.MODELS.suave.style, cornerSqType: '' }), '');
});

test('código claro em fundo escuro é invertido, sem perder as cores', () => {
  const f = S.fixColors({ dotsColor: '#ffffff', cornerSqColor: '#ffffff', cornerDotColor: '#ffffff', bgColor: '#000000' });
  assert.deepStrictEqual([f.dotsColor, f.bgColor], ['#000000', '#ffffff']);
});

test('avisa sobre cores ilegíveis e invertidas', () => {
  const base = S.MODELS.classico.style;
  assert.strictEqual(S.readability({ ...base, dotsColor: '#ffffff' }), 'low');
  assert.strictEqual(S.readability({ ...base, cornerDotColor: '#ffee00' }), 'low');
  const inv = { ...base, bgColor: '#000000', dotsColor: '#ffffff', cornerSqColor: '#ffffff', cornerDotColor: '#ffffff' };
  assert.strictEqual(S.readability(inv), 'inverted');
});

test('corrigir cores sempre resulta em código legível', () => {
  for (const bg of ['#ffffff', '#000000', '#808080', '#ffee00', '#0000ff']) {
    for (const c of ['#ffffff', '#000000', '#ffee00', '#00ff00', '#808080', '#ff0000']) {
      const f = S.fixColors({ dotsColor: c, cornerSqColor: c, cornerDotColor: c, bgColor: bg });
      assert.strictEqual(S.readability(f), 'ok', `${c} em ${bg}`);
      assert.match(f.dotsColor, /^#[0-9a-f]{6}$/);
    }
  }
});
