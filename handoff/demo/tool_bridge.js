// ---- お試し版：絵コンテ作成ツールを「制作側」の案件画面に組み込むためのつなぎ ----
// ・AI（Claude）とファイル保存は本物（このページを開いた人のClaudeを使う）
// ・データと画像は、このブラウザの中だけに保存する（デモ用）
{
  const KEY = 'portal_demo_tool_v1';
  const store = new Map();
  try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); for (const k in o) store.set(k, o[k]); } catch (e) {}
  if (!store.has('config/rules')) store.set('config/rules', DEMO_RULES);
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(store))); } catch (e) {} };
  // 前の形（動画ごと）で作った絵コンテは、サンプル総合病院（1）にまとめる
  try { if (!localStorage.getItem('portal_demo_v3')) { for (const [k, v] of store) if (k.startsWith('boards/') && v && v.projectId === 2) v.projectId = 1; persist(); } } catch (e) {}
  const subs = [];
  const notify = () => { persist(); subs.forEach((f) => f()); };
  const snapDoc = (p) => ({ id: p.split('/').pop(), exists: store.has(p), data: () => store.get(p), metadata: { fromCache: false, hasPendingWrites: false } });
  const docRef = (p) => ({ id: p.split('/').pop(), path: p,
    get: async () => snapDoc(p),
    set: async (d) => { store.set(p, JSON.parse(JSON.stringify(d))); setTimeout(notify); },
    update: async (d) => { if (!store.has(p)) throw { code: 'invalid_argument' }; store.set(p, { ...store.get(p), ...JSON.parse(JSON.stringify(d)) }); setTimeout(notify); },
    delete: async () => { store.delete(p); setTimeout(notify); },
    onSnapshot: (next) => { const f = () => next(snapDoc(p)); subs.push(f); setTimeout(f); return () => {}; } });
  const qsnap = (c, ord, lim) => {
    let docs = [...store.keys()].filter((k) => k.startsWith(c + '/') && k.split('/').length === c.split('/').length + 1).map(snapDoc);
    if (ord) docs.sort((a, b) => (String(a.data()[ord[0]]) > String(b.data()[ord[0]]) ? 1 : -1) * (ord[1] === 'desc' ? -1 : 1));
    if (lim) docs = docs.slice(0, lim);
    return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
  };
  const query = (c, ord, lim) => ({
    orderBy: (f, dir) => query(c, [f, dir], lim), limit: (n) => query(c, ord, n), where: () => query(c, ord, lim),
    get: async () => qsnap(c, ord, lim),
    onSnapshot: (next) => { const f = () => next(qsnap(c, ord, lim)); subs.push(f); setTimeout(f); return () => {}; },
    doc: (id) => docRef(c + '/' + (id || Math.random().toString(36).slice(2))),
    add: async (d) => { const r = docRef(c + '/' + Math.random().toString(36).slice(2)); await r.set(d); return r; } });
  const db = { doc: docRef, collection: (c) => query(c) };

  // 画像：メモリ＋（入る範囲で）ブラウザに保存
  const IKEY = 'portal_demo_tool_img_v1';
  const blobs = new Map();
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(IKEY) || '{}'); } catch (e) {}
  const toBlob = (u) => fetch(u).then((r) => r.blob());
  const realFetch = window.fetch.bind(window);
  window.fetch = async (u, o) => {
    if (typeof u === 'string' && u.startsWith('/_blob/')) {
      const id = u.slice(7);
      let b = blobs.get(id);
      if (!b && saved[id]) { b = await toBlob(saved[id]); blobs.set(id, b); }
      return b ? new Response(b) : new Response('', { status: 404 });
    }
    return realFetch(u, o);
  };
  const assets = {
    upload: async (b) => {
      const id = 'd' + Math.random().toString(36).slice(2);
      blobs.set(id, b);
      try { const url = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); saved[id] = url; localStorage.setItem(IKEY, JSON.stringify(saved)); } catch (e) {}
      return { id, url: '/_blob/' + id };
    },
    delete: async (id) => { blobs.delete(id); delete saved[id]; try { localStorage.setItem(IKEY, JSON.stringify(saved)); } catch (e) {} },
    list: async () => ({ assets: [] }),
  };
  const user = { id: async () => 'demo-sales', profiles: async (ids) => Object.fromEntries(ids.map((i) => [i, { name: '営業担当' }])) };
  const real = (n) => (window.claude && window.claude.use ? window.claude.use(n) : Promise.resolve(null));
  window.TOOL_EMBED = { use: (n) => ({ db: Promise.resolve(db), assets: Promise.resolve(assets), user: Promise.resolve(user) }[n] || real(n)) };
  window.__resetToolDemo = () => { store.clear(); store.set('config/rules', DEMO_RULES); persist(); try { localStorage.removeItem(IKEY); } catch (e) {} saved = {}; blobs.clear(); };
}
