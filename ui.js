/* =================================================================
   ui.js — comportamento compartilhado por TODAS as telas.
   Deve ser o primeiro script do <head> (aplica o tema antes do
   primeiro paint, evitando "flash" de tema errado).

   API pública: window.QrUI
     loadSettings() / updateSettings(partial)
     snackbar(message, { action, onAction, duration })
     dialog({ title, body, icon, actions:[{label, value, variant}] }) → Promise<value|null>
     confirm({ title, body, confirmLabel, cancelLabel, danger }) → Promise<boolean>
     attachSuggestions(field, getItems, onPick)
     setBeforeBack(fn)   — fn() retorna false p/ cancelar o "voltar"
     goBack()
     escapeHtml(str)
================================================================= */
(function () {
  'use strict';

  // ── Configurações / tema ───────────────────────────────────────
  const SETTINGS_KEY = 'pixkey_settings';
  const defaults = { tema: 'system', eyecare: 'off' };
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function loadSettings() {
    try {
      const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY));
      return stored ? { ...defaults, ...stored } : { ...defaults };
    } catch {
      return { ...defaults };
    }
  }

  function saveSettings(settings) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
  }

  function resolveTheme(tema) {
    if (tema === 'dark' || tema === 'light') return tema;
    return darkQuery.matches ? 'dark' : 'light';
  }

  function applyTheme(tema) {
    document.documentElement.setAttribute('data-theme', resolveTheme(tema));
  }

  function applyEyeCare(mode) {
    const root = document.documentElement;
    const h = new Date().getHours();
    const on = mode === 'on' || (mode === 'night' && (h >= 18 || h < 6));
    on ? root.setAttribute('data-eyecare', mode) : root.removeAttribute('data-eyecare');
  }

  // Sincroniza a cor da barra de status do sistema com a superfície
  function syncThemeColor() {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    const color = getComputedStyle(document.documentElement)
      .getPropertyValue('--md-sys-color-surface').trim();
    if (color) meta.setAttribute('content', color);
  }

  function applyAppearance() {
    const s = loadSettings();
    applyTheme(s.tema);
    applyEyeCare(s.eyecare);
    if (document.readyState !== 'loading') syncThemeColor();
    return s;
  }

  function updateSettings(partial) {
    const next = { ...loadSettings(), ...partial };
    saveSettings(next);
    applyAppearance();
    return next;
  }

  applyAppearance();
  window.addEventListener('pageshow', applyAppearance);
  window.addEventListener('storage', (e) => { if (e.key === SETTINGS_KEY) applyAppearance(); });
  const onSystem = () => { if (loadSettings().tema === 'system') applyAppearance(); };
  darkQuery.addEventListener ? darkQuery.addEventListener('change', onSystem) : darkQuery.addListener(onSystem);

  // Altura real da viewport (barra de endereço móvel)
  function setAppHeight() {
    document.documentElement.style.setProperty('--app-height', window.innerHeight + 'px');
  }
  window.addEventListener('resize', setAppHeight);
  setAppHeight();

  // ── Utilidades ──────────────────────────────────────────────────
  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  // Imagens só entram como data URL de imagem (nunca URL externa, nunca javascript:).
  // Backup, nuvem e lojas de terceiros são dados NÃO confiáveis.
  const IMG_RE = /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
  function safeImageUrl(url) {
    return typeof url === 'string' && url.length <= 400000 && IMG_RE.test(url) ? url : '';
  }
  function imgTag(url, attrs = '') {
    const u = safeImageUrl(url);
    return u ? `<img src="${escapeHtml(u)}" alt=""${attrs ? ' ' + attrs : ''} />` : '';
  }

  function onReady(fn) {
    document.readyState === 'loading'
      ? document.addEventListener('DOMContentLoaded', fn, { once: true })
      : fn();
  }

  // ── Navegação "voltar" ──────────────────────────────────────────
  // Todo botão com [data-nav="back"] volta no histórico; se a tela foi
  // aberta direto (sem histórico do app), vai para data-fallback.
  let beforeBack = null;
  function setBeforeBack(fn) { beforeBack = fn; }

  function goBack(fallback) {
    const btn = document.querySelector('[data-nav="back"]');
    const target = fallback || btn?.dataset.fallback || 'index.html';
    let sameOrigin = false;
    try { sameOrigin = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch {}
    if (sameOrigin && history.length > 1) history.back();
    else location.replace(target);
  }

  function bindBackButtons() {
    document.querySelectorAll('[data-nav="back"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (beforeBack) {
          const ok = await beforeBack();
          if (ok === false) return;
        }
        goBack();
      });
    });
  }

  // ── Navegação principal (abas) ─────────────────────────────────
  // Uso: <nav class="app-nav" data-current="charge"></nav>
  // Para criar uma aba nova, basta adicioná-la aqui.
  const TABS = [
    { id: 'charge',  href: 'index.html',    icon: 'qr_code_2',      label: 'Cobrar' },
    { id: 'shop',    href: 'profile.html',  icon: 'storefront',     label: 'Loja' },
    { id: 'account', href: 'settings.html', icon: 'account_circle', label: 'Conta' },
  ];

  function renderNav() {
    const nav = document.querySelector('nav.app-nav[data-current]');
    if (!nav) return;
    nav.setAttribute('aria-label', 'Navegação principal');
    nav.innerHTML = TABS.map((t) =>
      `<a class="app-nav__item" href="${t.href}"${t.id === nav.dataset.current ? ' aria-current="page"' : ''}>` +
      `<span class="app-nav__indicator"><span class="icon">${t.icon}</span></span>${t.label}</a>`
    ).join('');
  }

  // ── App bar ganha cor ao rolar o conteúdo ──────────────────────
  function bindScrollElevation() {
    const bar = document.querySelector('.app-bar');
    const main = document.querySelector('.app-main');
    if (!bar || !main) return;
    const update = () => bar.classList.toggle('is-scrolled', main.scrollTop > 4);
    main.addEventListener('scroll', update, { passive: true });
    update();
  }

  // ── Painéis expansíveis (.expand) ───────────────────────────────
  function bindExpanders() {
    document.querySelectorAll('.expand').forEach((exp) => {
      const trigger = exp.querySelector(':scope > .list-item');
      if (!trigger) return;
      trigger.setAttribute('aria-expanded', 'false');
      trigger.addEventListener('click', () => {
        const open = !exp.classList.contains('is-open');
        document.querySelectorAll('.expand.is-open').forEach((o) => {
          o.classList.remove('is-open');
          o.querySelector(':scope > .list-item')?.setAttribute('aria-expanded', 'false');
        });
        exp.classList.toggle('is-open', open);
        trigger.setAttribute('aria-expanded', String(open));
      });
      trigger.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); trigger.click(); }
      });
    });
  }

  // Elementos com data-href viram links (list-items não-<a>)
  function bindHrefItems() {
    document.querySelectorAll('[data-href]').forEach((el) => {
      el.addEventListener('click', () => { location.href = el.dataset.href; });
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
      });
    });
  }

  // ── Snackbar ────────────────────────────────────────────────────
  let snackEl = null;
  let snackTimer = null;

  function snackbar(message, opts = {}) {
    const { action, onAction, duration = action ? 6000 : 3000, dismissible = !!action } = opts;
    if (!snackEl) {
      snackEl = document.createElement('div');
      snackEl.className = 'snackbar';
      snackEl.setAttribute('role', 'status');
      snackEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(snackEl);
    }
    snackEl.innerHTML =
      '<span class="snackbar__text"></span>' +
      (action ? '<button class="snackbar__action" type="button"></button>' : '') +
      (dismissible ? '<button class="snackbar__close" type="button" aria-label="Fechar"><span class="icon icon--sm">close</span></button>' : '');
    snackEl.querySelector('.snackbar__text').textContent = message;
    if (action) {
      const a = snackEl.querySelector('.snackbar__action');
      a.textContent = action;
      a.addEventListener('click', () => { hideSnackbar(); onAction && onAction(); });
    }
    snackEl.querySelector('.snackbar__close')?.addEventListener('click', hideSnackbar);

    clearTimeout(snackTimer);
    snackFrame = requestAnimationFrame(() => snackEl.classList.add('is-visible'));
    if (duration > 0) snackTimer = setTimeout(hideSnackbar, duration);
  }

  let snackFrame = 0;
  function hideSnackbar() {
    cancelAnimationFrame(snackFrame);   // escondido antes de aparecer: não reaparece
    clearTimeout(snackTimer);
    snackEl && snackEl.classList.remove('is-visible');
  }

  // ── Dialog (md-dialog com fallback nativo) ──────────────────────
  async function dialog({ title, body, icon, actions = [] }) {
    const defined = await Promise.race([
      customElements.whenDefined('md-dialog').then(() => true),
      new Promise((r) => setTimeout(() => r(false), 1500)),
    ]);

    if (!defined) {
      // Sem Material Web (offline sem cache): fallback simples
      const primary = actions.find((a) => a.variant === 'filled') || actions[actions.length - 1];
      return window.confirm(title + (body ? '\n\n' + body : '')) ? primary?.value ?? true : null;
    }

    return new Promise((resolve) => {
      const dlg = document.createElement('md-dialog');
      dlg.innerHTML =
        (icon ? `<md-icon slot="icon">${escapeHtml(icon)}</md-icon>` : '') +
        `<div slot="headline">${escapeHtml(title)}</div>` +
        `<form slot="content" method="dialog" id="qr-dlg-form">${body ? `<p>${escapeHtml(body)}</p>` : ''}</form>` +
        `<div slot="actions">${actions.map((a, i) => {
          const tag = a.variant === 'filled' ? 'md-filled-button' : 'md-text-button';
          const cls = a.danger ? ' class="btn-danger"' : '';
          return `<${tag} form="qr-dlg-form" value="${i}"${cls}>${escapeHtml(a.label)}</${tag}>`;
        }).join('')}</div>`;
      document.body.appendChild(dlg);
      dlg.addEventListener('closed', () => {
        const idx = parseInt(dlg.returnValue, 10);
        resolve(Number.isNaN(idx) ? null : actions[idx]?.value ?? null);
        dlg.remove();
      });
      requestAnimationFrame(() => dlg.show());
    });
  }

  async function confirm({ title, body, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false, icon }) {
    const res = await dialog({
      title, body, icon,
      actions: [
        { label: cancelLabel, value: false },
        { label: confirmLabel, value: true, variant: danger ? 'text' : 'filled', danger },
      ],
    });
    return res === true;
  }

  // ── Região "live" para leitores de tela ─────────────────────────
  let liveEl = null;
  function announce(text) {
    if (!liveEl) {
      liveEl = document.createElement('div');
      liveEl.className = 'sr-only';
      liveEl.setAttribute('role', 'status');
      liveEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(liveEl);
    }
    liveEl.textContent = '';
    setTimeout(() => { liveEl.textContent = text; }, 30);
  }

  // ── Sugestões (autocomplete) ────────────────────────────────────
  // field: md-outlined-text-field dentro de um .field
  // getItems(value) → [{ label, value, icon }]
  // Teclado: ↓/↑ percorrem as opções, Enter escolhe, Esc fecha. As opções são
  // anunciadas por uma região "live" (o campo é um web component, então o padrão
  // combobox completo não pode ser aplicado ao <input> interno).
  let suggestSeq = 0;
  function attachSuggestions(field, getItems, onPick) {
    const wrap = field.closest('.field') || field.parentElement;
    const list = document.createElement('ul');
    const listId = 'suggest-' + (++suggestSeq);
    list.className = 'suggestions';
    list.id = listId;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Sugestões');
    list.hidden = true;
    wrap.appendChild(list);

    let items = [];
    let active = -1;

    function setActive(i) {
      active = i;
      list.querySelectorAll('li').forEach((li, idx) => {
        const on = idx === i;
        li.classList.toggle('is-active', on);
        li.setAttribute('aria-selected', String(on));
        if (on) li.scrollIntoView({ block: 'nearest' });
      });
      if (i >= 0 && items[i]) announce(`${items[i].label}, opção ${i + 1} de ${items.length}`);
    }

    function close() {
      list.hidden = true;
      active = -1;
    }

    function pick(i) {
      const it = items[i];
      if (!it) return;
      close();
      onPick(it);
    }

    function render() {
      items = getItems(field.value || '') || [];
      active = -1;
      if (!items.length) { close(); return; }
      list.innerHTML = items.map((it, i) =>
        `<li class="list-item list-item--action" role="option" id="${listId}-${i}" aria-selected="false" data-i="${i}">
           <span class="list-item__leading list-item__leading--plain" aria-hidden="true">${it.html || `<span class="icon">${escapeHtml(it.icon || 'search')}</span>`}</span>
           <span class="list-item__content"><span class="list-item__headline">${escapeHtml(it.label)}</span></span>
         </li>`).join('');
      list.hidden = false;
      announce(`${items.length} ${items.length === 1 ? 'sugestão' : 'sugestões'}. Use as setas para cima e para baixo e Enter para escolher.`);
      list.querySelectorAll('li').forEach((li) => {
        li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(+li.dataset.i); });
      });
    }

    field.addEventListener('input', render);
    field.addEventListener('focus', () => { if (field.value) render(); });
    field.addEventListener('blur', () => setTimeout(close, 150));
    field.addEventListener('keydown', (e) => {
      if (list.hidden || !items.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((active + 1) % items.length); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active <= 0 ? items.length - 1 : active - 1); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); e.stopPropagation(); pick(active); }
      else if (e.key === 'Escape') { e.stopPropagation(); close(); }
    });
    return { close, render };
  }

  // ── Instalação PWA ──────────────────────────────────────────────
  let deferredInstall = null;
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  function setInstallVisible(v) {
    document.querySelectorAll('[data-install]').forEach((el) => { el.hidden = !v; });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    if (!isStandalone) onReady(() => setInstallVisible(true));
  });
  window.addEventListener('appinstalled', () => { deferredInstall = null; setInstallVisible(false); });

  function bindInstall() {
    setInstallVisible(!!deferredInstall && !isStandalone);
    document.querySelectorAll('[data-install]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!deferredInstall) return;
        deferredInstall.prompt();
        const { outcome } = await deferredInstall.userChoice;
        deferredInstall = null;
        if (outcome === 'accepted') setInstallVisible(false);
      });
    });
  }

  // ── Service Worker + aviso de atualização ──────────────────────
  let swReg = null;

  function applyUpdate() {
    if (swReg && swReg.waiting) swReg.waiting.postMessage({ type: 'SKIP_WAITING' });
    else location.reload();
  }

  function notifyUpdate() {
    snackbar('Nova versão disponível', { action: 'Atualizar', onAction: applyUpdate, duration: 0, dismissible: true });
  }

  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      swReg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) notifyUpdate();
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw && nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) notifyUpdate();
        });
      });
    }).catch((err) => console.warn('[QR PIX] SW:', err));

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!refreshing) { refreshing = true; location.reload(); }
    });
  }

  // ── Acessibilidade: ícones de ligadura e "pular para o conteúdo" ──
  // <span class="icon">chevron_right</span> seria lido em voz alta pelo leitor de tela.
  function hideIcons(root) {
    if (root.matches && root.matches('.icon:not([aria-hidden])')) root.setAttribute('aria-hidden', 'true');
    root.querySelectorAll && root.querySelectorAll('.icon:not([aria-hidden])').forEach((e) => e.setAttribute('aria-hidden', 'true'));
  }
  function watchIcons() {
    hideIcons(document);
    new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) hideIcons(n); })))
      .observe(document.body, { childList: true, subtree: true });
  }

  function addSkipLink() {
    const main = document.querySelector('main');
    if (!main) return;
    if (!main.id) main.id = 'conteudo';
    main.setAttribute('tabindex', '-1');
    const a = document.createElement('a');
    a.className = 'skip-link';
    a.href = '#' + main.id;
    a.textContent = 'Pular para o conteúdo';
    a.addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
    document.body.insertBefore(a, document.body.firstChild);
  }

  // ── Boot ────────────────────────────────────────────────────────
  onReady(() => {
    addSkipLink();
    watchIcons();
    syncThemeColor();
    renderNav();
    bindBackButtons();
    bindScrollElevation();
    bindExpanders();
    bindHrefItems();
    bindInstall();
  });
  document.readyState === 'complete' ? registerSW() : window.addEventListener('load', registerSW, { once: true });

  window.QrUI = {
    SETTINGS_KEY, loadSettings, saveSettings, updateSettings,
    applyTheme, applyEyeCare, applyAppearance,
    snackbar, hideSnackbar, dialog, confirm,
    attachSuggestions, setBeforeBack, goBack, escapeHtml, onReady, safeImageUrl, imgTag, announce,
  };
  // Compatibilidade com código antigo
  window.PixKeyUI = window.QrUI;
})();
