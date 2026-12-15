// ---- デモ用：サーバーの代わりにブラウザの中でデータを持つ（病院ごと） ----
{
  const KEY = 'portal_demo_v3', OLDKEY = 'portal_demo_v2';
  const now = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':00'; };
  const cutsFrom = (list, base) => list.map((c, i) => ({ id: base + i, no: i + 1, image_path: 'f/' + c.img, narration: c.n, needs_fix: 0, comment: null, narration_edit: null, reviewer_name: null, updated_at: null }));
  const newPass = () => String(Math.floor(100000 + Math.random() * 900000));

  function seed() {
    const d = {
      seq: 1000, authed: null,
      hospitals: [
        { id: 1, name: 'サンプル総合病院', rep: '営業 太郎', pass: '123456', emails: 'info@sample-hospital.example.jp', created_at: now(),
          boards: [{ id: 1, round_no: 1, title: '入院のご案内', status: 'published', created_at: now(), published_at: now(), submitted_at: null, cuts: cutsFrom(SAMPLE_CUTS, 1) }],
          messages: [{ id: 1, sender: 'staff', sender_name: '制作 担当', body: '入院のご案内の絵コンテ（第1稿）をお送りしました。\nご確認よろしくお願いいたします。', created_at: now() }],
          videos: [{ id: 1, program: '入院のご案内', title: '入院のご案内 初稿（サンプル動画）', path: 'v/sample.mp4', created_at: now(), comments: [] }] },
      ],
    };
    addFinished(d.hospitals[0]); d.v3b = true;
    return d;
  }
  // 完成済みの番組（「これまでの動画」の見本）
  function addFinished(h) {
    if (h.boards.some((b) => b.title === '外来受診のご案内')) return;
    h.boards.unshift({ id: 900, round_no: 3, title: '外来受診のご案内', status: 'final', created_at: '2025-11-20 10:00:00', published_at: '2025-11-20 10:00:00', submitted_at: '2025-11-28 15:00:00', final_at: '2025-12-10 18:00:00', cuts: cutsFrom(SAMPLE_CUTS, 901) });
    h.videos.unshift({ id: 899, program: '外来受診のご案内', title: '外来受診のご案内 完成版', path: 'v/sample.mp4', created_at: '2025-12-10 18:00:00', comments: [] });
  }
  // 前の形（動画ごと）のデータを、病院ごとにまとめ直す
  function migrate(old) {
    const d = seed(); d.seq = old.seq || d.seq;
    const h = d.hospitals[0];
    h.boards = old.projects.flatMap((p) => p.boards.map((b) => Object.assign({ title: p.title }, b)));
    h.messages = old.projects.flatMap((p) => p.messages).sort((a, b) => a.id - b.id);
    h.videos = old.projects.flatMap((p) => p.videos);
    return d;
  }
  // 病院がつけた参考資料（デモ：このブラウザのIndexedDBに保存。本番はサーバーに保存）
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('portal_demo_files', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const idbDo = async (mode, fn) => { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('f', mode); const q = fn(t.objectStore('f')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  window.DEMO_FILES = {
    put: async (file) => { const id = 'att' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); await idbDo('readwrite', (st) => st.put(file, id)); return id; },
    get: async (id) => { try { return await idbDo('readonly', (st) => st.get(id)); } catch (e) { return null; } },
    del: async (id) => { try { await idbDo('readwrite', (st) => st.delete(id)); } catch (e) {} },
    clear: async () => { try { await idbDo('readwrite', (st) => st.clear()); } catch (e) {} },
  };
  const FKEY = 'portal_demo_frames_v1';
  try { Object.assign(FILES, JSON.parse(localStorage.getItem(FKEY) || '{}')); } catch (e) {}
  let DB;
  try {
    DB = JSON.parse(localStorage.getItem(KEY));
    if (!DB) { const old = JSON.parse(localStorage.getItem(OLDKEY) || 'null'); DB = old && old.projects ? migrate(old) : seed(); }
  } catch (e) { DB = seed(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) {} };
  if (!DB.v3b) { const h1 = DB.hospitals.find((x) => x.id === 1); if (h1) addFinished(h1); DB.v3b = true; }
  save();

  const hosp = (hid) => DB.hospitals.find((p) => p.id === hid);
  const reps = () => [...new Set(DB.hospitals.map((x) => x.rep || '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
  // 営業担当ごとの色（名前から決める）
  const REP_COLORS = ['#1f5eff', '#e8590c', '#2b8a3e', '#ae3ec9', '#0c8599', '#c2255c', '#5f3dc4', '#a07900'];
  const repColor = (name) => { if (!name) return '#8a94a3'; let x = 0; for (const ch of name) x = (x * 31 + ch.codePointAt(0)) >>> 0; return REP_COLORS[x % REP_COLORS.length]; };
  window.__repColor = repColor;
  const LV = { rep: '', sort: 'rep' };
  try { Object.assign(LV, JSON.parse(localStorage.getItem('portal_demo_view') || '{}')); } catch (e) {}
  const allCuts = (p) => p.boards.flatMap((b) => b.cuts.map((c) => [b, c]));
  let ROLE = 'client';

  function api(a, hid, inp) {
    const p = hosp(hid);
    if (!p) return [404, { error: '病院が見つかりません' }];
    const name = ROLE === 'staff' ? '制作 担当' : ((inp.name || '').trim() || 'お客様');
    switch (a) {
      case 'state': return [200, {
        role: ROLE, me: ROLE === 'staff' ? '制作 担当' : null,
        project: Object.assign({ title: p.name, client_name: p.name }, ROLE === 'staff' ? { rep: p.rep || '', reps: reps(), pass: p.pass, client_emails: p.emails, url: 'https://（御社のサーバー）/c.php?k=' + (1000 + p.id).toString(36) + '…' } : {}),
        boards: JSON.parse(JSON.stringify(p.boards.filter((b) => ROLE === 'staff' || b.status !== 'draft'))),
        messages: p.messages, videos: p.videos }];
      case 'save_review': {
        const hit = allCuts(p).find(([, c]) => c.id === inp.cut_id);
        if (!hit) return [404, { error: 'カットが見つかりません' }];
        if (hit[0].status !== 'published') return [409, { error: 'この絵コンテはすでに送信済みです' }];
        Object.assign(hit[1], { needs_fix: inp.needs_fix ? 1 : 0, ok: !inp.needs_fix && inp.ok ? 1 : 0, hold: inp.needs_fix && inp.hold ? 1 : 0, comment: inp.comment || '', narration_edit: inp.narration_edit, reviewer_name: name, updated_at: now() });
        break;
      }
      case 'attach_file': case 'remove_file': {
        const hit = allCuts(p).find(([, c]) => c.id === inp.cut_id);
        if (!hit) return [404, { error: 'カットが見つかりません' }];
        if (ROLE !== 'staff' && hit[0].status !== 'published') return [409, { error: 'この絵コンテはすでに送信済みです' }];
        const c = hit[1]; c.files = c.files || [];
        if (a === 'attach_file') { if (c.files.length >= 10) return [400, { error: '1カットにつけられる資料は10個までです' }]; c.files.push({ id: inp.id, name: String(inp.fname || '資料'), size: +inp.size || 0, type: String(inp.type || ''), by: name, at: now() }); }
        else c.files = c.files.filter((f) => f.id !== inp.id);
        break;
      }
      case 'finalize_board': { const b = p.boards.find((x) => x.id === inp.board_id); if (!b) return [404, { error: '見つかりません' }]; b.status = 'final'; b.final_at = now(); break; }
      case 'save_scope': { const b = p.boards.find((x) => x.id === inp.board_id); if (b) b.scope = inp.scope || null; break; }
      case 'staff_edit_cut': {
        const hit = allCuts(p).find(([, c]) => c.id === inp.cut_id);
        if (!hit || hit[0].status !== 'draft') return [409, { error: '下書きの絵コンテだけ直せます' }];
        if (inp.narration != null) hit[1].narration = String(inp.narration);
        if (inp.done != null) hit[1].done = inp.done ? 1 : 0;
        break;
      }
      case 'make_fixed_round': {
        const base = p.boards.find((x) => x.id === inp.board_id && x.status === 'submitted');
        if (!base) return [404, { error: '赤入れが届いた絵コンテが見つかりません' }];
        const round = p.boards.filter((x) => x.title === base.title).reduce((m, x) => Math.max(m, x.round_no), 0) + 1;
        p.boards.push({ id: ++DB.seq, round_no: round, title: base.title, kind: 'check', base_id: base.id, status: 'draft', created_at: now(), published_at: null, submitted_at: null,
          cuts: base.cuts.map((c) => ({ id: ++DB.seq, no: c.no, image_path: c.image_path, narration: c.narration_edit != null ? c.narration_edit : c.narration, needs_fix: 0, comment: null, narration_edit: null, reviewer_name: null, updated_at: null,
            changed: +c.needs_fix ? 1 : 0, prev_narration: c.narration, request: c.comment || (c.narration_edit != null ? 'ナレーションの書き換え' : '') })) });
        break;
      }
      case 'request_revision': {
        const base = p.boards.find((x) => x.id === inp.board_id && x.status === 'final');
        if (!base) return [404, { error: '完成した絵コンテが見つかりません' }];
        const open = p.boards.find((x) => x.title === base.title && x.kind === 'revision' && x.status === 'published');
        if (open) return [200, { ok: true, board_id: open.id }];
        const round = p.boards.filter((x) => x.title === base.title).reduce((m, x) => Math.max(m, x.round_no), 0) + 1;
        const nb = { id: ++DB.seq, round_no: round, title: base.title, kind: 'revision', base_id: base.id, status: 'published', created_at: now(), published_at: now(), submitted_at: null,
          cuts: base.cuts.map((c) => ({ id: ++DB.seq, no: c.no, image_path: c.image_path, narration: c.narration_edit != null ? c.narration_edit : c.narration, needs_fix: 0, comment: null, narration_edit: null, reviewer_name: null, updated_at: null })) };
        p.boards.push(nb);
        p.messages.push({ id: ++DB.seq, sender: 'client', sender_name: name, body: `「${base.title}」の内容を変えたいので、修正の赤入れを始めました。`, created_at: now() });
        save();
        return [200, { ok: true, board_id: nb.id }];
      }
      case 'submit_board': {
        const b = p.boards.find((x) => x.id === inp.board_id);
        if (!b || b.status !== 'published') return [409, { error: '送信できる状態ではありません' }];
        b.status = 'submitted'; b.submitted_at = now();
        const nfix = b.cuts.filter((c) => +c.needs_fix).length;
        p.messages.push({ id: ++DB.seq, sender: 'client', sender_name: name, body: nfix ? (b.kind === 'check' ? `「${b.title}」の修正版を確認しました。まだ直してほしいところがあります（${nfix}カット）。` : `「${b.title}」の赤入れを送信しました（修正あり ${nfix}カット）。`) : (b.kind === 'check' ? `「${b.title}」の修正版を確認しました。OKです。` : `「${b.title}」は直すところがありません。このまま進めてください。`), created_at: now() });
        break;
      }
      case 'send_message': p.messages.push({ id: ++DB.seq, sender: ROLE, sender_name: name, body: inp.body, created_at: now() }); break;
      case 'video_comment': {
        const v = p.videos.find((x) => x.id === inp.video_id);
        v.comments.push({ id: ++DB.seq, sender: ROLE, sender_name: name, t_sec: inp.t || 0, body: inp.body, resolved: 0, created_at: now() });
        v.comments.sort((x, y) => x.t_sec - y.t_sec); break;
      }
      case 'resolve_comment': for (const v of p.videos) for (const c of v.comments) if (c.id === inp.id) c.resolved = c.resolved ? 0 : 1; break;
      case 'publish_board': {
        const b = p.boards.find((x) => x.id === inp.board_id);
        b.status = 'published'; b.published_at = now();
        if (b.kind === 'check') p.messages.push({ id: ++DB.seq, sender: 'staff', sender_name: '制作 担当', body: `「${b.title}」の修正版（第${b.round_no}稿）をお送りしました。直したカットをご確認のうえ、「OK」か「NO」を押してください。`, created_at: now() });
        save();
        return [200, { ok: true, mailed: 0, note: inp.mail ? '公開しました（デモのためメールは送っていません。実際は病院のメールアドレスに届きます）' : '公開しました' }];
      }
      case 'reopen_board': { const b = p.boards.find((x) => x.id === inp.board_id); b.status = 'published'; b.submitted_at = null; break; }
      case 'delete_board': p.boards = p.boards.filter((x) => !(x.id === inp.board_id && x.status === 'draft')); break;
      case 'delete_video': p.videos = p.videos.filter((x) => x.id !== inp.video_id); break;
      case 'update_hospital': if ((inp.name || '').trim()) p.name = inp.name.trim(); p.emails = inp.emails || ''; if (inp.rep != null) p.rep = String(inp.rep).trim(); break;
      case 'new_pass': p.pass = newPass(); break;
      case 'upload_chunk': return [400, { error: 'デモではファイルのアップロードはできません（実際の環境では使えます）' }];
      default: return [400, { error: '不明な操作です' }];
    }
    save();
    return [200, { ok: true }];
  }

  window.DEMO_PUBLISH = async (tb) => {
    const p = hosp(window.BOOT.pid);
    const prevB = p.boards.filter((x) => x.title === tb.title && x.status !== 'draft').pop();
    const round = (p.boards.filter((x) => x.title === tb.title).reduce((m, x) => Math.max(m, x.round_no), 0)) + 1;
    const bid = ++DB.seq, cv = document.createElement('canvas'), extra = {};
    const cuts = [];
    for (const [k, c] of tb.cuts.entries()) {
      await window.TOOL.drawFrame(cv, c, tb.subtitle || tb.title);
      const key = `g/${bid}/cut${k + 1}.jpg`;
      FILES[key] = extra[key] = cv.toDataURL('image/jpeg', 0.82);
      const pc = prevB && prevB.cuts[k];
      const chg = prevB ? (!pc || +pc.needs_fix || (pc.narration || '') !== (c.narration || '')) : false;
      cuts.push({ id: ++DB.seq, no: k + 1, image_path: key, narration: c.narration || '', needs_fix: 0, comment: null, narration_edit: null, reviewer_name: null, updated_at: null,
        ...(chg ? { changed: 1, prev_narration: pc ? pc.narration : '', request: pc ? (pc.comment || '') : '新しいカット' } : {}) });
    }
    p.boards.push({ id: bid, round_no: round, title: tb.title, tool_id: tb.id, ...(prevB ? { kind: 'check' } : {}), status: 'published', created_at: now(), published_at: now(), submitted_at: null, cuts });
    p.messages.push({ id: ++DB.seq, sender: 'staff', sender_name: '制作 担当', body: `「${tb.title}」の絵コンテ（第${round}稿）をお送りしました。ご確認よろしくお願いいたします。`, created_at: now() });
    save();
    try { const all = JSON.parse(localStorage.getItem(FKEY) || '{}'); localStorage.setItem(FKEY, JSON.stringify(Object.assign(all, extra))); } catch (e) {}
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = `第${round}稿として病院に公開しました（デモのためメールは送っていません）。病院の方の画面で確認できます`;
    document.body.append(t); setTimeout(() => t.remove(), 6000);
    return round;
  };

  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opt) => {
    if (typeof url === 'string' && url.startsWith('demo-api')) {
      const u = new URL(url, 'https://demo.invalid/');
      let inp = {};
      try { inp = opt && typeof opt.body === 'string' ? JSON.parse(opt.body) : {}; } catch (e) {}
      const [st, body] = api(u.searchParams.get('a'), +u.searchParams.get('pid'), inp);
      return new Response(JSON.stringify(body), { status: st, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opt);
  };
  // ブラウザの確認ダイアログが使えない環境向け（デモのみ）
  window.confirm = () => true;
  window.prompt = () => 'デモ 花子';

  let timers = [];
  window.__portalInterval = (f, ms) => { const t = setInterval(f, ms); timers.push(t); return t; };

  const app = document.getElementById('app');
  const bar = document.getElementById('bar');
  const h = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function header(left, right) { bar.innerHTML = '<b>' + left + '</b><span>' + (right || '') + '</span>'; }
  function clear() { timers.forEach(clearInterval); timers = []; document.querySelectorAll('.sendbar').forEach((x) => x.remove()); app.innerHTML = ''; window.scrollTo(0, 0); }
  function setActive(side) { document.querySelectorAll('#switch button[data-side]').forEach((b) => b.classList.toggle('on', b.dataset.side === side)); }

  // 病院の状態（一覧のバッジ用）
  function hstate(p) {
    const chips = [];
    const titles = [...new Set(p.boards.map((b) => b.title))];
    const latest = titles.map((t) => p.boards.filter((b) => b.title === t).pop());
    const sub = latest.filter((b) => b.status === 'submitted'), wait = latest.filter((b) => b.status === 'published').length;
    const red = sub.filter((b) => b.cuts.some((c) => +c.needs_fix)).length, ok = sub.length - red;
    if (red) chips.push('<span class="chip submitted">赤入れが届きました ' + red + '件</span>');
    if (ok) chips.push('<span class="chip okchip">OKが届きました ' + ok + '件</span>');
    if (wait) chips.push('<span class="chip published">病院が確認中 ' + wait + '件</span>');
    const last = p.messages[p.messages.length - 1];
    if (last && last.sender === 'client') chips.push('<span class="chip submitted">メッセージ 返信待ち</span>');
    const open = p.videos.reduce((n, v) => n + v.comments.filter((c) => c.sender === 'client' && !c.resolved).length, 0);
    if (open) chips.push('<span class="chip submitted">動画コメント 未対応 ' + open + '件</span>');
    return { chips: chips.join('') || '<span class="chip">動きなし</span>', titles, todo: !!(red || open || (last && last.sender === 'client')) };
  }

  function go(view) {
    clear();
    const [kind, id] = view.split(':');
    document.body.className = kind.startsWith('s') ? 'admin' : 'client';
    setActive(kind.startsWith('s') ? 'staff' : 'hospital');
    if (kind === 'hgate') {
      const p = DB.authed && hosp(DB.authed);
      if (p) return go('hproj:' + p.id);
      header('MSP Co.,Ltd.｜ICナビ');
      const hint = DB.hospitals.map((x) => h(x.name) + '：<b>' + x.pass + '</b>').join('　');
      app.innerHTML = '<div class="narrow gate"><h1>動画制作のご確認ページ</h1><p>お知らせした<b>暗証番号（6けたの数字）</b>を入れて「開く」を押してください。</p><p class="demo-hint">デモの暗証番号　' + hint + '<br><span class="small">（本番では病院ごとに専用のURLがあり、その病院の暗証番号で開きます）</span></p><p class="err" id="gerr" hidden></p><form class="card" id="gform"><input class="pass-input" id="gpass" inputmode="numeric" maxlength="12" placeholder="000000" autocomplete="off"><button class="btn primary big">開く</button></form><p class="small muted">暗証番号がわからないときは、MSP Co.,Ltd. の担当者までお問い合わせください。</p></div>';
      document.getElementById('gform').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = document.getElementById('gpass').value.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 65248)).replace(/\D/g, '');
        const hit = DB.hospitals.find((x) => x.pass === v);
        if (hit) { DB.authed = hit.id; save(); go('hproj:' + hit.id); }
        else { const er = document.getElementById('gerr'); er.hidden = false; er.textContent = '暗証番号が違います。もう一度お試しください。'; }
      });
    } else if (kind === 'hproj' || kind === 'sproj') {
      ROLE = kind === 'sproj' ? 'staff' : 'client';
      const p = hosp(+id); if (!p) return go(ROLE === 'staff' ? 'slist' : 'hgate');
      header(ROLE === 'staff' ? 'MSP Co.,Ltd.｜ICナビ 映像制作ダッシュボード' : 'MSP Co.,Ltd.｜ICナビ', ROLE === 'staff' ? '<a href="#" data-go="slist">← 病院の一覧</a>　営業 担当' : '<a href="#" data-go="hlogout">閉じる</a>');
      window.BOOT = { role: ROLE, pid: +id, api: 'demo-api', file: 'demo-file', csrf: 'demo', company: 'MSP Co.,Ltd.', title: '', client: p.name, fileMap: FILES };
      PORTAL_APP();
    } else if (kind === 'hlogout') {
      DB.authed = null; save(); return go('hgate');
    } else if (kind === 'slearn') {
      ROLE = 'staff';
      header('MSP Co.,Ltd.｜ICナビ 映像制作ダッシュボード', '<a href="#" data-go="slist">← 病院の一覧</a>　営業 担当');
      const box = document.createElement('div'); app.append(box);
      if (window.TOOL) window.TOOL.mount(box, { projectId: null, hospital: '', title: '', view: 'learn', hospitalNames: DB.hospitals.map((x) => x.name), redlines: window.__learnRedlines || null });
      window.__learnRedlines = null;
    } else if (kind === 'slist') {
      ROLE = 'staff';
      header('MSP Co.,Ltd.｜ICナビ 映像制作ダッシュボード', '営業 担当');
      const all = reps();
      const NONE = '（未設定）';
      const hasNone = DB.hospitals.some((x) => !x.rep);
      if (LV.rep && !all.includes(LV.rep) && LV.rep !== NONE) LV.rep = '';
      if (!['todo', 'new', 'name'].includes(LV.sort)) LV.sort = 'todo';
      const order = { name: (x, y) => x.name.localeCompare(y.name, 'ja'), new: (x, y) => y.id - x.id,
        todo: (x, y) => (+hstate(y).todo - +hstate(x).todo) || (y.id - x.id) };
      const tile = (p) => {
        const st = hstate(p);
        return '<a class="htile' + (st.todo ? ' todo' : '') + '" href="#" data-go="sproj:' + p.id + '" style="--rc:' + repColor(p.rep) + '">'
          + '<span class="hname">' + h(p.name) + '</span>'
          + '<span class="hboards">' + (st.titles.length ? st.titles.map((t) => '<span>' + h(t) + '</span>').join('') : '<span class="muted">絵コンテなし</span>') + '</span>'
          + '<span class="pchips">' + st.chips + '</span></a>';
      };
      // 担当者ごとの列。病院は列の下へ積み重なる
      const cols = [...all, ...(hasNone ? [NONE] : [])].filter((r) => !LV.rep || r === LV.rep).map((r) => {
        const list = DB.hospitals.filter((x) => (x.rep || NONE) === r).sort(order[LV.sort]);
        const c = r === NONE ? '#687383' : repColor(r);
        return '<section class="hcol" style="--rc:' + c + '"><div class="hcol-head"><span class="hrep">' + h(r === NONE ? '担当未設定' : r) + '</span><span class="small muted">' + list.length + '件</span></div>' + list.map(tile).join('') + '</section>';
      }).join('');
      const opt = (v, label) => '<option value="' + h(v) + '"' + (LV.rep === v ? ' selected' : '') + '>' + h(label) + '</option>';
      app.innerHTML = '<div class="row spread"><h1 class="m0">病院</h1><div class="row m0"><button class="btn big learnbtn" data-go="slearn">📚 ナビ子様の学習コーナー</button><button class="btn primary big" id="addH">＋ 病院を登録</button></div></div>'
        + '<p class="muted">絵コンテを作るときは、まず病院を登録して、病院を開いて「✎ 絵コンテを作る」から始めます。</p>'
        + '<form class="card" id="hform" hidden><h2 class="m0">病院を登録</h2><label>病院名<input id="hname" placeholder="例：〇〇総合病院" required></label>'
        + '<label>営業担当<select id="hrepSel">' + all.map((r) => '<option value="' + h(r) + '"' + (r === LV.rep ? ' selected' : '') + '>' + h(r) + '</option>').join('') + '<option value="__new">＋ 新しい担当者を入れる</option></select></label>'
        + '<label id="hrepNewL" hidden>新しい担当者の名前<input id="hrepNew" placeholder="例：高井 基行"></label>'
        + '<label>病院のメールアドレス（お知らせの宛先・複数はカンマ区切り）<input id="hmail" placeholder="例：info@hospital.example.jp"></label><p class="small muted">登録すると、この病院専用のURLと暗証番号（6けた）ができます。</p><div class="row"><button class="btn primary">登録して開く</button><button type="button" class="btn" id="hcancel">やめる</button></div></form>'
        + '<div class="hbar"><label class="hsel">営業担当 <select id="hrepF">' + opt('', 'みんな') + all.map((r) => opt(r, r)).join('') + (hasNone ? opt(NONE, '担当未設定') : '') + '</select></label>'
        + '<label class="hsel">並び順 <select id="hsort"><option value="todo">対応が必要な順</option><option value="new">新しく登録した順</option><option value="name">病院名順</option></select></label></div>'
        + '<div class="hcols">' + (cols || '<p class="muted">この担当の病院はありません。</p>') + '</div>';
      const keep = () => { try { localStorage.setItem('portal_demo_view', JSON.stringify(LV)); } catch (e) {} };
      const rf = document.getElementById('hrepF'); rf.addEventListener('change', () => { LV.rep = rf.value; keep(); go('slist'); });
      const sel = document.getElementById('hsort'); sel.value = LV.sort; sel.addEventListener('change', () => { LV.sort = sel.value; keep(); go('slist'); });
      const form = document.getElementById('hform');
      const rs = document.getElementById('hrepSel'), rnL = document.getElementById('hrepNewL'), rn = document.getElementById('hrepNew');
      const syncRep = () => { rnL.hidden = rs.value !== '__new'; rn.required = rs.value === '__new'; };
      if (!all.length) rs.value = '__new';
      rs.addEventListener('change', () => { syncRep(); if (!rnL.hidden) rn.focus(); }); syncRep();
      document.getElementById('addH').addEventListener('click', () => { form.hidden = false; document.getElementById('hname').focus(); });
      document.getElementById('hcancel').addEventListener('click', () => { form.hidden = true; });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('hname').value.trim(); if (!name) return;
        if (DB.hospitals.some((x) => x.name === name)) { alert('同じ名前の病院がもう登録されています'); return; }
        const rep = rs.value === '__new' ? rn.value.trim() : rs.value;
        const p = { id: ++DB.seq, name, rep, pass: newPass(), emails: document.getElementById('hmail').value.trim(), created_at: now(), boards: [], messages: [], videos: [] };
        DB.hospitals.push(p); save();
        try { localStorage.setItem('tab_staff_' + p.id, 'make'); } catch (er) {}
        go('sproj:' + p.id);
      });
    }
    current = view;
  }
  let current = 'hgate';
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-go]');
    if (a) { e.preventDefault(); go(a.dataset.go); }
  });
  document.querySelectorAll('#switch button[data-side]').forEach((b) => b.addEventListener('click', () => go(b.dataset.side === 'staff' ? 'slist' : 'hgate')));
  document.getElementById('reset').addEventListener('click', async () => { await window.DEMO_FILES.clear(); DB = seed(); save(); try { localStorage.removeItem(FKEY); localStorage.removeItem(OLDKEY); } catch (e) {} if (window.__resetToolDemo) window.__resetToolDemo(); location.reload(); });
  go('hgate');
}
