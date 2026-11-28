/* =================================================================
   data.js — camada de dados do QR PIX (window.QrData)
   -----------------------------------------------------------------
   Princípio: o app NUNCA fala direto com um backend. Ele fala com
   QrData, que tem duas partes:

   1. Local (fonte da verdade do vendedor) — IndexedDB no aparelho.
      Perfil e catálogo funcionam 100% offline.

   2. Remoto (publicação) — um "adaptador" trocável que implementa:
        isUsernameAvailable(username)          → Promise<boolean>
        publishStore({ profile, products, previousUsername })
        unpublishStore(username)
        fetchStore(username)                   → Promise<{profile, products}|null>
      Hoje: ./firebase.js. Para migrar de backend basta escrever outro
      arquivo com essas 4 funções e trocar REMOTE_ADAPTER abaixo.
      Veja docs/ARQUITETURA-DADOS.md.
================================================================= */
(function () {
  'use strict';

  const REMOTE_ADAPTER = './firebase.js';

  // ── IndexedDB mínimo (chave/valor) ──────────────────────────────
  const DB_NAME = 'qrpix';
  const STORE = 'kv';
  let dbPromise = null;

  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }

  async function kvGet(key) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const r = d.transaction(STORE).objectStore(STORE).get(key);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  async function kvSet(key, value) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // ── Eventos (telas reagem a mudanças) ───────────────────────────
  const emit = (type, detail) => window.dispatchEvent(new CustomEvent('qrdata:' + type, { detail }));

  // ── Modelos ─────────────────────────────────────────────────────
  const EMPTY_PROFILE = {
    name: '', city: '', bank: '', keyType: '', pixKey: '',
    username: '', avatarDataUrl: '', bio: '', whatsapp: '', instagram: '',
    theme: null,               // aparência da loja (store-theme.js); null = padrão
    acceptsOnline: false,      // loja aceita pagamento online (Mercado Pago); só vale se o vendedor conectou a conta
    showPix: false,            // mostrar a chave PIX na loja pública (consentimento específico; padrão: não)
    termsVersion: '',          // versão dos Termos aceita (fica só no aparelho)
    termsAcceptedAt: null,
    published: false,          // vendedor quer a loja visível publicamente
    publishedUsername: '',     // último @ publicado (p/ remover se mudar)
    dirty: false,              // há alterações locais não publicadas
    lastSyncAt: null,
    updatedAt: null,
  };

  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ── Higienização: backup e nuvem são dados NÃO confiáveis ───────
  const txt = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const USERNAME_OK = /^[a-z0-9_.]{3,20}$/;
  const KEYTYPES_OK = ['', 'cpf', 'cnpj', 'phone', 'email', 'random'];

  function cleanProfile(p) {
    const u = String(p.username || '').toLowerCase();
    const username = USERNAME_OK.test(u) ? u : '';
    return {
      ...EMPTY_PROFILE,
      name: txt(p.name, 60), city: txt(p.city, 60), bio: txt(p.bio, 200), bank: txt(p.bank, 80),
      keyType: KEYTYPES_OK.includes(p.keyType) ? p.keyType : '', pixKey: txt(p.pixKey, 80),
      username, whatsapp: txt(p.whatsapp, 30), instagram: txt(p.instagram, 40),
      avatarDataUrl: window.QrUI.safeImageUrl(p.avatarDataUrl),
      showPix: p.showPix === true,
      acceptsOnline: p.acceptsOnline === true,
      // aparência: só valores conhecidos (sem o módulo carregado, volta ao padrão por segurança)
      theme: window.StoreTheme ? window.StoreTheme.sanitize(p.theme) : null,
      termsVersion: txt(p.termsVersion, 20),
      termsAcceptedAt: Number.isFinite(Number(p.termsAcceptedAt)) && p.termsAcceptedAt ? Number(p.termsAcceptedAt) : null,
    };
  }

  function cleanProduct(x) {
    if (!x || typeof x !== 'object' || !txt(x.name, 60)) return null;
    const cents = Math.trunc(Number(x.priceCents));
    const now = Date.now();
    return {
      id: /^[a-z0-9]{1,40}$/i.test(x.id) ? x.id : newId(),
      name: txt(x.name, 60), description: txt(x.description, 500),
      priceCents: Number.isFinite(cents) ? Math.min(Math.max(cents, 0), 1000000000) : 0,
      imageDataUrl: window.QrUI.safeImageUrl(x.imageDataUrl),
      available: x.available !== false,
      createdAt: Number(x.createdAt) || now, updatedAt: Number(x.updatedAt) || now,
    };
  }
  const cleanProducts = (list) => (Array.isArray(list) ? list.slice(0, 200).map(cleanProduct).filter(Boolean) : []);

  // Migração: perfil antigo salvo em localStorage (v1.1.0)
  async function migrate() {
    if (await kvGet('profile')) return;
    try {
      const old = JSON.parse(localStorage.getItem('qrpix_profile'));
      if (old && old.name) await kvSet('profile', { ...EMPTY_PROFILE, ...old, dirty: !!old.username });
    } catch {}
  }
  const ready = migrate().catch(() => {});

  // ── Perfil ──────────────────────────────────────────────────────
  const profile = {
    async get() {
      await ready;
      const p = await kvGet('profile');
      return p ? { ...EMPTY_PROFILE, ...p } : null;
    },
    async save(partial) {
      const current = (await profile.get()) || { ...EMPTY_PROFILE };
      const next = { ...current, ...partial, dirty: true, updatedAt: Date.now() };
      await kvSet('profile', next);
      emit('change', { what: 'profile' });
      autoSync();
      return next;
    },
    async exists() { return !!(await profile.get())?.name; },
  };

  // ── Catálogo ────────────────────────────────────────────────────
  const products = {
    async all() { await ready; return (await kvGet('products')) || []; },
    async get(id) { return (await products.all()).find((p) => p.id === id) || null; },
    async save(item) {
      const list = await products.all();
      const now = Date.now();
      let saved;
      const i = list.findIndex((p) => p.id === item.id);
      if (i >= 0) { saved = { ...list[i], ...item, updatedAt: now }; list[i] = saved; }
      else { saved = { available: true, priceCents: 0, ...item, id: newId(), createdAt: now, updatedAt: now }; list.unshift(saved); }
      await kvSet('products', list);
      await markDirty();
      emit('change', { what: 'products' });
      return saved;
    },
    async remove(id) {
      await kvSet('products', (await products.all()).filter((p) => p.id !== id));
      await markDirty();
      emit('change', { what: 'products' });
    },
    async restore(item) {
      const list = await products.all();
      list.unshift(item);
      await kvSet('products', list);
      await markDirty();
      emit('change', { what: 'products' });
    },
  };

  async function markDirty() {
    const p = await profile.get();
    if (p) { await kvSet('profile', { ...p, dirty: true }); autoSync(); }
  }

  // ── Remoto ──────────────────────────────────────────────────────
  let adapterPromise = null;
  function remote() {
    if (!adapterPromise) adapterPromise = import(REMOTE_ADAPTER).catch((e) => { adapterPromise = null; throw e; });
    return adapterPromise;
  }

  // Campos que vão para a página pública (nunca o resto do perfil local)
  function publicProfile(p) {
    return {
      name: p.name, city: p.city, bio: p.bio, username: p.username.toLowerCase(),
      avatarDataUrl: p.avatarDataUrl || null,
      whatsapp: p.whatsapp || '', instagram: p.instagram || '',
      // Minimização: a chave PIX (muitas vezes CPF ou telefone) só vai à vitrine com
      // o consentimento específico do vendedor. O banco nunca é publicado.
      keyType: p.showPix ? p.keyType : '', pixKey: p.showPix ? p.pixKey : '',
      // campos novos só vão quando usados: lojas que não os usam publicam até com regras antigas
      ...(p.acceptsOnline === true ? { acceptsOnline: true } : {}),
      // só envia quando há personalização: lojas no padrão continuam funcionando com regras antigas
      ...(p.theme ? { theme: p.theme } : {}),
    };
  }
  function publicProduct(x) {
    return {
      id: x.id, name: x.name, description: x.description || '',
      priceCents: x.priceCents || 0, imageDataUrl: x.imageDataUrl || null,
      available: x.available !== false, updatedAt: x.updatedAt || Date.now(),
    };
  }

  let syncing = null;
  async function sync() {
    if (syncing) return syncing;
    syncing = (async () => {
      const p = await profile.get();
      if (!p) return { ok: true, state: 'empty' };
      const api = await remote();

      // Loja despublicada (ou sem @): remove o que estiver online
      if (!p.published || !p.username) {
        if (p.publishedUsername) await api.unpublishStore(p.publishedUsername);
        await kvSet('profile', { ...p, publishedUsername: '', dirty: false, lastSyncAt: Date.now() });
        emit('sync', { state: 'local' });
        return { ok: true, state: 'local' };
      }

      const list = await products.all();
      await api.publishStore({
        profile: publicProfile(p),
        products: list.map(publicProduct),
        previousUsername: p.publishedUsername && p.publishedUsername !== p.username.toLowerCase() ? p.publishedUsername : '',
      });
      const fresh = await profile.get(); // pode ter mudado durante o envio
      await kvSet('profile', {
        ...fresh,
        publishedUsername: p.username.toLowerCase(),
        dirty: fresh.updatedAt !== p.updatedAt ? fresh.dirty : false,
        lastSyncAt: Date.now(),
      });
      emit('sync', { state: 'published' });
      return { ok: true, state: 'published' };
    })().catch((error) => {
      console.warn('[QrData] sync:', error);
      emit('sync', { state: 'error', error });
      return { ok: false, error };
    }).finally(() => { syncing = null; });
    return syncing;
  }

  // Publica em segundo plano depois de alterações (com pequeno atraso)
  let autoTimer = null;
  function autoSync() {
    clearTimeout(autoTimer);
    autoTimer = setTimeout(async () => {
      const p = await profile.get();
      if (p && p.dirty && (p.published || p.publishedUsername) && navigator.onLine) sync();
    }, 1500);
  }
  window.addEventListener('online', autoSync);
  // As telas navegam logo após salvar: ao abrir qualquer tela, retoma a
  // publicação pendente (o estado "dirty" fica salvo no IndexedDB).
  ready.then(autoSync);

  async function isUsernameAvailable(username) {
    const p = await profile.get();
    if (p && p.publishedUsername === username.toLowerCase()) return true; // já é meu
    return (await remote()).isUsernameAvailable(username);
  }

  async function fetchPublicStore(username) {
    return (await remote()).fetchStore(username.toLowerCase());
  }

  // ── Helpers de contato ──────────────────────────────────────────
  function whatsappNumber(raw) {
    let d = String(raw || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.length <= 11) d = '55' + d;
    return d;
  }
  function whatsappLink(raw, text) {
    const n = whatsappNumber(raw);
    return n ? `https://wa.me/${n}${text ? '?text=' + encodeURIComponent(text) : ''}` : '';
  }
  function instagramHandle(raw) {
    return String(raw || '').trim()
      .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
      .replace(/^@/, '').replace(/[/?#].*$/, '');
  }
  function instagramLink(raw) {
    const h = instagramHandle(raw);
    return h ? 'https://instagram.com/' + encodeURIComponent(h) : '';
  }
  // Link público da loja, relativo ao endereço onde o app está hospedado
  const storeUrl = (username) =>
    new URL('store.html?u=' + encodeURIComponent(String(username || '').toLowerCase()), location.href).href;

  // ── Conta (opcional: depende do adaptador) ─────────────────────
  // Entrar com o Google vincula a conta anônima do aparelho: a loja
  // publicada continua sua e pode ser recuperada em outro aparelho.
  const account = {
    async available() {
      try { return typeof (await remote()).signInWithGoogle === 'function'; } catch { return false; }
    },
    async get() {
      const api = await remote();
      return api.getAccount ? api.getAccount() : { kind: 'none' };
    },
    async signInWithGoogle() {
      const res = await (await remote()).signInWithGoogle();
      emit('account', res);
      return res;
    },
    async signOut() {
      await (await remote()).signOutAccount();
      emit('account', {});
    },
    // Token do login, para chamar o servidor de pagamentos
    async idToken() { return (await remote()).getIdToken(); },
    // Exclui a conta na nuvem: remove loja, produtos, registro de dono e o login.
    // Os dados guardados NESTE aparelho continuam (use wipeLocal para apagá-los).
    async deleteAccount() {
      const res = await (await remote()).deleteAccount();
      if (res && res.ok) {
        const p = await profile.get();
        if (p) await kvSet('profile', { ...p, published: false, publishedUsername: '', dirty: false, lastSyncAt: Date.now() });
        emit('change', { what: 'profile' });
        emit('account', {});
      }
      return res;
    },
    // Loja que pertence à conta atual no servidor, ou null
    async cloudStore() {
      const api = await remote();
      return api.fetchMyStore ? api.fetchMyStore() : null;
    },
    // Traz a loja da conta para este aparelho (substitui os dados locais)
    async restore(cloud) {
      const now = Date.now();
      const clean = cleanProfile(cloud.profile || {});
      await kvSet('products', cleanProducts(cloud.products));
      await kvSet('profile', {
        ...clean,
        published: !!clean.username,
        publishedUsername: clean.username,
        dirty: false, lastSyncAt: now, updatedAt: now,
      });
      emit('change', { what: 'all' });
    },
  };

  // Restauração de backup (substitui os dados locais)
  // Um backup NUNCA publica nada sozinho: a loja volta como "não publicada" e o
  // vendedor decide em Perfil. Assim um arquivo alheio não vai ao ar na sua conta.
  async function importAll({ profile: p, products: list }) {
    if (p && typeof p === 'object') await kvSet('profile', { ...cleanProfile(p), published: false, publishedUsername: '', dirty: true });
    if (Array.isArray(list)) await kvSet('products', cleanProducts(list));
    emit('change', { what: 'all' });
    autoSync();
  }

  // Apaga TODOS os dados deste aparelho (perfil, catálogo, chaves, preferências e sessão)
  async function wipeLocal() {
    try { (await db()).close(); } catch {}
    dbPromise = null;
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
    try { localStorage.clear(); } catch {}
    try { sessionStorage.clear(); } catch {}
    emit('change', { what: 'all' });
  }

  window.QrData = {
    wipeLocal,
    importAll, account,
    profile, products, sync, autoSync, isUsernameAvailable, fetchPublicStore,
    whatsappNumber, whatsappLink, instagramHandle, instagramLink, storeUrl,
    EMPTY_PROFILE,
  };
})();
