// テスト用：Claudeの各機能の簡易な代役（実際の公開ページでは使わない）
(() => {
  const store = new Map(); const subs = [];
  const notify = () => subs.forEach((f) => f());
  const snapDoc = (p) => ({ id: p.split('/').pop(), exists: store.has(p), data: () => store.get(p), metadata: { fromCache: false, hasPendingWrites: false } });
  const docRef = (p) => ({ id: p.split('/').pop(), path: p,
    get: async () => snapDoc(p), set: async (d) => { store.set(p, JSON.parse(JSON.stringify(d))); setTimeout(notify); },
    update: async (d) => { if (!store.has(p)) throw { code: 'invalid_argument' }; store.set(p, { ...store.get(p), ...JSON.parse(JSON.stringify(d)) }); setTimeout(notify); },
    delete: async () => { store.delete(p); setTimeout(notify); },
    onSnapshot: (next) => { const f = () => next(snapDoc(p)); subs.push(f); setTimeout(f); return () => {}; } });
  const query = (c, ord, lim) => ({
    orderBy: (f, dir) => query(c, [f, dir], lim), limit: (n) => query(c, ord, n), where: () => query(c, ord, lim),
    get: async () => qsnap(c, ord, lim),
    onSnapshot: (next) => { const f = () => next(qsnap(c, ord, lim)); subs.push(f); setTimeout(f); return () => {}; },
    doc: (id) => docRef(c + '/' + (id || Math.random().toString(36).slice(2))),
    add: async (d) => { const r = docRef(c + '/' + Math.random().toString(36).slice(2)); await r.set(d); return r; } });
  const qsnap = (c, ord, lim) => {
    let docs = [...store.keys()].filter((k) => k.startsWith(c + '/') && k.split('/').length === c.split('/').length + 1).map(snapDoc);
    if (ord) docs.sort((a, b) => (a.data()[ord[0]] > b.data()[ord[0]] ? 1 : -1) * (ord[1] === 'desc' ? -1 : 1));
    if (lim) docs = docs.slice(0, lim);
    return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
  };
  const db = { doc: docRef, collection: (c) => query(c) };
  window.__store = store;
  const blobs = new Map();
  const realFetch = window.fetch.bind(window);
  window.fetch = async (u, o) => { if (typeof u === 'string' && u.startsWith('/_blob/')) { const b = blobs.get(u.slice(7)); return b ? new Response(b) : new Response('', { status: 404 }); } return realFetch(u, o); };
  const assets = { upload: async (b) => { const id = 'a' + Math.random().toString(36).slice(2); blobs.set(id, b); return { id, url: '/_blob/' + id }; }, delete: async (id) => blobs.delete(id), list: async () => ({ assets: [] }) };
  window.__prompts = [];
  const sample = async (input, o = {}) => { window.__prompts.push({ input, images: o.images && o.images.length, tools: o.tools && o.tools.length }); if (o.tools && window.__toolCalls) { for (const [n, a] of window.__toolCalls) await o.tools.find((t) => t.name === n).execute(a, {}); } const t = window.__nextText || 'ルール本文（更新案）'; o.onText && o.onText({ text: t, delta: t }); return { text: t, truncated: false }; };
  sample.json = async (input, o = {}) => { window.__prompts.push({ input, images: o.images && o.images.length }); const r = window.__nextJson ? window.__nextJson(input) : {}; o.onText && o.onText({ text: 'x'.repeat(300), delta: 'x' }); return r; };
  sample.limits = async () => ({ maxPromptBytes: 262144, images: { maxCount: 20, maxInputBytes: 2e7, mediaTypes: ['image/jpeg', 'image/png'] }, tools: { maxCount: 8 } });
  window.__saved = [];
  const downloads = { save: async (r) => { window.__saved.push(r); return { status: 'saved' }; } };
  const user = { id: async () => 'u1', profiles: async (ids) => Object.fromEntries(ids.map((i) => [i, { name: '営業 太郎' }])) };
  window.claude = { use: async (n) => ({ db, sample, assets, downloads, user }[n] || null) };
  window.confirm = () => true;
})();
