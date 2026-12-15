// 病院の画面（病院の方・制作側 共通）。お試し版の app_demo.js を本番用に直したもの（変えた所に「本番：」の印）
(function () {
  'use strict';
  const B = window.BOOT;
  const isStaff = B.role === 'staff';
  const app = document.getElementById('app');
  let S = null;              // サーバーから取った状態
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  const tabKey = 'tab_' + B.role + '_' + B.pid;
  let tab = store.get(tabKey) || store.get('tab' + B.pid) || (isStaff ? 'make' : 'board');
  if (!isStaff && !['board', 'msg', 'video'].includes(tab)) tab = 'board';
  let boardTitle = null;    // 表示中の絵コンテ（タイトル）
  let boardIdx = null;       // 表示中の稿（null=最新）
  let onlyFix = false;       // 制作側：修正ありのみ表示
  let videoIdx = 0;
  const nameKey = 'portal_name_' + B.pid;

  // ---------- 小さな道具 ----------
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }
  async function api(a, body, method) {
    const opt = { method: method || (body ? 'POST' : 'GET'), headers: { 'X-CSRF': B.csrf }, credentials: 'same-origin' };
    if (body instanceof FormData) opt.body = body;
    else if (body) { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
    const r = await fetch(B.api + '?a=' + a + '&pid=' + B.pid, opt);
    let j = {};
    try { j = await r.json(); } catch (e) { j = { error: '通信に失敗しました（' + r.status + '）' }; }
    if (j.relogin) { location.reload(); throw new Error(j.error); }
    if (!r.ok || j.error) throw new Error(j.error || '通信に失敗しました');
    return j;
  }
  const fileUrl = (rel) => (B.fileMap && B.fileMap[rel]) || (B.file + '?pid=' + B.pid + '&f=' + encodeURIComponent(rel));
  const fmtT = (t) => { t = Math.floor(t); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  const fmtD = (s) => s ? s.slice(0, 16).replace('-', '/').replace('-', '/') : '';
  function toast(msg, bad) {
    const t = el('div', { class: 'toast' + (bad ? ' bad' : ''), text: msg });
    document.body.append(t); setTimeout(() => t.remove(), bad ? 6000 : 2500);
  }
  function myName() { return store.get(nameKey) || ''; }
  function askName() {
    let n = myName();
    if (isStaff) return S.me || '';
    if (!n) {
      try { n = (prompt('お名前を入れてください（コメントやメッセージに表示されます）', '') || '').trim(); } catch (e) { n = ''; }
      if (n) store.set(nameKey, n);
    }
    return n || 'お客様';
  }

  // 赤ペン風の差分（1文字ずつ）
  function diff(a, b) {
    const n = a.length, m = b.length;
    if (n * m > 400000) return [['del', a], ['ins', b]];
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = []; let i = 0, j = 0;
    const push = (t, c) => { if (out.length && out[out.length - 1][0] === t) out[out.length - 1][1] += c; else out.push([t, c]); };
    while (i < n && j < m) {
      if (a[i] === b[j]) { push('eq', a[i]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) { push('del', a[i]); i++; }
      else { push('ins', b[j]); j++; }
    }
    while (i < n) push('del', a[i++]);
    while (j < m) push('ins', b[j++]);
    return out;
  }
  function diffView(orig, edit) {
    const box = el('div', { class: 'diff' });
    for (const [t, s] of diff(orig, edit)) box.append(t === 'eq' ? document.createTextNode(s) : el(t, { text: s }));
    return box;
  }

  // ---------- 全体 ----------
  async function load() {
    try { S = await api('state'); render(); }
    catch (e) { app.textContent = ''; app.append(el('p', { class: 'err', text: e.message })); }
  }
  function render() {
    const keepY = window.scrollY;
    app.textContent = '';
    app.append(el('div', { class: 'head' },
      el('div', null, el('div', { class: 'muted', text: isStaff ? '病院' : '動画制作のご確認ページ' }), el('h1', { text: S.project.client_name + (isStaff ? '' : ' 様') })),
      isStaff ? el('span', { class: 'hrep big', style: '--rc:' + (window.__repColor ? window.__repColor(S.project.rep) : '#888') }, el('i'), S.project.rep ? '営業担当：' + S.project.rep : '営業担当：未設定') : null));
    const tabs = [['board', isStaff ? '公開した絵コンテ・赤入れ' : '絵コンテのご確認'], ['archive', 'これまでの動画'], ['msg', 'メッセージ'], ['video', '動画']];
    if (isStaff) { tabs.unshift(['make', '✎ 絵コンテを作る']); tabs.push(['settings', '病院の設定']); }
    const nav = el('nav', { class: 'tabs' });
    for (const [k, label] of tabs) {
      let badge = '';
      if (k === 'msg' && S.messages.length) badge = ' (' + S.messages.length + ')';
      if (k === 'board' && !isStaff) { const n = S.boards.filter((b) => b.status === 'published').length; const h = S.boards.filter((b) => b.status === 'published').reduce((a, b) => a + b.cuts.filter((c) => +c.needs_fix && +c.hold).length, 0); if (n) badge = ' (' + n + ')' + (h ? ' ⏸保留' + h : ''); }
      nav.append(el('button', { class: tab === k ? 'on' : '', onclick: () => { const prev = tab; tab = k; store.set(tabKey, k); if (prev === 'make') load(); else render(); window.scrollTo(0, 0); } }, label + badge));
    }
    app.append(nav);
    const body = el('section', { class: 'panel' });
    app.append(body);
    document.querySelectorAll('.sendbar').forEach((x) => x.remove());
    ({ board: renderBoard, archive: renderArchive, msg: renderMsg, video: renderVideo, settings: renderSettings, make: renderMake })[tab](body);
    window.scrollTo(0, keepY);
  }

  // ---------- 絵コンテ ----------
  const statusLabel = { draft: '下書き（お客様には見えません）', published: isStaff ? 'お客様確認中' : 'ご確認ください', submitted: '赤入れ送信済み', final: '完成' };
  const roundName = (b) => b.kind === 'revision' ? '修正のご依頼（第' + b.round_no + '稿）' : b.kind === 'check' ? '修正版（第' + b.round_no + '稿）' : '第' + b.round_no + '稿';

  function renderBoard(body) {
    // 病院の方には、いま確認する絵コンテだけを出す（完成したものは「これまでの動画」へ）
    const pool = isStaff ? S.boards : S.boards.filter((x) => x.status !== 'final');
    if (!pool.length) {
      body.append(el('p', { class: 'muted big-note', text: isStaff ? 'まだ絵コンテがありません。「✎ 絵コンテを作る」から作れます。' : 'いまご確認いただく絵コンテはありません。' }));
      if (!isStaff && S.boards.some((x) => x.status === 'final')) body.append(el('p', null, '完成した動画と絵コンテは ', el('button', { class: 'btn', onclick: () => { tab = 'archive'; store.set(tabKey, tab); render(); } }, 'これまでの動画'), ' で見られます。内容を変えたいときも、そちらから修正を依頼できます。'));
      return;
    }
    const titles = [...new Set(pool.map((x) => x.title || '絵コンテ'))];
    if (!titles.includes(boardTitle)) { boardTitle = titles[titles.length - 1]; boardIdx = null; }
    const same = pool.map((x, i) => [x, i]).filter(([x]) => (x.title || '絵コンテ') === boardTitle);
    if (titles.length > 1) {
      body.append(el('div', { class: 'seg' }, titles.map((t) => {
        const last = pool.filter((x) => (x.title || '絵コンテ') === t).pop();
        return el('button', { class: t === boardTitle ? 'on' : '', onclick: () => { boardTitle = t; boardIdx = null; render(); } }, el('b', { text: t }), el('span', { class: 'chip ' + last.status, text: roundName(last) + ' ' + (statusLabel[last.status] || '') }));
      })));
    }
    const idx = boardIdx != null && same.some(([, i]) => i === boardIdx) ? boardIdx : same[same.length - 1][1];
    const b = pool[idx];
    if (same.length > 1) {
      const sel = el('select', { onchange: (e) => { boardIdx = +e.target.value; render(); } });
      same.forEach(([x, i]) => sel.append(el('option', { value: i, selected: i === idx }, roundName(x) + '　' + (statusLabel[x.status] || ''))));
      body.append(el('div', { class: 'row' }, el('span', { text: '表示する稿：' }), sel));
    }
    body.append(el('h2', null, (b.title || '') + '　' + roundName(b) + '　', el('span', { class: 'chip ' + b.status, text: statusLabel[b.status] })));
    const fixCount = b.cuts.filter((c) => +c.needs_fix).length;
    const editable = !isStaff && b.status === 'published';

    if (isStaff) {
      const acts = el('div', { class: 'row' });
      if (b.status === 'draft') {
        acts.append(el('button', { class: 'btn primary', onclick: () => publish(b, true) }, '公開して、お客様にメールで知らせる'));
        acts.append(el('button', { class: 'btn', onclick: () => publish(b, false) }, '公開のみ（メールなし）'));
        acts.append(el('button', { class: 'btn danger', onclick: async () => { if (!confirm('この下書きを削除しますか？')) return; try { await api('delete_board', { board_id: b.id }); boardIdx = null; load(); } catch (e) { toast(e.message, true); } } }, '下書きを削除'));
      }
      if (b.status === 'submitted' && fixCount) acts.append(el('button', { class: 'btn primary', onclick: async () => {
        const fixes = b.cuts.filter((c) => +c.needs_fix);
        if (b.tool_id && window.TOOL && window.TOOL.applyRedlines) {
          // 絵コンテ作成ツールで直す：ナレーションの書き換えは反映済み、ほかの要望は「確認事項」に入る
          try {
            // 先に「絵コンテを作る」を開いて作成ツールを起動してから、赤入れを入れる
            tab = 'make'; store.set(tabKey, tab); render();
            const n = await window.TOOL.applyRedlines(b.tool_id, fixes.map((c) => ({ no: c.no, narration: c.narration_edit, comment: c.comment || '', files: (c.files || []).map((f) => f.name), hold: +c.hold })));
            await window.TOOL.open(b.tool_id);
            toast('赤入れを入れました（ナレーション ' + n + 'か所を反映）。残りは「確認事項」を見て直し、「病院に公開」を押してください');
          } catch (e) { toast(e.message || '絵コンテを開けませんでした', true); }
          return;
        }
        if (!confirm('病院の赤入れ（ナレーションの書き換え）を反映した修正版を、下書きとして作りますか？')) return;
        try { await api('make_fixed_round', { board_id: b.id }); boardIdx = null; toast('修正版（下書き）を作りました。直しきれていないところを直してから「公開」してください'); load(); } catch (e) { toast(e.message, true); }
      } }, '✎ 赤入れを見ながら修正版を作る'));
      if (b.status === 'submitted' && fixCount) acts.append(el('button', { class: 'btn learnbtn', onclick: () => {
        window.__learnRedlines = { hospital: S.project.client_name, title: b.title, items: b.cuts.filter((c) => +c.needs_fix).map((c) => ({ cut: c.no, comment: c.comment || '', before: c.narration || '', after: c.narration_edit != null ? c.narration_edit : '' })) };
        // 本番：学習コーナーのページへ赤入れを持っていく
        try { sessionStorage.setItem('learnRedlines', JSON.stringify(window.__learnRedlines)); } catch (e) {}
        location.href = B.learnUrl;
      } }, '📚 この赤入れをナビ子様に学ばせる'));
      if (b.status === 'submitted') acts.append(el('button', { class: 'btn', onclick: async () => { if (!confirm('お客様がもう一度入力・送信できる状態に戻しますか？')) return; await api('reopen_board', { board_id: b.id }); load(); } }, 'お客様が再入力できるように戻す'));
      if (b.status === 'published' || b.status === 'submitted') acts.append(el('button', { class: 'btn', onclick: async () => { if (!confirm('この稿を「完成」にしますか？\n病院の方の「これまでの動画」に入り、あとから修正の依頼ができるようになります。')) return; await api('finalize_board', { board_id: b.id }); toast('完成にしました'); load(); } }, '✓ 完成にする'));
      acts.append(el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: onlyFix, onchange: (e) => { onlyFix = e.target.checked; render(); } }), '修正ありのカットだけ表示'));
      acts.append(el('button', { class: 'btn', onclick: () => exportCsv(b) }, '赤入れをCSV（Excel用）で保存'));
      body.append(acts);
      body.append(el('p', { class: 'summary', text: b.status === 'submitted' && !fixCount ? (b.kind === 'check' ? '病院から修正版に「OK」が届きました（' : '病院から「修正なし・このまま進めてください」と届きました（') + fmtD(b.submitted_at) + '）' : '全' + b.cuts.length + 'カット中、修正あり ' + fixCount + 'カット' + (b.submitted_at ? '（' + fmtD(b.submitted_at) + ' 送信）' : '') }));
      if (fixCount && b.status !== 'draft') body.append(scopePanel(b));
    } else if (editable && b.kind === 'check' && !fixMode.has(b.id) && !fixCount) {
      renderCheck(body, b);
      return;
    } else if (editable && viewMode === 'step') {
      renderSteps(body, b);
      return;
    } else if (editable) {
      // 説明は短く。くわしい使い方はたたんでおく
      body.append(el('div', { class: 'guide slim' },
        el('div', { class: 'steps3' },
          el('div', null, el('b', { text: '1' }), el('span', null, '直したいカットの ', el('span', { class: 'fakebtn', text: '✎ 修正あり' }))),
          el('div', null, el('b', { text: '2' }), el('span', null, 'ナレーションを正しい文に直して ', el('span', { class: 'fakebtn ok', text: '✓ 入力を終える' }))),
          el('div', null, el('b', { text: '3' }), el('span', null, '最後に下の ', el('span', { class: 'fakebtn', text: '送信' })))),
        el('div', { class: 'small muted' }, b.kind === 'revision' ? '変わったところ（場所・時間・電話番号など）だけ直してください。' : b.kind === 'check' ? 'まだ直してほしいカットにだけ「✎ 修正あり」をつけてください。' : '', b.kind === 'check' ? '' : '直すところがなければ、そのまま下の「修正なし・このまま進めてください」を押してください。'),
        el('details', { class: 'more' }, el('summary', null, 'くわしい使い方'),
          el('ul', null,
            el('li', null, el('span', { class: 'hot', text: '⚠ 確認ポイント' }), ' は、時間・場所・電話番号など、変わりやすい内容が出てくるカットです。'),
            el('li', null, 'どう直せばいいか迷ったら「💬 ナビ子に相談」。絵やテロップを直したいときは②の欄に書きます。'),
            el('li', null, '参考にしてほしい資料は「📎 参考資料をつける」からつけられます。'),
            el('li', null, '院内で確認してから決めたいときは「⏸ あとで決める（保留）」。'),
            el('li', null, '入力した内容は自動で保存されます。途中でページを閉じても大丈夫です。'),
            b.kind === 'revision' ? el('li', null, '文字や数字の変更は、そのまま修正いたします。構成が大きく変わる場合は、お見積もりをご相談します。') : null))));
    } else if (b.status === 'submitted') {
      body.append(el('div', { class: 'guide done', text: fixCount ? '赤入れを送信しました。ありがとうございます。修正版ができましたら、メールでお知らせします。' : b.kind === 'check' ? '「OK」をお伝えしました。ありがとうございます。' : '「修正なし・このまま進めてください」とお伝えしました。ありがとうございます。' }));
    }

    const holdBanner = el('div', { class: 'holdbanner', hidden: true });
    if (editable) body.append(holdBanner);
    const list = el('div', { class: 'cuts' });
    for (const c of b.cuts) {
      if (isStaff && onlyFix && !+c.needs_fix) continue;
      list.append(cutCard(c, editable, { staffEdit: isStaff && b.status === 'draft' }));
    }
    body.append(list);

    if (editable) {
      const doSubmit = () => submitBoard(b);
      const cnt = el('p', { class: 'summary', text: '修正ありのカット：' + fixCount + '件' });
      const sb1 = el('button', { class: 'btn primary big', onclick: doSubmit });
      body.append(el('div', { class: 'submitbox' }, cnt, sb1));
      // 画面の下にいつも出る送信バー
      const barTxt = el('span');
      const sb2 = el('button', { class: 'btn primary big', onclick: doSubmit });
      const bar = el('div', { class: 'sendbar' }, el('div', { class: 'sendbar-in' }, barTxt, sb2));
      updateBar = () => {
        const n = b.cuts.filter((c) => +c.needs_fix).length, w = openCuts.size, held = b.cuts.filter((c) => +c.needs_fix && +c.hold), hd = held.length;
        const chips = held.map((c) => el('button', { class: 'holdchip', title: 'CUT' + c.no + 'へ移動', onclick: () => jumpCut(c.no) }, '⏸ CUT' + c.no));
        holdBanner.hidden = !hd;
        holdBanner.replaceChildren(...(hd ? [el('b', { text: '⏸ 保留中' }), el('div', { class: 'holdchips' }, held.map((c) => el('button', { class: 'holdchip', onclick: () => jumpCut(c.no) }, '⏸ CUT' + c.no + (c.comment ? '　' + c.comment.slice(0, 24) + (c.comment.length > 24 ? '…' : '') : ''))))] : []));
        barTxt.replaceChildren(...(n ? [el('b', { text: '修正あり ' + n + 'カット' }), hd ? el('span', { class: 'holdx' }, '　保留：', ...chips) : null, w ? el('span', { class: 'warnx' }, '　入力中：', ...b.cuts.filter((c) => openCuts.has(c.id)).map((c) => el('button', { class: 'editchip', title: 'CUT' + c.no + 'へ移動', onclick: () => jumpCut(c.no, true) }, '✎ CUT' + c.no))) : null, el('span', { class: 'small', text: '　すべて確認したら →' })]
          : [el('b', { text: '修正なし' }), el('span', { class: 'small', text: '　直すところがなければ →' })]).filter(Boolean));
        for (const x of [sb1, sb2]) { x.textContent = !n ? '修正なし・このまま進めてください' : hd ? '保留のまま送信する' : '修正を送信する'; x.classList.toggle('okgo', !n); x.classList.toggle('holdgo', !!(n && hd)); }
        cnt.textContent = n ? '修正ありのカット：' + n + '件' : '直すところがなければ、このまま進めてよいとお伝えください。';
      };
      document.body.append(bar); updateBar();
    } else updateBar = () => {};
  }

  const pending = new Map();
  const openCuts = new Set();   // 入力中（開いている）のカット
  let viewMode = 'list';   // 1カットずつの確認はやめて、直したいカットにだけ印をつける形にした
  const fixMode = new Set();   // 修正版で「NO」を押した稿
  let stepIdx = null, stepBoard = null;
  let updateBar = () => {};
  async function flushSaves() { for (const [, f] of pending) await f(); }
  async function submitBoard(b) {
    const n = b.cuts.filter((c) => +c.needs_fix).length, hd = b.cuts.filter((c) => +c.needs_fix && +c.hold).length;
    if (hd && !confirm('保留のカットが ' + hd + '件 あります。\n保留のまま送ると、そのカットは「病院で確認中」として制作会社に届きます。\n決まってから送る場合は「キャンセル」を押してください。')) return;
    if (!confirm((n ? '修正ありのカット ' + n + '件 を送信します。よろしいですか？\n（送信後は書き換えできません）' : b.kind === 'check' ? 'この修正版で「OK」と制作会社に伝えます。よろしいですか？' : '直すところはなく、このまま進めてよいと制作会社に伝えます。よろしいですか？')
      + (b.kind === 'revision' && n ? '\n\n※文字や数字の変更はそのまま修正いたします。構成が大きく変わる内容は、お見積もりをご相談することがあります。' : ''))) return;
    try { await flushSaves(); await api('submit_board', { board_id: b.id, name: askName() }); toast(n ? '送信しました。ありがとうございます。' : 'OKをお伝えしました。ありがとうございます。'); stepIdx = null; fixMode.delete(b.id); load(); }
    catch (e) { toast(e.message, true); }
  }

  // ---------- 病院側：修正版の確認（OK / NO） ----------
  function renderCheck(body, b) {
    const changed = b.cuts.filter((c) => +c.changed);
    const all = el('div', { class: 'cuts', hidden: true });
    const allBtn = el('button', { class: 'linkbtn', onclick: () => { if (!all.childElementCount) b.cuts.forEach((c) => all.append(cutCard(c, false))); all.hidden = !all.hidden; allBtn.textContent = all.hidden ? 'すべてのカットを見る（' + b.cuts.length + 'カット）' : 'すべてのカットを閉じる'; } }, 'すべてのカットを見る（' + b.cuts.length + 'カット）');
    body.append(el('div', { class: 'checkhead' },
      el('h2', { class: 'm0', text: '修正版ができました。ご確認ください' }),
      el('p', { class: 'm0' }, changed.length ? ['前回いただいた修正を直しました。直したカット（', el('b', { text: changed.length + 'カット' }), '）を下に並べています。'] : '前回いただいた内容をもとに、修正版を作りました。')),
      el('div', { class: 'cuts' }, changed.map((c) => cutCard(c, false))),
      el('p', null, allBtn), all,
      el('div', { class: 'oknobox' },
        el('b', { text: 'この修正版で、よろしいですか？' }),
        el('div', { class: 'stepnav' },
          el('button', { class: 'btn huge okgo', onclick: () => submitBoard(b) }, '👍 OK（これで進めてください）'),
          el('button', { class: 'btn huge fixgo', onclick: () => { fixMode.add(b.id); render(); toast('まだ直してほしいカットに「✎ 修正あり」をつけてください'); } }, '✎ NO（まだ直してほしい）'))));
  }

  // ---------- 病院側：1カットずつ確認する ----------
  function renderSteps(body, b) {
    const cuts = b.cuts, N = cuts.length;
    if (stepBoard !== b.id) { stepBoard = b.id; stepIdx = null; }
    const seen = (c) => +c.ok || +c.needs_fix;
    if (stepIdx == null) { const i = cuts.findIndex((c) => !seen(c)); stepIdx = cuts.some(seen) ? (i < 0 ? N : i) : -1; }
    const go = (i) => { stepIdx = Math.max(-1, Math.min(N, i)); render(); const h = app.querySelector('.stephead, .stepintro'); if (h) window.scrollTo(0, Math.max(0, h.getBoundingClientRect().top + window.scrollY - 12)); };
    const toList = el('button', { class: 'linkbtn', onclick: () => { viewMode = 'list'; store.set('vmode', viewMode); render(); } }, '一覧で見る');
    const fixN = cuts.filter((c) => +c.needs_fix).length, okN = cuts.filter((c) => +c.ok && !+c.needs_fix).length, holdN = cuts.filter((c) => +c.needs_fix && +c.hold).length;

    // はじめの画面
    if (stepIdx === -1) {
      body.append(el('div', { class: 'stepintro' },
        el('h2', { class: 'm0', text: b.kind === 'revision' ? '変わったところを教えてください' : '絵コンテのご確認をお願いします' }),
        el('p', null, '全 ', el('b', { text: N + 'カット' }), '。1カットずつ見て、', el('b', { text: '「このままでOK」' }), 'か', el('b', { text: '「直したい」' }), 'を選ぶだけです。'),
        b.kind === 'revision' ? el('p', { class: 'small muted', text: '場所・時間・電話番号など、病院の中で変わったところがあるカットだけ「直したい」を選んでください。' }) : null,
        el('button', { class: 'btn primary huge', onclick: () => go(0) }, '確認を始める'),
        el('p', { class: 'small muted' }, '途中でやめても、入力は保存されます。　', toList)));
      return;
    }

    // ドット（進み具合）
    const dots = el('div', { class: 'sdots' }, cuts.map((c, i) => el('button', {
      class: 'sdot' + (i === stepIdx ? ' cur' : '') + (+c.needs_fix ? (+c.hold ? ' hold' : ' fix') : +c.ok ? ' ok' : ''),
      title: 'CUT' + c.no, onclick: () => go(i) })), el('button', { class: 'sdot end' + (stepIdx === N ? ' cur' : ''), title: 'まとめ', onclick: () => go(N) }, '✓'));
    body.append(el('div', { class: 'stephead' },
      el('div', { class: 'row spread m0' }, el('b', { text: stepIdx < N ? 'CUT ' + cuts[stepIdx].no + ' / ' + N : 'まとめ' }), toList), dots));

    // まとめ（送信）
    if (stepIdx === N) {
      const left = cuts.filter((c) => !seen(c));
      body.append(el('div', { class: 'stepend' },
        el('h2', { class: 'm0', text: fixN ? '確認ありがとうございました' : '直すところはありませんか？' }),
        el('div', { class: 'tally' }, el('span', { class: 'tok', text: '👍 OK ' + okN }), el('span', { class: 'tfix', text: '✎ 直したい ' + (fixN - holdN) }), holdN ? el('span', { class: 'thold', text: '⏸ 保留 ' + holdN }) : null),
        left.length ? el('p', { class: 'warnx' }, 'まだ見ていないカットがあります：', ...left.map((c) => el('button', { class: 'editchip', onclick: () => go(cuts.indexOf(c)) }, 'CUT' + c.no))) : null,
        fixN ? el('div', { class: 'fixlist' }, cuts.filter((c) => +c.needs_fix).map((c) => el('button', { class: 'fixitem' + (+c.hold ? ' hold' : ''), onclick: () => go(cuts.indexOf(c)) },
          el('b', { text: (+c.hold ? '⏸ ' : '✎ ') + 'CUT' + c.no }), el('span', { text: c.narration_edit != null ? '「' + c.narration_edit.slice(0, 40) + (c.narration_edit.length > 40 ? '…' : '') + '」' : (c.comment || '') })))) : null,
        el('button', { class: 'btn primary huge' + (fixN ? (holdN ? ' holdgo' : '') : ' okgo'), onclick: () => submitBoard(b) }, !fixN ? '修正なし・このまま進めてください' : holdN ? '保留のまま送信する' : '修正を送信する'),
        el('p', { class: 'small muted', text: '送信すると、制作会社に届きます。' })));
      return;
    }

    // 1カット
    const c = cuts[stepIdx];
    const next = () => go(stepIdx + 1);
    const card = cutCard(c, true, { onDone: next, mark: true });
    card.classList.add('stepcard');
    const rev = b.kind === 'revision';
    const words = hotWords(c.narration);
    const ask = el('div', { class: 'stepq' });
    const nav = el('div', { class: 'stepnav' });
    const paintNav = () => {
      const a = card.api;
      if (!a.fix) {
        ask.replaceChildren(el('b', { text: rev ? 'このカットの内容は、いまの病院と同じですか？' : 'このナレーションで合っていますか？' }),
          words.length ? el('span', null, '黄色の部分（', el('b', { text: words.join('・') }), '）が' + (rev ? '変わっていないか' : '病院の実際と合っているか') + '、特に見てください。') : el('span', { text: 'ナレーションを読んで、どちらかを押してください。' }));
        nav.replaceChildren(
          el('button', { class: 'btn huge okgo', onclick: () => { a.markOk(); next(); } }, rev ? '👍 同じ（このままでOK）' : '👍 このままでOK'),
          el('button', { class: 'btn huge fixgo', onclick: () => a.setFix() }, rev ? '✎ 変わった・直したい' : '✎ 直したい'));
      } else if (a.open) {
        ask.replaceChildren(el('b', { text: 'ナレーションを、正しい文に直してください' }), el('span', { text: '直したら、下の「✓ 決めた（次のカットへ）」を押します。' }));
        nav.replaceChildren(el('button', { class: 'linkbtn', onclick: () => { a.markOk(); paintNav(); } }, 'やっぱり直さない（OKにする）'));
      } else if (a.hold) {
        ask.replaceChildren(el('b', { text: '⏸ このカットは保留中です' }), el('span', { text: '院内で決まったら「続きを書く」を押してください。先に次のカットへ進んでも大丈夫です。' }));
        nav.replaceChildren(el('button', { class: 'btn huge primary', onclick: next }, '次のカットへ →'));
      } else {
        ask.replaceChildren(el('b', { text: '✓ 直す内容を受け付けました' }), el('span', { text: '次のカットへ進んでください。直し直すときは「書き直す」を押します。' }));
        nav.replaceChildren(el('button', { class: 'btn huge primary', onclick: next }, '次のカットへ →'));
      }
    };
    updateBar = paintNav;
    body.append(ask, card, nav, el('div', { class: 'row spread' },
      stepIdx > 0 ? el('button', { class: 'linkbtn', onclick: () => go(stepIdx - 1) }, '← 前のカット') : el('span'),
      el('button', { class: 'linkbtn', onclick: () => go(N) }, '最後のまとめへ →')));
    paintNav();
  }

  function cutCard(c, editable, opt = {}) {
    const card = el('article', { class: 'cut' + (+c.needs_fix ? ' fix' : '') });
    const img = c.image_path
      ? el('img', { src: fileUrl(c.image_path), alt: 'CUT ' + c.no, loading: 'lazy', onclick: () => lightbox(fileUrl(c.image_path)) })
      : el('div', { class: 'noimg', text: '画像なし' });
    const right = el('div', { class: 'cut-body' });
    const hs = !isStaff && editable ? hotspots(c.narration) : [];
    card.append(el('div', { class: 'cut-no', text: 'CUT ' + c.no }), el('div', { class: 'cut-img' }, img), right);
    if (hs.length) right.append(el('div', { class: 'hot', title: 'この内容が病院の実際と合っているか確認してください', text: '⚠ 確認ポイント：' + hs.join('・') }));

    const orig = c.narration || '';
    const hasEdit = c.narration_edit != null && c.narration_edit !== orig;
    right.append(el('div', { class: 'label', text: 'ナレーション' }));
    const narrBox = el('div', { class: 'narr' });
    right.append(narrBox);
    const showNarr = (edit) => { narrBox.textContent = ''; narrBox.append(...(edit != null && edit !== orig ? [diffView(orig, edit)] : opt.mark ? markHot(orig) : [document.createTextNode(orig)])); };
    showNarr(c.narration_edit);

    const filesBox = el('div', { class: 'files' });
    const paintFiles = () => {
      const fs = c.files || [];
      filesBox.replaceChildren(...(fs.length ? [el('div', { class: 'label', text: '参考資料' }), ...fs.map((f) => el('div', { class: 'file' },
        el('span', { class: 'fic', text: /pdf/i.test(f.type + f.name) ? 'PDF' : /^image/.test(f.type) ? '画像' : '資料' }),
        el('span', { class: 'fname', text: f.name }), el('span', { class: 'small muted', text: fmtSize(f.size) }),
        el('button', { class: 'btn small', onclick: () => openFile(f) }, '開く'),
        editable ? el('button', { class: 'btn small', onclick: async () => { if (!confirm('「' + f.name + '」を外しますか？')) return; try { await api('remove_file', { cut_id: c.id, id: f.id }); c.files = c.files.filter((x) => x !== f); paintFiles(); } catch (e) { toast(e.message, true); } } }, '外す') : null))] : []));
    };
    paintFiles();

    if (+c.changed && c.prev_narration != null) {
      if (c.prev_narration !== orig) { narrBox.textContent = ''; narrBox.append(diffView(c.prev_narration, orig)); }
      right.prepend(el('div', { class: 'chgnote' }, el('b', { text: '✎ 修正版で直したカット' }), c.request ? el('div', { class: 'small' }, '前回のご要望：' + c.request) : null));
    }
    if (opt.staffEdit) {
      // 制作側：下書きの修正版を、この画面で直せるようにする
      const st = el('span', { class: 'small muted' });
      const tx = el('textarea', { rows: 3, class: 'narr-edit' }); tx.value = orig;
      let tm = null;
      tx.addEventListener('input', () => { st.textContent = '入力中…'; clearTimeout(tm); tm = setTimeout(async () => { try { await api('staff_edit_cut', { cut_id: c.id, narration: tx.value }); c.narration = tx.value; st.textContent = '✓ 保存しました'; } catch (e) { st.textContent = '保存できませんでした'; } }, 700); });
      const done = el('input', { type: 'checkbox', checked: !!+c.done, onchange: async () => { try { await api('staff_edit_cut', { cut_id: c.id, done: done.checked }); c.done = done.checked ? 1 : 0; card.classList.toggle('donecut', done.checked); } catch (e) {} } });
      card.classList.toggle('donecut', !!+c.done);
      narrBox.hidden = true;
      right.append(el('label', { class: 'label', text: 'ナレーション（ここで直せます）' }), tx, el('div', { class: 'row small m0' }, st),
        +c.changed ? el('label', { class: 'check dcheck' }, done, '病院の要望に対応した') : null);
      return card;
    }
    if (!editable) {
      right.append(filesBox);
      if (+c.needs_fix) {
        right.append(el('div', { class: 'redpen' }, el('b', { text: +c.hold ? '修正あり（⏸ 病院で確認中・あとで連絡）' : '修正あり' }), c.comment ? el('p', { text: c.comment }) : null,
          el('div', { class: 'small muted', text: (c.reviewer_name || '') + ' ' + fmtD(c.updated_at) })));
      }
      return card;
    }

    // お客様の入力
    const state = { needs_fix: +c.needs_fix ? 1 : 0, hold: +c.hold ? 1 : 0, ok: +c.ok ? 1 : 0, comment: c.comment || '', narration_edit: hasEdit ? c.narration_edit : null };
    const saved = el('span', { class: 'saved small muted' });
    let timer = null;
    const save = async () => {
      clearTimeout(timer); pending.delete(c.id);
      saved.textContent = '保存中…';
      try {
        await api('save_review', { cut_id: c.id, needs_fix: state.needs_fix, hold: state.hold, ok: state.ok, comment: state.comment, narration_edit: state.narration_edit, name: askName() });
        c.needs_fix = state.needs_fix; c.hold = state.needs_fix ? state.hold : 0; c.ok = state.ok; c.comment = state.comment; c.narration_edit = state.narration_edit;
        saved.textContent = '✓ 保存しました'; updateBar();
      } catch (e) { saved.textContent = '保存できませんでした'; toast(e.message, true); }
    };
    const later = () => { saved.textContent = '入力中…'; clearTimeout(timer); pending.set(c.id, save); timer = setTimeout(save, 900); };

    const fixArea = el('div', { class: 'fixarea' });
    const toggle = el('button', { class: 'btn fixbtn' });
    const doneBox = el('div', { class: 'donebox' });
    const hasContent = () => !!(state.comment || state.narration_edit != null || (c.files || []).length);
    if (state.needs_fix && !state.hold && !hasContent()) openCuts.add(c.id);
    const paint = () => {
      const open = !!state.needs_fix && openCuts.has(c.id);
      card.classList.toggle('fix', !!state.needs_fix);
      card.classList.toggle('editing', open);
      card.classList.toggle('held', !!state.needs_fix && !!state.hold && !open);
      toggle.textContent = state.needs_fix ? '✎ 修正あり（取り消す）' : '✎ 修正あり';
      toggle.classList.toggle('on', !!state.needs_fix);
      fixArea.hidden = !open;
      doneBox.hidden = !state.needs_fix || open;
      doneBox.classList.toggle('hold', !!state.hold);
      if (!doneBox.hidden) doneBox.replaceChildren(...[el('div', { class: 'donehead' }, el('b', { text: state.hold ? '⏸ 保留中（院内で確認してから決める）' : '✓ 入力完了（このまま送信できます）' }), el('button', { class: 'btn small', onclick: () => { openCuts.add(c.id); paint(); } }, state.hold ? '続きを書く' : '書き直す')),
        state.comment ? el('div', null, el('span', { class: 'muted', text: '制作会社へのお願い：' }), state.comment) : null,
        state.narration_edit != null ? el('div', null, el('span', { class: 'muted', text: '新しいナレーション：' }), state.narration_edit) : null,
        (c.files || []).length ? el('div', { class: 'small', text: '参考資料 ' + c.files.length + '件' }) : null].filter(Boolean));
      updateBar();
    };
    toggle.addEventListener('click', () => { state.needs_fix = state.needs_fix ? 0 : 1; state.ok = 0; if (!state.needs_fix) state.hold = 0; if (state.needs_fix) openCuts.add(c.id); else openCuts.delete(c.id); paint(); save(); });
    const holdBtn = el('button', { class: 'btn holdbtn', onclick: () => { state.hold = 1; c.hold = 1; save(); openCuts.delete(c.id); paint(); toast('CUT' + c.no + 'を保留にしました。決まったら「続きを書く」から書いてください'); if (opt.onDone) opt.onDone(); } }, '⏸ あとで決める（保留）');
    const finishBtn = el('button', { class: 'btn primary finishbtn', onclick: () => { if (!state.comment.trim() && state.narration_edit == null && !(c.files || []).length) { toast('ナレーションを直すか、ほかの要望を書いてください', true); ne.focus(); return; } state.hold = 0; save(); openCuts.delete(c.id); paint(); if (opt.onDone) opt.onDone(); else card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }, opt.onDone ? '✓ 決めた（次のカットへ）' : '✓ このカットの入力を終える');

    const ta = el('textarea', { rows: 1, placeholder: '例：絵を病棟の写真に差し替えてほしい' });
    ta.value = state.comment;
    ta.addEventListener('input', () => { state.comment = ta.value; later(); });
    const ne = el('textarea', { rows: 3, class: 'narr-edit' });
    ne.value = state.narration_edit != null ? state.narration_edit : orig;
    ne.addEventListener('input', () => { state.narration_edit = ne.value === orig ? null : ne.value; showNarr(state.narration_edit); later(); });
    const resetBtn = el('button', { class: 'btn small', onclick: () => { ne.value = orig; state.narration_edit = null; showNarr(null); later(); } }, '元の文章に戻す');

    // ① ナレーションを直接直す（いちばん確実）→ 迷ったらナビ子 → ② ほかの要望
    const neRow = el('div', { class: 'row small m0 nerow' }, resetBtn);
    fixArea.append(
      el('label', { class: 'label step', text: '① ナレーションを正しい文に' }), ne, neRow,
      el('div', { class: 'navislot' }),
      el('label', { class: 'label step' }, '② ほかに直したいこと ', el('span', { class: 'muted small', text: '（絵・テロップなど・任意）' })), ta,
      el('div', { class: 'finishrow' }, finishBtn, holdBtn));
    // 参考資料をつける
    const fin = el('input', { type: 'file', hidden: true, multiple: true, accept: '.pdf,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx' });
    fin.addEventListener('change', async () => {
      const files = [...fin.files]; fin.value = '';
      for (const f of files) {
        if (f.size > 20 * 1024 * 1024) { toast('「' + f.name + '」は大きすぎます（20MBまで）', true); continue; }
        try {
          saved.textContent = '資料を保存中…';
          // 本番：資料はサーバーに保存する
          const fd = new FormData(); fd.append('cut_id', c.id); fd.append('name', askName()); fd.append('file', f, f.name);
          const r = await api('attach_file', fd, 'POST');
          (c.files = c.files || []).push({ id: r.id, name: r.name, size: r.size, type: r.type });
          saved.textContent = '✓ 資料をつけました';
        } catch (e) { saved.textContent = ''; toast(e.message, true); }
      }
      paintFiles();
      if (!state.needs_fix) { state.needs_fix = 1; openCuts.add(c.id); paint(); if (!state.comment) { ta.value = '添付の資料を参考にしてください。'; state.comment = ta.value; } save(); }
    });
    const attachBtn = el('button', { class: 'btn attachbtn', onclick: () => fin.click() }, '📎 参考資料をつける');

    // ナビ子：上の「どう直したいか」に書いたことを、制作会社に伝わる文に整える
    const talk = { log: [], opts: [], prop: null, busy: false, open: false };
    const talkBox = el('div', { class: 'ctalk', hidden: true });
    const talkBtn = el('button', { class: 'btn small talkbtn', onclick: () => {
      const v = [state.narration_edit != null ? 'ナレーションをこう直したい：' + state.narration_edit : '', ta.value.trim() ? 'ほかの要望：' + ta.value.trim() : ''].filter(Boolean).join('\n');
      if (!v) { toast('まず①でナレーションを直すか、②に要望を書いてから押してください', true); ne.focus(); return; }
      talk.log = []; askAI(v);
    } }, '💬 ナビ子に相談');
    const askAI = async (text) => {
      talk.log.push({ role: 'user', text }); talk.opts = []; talk.prop = null; talk.busy = true; talk.open = true; paintTalk();
      try {
        const sample = window.TOOL_EMBED ? await window.TOOL_EMBED.use('sample') : null;
        if (!sample || !sample.json) throw new Error('この画面ではナビ子を使えません');
        let images;
        try { if (c.image_path) images = [await (await fetch(fileUrl(c.image_path))).blob()]; } catch (e) {}
        const r = await sample.json(`あなたは動画制作会社 MSP Co.,Ltd. の確認ページ「ICナビ」の案内役「ナビ子」です。病院の職員の方が、説明動画の絵コンテの1カットについて「どう直したいか」を書くのを手伝います。相手はパソコンが苦手なこともあります。やさしい言葉で、短く書いてください。
# このカット（画像も見てください）
CUT${c.no}
ナレーション：${orig}
いま書いてある「どう直したいか」：${ta.value || '（なし）'}
${state.narration_edit != null ? '書き換え中のナレーション：' + state.narration_edit : ''}
つけてある参考資料：${(c.files || []).map((f) => f.name).join('、') || 'なし'}
# ルール
- 医療的な内容（薬・時間・量・手順・症状など）は、病院の方が言ったことだけを使う。自分で足したり変えたりしない
- 何をどう直したいかがはっきりしないときは、1つだけ聞き返す。押して答えられるよう選択肢を2〜3個つける
- はっきりしたら、制作会社への依頼文（comment）にまとめる。ナレーションを変える話なら、書き換えたナレーション全文（narration）も出す。変えないなら narration は null
- proposal は、病院の方がそのまま送れる「決まった内容だけ」の依頼文にする。「確認中」「検討中」「未定」「あとで連絡」のような言葉は書かない
- まだ決まっていない点が少しでも残っていたら、proposal は出さず（null）、その点を1つ聞き返す。病院の方が「あとで決める」と言った点は、依頼文にもナレーションにも入れない
- 依頼文では「下記」「以下」と書かず、「新しいナレーションのとおりに」のように書く
- 病院の方が「院内で確認してから」「あとで決める」など、いま決められないと言ったときは、proposal は null・options は [] にして、reply で「下の『⏸ あとで決める（保留）』を押して、決まったら続きを書いてください。ここまでの内容は保存されています」と伝える
- 決まった部分と決まっていない部分があるときは、決まった部分だけで依頼文（proposal）を作り、reply で残りは「あとで決める（保留）」にできると伝えてよい
# ここまでのやり取り
${talk.log.map((m) => (m.role === 'user' ? '病院の方：' : 'あなた：') + m.text).join('\n')}
JSONだけを返す：{"reply":"返事（2文以内）","options":[{"title":"選択肢（20字以内）"}],"proposal":{"comment":"制作会社への依頼文（80字以内）","narration":"書き換えたナレーション全文 または null"}}
options と proposal は、使わないときは [] と null にする。`, { images, cache: false });
        talk.log.push({ role: 'assistant', text: String(r.reply || 'まとめました。') });
        talk.opts = (Array.isArray(r.options) ? r.options : []).slice(0, 3).map((o) => String(o.title || o)).filter(Boolean);
        const pr = r.proposal;
        talk.prop = pr && pr.comment ? { comment: String(pr.comment), narration: pr.narration ? String(pr.narration) : null } : null;
      } catch (e) { talk.log.push({ role: 'assistant', text: '（うまく話せませんでした。もう一度送ってください）' }); }
      talk.busy = false; paintTalk();
    };
    const paintTalk = () => {
      talkBox.hidden = !talk.open;
      if (!talk.open) return;
      const inp = el('input', { placeholder: 'ほかの答え（ここに書いて送信）' });
      const send = () => { const v = inp.value.trim(); if (!v || talk.busy) { inp.focus(); return; } askAI(v); };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); } });
      const last = talk.log.filter((m) => m.role === 'assistant').pop();
      const lastUser = talk.log.length > 1 ? talk.log.filter((m) => m.role === 'user').pop() : null;
      talkBox.replaceChildren(...[
        el('div', { class: 'ctalk-head' }, el('b', { text: '💬 ナビ子' }), el('button', { class: 'linkbtn', onclick: () => { talk.open = false; paintTalk(); } }, '閉じる')),
        lastUser && talk.busy ? el('div', { class: 'cmsg user' }, el('b', { text: 'あなた：' }), lastUser.text) : null,
        talk.busy ? el('div', { class: 'cmsg assistant' }, el('span', { class: 'muted', text: '考えています…' })) : last ? el('div', { class: 'cmsg assistant' }, last.text) : null,
        talk.opts.length && !talk.busy ? el('div', { class: 'copts' }, talk.opts.map((t, i) => el('button', { class: 'copt', onclick: () => askAI(t) }, el('b', { text: 'ABC'[i] }), t))) : null,
        talk.prop && !talk.busy ? el('div', { class: 'cprop' },
          el('div', { class: 'label', text: 'ナビ子が整えた文' }),
          el('div', null, el('b', { text: '制作会社へのお願い：' }), talk.prop.comment),
          talk.prop.narration ? el('div', null, el('b', { text: '新しいナレーション：' }), diffView(orig, talk.prop.narration)) : null,
          el('div', { class: 'row' }, el('button', { class: 'btn primary', onclick: () => {
            ta.value = talk.prop.comment; state.comment = ta.value;
            if (talk.prop.narration) { ne.value = talk.prop.narration; state.narration_edit = ne.value === orig ? null : ne.value; showNarr(state.narration_edit); }
            talk.open = false; paintTalk(); state.hold = 0; save(); openCuts.delete(c.id); paint(); toast('CUT' + c.no + 'の入力が終わりました'); if (opt.onDone) opt.onDone();
          } }, 'この文で入力を終える'))) : null,
        !talk.busy && last && (talk.opts.length || !talk.prop) ? el('div', { class: 'row cin' }, inp, el('button', { class: 'btn primary', onclick: send }, '送信')) : null,
      ].filter(Boolean));
    };
    fixArea.querySelector('.navislot').replaceWith(el('div', { class: 'navirow' }, el('span', { class: 'small muted', text: '迷ったら →' }), talkBtn), talkBox);
    paintTalk();

    right.append(filesBox, el('div', { class: 'row' }, toggle, attachBtn, fin, saved), doneBox, fixArea);
    card.api = {
      get fix() { return !!state.needs_fix; }, get open() { return openCuts.has(c.id); }, get hold() { return !!state.hold; },
      setFix: () => { state.needs_fix = 1; state.ok = 0; c.needs_fix = 1; c.ok = 0; openCuts.add(c.id); paint(); save(); setTimeout(() => ne.focus(), 50); },
      markOk: () => { state.needs_fix = 0; state.hold = 0; state.ok = 1; c.needs_fix = 0; c.hold = 0; c.ok = 1; openCuts.delete(c.id); paint(); save(); },
    };
    paint();
    return card;
  }

  // 変わりやすい内容（時間・場所・番号・費用・持ち物）を含むか
  function hotspots(t) {
    t = t || ''; const out = [];
    if (/\d+\s*(時|分)|午前|午後|曜日|時間|日前|前日|当日/.test(t)) out.push('時間');
    if (/\d+\s*階|階|受付|窓口|病棟|センター|棟|入口|カウンター/.test(t)) out.push('場所');
    if (/電話|番号|\d{2,4}-\d/.test(t)) out.push('電話番号');
    if (/円|費用|料金|保証金/.test(t)) out.push('費用');
    if (/持ち物|お持ち|持参|保険証|診察券|印鑑/.test(t)) out.push('持ち物');
    return out;
  }
  function jumpCut(no, toFinish) {
    const card = [...app.querySelectorAll('.cut')].find((x) => (x.querySelector('.cut-no') || {}).textContent === 'CUT ' + no);
    if (!card) return;
    const target = toFinish && card.querySelector('.finishrow') && !card.querySelector('.fixarea').hidden ? card.querySelector('.finishrow') : card;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1600);
  }
  // 確認してほしい言葉（時間・場所・番号・費用・持ち物）
  const HOT_RE = /\d+\s*階(の[^\s、。へにでをは]{1,8})?|[一-龯ァ-ヶＡ-Ｚ]{1,6}(受付|窓口|病棟|入口|カウンター|センター)|\d+\s*時(\d+\s*分)?|午前|午後|[一-龯]{0,2}時間|\d+\s*分|電話番号|\d{2,4}-\d{2,4}-\d{3,4}|[\d,，]+\s*円|保険証|診察券|印鑑|お薬手帳|[月火水木金土日]曜日?/g;
  function hotWords(t) { return [...new Set(((t || '').match(HOT_RE) || []).map((w) => w.trim()))].slice(0, 5); }
  function markHot(t) {
    const out = []; let i = 0; t = t || '';
    for (const m of t.matchAll(HOT_RE)) { if (m.index > i) out.push(document.createTextNode(t.slice(i, m.index))); out.push(el('mark', { class: 'hotmark', text: m[0] })); i = m.index + m[0].length; }
    if (i < t.length) out.push(document.createTextNode(t.slice(i)));
    return out;
  }
  function fmtSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB'; }
  async function openFile(f) {
    // 本番：サーバーから取り出す
    const a = el('a', { href: B.file + '?pid=' + B.pid + '&att=' + encodeURIComponent(f.id), download: f.name });
    document.body.append(a); a.click(); a.remove();
  }

  // ---------- これまでの動画（完成した番組と絵コンテ） ----------
  function renderArchive(body) {
    const finals = S.boards.filter((b) => b.status === 'final');
    const programs = [...new Set(finals.map((b) => b.title))];
    body.append(el('p', { class: 'muted', text: isStaff ? 'この病院で完成した動画と絵コンテです。病院の方はここから修正を依頼できます。' : 'これまでに完成した動画と絵コンテです。病院の中で変わったこと（場所・時間・電話番号など）があれば、「内容を変えたい」から修正を依頼できます。' }));
    if (!programs.length) { body.append(el('p', { class: 'muted big-note', text: '完成した動画はまだありません。' })); return; }
    const grid = el('div', { class: 'progs' });
    for (const t of programs) {
      const fb = finals.filter((b) => b.title === t).pop();
      const vids = S.videos.filter((v) => v.program === t);
      const open = S.boards.find((b) => b.title === t && b.kind === 'revision' && (b.status === 'published' || b.status === 'submitted'));
      const cutsBox = el('div', { class: 'cuts', hidden: true });
      const showBtn = el('button', { class: 'btn', onclick: () => {
        if (!cutsBox.childElementCount) fb.cuts.forEach((c) => cutsBox.append(cutCard(c, false)));
        cutsBox.hidden = !cutsBox.hidden; showBtn.textContent = cutsBox.hidden ? '絵コンテを見る（' + fb.cuts.length + 'カット）' : '絵コンテを閉じる';
      } }, '絵コンテを見る（' + fb.cuts.length + 'カット）');
      const card = el('article', { class: 'prog' },
        el('div', { class: 'prog-head' }, el('h2', { class: 'm0', text: t }), el('span', { class: 'chip final', text: '完成 ' + fmtD(fb.final_at || fb.submitted_at || fb.published_at).slice(0, 10) })),
        vids.length ? el('video', { src: fileUrl(vids[vids.length - 1].path), controls: true, preload: 'metadata', playsinline: true, class: 'player small' }) : el('p', { class: 'small muted', text: '動画はまだ登録されていません' }),
        el('div', { class: 'row' }, showBtn,
          !isStaff ? (open
            ? el('button', { class: 'btn primary', onclick: () => { boardTitle = t; boardIdx = null; tab = 'board'; store.set(tabKey, tab); render(); } }, open.status === 'submitted' ? '修正のご依頼を送信済み（見る）' : '修正のご依頼を続ける')
            : el('button', { class: 'btn primary', onclick: async () => {
                if (!confirm('「' + t + '」の内容を変える赤入れを始めます。\n完成した絵コンテが写されるので、変えたいカットに「修正あり」をつけてください。')) return;
                try { await api('request_revision', { board_id: fb.id, name: askName() }); boardTitle = t; boardIdx = null; tab = 'board'; store.set(tabKey, tab); await load(); toast('1カットずつ、変わったところがないか見てください'); }
                catch (e) { toast(e.message, true); }
              } }, '内容を変えたい（修正を依頼する）'))
            : (open ? el('span', { class: 'chip submitted', text: open.status === 'submitted' ? '修正依頼が届いています' : '病院が修正を入力中' }) : null)),
        cutsBox);
      grid.append(card);
    }
    body.append(grid);
  }

  // ---------- 制作側：修正の規模（社内で直す／見積もり） ----------
  const SCOPE_RULES = `- free（社内で対応・無償）：文字・数字・言い回しの変更（例：1階→2階、電話番号・時間・名称の変更）、テロップの文字修正、ナレーションの一部の書き換え、絵の中の文字の差し替え、既存素材の小さな差し替え
- ask（担当者が判断）：絵や写真の差し替えが数カット、カットを1〜2カット足す・減らす、どちらとも言えないもの
- quote（別途お見積もり）：構成が大きく変わる（章の追加・削除・順番の入れ替え）、新しいカットが目安3カット以上、新しい撮影やイラストの新規制作が多い、ナレーションの全面的な書き直し、尺が大きく変わる`;
  const LV = { free: ['社内で対応', 'free'], ask: ['要相談', 'ask'], quote: ['見積もり', 'quote'] };
  function scopePanel(b) {
    const box = el('section', { class: 'scope' });
    let busy = false;
    const overallOf = (items) => items.some((x) => x.level === 'quote') ? 'quote' : items.some((x) => x.level === 'ask') ? 'ask' : 'free';
    const persist = async () => { try { await api('save_scope', { board_id: b.id, scope: b.scope }); } catch (e) {} };
    const judge = async () => {
      busy = true; paint();
      try {
        const sample = window.TOOL_EMBED ? await window.TOOL_EMBED.use('sample') : null;
        if (!sample || !sample.json) throw new Error('この画面ではナビ子様を使えません');
        const fixed = b.cuts.filter((c) => +c.needs_fix);
        const r = await sample.json(`医療系説明動画の制作会社です。病院から届いた修正（赤入れ）を見て、社内で無償で直せるものか、別途お見積もりが必要なものかを分けてください。
# 判定の基準
${SCOPE_RULES}
# 動画「${b.title}」（全${b.cuts.length}カット${b.kind === 'revision' ? '・完成済みの動画への修正依頼' : ''}）
${b.cuts.map((c) => `CUT${c.no}：${(c.narration || '').slice(0, 60)}`).join('\n').slice(0, 20000)}
# 病院からの修正（${fixed.length}カット）
${fixed.map((c) => `CUT${c.no}｜どう直したいか：${c.comment || '（なし）'}${c.narration_edit != null ? `｜ナレーションの書き換え：「${c.narration}」→「${c.narration_edit}」` : ''}${(c.files || []).length ? `｜参考資料：${c.files.map((f) => f.name).join('、')}` : ''}`).join('\n')}
# 出力
関係するカットはまとめてよい。JSONだけを返す：
{"items":[{"cuts":"CUT番号（例：3 / 12-15）","what":"何の修正か（20字以内）","level":"free|ask|quote","reason":"理由（30字以内）"}],"summary":"全体のまとめ（1文）","message":"病院への連絡文。丁寧に4〜6文。無償で直すものと、お見積もりをご相談するものを分けて伝える。金額は書かない。署名は不要"}`, { cache: false });
        const items = (Array.isArray(r.items) ? r.items : []).map((x) => ({ cuts: String(x.cuts || ''), what: String(x.what || ''), level: LV[x.level] ? x.level : 'ask', reason: String(x.reason || '') })).filter((x) => x.what);
        b.scope = { items, summary: String(r.summary || ''), message: String(r.message || ''), at: new Date().toISOString() };
        await persist();
      } catch (e) { toast(e.message || 'うまく判定できませんでした', true); }
      busy = false; paint();
    };
    const paint = () => {
      const sc = b.scope;
      const head = el('div', { class: 'scope-head' }, el('h3', { class: 'm0', text: '修正の規模（社内で直す／見積もり）' }),
        el('button', { class: 'btn small', disabled: busy, onclick: judge }, sc ? '判定し直す' : 'ナビ子様に判定してもらう'));
      if (busy) { box.replaceChildren(head, el('p', { class: 'muted', text: 'ナビ子様が修正の中身を見ています…' })); return; }
      if (!sc) { box.replaceChildren(head, el('p', { class: 'small muted', text: '届いた修正を、文字や数字の変更（社内で対応）と、構成が大きく変わるもの（見積もり）に分けます。' })); return; }
      const ov = overallOf(sc.items);
      const msg = el('textarea', { rows: 6 }); msg.value = sc.message;
      msg.addEventListener('change', () => { sc.message = msg.value; persist(); });
      box.replaceChildren(head,
        el('div', { class: 'scope-overall ' + ov }, ov === 'free' ? 'すべて社内で対応できます' : ov === 'ask' ? '一部、担当者の判断が必要です' : 'お見積もりが必要な修正があります', sc.summary ? el('div', { class: 'small', text: sc.summary }) : null),
        el('div', { class: 'scope-items' }, sc.items.map((x) => {
          const sel = el('select', { class: 'lv ' + x.level, onchange: () => { x.level = sel.value; persist(); paint(); } }, Object.entries(LV).map(([k, [label]]) => el('option', { value: k, selected: k === x.level }, label)));
          return el('div', { class: 'scope-item' }, el('span', { class: 'sc-cut', text: 'CUT' + x.cuts }), el('span', { class: 'sc-what' }, el('b', { text: x.what }), el('span', { class: 'small muted', text: x.reason })), sel);
        })),
        el('label', { class: 'label', text: '病院への連絡文（案）' }), msg,
        el('div', { class: 'row' }, el('button', { class: 'btn primary', onclick: async () => {
          if (!msg.value.trim() || !confirm('この文をメッセージで病院に送りますか？')) return;
          try { await api('send_message', { body: msg.value.trim() }); toast('メッセージで送りました'); load(); } catch (e) { toast(e.message, true); }
        } }, 'メッセージで病院に送る'), el('span', { class: 'small muted', text: '判定はナビ子様の案です。必要なら右の欄で直してください' })));
    };
    paint();
    return box;
  }

  function lightbox(src) {
    const lb = el('div', { class: 'lightbox', onclick: () => lb.remove() }, el('img', { src }));
    document.body.append(lb);
  }

  async function publish(b, mail) {
    if (!confirm(mail ? 'お客様に公開し、確認依頼のメールを送ります。よろしいですか？' : 'お客様に公開します（メールは送りません）。')) return;
    try { const r = await api('publish_board', { board_id: b.id, mail }); toast(r.note || (mail ? '公開しました（メール ' + r.mailed + '件 送信）' : '公開しました')); load(); }
    catch (e) { toast(e.message, true); }
  }

  function exportCsv(b) {
    const esc = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
    const rows = [['CUT', '修正', 'コメント', '元のナレーション', '修正後のナレーション', '参考資料', '入力者', '更新日時']];
    for (const c of b.cuts) rows.push([c.no, +c.needs_fix ? '修正あり' : '', c.comment || '', c.narration, c.narration_edit != null ? c.narration_edit : '', (c.files || []).map((f) => f.name).join('／'), c.reviewer_name || '', c.updated_at || '']);
    const csv = '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
    const a = el('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: S.project.client_name + '_' + (b.title || '絵コンテ') + '_第' + b.round_no + '稿_赤入れ.csv' });
    document.body.append(a); a.click(); a.remove();
  }

  // ---------- 絵コンテを作る（作成ツールを組み込み） ----------
  function renderMake(body) {
    const m = el('div');
    body.append(m);
    if (window.TOOL) { window.TOOL.mount(m, { projectId: B.pid, hospital: S.project.client_name, title: '', onPublish: window.PORTAL_PUBLISH });
      if (window.__openToolBoard) { const id = window.__openToolBoard; window.__openToolBoard = null; window.TOOL.open(id); } }
    else m.append(el('p', { class: 'err', text: '絵コンテ作成ツールを読み込めませんでした。' }));
  }

  // ---------- メッセージ ----------
  function renderMsg(body) {
    const list = el('div', { class: 'msgs' });
    if (!S.messages.length) list.append(el('p', { class: 'muted', text: 'まだメッセージはありません。ご質問やご要望など、お気軽にお送りください。' }));
    for (const m of S.messages) {
      const mine = (m.sender === 'staff') === isStaff;
      list.append(el('div', { class: 'msg ' + (mine ? 'mine' : 'theirs') },
        el('div', { class: 'small muted', text: (m.sender === 'staff' ? B.company + '　' : '') + m.sender_name + '　' + fmtD(m.created_at) }),
        el('div', { class: 'bubble', text: m.body })));
    }
    const ta = el('textarea', { rows: 4, placeholder: 'メッセージを入力' });
    const send = el('button', { class: 'btn primary big', onclick: async () => {
      if (!ta.value.trim()) return;
      send.disabled = true;
      try { await api('send_message', { body: ta.value, name: askName() }); ta.value = ''; await load(); }
      catch (e) { toast(e.message, true); } finally { send.disabled = false; }
    } }, '送信する');
    body.append(list, el('div', { class: 'compose' }, ta, send));
    setTimeout(() => list.lastChild && list.lastChild.scrollIntoView({ block: 'nearest' }), 0);
  }

  // ---------- 動画 ----------
  function renderVideo(body) {
    if (isStaff) body.append(uploader('video', '動画（mp4 / mov / webm）をアップロード', 'video/*,.mp4,.mov,.m4v,.webm'));
    if (!S.videos.length) { body.append(el('p', { class: 'muted big-note', text: isStaff ? 'まだ動画がありません。' : '動画ができましたら、ここでご覧いただけます。' })); return; }
    if (videoIdx >= S.videos.length) videoIdx = S.videos.length - 1;
    if (S.videos.length > 1) {
      const sel = el('select', { onchange: (e) => { videoIdx = +e.target.value; render(); } });
      S.videos.forEach((v, i) => sel.append(el('option', { value: i, selected: i === videoIdx }, v.title + '（' + fmtD(v.created_at) + '）')));
      body.append(el('div', { class: 'row' }, el('span', { text: '動画：' }), sel));
    }
    const v = S.videos[videoIdx];
    const player = el('video', { src: fileUrl(v.path), controls: true, preload: 'metadata', playsinline: true, class: 'player' });
    body.append(el('h2', { text: v.title }), player);
    if (!isStaff) body.append(el('p', { class: 'small', text: '直したい場面で一時停止して、下の欄にコメントを書いてください。再生位置（時間）も一緒に記録されます。' }));

    const tlabel = el('b', { text: '0:00' });
    player.addEventListener('timeupdate', () => { tlabel.textContent = fmtT(player.currentTime); });
    const ta = el('textarea', { rows: 2, placeholder: 'この場面へのコメント' });
    ta.addEventListener('focus', () => player.pause());
    const send = el('button', { class: 'btn primary', onclick: async () => {
      if (!ta.value.trim()) return;
      send.disabled = true;
      try { await api('video_comment', { video_id: v.id, t: player.currentTime, body: ta.value, name: askName() }); ta.value = ''; const t = player.currentTime; await load(); const p2 = app.querySelector('video'); if (p2) p2.currentTime = t; }
      catch (e) { toast(e.message, true); } finally { send.disabled = false; }
    } }, 'コメントする');
    body.append(el('div', { class: 'compose' }, el('div', null, tlabel, ' の場面にコメント'), ta, send));

    const list = el('div', { class: 'vcomments' });
    for (const c of v.comments) {
      list.append(el('div', { class: 'vc' + (+c.resolved ? ' resolved' : '') },
        el('button', { class: 'tlink', onclick: () => { player.currentTime = c.t_sec; player.play(); } }, '▶ ' + fmtT(c.t_sec)),
        el('div', { class: 'vc-body' }, el('div', { class: 'small muted', text: c.sender_name + '　' + fmtD(c.created_at) + (+c.resolved ? '　対応済み' : '') }), el('div', { text: c.body })),
        isStaff ? el('button', { class: 'btn small', onclick: async () => { await api('resolve_comment', { id: c.id }); load(); } }, +c.resolved ? '未対応に戻す' : '対応済みにする') : null));
    }
    if (!v.comments.length) list.append(el('p', { class: 'muted', text: 'まだコメントはありません。' }));
    body.append(el('h3', { text: 'コメント一覧（時間順）' }), list);
    if (isStaff) body.append(el('p', null, el('button', { class: 'btn danger small', onclick: async () => { if (!confirm('この動画とコメントを削除しますか？')) return; await api('delete_video', { video_id: v.id }); videoIdx = 0; load(); } }, 'この動画を削除')));
  }

  // ---------- 制作側：設定 ----------
  function renderSettings(body) {
    const url = el('input', { value: S.project.url, readonly: true, class: 'mono' });
    const pass = S.project.pass ? el('b', { class: 'passno', text: S.project.pass }) : el('span', { class: 'small muted', text: '（安全のため保存していないので表示できません。病院の方が忘れたときは「作り直す」で新しい番号にしてください）' });
    body.append(el('h2', { text: 'この病院の確認ページ' }),
      el('label', null, 'URL（病院の方にお知らせします）'), el('div', { class: 'row' }, url, el('button', { class: 'btn', onclick: () => { url.select(); try { navigator.clipboard.writeText(url.value); toast('コピーしました'); } catch (e) {} } }, 'コピー')),
      el('label', null, '暗証番号'), el('div', { class: 'row' }, pass,
        el('button', { class: 'btn small', onclick: async () => { if (!confirm('暗証番号を作り直しますか？\n（今の番号では開けなくなります。病院の方に新しい番号をお知らせしてください）')) return; await api('new_pass', {}); toast('暗証番号を作り直しました。病院の方にお知らせください'); load(); } }, '作り直す')),
      el('p', null, el('button', { class: 'btn small', onclick: async () => { if (!confirm('URLを作り直しますか？\n（今のURLでは開けなくなります。URLが関係ない人に渡ってしまったときに使います）')) return; await api('new_url', {}); toast('URLを作り直しました。病院の方に新しいURLをお知らせください'); load(); } }, 'URLを作り直す')));
    const n = el('input', { value: S.project.client_name }), ce = el('input', { value: S.project.client_emails || '', placeholder: '例：info@hospital.example.jp' });
    const repsAll = [...new Set([...(S.project.reps || []), S.project.rep].filter(Boolean))];
    const rpSel = el('select', null, repsAll.map((r) => el('option', { value: r, selected: r === S.project.rep }, r)), el('option', { value: '__new' }, '＋ 新しい担当者を入れる'));
    const rpNew = el('input', { placeholder: '新しい担当者の名前', hidden: true });
    if (!repsAll.length) { rpSel.value = '__new'; rpNew.hidden = false; }
    rpSel.addEventListener('change', () => { rpNew.hidden = rpSel.value !== '__new'; if (!rpNew.hidden) rpNew.focus(); });
    const rp = { get value() { return rpSel.value === '__new' ? rpNew.value : rpSel.value; } };
    const dl = rpNew;
    body.append(el('h2', { text: '病院の情報' }),
      el('label', null, '病院名', n), el('label', null, '営業担当', rpSel, dl),
      el('label', null, 'メールアドレス（お知らせの宛先・複数はカンマ区切り）', ce),
      el('button', { class: 'btn primary', onclick: async () => { try { await api('update_hospital', { name: n.value, emails: ce.value, rep: rp.value }); toast('保存しました'); load(); } catch (e) { toast(e.message, true); } } }, '保存'));
  }

  // ---------- 分割アップロード（レンタルサーバーの容量制限を避ける） ----------
  function uploader(kind, label, accept) {
    const input = el('input', { type: 'file', accept });
    const title = el('input', { placeholder: kind === 'board' ? 'タイトル（空ならExcelのタイトル）' : '動画のタイトル（例：初稿）' });
    // 本番：どの動画（絵コンテの題名）の動画かを選ぶ。「これまでの動画」にはこの題名で並ぶ
    const progs = [...new Set(S.boards.map((b) => b.title).filter(Boolean))];
    const prog = el('select', null, progs.map((t) => el('option', { value: t }, t)), el('option', { value: '' }, '（どの絵コンテにも入れない）'));
    const bar = el('progress', { max: 100, value: 0, hidden: true });
    const btn = el('button', { class: 'btn primary', onclick: async () => {
      const f = input.files[0];
      if (!f) { toast('ファイルを選んでください', true); return; }
      const CH = 4 * 1024 * 1024, total = Math.max(1, Math.ceil(f.size / CH));
      const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');
      btn.disabled = true; bar.hidden = false;
      try {
        let r;
        for (let i = 0; i < total; i++) {
          const fd = new FormData();
          fd.append('upload_id', id); fd.append('idx', i); fd.append('total', total);
          fd.append('kind', kind); fd.append('name', f.name); fd.append('title', title.value); fd.append('program', prog.value);
          fd.append('chunk', f.slice(i * CH, (i + 1) * CH), 'chunk');
          r = await api('upload_chunk', fd, 'POST');
          bar.value = Math.round(((i + 1) / total) * 100);
        }
        toast(r.message || 'アップロードしました');
        boardIdx = null; videoIdx = 9999; load();
      } catch (e) { toast(e.message, true); btn.disabled = false; bar.hidden = true; }
    } }, 'アップロード');
    return el('div', { class: 'card uploader' }, el('b', { text: label }), el('div', { class: 'row' }, input, prog, title, btn), bar);
  }

  load();
  // メッセージ・コメントを定期的に更新（入力中は止める）
  (window.__portalInterval || setInterval)(() => {
    if (document.hidden || tab === 'board' || tab === 'make') return;
    const a = document.activeElement;
    if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT') && a.value) return;
    const v = app.querySelector('video');
    if (v && !v.paused) return;
    load();
  }, 30000);
})();
