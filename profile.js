/* =================================================================
   profile.js — aba Perfil (ver a loja + publicação)
================================================================= */
(function () {
  'use strict';
  const UI = window.QrUI;
  const D = window.QrData;
  const { KEY_TYPES } = window.PixUtils;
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

  function contactsHtml(p) {
    const wa = D.whatsappLink(p.whatsapp);
    const ig = D.instagramLink(p.instagram);
    return [
      wa && `<md-filled-tonal-button href="${esc(wa)}" target="_blank"><md-icon slot="icon">chat</md-icon>WhatsApp</md-filled-tonal-button>`,
      ig && `<md-filled-tonal-button href="${esc(ig)}" target="_blank"><md-icon slot="icon">photo_camera</md-icon>Instagram</md-filled-tonal-button>`,
    ].filter(Boolean).join('');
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
      [title, text, ic] = ['Somente neste aparelho', 'Seus clientes ainda não veem a loja', 'smartphone'];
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

  // ── Conta ─────────────────────────────────────────────────────
  let cloudStore = null;

  async function renderAccount() {
    const sec = $('sec-account');
    let acc;
    try {
      if (!(await D.account.available())) { sec.hidden = true; return; }
      acc = await D.account.get();
    } catch { sec.hidden = true; return; }
    sec.hidden = false;

    const google = acc.kind === 'google';
    $('acc-icon').textContent = google ? 'verified_user' : 'smartphone';
    $('acc-title').textContent = google ? 'Conectado ao Google' : 'Somente neste aparelho';
    $('acc-text').textContent = google
      ? (acc.email || 'Sua loja acompanha você em qualquer aparelho.')
      : profile?.published
        ? 'Se você trocar de celular ou limpar o navegador, perde o acesso para editar a loja publicada. Entre com o Google para protegê-la.'
        : 'Entre com o Google para recuperar sua loja em outro aparelho.';
    $('acc-action-icon').textContent = google ? 'logout' : 'login';
    $('acc-action-label').textContent = google ? 'Sair da conta' : 'Entrar com Google';

    // Conta Google sem loja neste aparelho, mas com loja na nuvem: oferece recuperar
    $('acc-restore').hidden = true;
    cloudStore = null;
    if (google && !profile?.name) {
      try { cloudStore = await D.account.cloudStore(); } catch {}
      if (cloudStore) {
        $('acc-restore-text').textContent = cloudStore.profile.name + ' · @' + cloudStore.profile.username;
        $('acc-restore').hidden = false;
      }
    }
  }

  async function restoreFromCloud(cloud) {
    await D.account.restore(cloud);
    UI.snackbar('Loja recuperada: @' + cloud.profile.username);
  }

  async function afterSignIn(res) {
    if (!res.switched) {
      UI.snackbar('Conta conectada. Você poderá recuperar sua loja em outro aparelho.');
      return;
    }
    // O Google já tinha uma conta (ex.: outro aparelho): passamos a usar ela
    let cloud = null;
    try { cloud = await D.account.cloudStore(); } catch {}
    const local = await D.profile.get();

    if (cloud && !local?.name) return restoreFromCloud(cloud);
    if (cloud && local?.name) {
      const choice = await UI.dialog({
        icon: 'cloud_sync',
        title: 'Esta conta já tem uma loja',
        body: `A conta Google já publicou @${cloud.profile.username}. Usar a loja da conta substitui os dados deste aparelho.`,
        actions: [
          { label: 'Manter este aparelho', value: 'keep' },
          { label: 'Usar a da conta', value: 'cloud', variant: 'filled' },
        ],
      });
      if (choice === 'cloud') return restoreFromCloud(cloud);
      // Mantém o aparelho: a publicação seguinte troca a loja da conta pela daqui
      await D.profile.save({ publishedUsername: cloud.profile.username });
      UI.snackbar('Conta conectada. Publicando a loja deste aparelho…');
      return;
    }
    if (local?.published) await D.profile.save({});
    UI.snackbar('Conta conectada');
  }

  $('acc-action').addEventListener('click', async () => {
    const acc = await D.account.get();
    if (acc.kind === 'google') {
      const ok = await UI.confirm({
        icon: 'logout',
        title: 'Sair da conta Google?',
        body: 'Sua loja continua no ar, mas só poderá ser editada entrando de novo com esta conta. Este aparelho passa a usar uma conta nova.',
        confirmLabel: 'Sair',
        danger: true,
      });
      if (!ok) return;
      await D.account.signOut();
      UI.snackbar('Você saiu da conta');
    } else {
      const res = await D.account.signInWithGoogle();
      if (res.cancelled) return;
      if (!res.ok) { UI.snackbar('Não foi possível entrar com o Google. Tente de novo.'); return; }
      profile = await D.profile.get();
      await afterSignIn(res);
    }
    await render();
  });

  // Excluir conta (LGPD, art. 18, VI): remove loja, produtos e login dos servidores
  $('acc-delete').addEventListener('click', async () => {
    const ok = await UI.confirm({
      icon: 'delete_forever',
      title: 'Excluir minha conta?',
      body: 'Sua loja, seus produtos e o login (inclusive o Google vinculado) serão removidos dos servidores. Os dados salvos neste aparelho continuam, e você pode apagá-los em Ajustes. Não dá para desfazer.',
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    UI.snackbar('Excluindo…', { duration: 0 });
    // Pagamentos online: apaga primeiro o que o servidor de pagamentos guarda (pedidos, e-mails de clientes e a autorização)
    if (window.Payments.enabled()) {
      try { await window.Payments.deleteMyData(); }
      catch { return UI.snackbar('Não foi possível apagar os dados de pagamentos agora. Nada foi excluído; tente de novo.', { duration: 7000 }); }
    }
    const res = await D.account.deleteAccount();
    if (res.ok) UI.snackbar('Conta excluída');
    else if (res.cancelled) UI.snackbar('Exclusão cancelada. Sua loja foi removida, mas o login ainda existe.', { duration: 7000 });
    else UI.snackbar('Não foi possível excluir agora. Tente de novo.', { duration: 6000 });
    await render();
  });

  $('acc-restore').addEventListener('click', async () => {
    if (cloudStore) { await restoreFromCloud(cloudStore); await render(); }
  });

  // ── Pagamentos online (Mercado Pago) ──────────────────────────
  const Pay = window.Payments;
  let payConnected = false;

  async function renderPayments() {
    const sec = $('sec-pay');
    if (!Pay.enabled() || !profile?.name) { sec.hidden = true; return; }
    sec.hidden = false;
    let loaded = true;
    try { payConnected = !!(await Pay.connections()).mercadopago?.connected; }
    catch { loaded = false; payConnected = false; }

    $('pay-mp-text').textContent = !loaded
      ? 'Não foi possível verificar agora. Toque para tentar de novo.'
      : payConnected
        ? 'Conta conectada. Os pagamentos caem direto na sua conta.'
        : 'Receba PIX com confirmação automática. Conecte sua conta para começar.';
    $('pay-mp-icon').textContent = !loaded ? 'refresh' : payConnected ? 'link_off' : 'link';
    $('pay-mp-label').textContent = !loaded ? 'Tentar de novo' : payConnected ? 'Desconectar Mercado Pago' : 'Conectar Mercado Pago';
    $('pay-online-row').hidden = !payConnected;
    $('pay-orders').hidden = !payConnected;
    $('pay-switch').selected = payConnected && !!profile.acceptsOnline;
    $('pay-switch').disabled = !profile.published;
    $('pay-online-hint').textContent = profile.published
      ? 'O cliente paga por PIX e você vê o pedido confirmado'
      : 'Publique a loja primeiro, em “Loja pública”';
  }

  $('pay-mp-action').addEventListener('click', async () => {
    if (payConnected) {
      const ok = await UI.confirm({
        icon: 'link_off',
        title: 'Desconectar o Mercado Pago?',
        body: 'Sua loja deixa de aceitar pagamento online e apagamos do servidor a autorização guardada. Os pedidos já feitos continuam na lista.',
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
  (function handleReturn() {
    const q = new URLSearchParams(location.search).get('payments');
    if (!q) return;
    history.replaceState(null, '', location.pathname);
    UI.snackbar(q === 'connected' ? 'Mercado Pago conectado!' : 'Não foi possível conectar o Mercado Pago. Tente de novo.', { duration: 6000 });
  })();

  async function render(syncState) {
    profile = await D.profile.get();
    const has = !!profile?.name;
    $('empty').hidden = has;
    ['hero', 'sec-public', 'sec-business'].forEach((id) => { $(id).hidden = !has; });
    $('btn-main').setAttribute('href', has ? 'profile-edit.html' : 'create-profile.html');
    $('btn-main-label').textContent = has ? 'Editar perfil' : 'Criar perfil';
    $('btn-main-icon').textContent = has ? 'edit' : 'add';
    renderAccount();
    renderPayments();
    if (!has) return;

    const p = profile;
    $('p-avatar').innerHTML = UI.imgTag(p.avatarDataUrl) || '<span class="icon">storefront</span>';
    $('p-name').textContent = p.name;
    $('p-username').textContent = p.username ? '@' + p.username : 'Sem nome de usuário';
    $('p-bio').hidden = !p.bio;
    $('p-bio').textContent = p.bio || '';
    $('p-city').hidden = !p.city;
    $('p-city').textContent = p.city || '';
    $('p-contacts').innerHTML = contactsHtml(p);

    $('pub-switch').selected = !!p.published;
    $('pix-switch').selected = !!p.showPix;
    $('pix-switch').disabled = !p.published;
    $('pub-hint').textContent = p.username
      ? D.storeUrl(p.username).replace(/^https?:\/\//, '')
      : 'Defina um nome de usuário (@) para ter um link próprio';
    $('btn-share').hidden = !p.published || !p.username;
    $('sync-row').hidden = false;
    renderSync(syncState);

    const items = await D.products.all();
    const avail = items.filter((x) => x.available !== false).length;
    $('p-products').textContent = items.length
      ? `${items.length} produto(s) · ${avail} disponível(is)`
      : 'Nenhum produto ainda';
    $('p-key-type').textContent = 'Chave PIX · ' + (KEY_TYPES[p.keyType]?.label || '');
    $('p-key').textContent = p.pixKey || '—';
    $('p-bank').textContent = p.bank || '';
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
        icon: 'pix',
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
