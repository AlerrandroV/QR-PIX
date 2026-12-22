// node --test tests/brands/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../../brands.js');
const dir = path.join(__dirname, '../../icons');

test('cada banco tem um arquivo, e cada arquivo tem um banco', () => {
  const files = fs.readdirSync(path.join(dir, 'banks')).map((f) => f.replace('.svg', '')).sort();
  assert.deepStrictEqual(files, Object.keys(B.BANKS).sort());
});

test('os SVGs não têm script nem referência externa', () => {
  for (const sub of ['banks', 'brands']) for (const f of fs.readdirSync(path.join(dir, sub))) {
    const s = fs.readFileSync(path.join(dir, sub, f), 'utf8');
    assert.doesNotMatch(s, /<script|foreignObject|\son\w+=|href="(?!#)|url\((?!#)/i, f);
  }
});

test('nenhum apelido aponta para dois bancos', () => {
  for (const [id, names] of Object.entries(B.BANKS)) for (const n of names) assert.strictEqual(B.bank(n), id, n);
});

test('reconhece variações comuns', () => {
  const cases = { itau: ['Itaú', 'ITAU UNIBANCO S.A.', 'Banco Itaú'], bancodobrasil: ['BB', 'banco do brasil s/a'], inter: ['Inter', 'banco inter'], nubank: ['nubank', 'Nu Pagamentos S.A.'], caixa: ['Caixa'], pagbank: ['PagBank', 'PagSeguro'], c6bank: ['C6', 'C6 Bank'] };
  for (const [id, list] of Object.entries(cases)) list.forEach((n) => assert.strictEqual(B.bank(n), id, n));
});

test('na dúvida, não mostra logo', () => {
  for (const n of ['', null, 'Interbolsa', 'Banco', 'Nubanco da Esquina', 'Cooperativa XPTO', 'constructor', '__proto__']) assert.strictEqual(B.bank(n), '');
});

test('a reserva é escapada', () => {
  assert.ok(!B.avatar('Outro', { text: '<img src=x onerror=1>' }).includes('<'));
  assert.ok(!B.avatar('Nubank', { text: '"><script>' }).includes('<script'));
});
