/* =================================================================
   keys-list.js — lista de chaves PIX salvas (componente reutilizável).
   Usado em Cobrar (escolher quem recebe) e em Minhas chaves (busca e exclusão).
   Depende de ui.js (QrUI) e pix-utils.js (PixUtils).

   mount(container, { onPick(k), selectedId, deletable, onRender(total) })
================================================================= */
(function () {
  'use strict';
  const { keys, KEY_TYPES, initials } = window.PixUtils;
  const UI = window.QrUI;
  const esc = UI.escapeHtml;

  function matches(k, q) {
    if (!q) return true;
    const n = q.toLowerCase();
    return [k.name, k.bank, k.key].some((v) => String(v || '').toLowerCase().includes(n));
  }

  function mount(container, { onPick, selectedId = '', deletable = false, onRender } = {}) {
    let query = '';

    const emptyHtml = () => (query
      ? `<div class="empty">
          <span class="empty__icon"><span class="icon">search_off</span></span>
          <p class="empty__title">Nenhuma chave encontrada</p>
          <p class="empty__text">Nada corresponde a “${esc(query)}”.</p>
        </div>`
      : `<div class="empty">
          <span class="empty__icon"><span class="icon">key</span></span>
          <p class="empty__title">Nenhuma chave cadastrada</p>
          <p class="empty__text">Cadastre uma chave PIX para começar a cobrar.</p>
        </div>`);

    async function remove(k) {
      const ok = await UI.confirm({
        icon: 'delete', title: 'Excluir chave?', body: `${k.name} — ${k.key}`, confirmLabel: 'Excluir', danger: true,
      });
      if (!ok) return;
      keys.remove(k.id);
      render();
      UI.snackbar('Chave excluída', {
        action: 'Desfazer',
        onAction: () => { keys.save([k, ...keys.all()]); render(); },
      });
    }

    function render() {
      const all = keys.all();
      const list = all.filter((k) => matches(k, query));
      container.classList.toggle('card--list', list.length > 0);
      container.innerHTML = !list.length ? emptyHtml() : list.map((k) => {
        const on = k.id === selectedId;
        return `
          <div class="list-item list-item--action list-item--two-line${on ? ' is-selected' : ''}" data-id="${esc(k.id)}">
            <span class="list-item__leading list-item__leading--primary list-item__leading--avatar" aria-hidden="true">${window.Brands.avatar(k.bank, { text: initials(k.name) })}</span>
            <button class="list-item__content list-item__main" type="button"${on ? ' aria-current="true"' : ''}>
              <span class="list-item__headline">${esc(k.name)}</span>
              <span class="list-item__supporting">${[k.bank, `${KEY_TYPES[k.keyType]?.label || k.keyType} ${k.key}`].filter(Boolean).map(esc).join(' · ')}</span>
            </button>
            <span class="list-item__trailing">
              ${deletable ? `<md-icon-button data-delete aria-label="Excluir chave de ${esc(k.name)}"><md-icon>delete</md-icon></md-icon-button>`
                : on ? '<span class="icon icon--filled">check_circle</span>' : ''}
            </span>
          </div>`;
      }).join('');

      container.querySelectorAll('[data-id]').forEach((row) => {
        const k = all.find((x) => x.id === row.dataset.id);
        row.querySelector('.list-item__main').addEventListener('click', () => onPick && onPick(k));
        row.querySelector('[data-delete]')?.addEventListener('click', () => remove(k));
      });
      onRender && onRender(all.length);
    }

    render();
    return { render, search(q) { query = q.trim(); render(); } };
  }

  window.KeysList = { mount };
})();
