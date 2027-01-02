/* =================================================================
   profile.js — aba Loja (publicação, produtos e pagamentos)
================================================================= */
(function () {
  'use strict';
  const UI = window.QrUI;
  const D = window.QrData;
  const { KEY_TYPES, formatCurrency } = window.PixUtils;
  const esc = UI.escapeHtml;
  const $ = (id) => document.getElementById(id);

  let profile = null;
  let lastSyncCode = '';   // código do último erro de publicação (ex.: permission-denied)

  function timeAgo(ts) {
    if (!ts) return '';
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 60) return 'agora mesmo';
    if (s < 3600) return `há ${Math.round(s / 60)} min`;
    if (s < 86400) return `há ${Math.round(s / 3600)} h`;
    return new Date(ts).toLocaleDateString('pt-BR');
  }

  function renderSync(state) {
    const p = profile;
    const icon = $('sync-icon');
    const btn = $('btn-sync');
    icon.classList.remove('spin');
    btn.hidden = true;

    let title, text, ic;
    if (state === 'syncing') {
      [title, text, ic] = ['Publicando…', 'Enviando perfil e catálogo', 'progress_activity'];
      icon.classList.add('spin');
    } else if (!p.published) {
      [title, text, ic] = ['Loja fora do ar', 'Seus clientes ainda não veem a loja', 'public_off'];
    } else if (state === 'error' || (p.dirty && !navigator.onLine)) {
      [title, text, ic] = ['Não publicado', !navigator.onLine ? 'Sem conexão — publicamos quando voltar' : lastSyncCode === 'permission-denied' ? 'O servidor recusou a publicação. Se acabou de atualizar o app, avise o responsável (regras do servidor desatualizadas).' : 'Falha ao enviar. Tente de novo.', 'cloud_off'];
      btn.hidden = !navigator.onLine;
    } else if (p.dirty) {
      [title, text, ic] = ['Alterações pendentes', 'Publique para os clientes verem', 'cloud_upload'];
      btn.hidden = false;
    } else {
      [title, text, ic] = ['Loja no ar', 'Atualizada ' + timeAgo(p.lastSyncAt), 'cloud_done'];
    }
    $('sync-title').textContent = title;
    $('sync-text').textContent = text;
    icon.textContent = ic;
  }

  // ── Pagamentos online (Mercado Pago) ──────────────────────────
  const Pay = window.Payments;
  let payConnected = false;
  // "DOCESDAMARIA (mar***@exemplo.com)"; sem nome nem e-mail, o número da conta
  function accountText(a) {
    if (!a) return '';
    if (a.name && a.email) return `${a.name} (${a.email})`;
    return a.name || a.email || (a.id ? 'nº ' + a.id : '');
  }

  // O Mercado Pago não pergunta qual conta usar: aproveita a que está aberta no navegador.
  async function confirmAccount(account) {
    const who = accountText(account);
    const choice = await UI.dialog({
      icon: 'account_circle',
      title: 'É esta a conta certa?',
      body: (who ? `Conta do Mercado Pago ligada: ${who}. ` : 'O Mercado Pago foi ligado. ') +
        'O dinheiro das vendas vai cair nela. O Mercado Pago usa a conta que já está aberta neste navegador, sem perguntar.',
      actions: [{ label: 'Usar outra conta', value: 'other' }, { label: 'É esta', value: 'ok', variant: 'filled' }],
    });
    if (choice !== 'other') return UI.snackbar('Mercado Pago conectado!', { duration: 6000 });
    try { await Pay.disconnectMercadoPago(); }
    catch { return UI.snackbar('Não foi possível desconectar agora. Toque em Desconectar e tente de novo.', { duration: 6000 }); }
    const acceptedBefore = (await D.profile.get())?.acceptsOnline;
    if (acceptedBefore) { await D.profile.save({ acceptsOnline: false }); await publishNow(); }
    const open = await UI.dialog({
      icon: 'switch_account',
      title: 'Como usar outra conta',
      body: 'A conta foi desligada. Abra o site do Mercado Pago neste mesmo navegador, saia da conta atual e entre na outra. Depois volte aqui e toque em Conectar Mercado Pago.',
      actions: [{ label: 'Agora não', value: false }, { label: 'Abrir Mercado Pago', value: true, variant: 'filled' }],
    });
    if (open) window.open('https://www.mercadopago.com.br/', '_blank', 'noopener');
  }

  async function renderPayments() {
    const sec = $('sec-pay');
    if (!Pay.enabled() || !profile?.name) { sec.hidden = true; return; }
    sec.hidden = false;
    let loaded = true;
    let who = '';
    try {
      const mp = (await Pay.connections()).mercadopago;
      payConnected = !!mp?.connected;
      who = accountText(mp?.account);
    }
    catch { loaded = false; payConnected = false; }

    $('pay-mp-text').textContent = !loaded
      ? 'Não foi possível verificar agora. Toque para tentar de novo.'
      : payConnected
        ? `Conta conectada${who ? ': ' + who : ''}. Os pagamentos caem direto nela.`
        : 'Receba PIX com confirmação automática. Conecte sua conta para começar.';
    $('pay-mp-icon').textContent = !loaded ? 'refresh' : payConnected ? 'link_off' : 'link';
    $('pay-mp-label').textContent = !loaded ? 'Tentar de novo' : payConnected ? 'Desconectar Mercado Pago' : 'Conectar Mercado Pago';
    $('pay-online-row').hidden = !payConnected;
    $('pay-orders').hidden = !payConnected;
    $('pay-switch').selected = payConnected && !!profile.acceptsOnline;
    $('pay-switch').disabled = !profile.published;
    $('pay-online-hint').textContent = profile.published
      ? 'O cliente paga por PIX e você vê o pedido confirmado'
      : 'Publique a loja primeiro, no topo desta tela';
  }

  $('pay-mp-action').addEventListener('click', async () => {
    if (payConnected) {
      const ok = await UI.confirm({
        icon: 'link_off',
        title: 'Desconectar o Mercado Pago?',
        body: 'Sua loja deixa de aceitar pagamento online e apagamos do servidor a autorização guardada. Os pedidos já feitos continuam na lista, mas um PIX ainda não pago deixa de ser confirmado aqui. Para trocar de conta, saia da atual no site do Mercado Pago antes de conectar de novo.',
        confirmLabel: 'Desconectar',
        danger: true,
      });
      if (!ok) return;
      try { await Pay.disconnectMercadoPago(); } catch { return UI.snackbar('Não foi possível desconectar agora. Tente de novo.'); }
      await D.profile.save({ acceptsOnline: false });
      UI.snackbar('Mercado Pago desconectado');
      await publishNow();
      return;
    }
    try {
      UI.snackbar('Abrindo o Mercado Pago…', { duration: 0 });
      const { url } = await Pay.startMercadoPago();
      location.href = url;
    } catch (e) {
      UI.snackbar(Pay.message(e));
      renderPayments();
    }
  });

  $('pay-switch').addEventListener('change', async (e) => {
    const sw = e.target;
    if (sw.selected) {
      const ok = await UI.confirm({
        icon: 'shopping_bag',
        title: 'Aceitar pagamento online?',
        body: 'Seus clientes poderão pagar por PIX direto na loja, e o dinheiro cai na sua conta do Mercado Pago. Você continua responsável pela entrega, trocas e devoluções.',
        confirmLabel: 'Aceitar',
      });
      if (!ok) { sw.selected = false; return; }
    }
    await D.profile.save({ acceptsOnline: sw.selected });
    await publishNow();
  });

  // Volta do Mercado Pago: o servidor redireciona para ?payments=connected|error
  // confirm = falta concluir aqui, com o login de quem começou (o código vem no #, fora do alcance de servidores)
  (async function handleReturn() {
    const q = new URLSearchParams(location.search).get('payments');
    if (!q) return;
    const back = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', location.pathname);
    if (q === 'confirm') {
      UI.snackbar('Concluindo a conexão…', { duration: 0 });
      try {
        const { account } = await Pay.finishMercadoPago({ code: back.get('code'), state: back.get('state') });
        UI.hideSnackbar();
        await confirmAccount(account);
      } catch (e) {
        UI.snackbar(e.code === 'wrong_account' ? Pay.message(e) : 'Não foi possível conectar o Mercado Pago. Tente de novo.', { duration: 6000 });
      }
      renderPayments();
      return;
    }
    UI.snackbar(q === 'connected' ? 'Mercado Pago conectado!' : 'Não foi possível conectar o Mercado Pago. Tente de novo.', { duration: 6000 });
  })();

  async function render(syncState) {
    profile = await D.profile.get();
    const has = !!profile?.name;
    $('empty').hidden = has;
    ['hero', 'sec-public', 'sec-quick', 'sec-business', 'sec-pix', 'btn-edit'].forEach((id) => { $(id).hidden = !has; });
    $('btn-main').setAttribute('href', has ? 'product-edit.html' : 'create-profile.html');
    $('btn-main-label').textContent = has ? 'Novo produto' : 'Criar minha loja';
    renderPayments();
    if (!has) return;

    const p = profile;
    $('p-avatar').innerHTML = UI.imgTag(p.avatarDataUrl) || '<span class="icon">storefront</span>';
    $('p-name').textContent = p.name;
    $('p-username').textContent = [p.username ? '@' + p.username : 'Sem nome de usuário', p.city].filter(Boolean).join(' · ');
    $('p-bio').hidden = !p.bio;
    $('p-bio').textContent = p.bio || '';

    $('pub-switch').selected = !!p.published;
    $('pix-switch').selected = !!p.showPix;
    $('pix-switch').disabled = !p.published;
    $('pub-hint').textContent = p.username
      ? D.storeUrl(p.username).replace(/^https?:\/\//, '')
      : 'Defina um nome de usuário (@) para ter um link próprio';
    $('btn-share').hidden = !p.published || !p.username;
    renderSync(syncState);

    const items = await D.products.all();
    const avail = items.filter((x) => x.available !== false).length;
    $('p-all').hidden = !items.length;
    $('p-products').textContent = !items.length ? 'Nenhum produto ainda. Adicione o primeiro com foto e preço.'
      : `${items.length} ${items.length === 1 ? 'produto' : 'produtos'}${avail < items.length ? ` · ${items.length - avail} ${items.length - avail === 1 ? 'esgotado' : 'esgotados'}` : ''}`;
    $('p-shelf').hidden = !items.length;
    $('p-shelf').innerHTML = items.slice(0, 8).map((x) => `
      <a class="product-card${x.available === false ? ' is-unavailable' : ''}" href="product-edit.html?id=${encodeURIComponent(x.id)}">
        <span class="product-card__media">${UI.imgTag(x.imageDataUrl) || '<span class="icon">image</span>'}</span>
        <span class="product-card__body">
          <span class="product-card__name">${esc(x.name)}</span>
          <span class="product-card__price${x.priceCents ? '' : ' product-card__price--muted'}">${x.priceCents ? formatCurrency(x.priceCents) : 'Sob consulta'}</span>
        </span>
      </a>`).join('');
    $('p-key-type').textContent = 'Chave PIX · ' + (KEY_TYPES[p.keyType]?.label || '');
    $('p-key').textContent = p.pixKey || '—';
    $('p-bank').textContent = p.bank || '';
    $('p-key-icon').innerHTML = window.Brands.avatar(p.bank) || window.Brands.icon('pix');
  }

  async function publishNow() {
    renderSync('syncing');
    const res = await D.sync();
    await render(res.ok ? undefined : 'error');
    if (!res.ok) UI.snackbar('Não foi possível publicar agora');
    else if (res.state === 'published') UI.snackbar('Loja publicada');
    return res;
  }

  // Liga/desliga a publicação
  $('pub-switch').addEventListener('change', async (e) => {
    const sw = e.target;
    if (sw.selected && !profile.username) {
      sw.selected = false;
      const go = await UI.confirm({
        icon: 'alternate_email',
        title: 'Escolha um nome de usuário',
        body: 'Ele forma o link da sua loja, por exemplo qrpix.site/store.html?u=doces.da.maria',
        confirmLabel: 'Definir agora',
      });
      if (go) location.href = 'profile-edit.html#username';
      return;
    }
    if (sw.selected) {
      // Consentimento: publicar é uma escolha explícita, com o que ficará visível dito claramente
      const ok = await UI.confirm({
        icon: 'public',
        title: 'Publicar sua loja?',
        body: 'Seu nome, cidade, descrição, foto, WhatsApp, Instagram e produtos ficarão visíveis a qualquer pessoa com o link. Sua chave PIX não é publicada, a menos que você ative “Aceitar PIX na loja”. Você pode tirar a loja do ar quando quiser.',
        confirmLabel: 'Publicar',
      });
      if (!ok) { sw.selected = false; return; }
    }
    if (!sw.selected) {
      const ok = await UI.confirm({
        icon: 'public_off',
        title: 'Tirar a loja do ar?',
        body: 'O link deixa de funcionar para os clientes. Seu perfil e catálogo continuam salvos neste aparelho.',
        confirmLabel: 'Tirar do ar',
        danger: true,
      });
      if (!ok) { sw.selected = true; return; }
    }
    await D.profile.save({ published: sw.selected });
    await publishNow();
  });

  // Aceitar PIX na loja: consentimento específico para publicar a chave
  $('pix-switch').addEventListener('change', async (e) => {
    const sw = e.target;
    if (sw.selected) {
      const sensitive = ['cpf', 'cnpj', 'phone', 'email'].includes(profile.keyType);
      const ok = await UI.confirm({
        icon: 'qr_code_2',
        title: 'Mostrar sua chave PIX na loja?',
        body: sensitive
          ? `Sua chave (${KEY_TYPES[profile.keyType]?.label}) ficará visível a qualquer visitante da loja e pode ser copiada por qualquer pessoa. Para mais privacidade, use uma chave aleatória.`
          : 'Sua chave PIX ficará visível a qualquer visitante da loja, com o botão “Pagar com PIX”.',
        confirmLabel: 'Mostrar',
      });
      if (!ok) { sw.selected = false; return; }
    }
    await D.profile.save({ showPix: sw.selected });
    await publishNow();
  });

  $('btn-sync').addEventListener('click', publishNow);

  $('btn-share').addEventListener('click', async () => {
    const url = D.storeUrl(profile.username);
    const text = `Conheça a ${profile.name}! Veja o catálogo:`;
    try {
      if (navigator.share) await navigator.share({ title: profile.name, text, url });
      else { await navigator.clipboard.writeText(url); UI.snackbar('Link copiado'); }
    } catch (err) {
      if (err.name !== 'AbortError') UI.snackbar('Não foi possível compartilhar');
    }
  });

  window.addEventListener('qrdata:sync', (e) => {
    lastSyncCode = e.detail.state === 'error' ? (e.detail.error && e.detail.error.code) || '' : '';
    render(e.detail.state === 'error' ? 'error' : undefined);
  });
  window.addEventListener('online', () => render());
  window.addEventListener('offline', () => render());
  customElements.whenDefined('md-switch').then(() => render());
  render();
})();
