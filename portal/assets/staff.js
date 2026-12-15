// 映像制作ダッシュボード：病院の一覧（営業担当ごとの列）と、病院の登録。お試し版 demo_shell2.js の「slist」を本番用にしたもの
(function () {
  'use strict';
  const B = window.BOOT;
  const app = document.getElementById('app');
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const REP_COLORS = ['#1f5eff', '#e8590c', '#2b8a3e', '#ae3ec9', '#0c8599', '#c2255c', '#5f3dc4', '#a07900'];
  const repColor = (name) => { if (!name) return '#8a94a3'; let x = 0; for (const ch of name) x = (x * 31 + ch.codePointAt(0)) >>> 0; return REP_COLORS[x % REP_COLORS.length]; };
  const LV = { rep: '', sort: 'todo' };
  try { Object.assign(LV, JSON.parse(localStorage.getItem('portal_view') || '{}')); } catch (e) {}
  const keep = () => { try { localStorage.setItem('portal_view', JSON.stringify(LV)); } catch (e) {} };
  let list = [];

  async function api(a, body) {
    const r = await fetch(B.api + '?a=' + a, body ? { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF': B.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { credentials: 'same-origin' });
    let j = {}; try { j = await r.json(); } catch (e) { j = { error: '通信に失敗しました（' + r.status + '）' }; }
    if (j.relogin) { location.reload(); throw new Error(j.error); }
    if (!r.ok || j.error) throw new Error(j.error || '通信に失敗しました');
    return j;
  }
  function chips(p) {
    const c = [];
    if (p.red) c.push('<span class="chip submitted">赤入れが届きました ' + p.red + '件</span>');
    if (p.ok) c.push('<span class="chip okchip">OKが届きました ' + p.ok + '件</span>');
    if (p.wait) c.push('<span class="chip published">病院が確認中 ' + p.wait + '件</span>');
    if (p.reply) c.push('<span class="chip submitted">メッセージ 返信待ち</span>');
    if (p.open) c.push('<span class="chip submitted">動画コメント 未対応 ' + p.open + '件</span>');
    return c.join('') || '<span class="chip">動きなし</span>';
  }
  const todo = (p) => !!(p.red || p.open || p.reply);

  function render() {
    const NONE = '（未設定）';
    const all = [...new Set(list.map((x) => x.rep || '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
    const hasNone = list.some((x) => !x.rep);
    if (LV.rep && !all.includes(LV.rep) && LV.rep !== NONE) LV.rep = '';
    if (!['todo', 'new', 'name'].includes(LV.sort)) LV.sort = 'todo';
    const order = { name: (x, y) => x.name.localeCompare(y.name, 'ja'), new: (x, y) => y.id - x.id, todo: (x, y) => (+todo(y) - +todo(x)) || (y.id - x.id) };
    const tile = (p) => '<a class="htile' + (todo(p) ? ' todo' : '') + '" href="hospital.php?id=' + p.id + '" style="--rc:' + repColor(p.rep) + '">'
      + '<span class="hname">' + h(p.name) + '</span>'
      + '<span class="hboards">' + (p.titles.length ? p.titles.map((t) => '<span>' + h(t) + '</span>').join('') : '<span class="muted">絵コンテなし</span>') + '</span>'
      + '<span class="pchips">' + chips(p) + '</span></a>';
    const cols = [...all, ...(hasNone ? [NONE] : [])].filter((r) => !LV.rep || r === LV.rep).map((r) => {
      const ls = list.filter((x) => (x.rep || NONE) === r).sort(order[LV.sort]);
      return '<section class="hcol" style="--rc:' + (r === NONE ? '#687383' : repColor(r)) + '"><div class="hcol-head"><span class="hrep">' + h(r === NONE ? '担当未設定' : r) + '</span><span class="small muted">' + ls.length + '件</span></div>' + ls.map(tile).join('') + '</section>';
    }).join('');
    const opt = (v, label) => '<option value="' + h(v) + '"' + (LV.rep === v ? ' selected' : '') + '>' + h(label) + '</option>';
    app.innerHTML = '<div class="row spread"><h1 class="m0">病院</h1><div class="row m0"><a class="btn big learnbtn" href="learn.php">📚 ナビ子様の学習コーナー</a><button class="btn primary big" id="addH">＋ 病院を登録</button></div></div>'
      + '<p class="muted">絵コンテを作るときは、まず病院を登録して、病院を開いて「✎ 絵コンテを作る」から始めます。</p>'
      + '<form class="card" id="hform" hidden><h2 class="m0">病院を登録</h2><label>病院名<input id="hname" placeholder="例：〇〇総合病院" required></label>'
      + '<label>営業担当<select id="hrepSel">' + all.map((r) => '<option value="' + h(r) + '"' + (r === LV.rep ? ' selected' : '') + '>' + h(r) + '</option>').join('') + '<option value="__new">＋ 新しい担当者を入れる</option></select></label>'
      + '<label id="hrepNewL" hidden>新しい担当者の名前<input id="hrepNew" placeholder="例：営業 太郎"></label>'
      + '<label>病院のメールアドレス（お知らせの宛先・複数はカンマ区切り）<input id="hmail" placeholder="例：info@hospital.example.jp"></label><p class="small muted">登録すると、この病院専用のURLと暗証番号（6けた）ができます。暗証番号は登録した直後の「病院の設定」でだけ見られます。</p><p class="err" id="herr" hidden></p><div class="row"><button class="btn primary">登録して開く</button><button type="button" class="btn" id="hcancel">やめる</button></div></form>'
      + '<div class="hbar"><label class="hsel">営業担当 <select id="hrepF">' + opt('', 'みんな') + all.map((r) => opt(r, r)).join('') + (hasNone ? opt(NONE, '担当未設定') : '') + '</select></label>'
      + '<label class="hsel">並び順 <select id="hsort"><option value="todo">対応が必要な順</option><option value="new">新しく登録した順</option><option value="name">病院名順</option></select></label></div>'
      + '<div class="hcols">' + (cols || '<p class="muted">' + (list.length ? 'この担当の病院はありません。' : 'まだ病院が登録されていません。') + '</p>') + '</div>';
    const rf = document.getElementById('hrepF'); rf.addEventListener('change', () => { LV.rep = rf.value; keep(); render(); });
    const sel = document.getElementById('hsort'); sel.value = LV.sort; sel.addEventListener('change', () => { LV.sort = sel.value; keep(); render(); });
    const form = document.getElementById('hform');
    const rs = document.getElementById('hrepSel'), rnL = document.getElementById('hrepNewL'), rn = document.getElementById('hrepNew');
    const syncRep = () => { rnL.hidden = rs.value !== '__new'; rn.required = rs.value === '__new'; };
    if (!all.length) rs.value = '__new';
    rs.addEventListener('change', () => { syncRep(); if (!rnL.hidden) rn.focus(); }); syncRep();
    document.getElementById('addH').addEventListener('click', () => { form.hidden = false; document.getElementById('hname').focus(); });
    document.getElementById('hcancel').addEventListener('click', () => { form.hidden = true; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('hname').value.trim(); if (!name) return;
      const er = document.getElementById('herr');
      try {
        const r = await api('create_hospital', { name, rep: rs.value === '__new' ? rn.value.trim() : rs.value, emails: document.getElementById('hmail').value.trim() });
        try { localStorage.setItem('tab_staff_' + r.id, 'settings'); } catch (x) {}
        location.href = 'hospital.php?id=' + r.id;
      } catch (x) { er.hidden = false; er.textContent = x.message; }
    });
  }
  async function load() {
    try { list = (await api('hospitals')).hospitals; render(); }
    catch (e) { app.innerHTML = '<p class="err">' + h(e.message) + '</p>'; }
  }
  load();
  setInterval(() => { if (!document.hidden && document.getElementById('hform') && document.getElementById('hform').hidden) load(); }, 60000);
})();
