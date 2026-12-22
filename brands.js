/* =================================================================
   brands.js — logos de instituições financeiras e marcas (window.Brands)
   Arquivos em icons/banks e icons/brands (origem e licenças: icons/LEIAME.md).

     bank(nome)            → id do logo, ou '' quando não há certeza
     avatar(nome, reserva) → HTML do logo do banco; reserva: { text } ou { icon }
     icon(marca)           → <span> colorido; icon(marca, { mono, slot })
     searchNames(texto)    → nomes cujo apelido combina (ex.: "bb", "roxinho")

   O nome do banco é texto livre: só vale correspondência exata com o nome
   ou um apelido conhecido. Logo errado é pior que nenhum.
================================================================= */
(function (root) {
  'use strict';

  // id do arquivo: [nome exibido no app, ...apelidos]
  const BANKS = {
    bancodobrasil: ['Banco do Brasil', 'bb'], bradesco: ['Bradesco'], caixa: ['Caixa Econômica Federal', 'caixa', 'caixa economica', 'cef', 'caixa tem'],
    itau: ['Itaú Unibanco', 'itau', 'unibanco'], santander: ['Santander', 'santander brasil'], safra: ['Banco Safra'], btgpactual: ['BTG Pactual', 'btg'],
    pan: ['Banco Pan'], inter: ['Banco Inter'], c6bank: ['C6 Bank', 'c6'], original: ['Banco Original'], bv: ['Banco BV', 'banco votorantim', 'votorantim'],
    bmg: ['Banco BMG'], mercantil: ['Banco Mercantil do Brasil', 'mercantil'], daycoval: ['Banco Daycoval'], fibra: ['Banco Fibra'], abcbrasil: ['Banco ABC Brasil', 'abc'],
    banestes: ['Banestes'], banrisul: ['Banrisul'], brb: ['BRB (Banco de Brasília)', 'brb', 'banco de brasilia'], bancodaamazonia: ['Banco da Amazônia', 'basa'],
    bancodonordeste: ['Banco do Nordeste', 'bnb'], citibank: ['Citibank', 'citi'], bnpparibas: ['Banco BNP Paribas Brasil', 'bnp', 'bnp paribas'], inbursa: ['Banco Inbursa'],
    topazio: ['Banco Topázio'], bari: ['Banco Bari'], digio: ['Banco Digio'], bancomaster: ['Banco Master'], industrialdobrasil: ['Banco Industrial do Brasil', 'bib'],
    paulista: ['Banco Paulista'], pine: ['Banco Pine'], vrbeneficios: ['Banco VR', 'vr beneficios'], sofisa: ['Banco Sofisa', 'sofisa direto'], bs2: ['Banco BS2'],
    sicredi: ['Sicredi'], sicoob: ['Sicoob', 'bancoob'], cresol: ['Cresol'], unicred: ['Unicred'], ailos: ['Ailos', 'viacredi'], nubank: ['Nubank', 'nu', 'nu pagamentos', 'roxinho'],
    neon: ['Neon'], picpay: ['PicPay', 'picpay bank'], mercadopago: ['Mercado Pago', 'mercadopago', 'mercado livre'], pagbank: ['PagBank (PagSeguro)', 'pagbank', 'pagseguro'],
    next: ['Next'], agibank: ['Agibank', 'agi'], xp: ['XP Investimentos', 'xp'], mercadobitcoin: ['Mercado Bitcoin'], wise: ['Wise', 'wise brasil ip', 'transferwise'],
    revolut: ['Revolut'], asaas: ['Asaas'], celcoin: ['Celcoin'], iugu: ['Iugu'], efibank: ['Efí', 'efi bank', 'gerencianet'], dock: ['Dock'], stone: ['Stone'],
    recargapay: ['RecargaPay'], cora: ['Cora'], infinitepay: ['InfinitePay', 'infinite pay', 'cloudwalk'], '99pay': ['99Pay', '99'], willbank: ['Will Bank', 'will'],
    banpara: ['Banpará'], banese: ['Banese'], ton: ['Ton'], ifoodpago: ['iFood Pago', 'ifood'], magalupay: ['MagaluPay', 'magalu'], porto: ['Porto Bank', 'porto', 'porto seguro'],
    rico: ['Rico'], nomad: ['Nomad'], tribanco: ['Tribanco'], ngcash: ['NG.CASH', 'ng cash'], uniprime: ['Uniprime'], sisprime: ['Sisprime'], credisis: ['CrediSIS'],
    rendimento: ['Banco Rendimento'], digimais: ['Banco Digimais'], pagarme: ['Pagar.me', 'pagarme'], bmp: ['BMP'], qitech: ['QI Tech', 'qi'], starkbank: ['Stark Bank'],
    omiecash: ['Omie.CASH', 'omie cash', 'omie'], contaazul: ['Conta Azul'], zema: ['Zema'], zrobank: ['Zro Bank', 'zro'], carrefour: ['Banco Carrefour', 'banco csf', 'csf'],
    bitso: ['Bitso'], warren: ['Warren'], transfeera: ['Transfeera'], bankly: ['Bankly'],
  };

  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[().,\-/&]/g, ' ').replace(/\bs ?a\b\s*$/, '').replace(/\s+/g, ' ').trim();
  const index = new Map();
  for (const [id, names] of Object.entries(BANKS)) {
    for (const n of names.map(norm)) {
      index.set(n, id);
      if (n.startsWith('banco ') && !/^banco d[aeo]s? /.test(n)) index.set(n.slice(6), id);   // "Banco Inter" = "Inter"
    }
  }
  function bank(name) {
    const n = norm(name);
    return index.get(n) || index.get(n.replace(/^banco /, '')) || '';
  }
  const names = () => Object.values(BANKS).map((v) => v[0]);
  function searchNames(q) {
    const n = norm(q);
    return n ? Object.values(BANKS).filter((v) => v.some((x) => norm(x).startsWith(n))).map((v) => v[0]) : [];
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const spare = ({ text = '', icon: symbol = '' }) => (symbol ? `<span class="icon">${esc(symbol)}</span>` : esc(text));
  /** Logo do banco; sem logo (ou se o arquivo não carregar), mostra a reserva. */
  function avatar(name, fallback = {}) {
    const id = bank(name);
    return id ? `<img class="bank-logo" src="icons/banks/${id}.svg" alt="" data-spare="${esc(spare(fallback))}" />` : spare(fallback);
  }
  function icon(brand, { mono = false, slot = '' } = {}) {
    const url = `icons/brands/${brand}${mono ? '-mono' : ''}.svg`;
    return `<span class="brand-icon${mono ? ' brand-icon--mono' : ''}" ${slot ? `slot="${slot}" ` : ''}style="--brand:url(${url})" aria-hidden="true"></span>`;
  }

  if (root.document) {
    // Eventos de erro de imagem não sobem: escuta na captura
    root.document.addEventListener('error', (e) => {
      if (e.target.matches?.('img.bank-logo[data-spare]')) e.target.outerHTML = e.target.dataset.spare;
    }, true);
  }

  const api = { BANKS, bank, names, searchNames, avatar, icon };
  root.Brands = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
