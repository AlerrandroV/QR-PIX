// Modo de teste dos pagamentos: só liga por link, só no aparelho, e nunca com endereço vindo do link.
//   node --test tests/payments/payments-config.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = fs.readFileSync(path.join(__dirname, '../../payments-config.js'), 'utf8');
const WORKER = /^WORKER_ORIGIN = "(.+)"/m.exec(fs.readFileSync(path.join(__dirname, '../../payments/wrangler.toml'), 'utf8'))[1];

function load(search, store = new Map(), preset) {
  const window = preset ? { QRPIX_PAYMENTS_API: preset } : {};
  const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  vm.runInNewContext(SRC, { window, localStorage, location: { search }, URLSearchParams, document: { addEventListener() {} } });
  return window.QRPIX_PAYMENTS_API;
}

test('sem o link, os pagamentos continuam desligados', () => {
  assert.equal(load(''), '');
  assert.equal(load('?pagamentos=1'), '');
  assert.equal(load('?payments=connected'), '');
});

test('o link liga, continua ligado nas outras páginas e "off" desliga', () => {
  const store = new Map();
  assert.equal(load('?pagamentos=teste', store), WORKER);
  assert.equal(load('', store), WORKER);
  assert.equal(load('?payments=connected', store), WORKER);
  assert.equal(load('?pagamentos=off', store), '');
  assert.equal(load('', store), '');
});

test('o link não consegue escolher o endereço do servidor', () => {
  assert.equal(load('?pagamentos=https://malicioso.example'), '');
  assert.equal(load('?pagamentos=teste&api=https://malicioso.example'), WORKER);
});

test('endereço oficial preenchido tem prioridade', () => {
  assert.equal(load('?pagamentos=teste', new Map(), 'https://oficial.example'), 'https://oficial.example');
});
