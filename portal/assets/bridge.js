// ---- 本番版：画面とサーバーをつなぐ部品 ----
// ・絵コンテ作成ツールのデータ（db）と画像（assets）は御社のサーバー（tool.php）に保存し、スタッフ全員で共有する
// ・ナビ子様／ナビ子（sample）は御社のサーバー（ai.php）経由で Claude API につなぐ。APIキーはサーバーにだけある
// ・お試し版の tool_bridge.js・demo_shell2.js の代わり。絵コンテ作成ツール（tool.js）と病院の画面（app.js）はほぼそのまま使う
(function () {
  'use strict';
  const B = window.BOOT || {};
  const TOOL = (B.base || '') + '/tool.php';
  window.TOOL_BLOB_URL = TOOL + '?a=blob&id=';

  // 営業担当ごとの色（名前から決める。お試し版と同じ）
  const REP_COLORS = ['#1f5eff', '#e8590c', '#2b8a3e', '#ae3ec9', '#0c8599', '#c2255c', '#5f3dc4', '#a07900'];
  window.__repColor = (name) => { if (!name) return '#8a94a3'; let x = 0; for (const ch of name) x = (x * 31 + ch.codePointAt(0)) >>> 0; return REP_COLORS[x % REP_COLORS.length]; };

  async function call(url, opt) {
    const r = await fetch(url, Object.assign({ credentials: 'same-origin' }, opt || {}));
    let j = {};
    try { j = await r.json(); } catch (e) { j = { error: '通信に失敗しました（' + r.status + '）' }; }
    if (j.relogin) { alert('しばらく操作がなかったため、ログインし直してください。'); location.reload(); }
    if (!r.ok || j.error) { const e = new Error(j.error || '通信に失敗しました'); e.code = j.code; throw e; }
    return j;
  }
  const post = (a, body) => call(TOOL + '?a=' + a, { method: 'POST', headers: { 'X-CSRF': B.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  // ---------- データ（Firestore に似た形。tool.js が使う分だけ） ----------
  const cache = new Map();        // path -> data
  const loaded = new Map();       // coll -> Promise（一覧を読んだか）
  const subs = new Set();
  let lastT = null;
  const clone = (d) => (d == null ? d : JSON.parse(JSON.stringify(d)));
  const collOf = (p) => p.split('/')[0];
  const notify = () => setTimeout(() => subs.forEach((f) => { try { f(); } catch (e) { console.error(e); } }));
  function loadColl(c) {
    if (!loaded.has(c)) {
      loaded.set(c, call(TOOL + '?a=list&coll=' + encodeURIComponent(c)).then((j) => {
        for (const d of j.docs) cache.set(d.path, d.data);
        if (!lastT || j.t < lastT) lastT = j.t;
      }).catch((e) => { loaded.delete(c); throw e; }));
    }
    return loaded.get(c);
  }
  const snapDoc = (p) => ({ id: p.split('/').pop(), ref: docRef(p), exists: cache.has(p), data: () => clone(cache.get(p)), metadata: { fromCache: false, hasPendingWrites: false } });
  function docRef(p) {
    return {
      id: p.split('/').pop(), path: p,
      get: async () => {
        const j = await call(TOOL + '?a=get&path=' + encodeURIComponent(p));
        if (j.exists) cache.set(p, j.data); else cache.delete(p);
        return snapDoc(p);
      },
      set: async (d) => { const v = clone(d); await post('set', { path: p, data: v }); cache.set(p, v); notify(); },
      update: async (d) => {
        try { await post('update', { path: p, data: clone(d) }); }
        catch (e) { if (e.code === 'invalid_argument') throw { code: 'invalid_argument' }; throw e; }
        cache.set(p, Object.assign({}, cache.get(p) || {}, clone(d))); notify();
      },
      delete: async () => { await post('delete', { path: p }); cache.delete(p); notify(); },
      onSnapshot: (next, onErr) => {
        let last;
        const f = () => { const s = JSON.stringify(cache.has(p) ? cache.get(p) : null); if (s !== last) { last = s; next(snapDoc(p)); } };
        loadColl(collOf(p)).then(() => { subs.add(f); f(); }, (e) => onErr && onErr(e));
        return () => subs.delete(f);
      },
    };
  }
  function qsnap(c, ord, lim) {
    let docs = [...cache.keys()].filter((k) => collOf(k) === c).map(snapDoc);
    if (ord) docs.sort((a, b) => (String(a.data()[ord[0]] ?? '') > String(b.data()[ord[0]] ?? '') ? 1 : -1) * (ord[1] === 'desc' ? -1 : 1));
    if (lim) docs = docs.slice(0, lim);
    return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
  }
  function query(c, ord, lim) {
    return {
      orderBy: (f, dir) => query(c, [f, dir || 'asc'], lim), limit: (n) => query(c, ord, n), where: () => query(c, ord, lim),
      get: async () => { await loadColl(c); return qsnap(c, ord, lim); },
      onSnapshot: (next, onErr) => {
        let last;
        const f = () => { const s = qsnap(c, ord, lim); const key = JSON.stringify(s.docs.map((d) => [d.id, cache.get(c + '/' + d.id)])); if (key !== last) { last = key; next(s); } };
        loadColl(c).then(() => { subs.add(f); f(); }, (e) => onErr && onErr(e));
        return () => subs.delete(f);
      },
      doc: (id) => docRef(c + '/' + (id || Date.now().toString(36) + Math.random().toString(36).slice(2, 7))),
      add: async (d) => { const r = docRef(c + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)); await r.set(d); return r; },
    };
  }
  const db = { doc: docRef, collection: (c) => query(c) };
  // ほかのスタッフの変更を取り込む（画面を開いている間、15秒ごと）
  async function poll() {
    if (!lastT || document.hidden) return;
    try {
      const j = await call(TOOL + '?a=since&t=' + encodeURIComponent(lastT));
      lastT = j.t;
      let changed = false;
      for (const ch of j.changes) {
        if (!loaded.has(collOf(ch.path)) && !cache.has(ch.path)) continue;
        const before = JSON.stringify(cache.has(ch.path) ? cache.get(ch.path) : null);
        if (ch.data == null) cache.delete(ch.path); else cache.set(ch.path, ch.data);
        if (before !== JSON.stringify(ch.data == null ? null : ch.data)) changed = true;
      }
      if (changed) notify();
    } catch (e) {}
  }
  if (B.role === 'staff' || !B.pid) setInterval(poll, 15000);

  // ---------- 画像（絵コンテの絵・素材） ----------
  const assets = {
    upload: async (blob) => {
      const fd = new FormData();
      fd.append('file', blob, 'image' + ({ 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' }[blob.type] || '.jpg'));
      const j = await call(TOOL + '?a=upload', { method: 'POST', headers: { 'X-CSRF': B.csrf }, body: fd });
      return { id: j.id, url: j.url };
    },
    delete: async (id) => { await post('blob_delete', { id }); },
    list: async () => ({ assets: [] }),
  };
  const user = { id: async () => B.me || 'staff', profiles: async (ids) => Object.fromEntries(ids.map((i) => [i, { name: i }])) };
  const downloads = {
    save: async ({ filename, data }) => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      return { status: 'saved' };
    },
  };

  // ---------- ナビ子様・ナビ子（Claude API。サーバーの ai.php 経由） ----------
  const err = (code, text) => { const e = new Error(code); e.code = code; if (text) e.text = text; return e; };
  // 画像は長い辺 1568px までの JPEG にして送る（送る量を減らす）
  async function toImageBlock(blob) {
    let bmp;
    try { bmp = await createImageBitmap(blob); } catch (e) { throw err('image_rejected'); }
    const k = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
    const url = cv.toDataURL('image/jpeg', 0.85);
    return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) } };
  }
  // 1回分の問い合わせ。返事を少しずつ受け取り、最後に返事の中身（content）をそろえて返す
  async function once(messages, tools, opt, onDelta) {
    const r = await fetch(B.ai + (B.pid ? '?pid=' + B.pid : ''), {
      method: 'POST', credentials: 'same-origin', signal: opt.signal,
      headers: { 'X-CSRF': B.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema || t.input_schema || { type: 'object' } })), tier: opt.modelTier === 'complex' ? 'complex' : 'default' }),
    });
    if (!r.ok || !(r.headers.get('content-type') || '').includes('event-stream')) {
      let j = {}; try { j = await r.json(); } catch (e) {}
      if (j.relogin) location.reload();
      throw err(j.code || (r.status === 429 ? 'rate_limited' : r.status === 413 ? 'prompt_too_large' : 'api_error'));
    }
    const blocks = []; let stop = null, buf = '';
    const reader = r.body.getReader(), dec = new TextDecoder();
    const handle = (ev) => {
      if (ev.type === 'error') throw err((ev.error && ev.error.code) || 'api_error');
      if (ev.type === 'content_block_start') { blocks[ev.index] = Object.assign({}, ev.content_block); if (blocks[ev.index].type === 'tool_use') blocks[ev.index]._json = ''; }
      else if (ev.type === 'content_block_delta') {
        const b = blocks[ev.index], d = ev.delta || {};
        if (!b) return;
        if (d.type === 'text_delta') { b.text = (b.text || '') + d.text; onDelta(d.text); }
        else if (d.type === 'thinking_delta') b.thinking = (b.thinking || '') + d.thinking;
        else if (d.type === 'signature_delta') b.signature = d.signature;
        else if (d.type === 'input_json_delta') b._json += d.partial_json;
      } else if (ev.type === 'message_delta') { stop = (ev.delta && ev.delta.stop_reason) || stop; }
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        const line = chunk.split('\n').find((l) => l.startsWith('data: '));
        if (line) handle(JSON.parse(line.slice(6)));
      }
    }
    const content = blocks.filter(Boolean).map((b) => {
      if (b.type !== 'tool_use') return b;
      const { _json, ...rest } = b;
      try { rest.input = _json ? JSON.parse(_json) : (rest.input || {}); } catch (e) { rest._bad = true; rest.input = {}; }
      return rest;
    });
    return { content, stop };
  }
  async function sample(input, opt = {}) {
    let messages = typeof input === 'string' ? [{ role: 'user', content: input }] : input.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
    if (opt.images && opt.images.length) {
      const imgs = [];
      for (const b of opt.images.slice(0, 20)) imgs.push(await toImageBlock(b));
      const last = messages.map((m) => m.role).lastIndexOf('user');
      const m = messages[last];
      messages[last] = { role: 'user', content: [...imgs, ...(typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content)] };
    }
    const tools = opt.tools || [];
    let text = '';
    const onDelta = (d) => { text += d; if (opt.onText) try { opt.onText({ text, delta: d }); } catch (e) {} };
    for (let round = 0; round < 25; round++) {
      let res;
      try { res = await once(messages, tools, opt, onDelta); }
      catch (e) { if (e && e.name === 'AbortError') throw err('cancelled', text); if (e && !e.text) e.text = text; throw e; }
      if (res.stop === 'refusal') throw err('refused', text);
      const uses = res.content.filter((b) => b.type === 'tool_use');
      if (res.stop !== 'tool_use' || !uses.length || !tools.length) return { text, truncated: res.stop === 'max_tokens' };
      // ナビ子様が道具（カットの書き換えなど）を使った：画面側で実行して、結果を返す
      const results = [];
      for (const u of uses) {
        const t = tools.find((x) => x.name === u.name);
        let out, bad = false;
        if (u._bad) { out = 'INVALID_JSON: 入力を読み取れませんでした。もう一度送ってください'; bad = true; }
        else if (!t) { out = '不明な道具です'; bad = true; }
        else { try { out = await t.execute(u.input || {}); } catch (e) { out = String((e && e.message) || e); bad = true; } }
        results.push({ type: 'tool_result', tool_use_id: u.id, content: typeof out === 'string' ? out : JSON.stringify(out == null ? { ok: true } : out), ...(bad ? { is_error: true } : {}) });
      }
      messages = [...messages, { role: 'assistant', content: res.content.map(({ _bad, ...b }) => b) }, { role: 'user', content: results }];
      if (text && !/\n$/.test(text)) onDelta('\n');
    }
    return { text, truncated: true };
  }
  function parseJson(t) {
    t = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(t); } catch (e) {}
    const s = Math.min(...['{', '['].map((c) => { const i = t.indexOf(c); return i < 0 ? Infinity : i; }));
    const e = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
    if (s < e) { try { return JSON.parse(t.slice(s, e + 1)); } catch (er) {} }
    throw err('invalid_json');
  }
  sample.json = async (input, opt = {}) => parseJson((await sample(input, opt)).text);
  sample.limits = async () => ({ maxPromptBytes: 900000, images: { maxCount: 20, maxInputBytes: 20e6, mediaTypes: ['image/jpeg', 'image/png'] }, tools: { maxCount: 8 } });

  const parts = { db, assets, user, downloads, sample };
  window.TOOL_EMBED = { use: (n) => Promise.resolve(n === 'sample' ? (B.aiOff ? null : sample) : (B.role === 'staff' || !B.pid ? parts[n] : null) || null) };

  // ---------- 絵コンテ作成ツールの「病院に公開」 ----------
  // 各カットの絵を描いて JPEG にし、1枚ずつサーバーに送ってから公開する
  window.PORTAL_PUBLISH = async (tb) => {
    const api = (a, body) => call(B.api + '?a=' + a + '&pid=' + B.pid, body instanceof FormData
      ? { method: 'POST', headers: { 'X-CSRF': B.csrf }, body } : { method: 'POST', headers: { 'X-CSRF': B.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const mail = confirm('病院のご担当者に、確認のお願いをメールでも送りますか？\n（「OK」でメールを送る／「キャンセル」で送らずに公開）');
    const toast = (t, bad) => { const x = document.createElement('div'); x.className = 'toast' + (bad ? ' bad' : ''); x.textContent = t; document.body.append(x); setTimeout(() => x.remove(), bad ? 8000 : 6000); return x; };
    const begin = await api('tool_publish_begin', { title: tb.title, tool_id: tb.id, cuts: tb.cuts.map((c) => ({ narration: c.narration || '' })) });
    const cv = document.createElement('canvas');
    const prog = toast('絵を送っています… 0 / ' + tb.cuts.length);
    try {
      for (const [k, c] of tb.cuts.entries()) {
        await window.TOOL.drawFrame(cv, c, tb.subtitle || tb.title);
        const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.82));
        const fd = new FormData(); fd.append('board_id', begin.board_id); fd.append('no', k + 1); fd.append('frame', blob, 'cut' + (k + 1) + '.jpg');
        await api('tool_publish_frame', fd);
        prog.textContent = '絵を送っています… ' + (k + 1) + ' / ' + tb.cuts.length;
      }
      const r = await api('tool_publish_finish', { board_id: begin.board_id, mail });
      prog.remove();
      toast('第' + r.round + '稿として病院に公開しました' + (mail ? (r.mailed ? '（メール ' + r.mailed + '件 送信）' : '（メールの宛先がないため、メールは送っていません）') : ''));
      return r.round;
    } catch (e) { prog.remove(); toast('公開できませんでした：' + e.message, true); throw e; }
  };
})();
