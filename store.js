/* =================================================================
   store.js — página pública da loja (visão do cliente)
     store.html?u=usuario   → loja publicada (busca no backend)
     store.html?preview=1   → pré-visualização local do vendedor
================================================================= */
(async function () {
  'use strict';
  const UI = window.QrUI;
  const D = window.QrData;
  const { formatCurrency } = window.PixUtils;
  const esc = UI.escapeHtml;
  const $ = (id) => document.getElementById(id);

  const qp = new URLSearchParams(location.search);
  const preview = qp.has('preview');
  // Só aceita um @ válido: o resto nem chega ao servidor
  const rawUser = (qp.get('u') || '').trim().toLowerCase();
  const username = /^[a-z0-9_.]{3,20}$/.test(rawUser) ? rawUser : '';

  function showState(icon, title, text, action) {
    $('state').hidden = false;
    $('state').innerHTML = `<div class="empty">
      <span class="empty__icon"><span class="icon">${icon}</span></span>
      <h1 class="empty__title">${esc(title)}</h1>
      ${text ? `<p class="empty__text">${esc(text)}</p>` : ''}
      ${action || ''}
    </div>`;
  }

  // ── Carregar dados ────────────────────────────────────────────
  let data = null;
  try {
    if (preview) {
      const profile = await D.profile.get();
      if (!profile?.name) {
        showState('storefront', 'Você ainda não tem uma loja', 'Crie seu perfil para montar o catálogo.',
          '<md-filled-tonal-button href="create-profile.html">Criar loja</md-filled-tonal-button>');
        return;
      }
      data = { profile, products: await D.products.all() };
    } else if (username) {
      data = await D.fetchPublicStore(username);
    }
  } catch (err) {
    console.warn(err);
    showState('cloud_off', 'Não foi possível carregar a loja', 'Verifique sua conexão e tente novamente.',
      '<md-filled-tonal-button onclick="location.reload()">Tentar de novo</md-filled-tonal-button>');
    return;
  }
  if (!data) {
    showState('search_off', 'Loja não encontrada', username ? `Não existe uma loja publicada como @${username}.` : 'Link incompleto.');
    return;
  }

  const { profile: p, products } = data;
  // Aparência escolhida pelo vendedor (validada de novo aqui: o dado vem da nuvem)
  const look = window.StoreTheme.apply(p.theme);
  const visible = products.filter((x) => preview || x.name);
  const whats = D.whatsappLink(p.whatsapp);
  const insta = D.instagramLink(p.instagram);
  const canPix = !!(p.pixKey && p.keyType);
  // Pagamento online (Mercado Pago, confirmado por webhook): só se o vendedor ativou e o servidor está configurado
  const canOnline = p.acceptsOnline === true && !!p.username && window.Payments.enabled();

  // ── Cabeçalho da loja ─────────────────────────────────────────
  document.title = `${p.name} — QR PIX`;
  $('state').hidden = true;
  $('hero').hidden = false;
  if (look.header !== 'centralizado') $('hero').classList.add('hero--' + look.header);
  $('powered').hidden = preview;
  // Canal de denúncia: abre o e-mail do responsável já com a loja identificada
  $('report-link').setAttribute('href', 'mailto:v.alerrandro.t@gmail.com?subject=' +
    encodeURIComponent('Denúncia de loja @' + (p.username || '')) +
    '&body=' + encodeURIComponent('Loja: ' + D.storeUrl(p.username || '') + '\n\nMotivo da denúncia:\n'));
  $('preview-banner').hidden = !preview;
  $('btn-back').hidden = !preview;
  $('brand').hidden = preview;
  $('preview-title').hidden = !preview;
  $('btn-share').hidden = preview && !p.published;

  $('s-avatar').innerHTML = UI.imgTag(p.avatarDataUrl) || '<span class="icon">storefront</span>';
  $('s-name').textContent = p.name;
  $('s-username').textContent = p.username ? '@' + p.username : '';
  $('s-bio').hidden = !p.bio;
  $('s-bio').textContent = p.bio || '';
  $('s-city').hidden = !p.city;
  $('s-city').lastElementChild.textContent = p.city || '';
  $('s-contacts').innerHTML = [
    whats && `<md-filled-tonal-button href="${esc(whats)}" target="_blank">${window.Brands.icon('whatsapp', { slot: 'icon' })}WhatsApp</md-filled-tonal-button>`,
    insta && `<md-filled-tonal-button href="${esc(insta)}" target="_blank">${window.Brands.icon('instagram', { slot: 'icon' })}Instagram</md-filled-tonal-button>`,
  ].filter(Boolean).join('');

  // ── Rodapé: ação principal = falar com o vendedor ─────────────
  $('footer').hidden = !(whats || insta || canPix);
  $('btn-contact').hidden = !(whats || insta);
  $('btn-contact-label').textContent = whats ? 'Chamar no WhatsApp' : 'Abrir Instagram';
  $('btn-contact').insertAdjacentHTML('afterbegin', window.Brands.icon(whats ? 'whatsapp' : 'instagram', { mono: true, slot: 'icon' }));
  $('btn-contact').addEventListener('click', () => window.open(whats || insta, '_blank', 'noopener'));
  $('btn-pix').hidden = !canPix;
  if (!(whats || insta)) $('btn-pix').classList.remove('app-footer__secondary');

  function payLink(cents) {
    const params = new URLSearchParams({
      bank: p.bank || '', name: p.name, keyType: p.keyType, key: p.pixKey,
      value: String(cents || 0), city: p.city || '', store: p.username || '',
    });
    return 'generate-qr-pix.html?' + params;
  }
  $('btn-pix').addEventListener('click', () => { location.href = payLink(0); });

  // ── Catálogo ──────────────────────────────────────────────────
  $('sec-products').hidden = false;
  $('s-count').textContent = visible.length ? `${visible.length} ${visible.length === 1 ? 'item' : 'itens'}` : '';
  const grid = $('grid');
  if (look.catalog !== 'grade') grid.classList.add('product-grid--' + look.catalog);
  if (!visible.length) {
    grid.outerHTML = `<div class="card"><div class="empty">
      <span class="empty__icon"><span class="icon">inventory_2</span></span>
      <p class="empty__title">Catálogo em breve</p>
      <p class="empty__text">${whats || insta ? 'Fale com a loja para saber o que está disponível.' : ''}</p></div></div>`;
  } else {
    grid.innerHTML = visible.map((x, i) => {
      const off = x.available === false;
      return `<button class="product-card${off ? ' is-unavailable' : ''}" type="button" data-i="${i}">
        ${off ? '<span class="badge">Esgotado</span>' : ''}
        <span class="product-card__media">${UI.imgTag(x.imageDataUrl, 'loading="lazy"') || '<span class="icon">image</span>'}</span>
        <span class="product-card__body">
          <span class="product-card__name">${esc(x.name)}</span>
          ${x.priceCents
            ? `<span class="product-card__price">${formatCurrency(x.priceCents)}</span>`
            : '<span class="product-card__price product-card__price--muted">Sob consulta</span>'}
        </span>
      </button>`;
    }).join('');
    grid.querySelectorAll('.product-card').forEach((el) => {
      el.addEventListener('click', () => openProduct(visible[+el.dataset.i]));
    });
  }

  // ── Detalhe do produto ────────────────────────────────────────
  function orderText(x) {
    return `Olá! Vi no seu catálogo e tenho interesse em: *${x.name}*` +
      (x.priceCents ? ` (${formatCurrency(x.priceCents)})` : '') + '. Está disponível?';
  }

  async function openProduct(x) {
    await customElements.whenDefined('md-dialog');
    const off = x.available === false;
    const dlg = document.createElement('md-dialog');
    dlg.innerHTML = `
      <div slot="headline">${esc(x.name)}</div>
      <div slot="content" class="form">
        ${UI.imgTag(x.imageDataUrl, 'class="dialog-media"')}
        <p class="dialog-price">${x.priceCents ? formatCurrency(x.priceCents) : 'Preço sob consulta'}${off ? ' <span class="badge">Esgotado</span>' : ''}</p>
        ${x.description ? `<p class="body pre-line">${esc(x.description)}</p>` : ''}
      </div>
      <div slot="actions">
        <md-text-button data-act="close">Fechar</md-text-button>
        ${canOnline && x.priceCents && !off && x.id ? '<md-filled-tonal-button data-act="online">Pagar online</md-filled-tonal-button>' : ''}
        ${canPix && x.priceCents && !off ? '<md-text-button data-act="pix">Pagar com PIX</md-text-button>' : ''}
        ${whats ? `<md-filled-button data-act="order">${window.Brands.icon('whatsapp', { mono: true, slot: 'icon' })}${off ? 'Perguntar' : 'Pedir'}</md-filled-button>`
          : insta ? `<md-filled-button data-act="insta">${window.Brands.icon('instagram', { mono: true, slot: 'icon' })}Instagram</md-filled-button>` : ''}
      </div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('closed', () => dlg.remove());
    dlg.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'order') window.open(D.whatsappLink(p.whatsapp, orderText(x)), '_blank', 'noopener');
      if (act === 'insta') window.open(insta, '_blank', 'noopener');
      if (act === 'pix') location.href = payLink(x.priceCents);
      if (act === 'online') location.href = 'checkout.html?u=' + encodeURIComponent(p.username) + '&p=' + encodeURIComponent(x.id);
      dlg.close();
    }));
    dlg.show();
  }

  // ── Compartilhar ──────────────────────────────────────────────
  $('btn-share').addEventListener('click', async () => {
    const url = D.storeUrl(p.username);
    try {
      if (navigator.share) await navigator.share({ title: p.name, text: `Veja o catálogo de ${p.name}`, url });
      else { await navigator.clipboard.writeText(url); UI.snackbar('Link copiado'); }
    } catch (err) {
      if (err.name !== 'AbortError') UI.snackbar('Não foi possível compartilhar');
    }
  });
})();
