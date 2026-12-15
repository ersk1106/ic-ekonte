// お客様ポータル画面（お客様・制作側 共通）
(function () {
  'use strict';
  const B = window.BOOT;
  const isStaff = B.role === 'staff';
  const app = document.getElementById('app');
  let S = null;              // サーバーから取った状態
  let tab = sessionStorage.getItem('tab' + B.pid) || 'board';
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
  function myName() { return localStorage.getItem(nameKey) || ''; }
  function askName() {
    let n = myName();
    if (isStaff) return S.me || '';
    if (!n) {
      n = (prompt('お名前を入れてください（コメントやメッセージに表示されます）', '') || '').trim();
      if (n) localStorage.setItem(nameKey, n);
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
      el('div', null, el('div', { class: 'muted', text: S.project.client_name + (isStaff ? '' : ' 様') }), el('h1', { text: S.project.title }))));
    const tabs = [['board', '絵コンテ'], ['msg', 'メッセージ'], ['video', '動画']];
    if (isStaff) tabs.push(['settings', '案件の設定']);
    const nav = el('nav', { class: 'tabs' });
    for (const [k, label] of tabs) {
      let badge = '';
      if (k === 'msg' && S.messages.length) badge = ' (' + S.messages.length + ')';
      nav.append(el('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; sessionStorage.setItem('tab' + B.pid, k); render(); window.scrollTo(0, 0); } }, label + badge));
    }
    app.append(nav);
    const body = el('section', { class: 'panel' });
    app.append(body);
    ({ board: renderBoard, msg: renderMsg, video: renderVideo, settings: renderSettings })[tab](body);
    window.scrollTo(0, keepY);
  }

  // ---------- 絵コンテ ----------
  const statusLabel = { draft: '下書き（お客様には見えません）', published: isStaff ? 'お客様確認中' : 'ご確認ください', submitted: '赤入れ送信済み' };

  function renderBoard(body) {
    if (isStaff) body.append(uploader('board', '絵コンテ（.xlsx）をアップロードして新しい稿を作る', '.xlsx'));
    if (!S.boards.length) {
      body.append(el('p', { class: 'muted big-note', text: isStaff ? 'まだ絵コンテがありません。上からアップロードしてください。' : '絵コンテの準備ができたら、メールでお知らせします。' }));
      return;
    }
    const idx = boardIdx == null || boardIdx >= S.boards.length ? S.boards.length - 1 : boardIdx;
    const b = S.boards[idx];
    if (S.boards.length > 1) {
      const sel = el('select', { onchange: (e) => { boardIdx = +e.target.value; render(); } });
      S.boards.forEach((x, i) => sel.append(el('option', { value: i, selected: i === idx }, '第' + x.round_no + '稿　' + (statusLabel[x.status] || ''))));
      body.append(el('div', { class: 'row' }, el('span', { text: '表示する稿：' }), sel));
    }
    body.append(el('h2', null, '第' + b.round_no + '稿　', el('span', { class: 'chip ' + b.status, text: statusLabel[b.status] })));
    const fixCount = b.cuts.filter((c) => +c.needs_fix).length;
    const editable = !isStaff && b.status === 'published';

    if (isStaff) {
      const acts = el('div', { class: 'row' });
      if (b.status === 'draft') {
        acts.append(el('button', { class: 'btn primary', onclick: () => publish(b, true) }, '公開して、お客様にメールで知らせる'));
        acts.append(el('button', { class: 'btn', onclick: () => publish(b, false) }, '公開のみ（メールなし）'));
        acts.append(el('button', { class: 'btn danger', onclick: async () => { if (!confirm('この下書きを削除しますか？')) return; try { await api('delete_board', { board_id: b.id }); boardIdx = null; load(); } catch (e) { toast(e.message, true); } } }, '下書きを削除'));
      }
      if (b.status === 'submitted') acts.append(el('button', { class: 'btn', onclick: async () => { if (!confirm('お客様がもう一度入力・送信できる状態に戻しますか？')) return; await api('reopen_board', { board_id: b.id }); load(); } }, 'お客様が再入力できるように戻す'));
      acts.append(el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: onlyFix, onchange: (e) => { onlyFix = e.target.checked; render(); } }), '修正ありのカットだけ表示'));
      acts.append(el('button', { class: 'btn', onclick: () => exportCsv(b) }, '赤入れをCSV（Excel用）で保存'));
      body.append(acts);
      body.append(el('p', { class: 'summary', text: '全' + b.cuts.length + 'カット中、修正あり ' + fixCount + 'カット' + (b.submitted_at ? '（' + fmtD(b.submitted_at) + ' 送信）' : '') }));
    } else if (editable) {
      body.append(el('div', { class: 'guide' },
        el('b', { text: 'ご確認の手順' }),
        el('ol', null,
          el('li', null, '直したいカットの ', el('span', { class: 'fakebtn', text: '✎ 修正あり' }), ' を押します。'),
          el('li', null, 'どう直したいかを書きます。ナレーションの文章は、その場で書き換えることもできます。'),
          el('li', null, 'すべて確認したら、いちばん下の ', el('b', { text: '「修正を送信する」' }), ' を押してください。')),
        el('p', { class: 'small', text: '入力した内容は自動で保存されます。途中でページを閉じても大丈夫です。' })));
    } else if (b.status === 'submitted') {
      body.append(el('div', { class: 'guide done', text: '赤入れを送信しました。ありがとうございます。修正版ができましたら、メールでお知らせします。' }));
    }

    const list = el('div', { class: 'cuts' });
    for (const c of b.cuts) {
      if (isStaff && onlyFix && !+c.needs_fix) continue;
      list.append(cutCard(c, editable));
    }
    body.append(list);

    if (editable) {
      const cnt = el('p', { class: 'summary', text: '修正ありのカット：' + fixCount + '件' });
      body.append(el('div', { class: 'submitbox' }, cnt,
        el('button', { class: 'btn primary big', onclick: async () => {
          const n = S.boards[idx].cuts.filter((c) => +c.needs_fix).length;
          if (!confirm(n ? '修正ありのカット ' + n + '件 を送信します。よろしいですか？\n（送信後は書き換えできません）' : '修正なしで送信します。よろしいですか？')) return;
          try { await flushSaves(); await api('submit_board', { board_id: b.id, name: askName() }); toast('送信しました。ありがとうございます。'); load(); }
          catch (e) { toast(e.message, true); }
        } }, '修正を送信する')));
    }
  }

  const pending = new Map();
  async function flushSaves() { for (const [, f] of pending) await f(); }

  function cutCard(c, editable) {
    const card = el('article', { class: 'cut' + (+c.needs_fix ? ' fix' : '') });
    const img = c.image_path
      ? el('img', { src: fileUrl(c.image_path), alt: 'CUT ' + c.no, loading: 'lazy', onclick: () => lightbox(fileUrl(c.image_path)) })
      : el('div', { class: 'noimg', text: '画像なし' });
    const right = el('div', { class: 'cut-body' });
    card.append(el('div', { class: 'cut-no', text: 'CUT ' + c.no }), el('div', { class: 'cut-img' }, img), right);

    const orig = c.narration || '';
    const hasEdit = c.narration_edit != null && c.narration_edit !== orig;
    right.append(el('div', { class: 'label', text: 'ナレーション' }));
    const narrBox = el('div', { class: 'narr' });
    right.append(narrBox);
    const showNarr = (edit) => { narrBox.textContent = ''; narrBox.append(edit != null && edit !== orig ? diffView(orig, edit) : document.createTextNode(orig)); };
    showNarr(c.narration_edit);

    if (!editable) {
      if (+c.needs_fix) {
        right.append(el('div', { class: 'redpen' }, el('b', { text: '修正あり' }), c.comment ? el('p', { text: c.comment }) : null,
          el('div', { class: 'small muted', text: (c.reviewer_name || '') + ' ' + fmtD(c.updated_at) })));
      }
      return card;
    }

    // お客様の入力
    const state = { needs_fix: +c.needs_fix ? 1 : 0, comment: c.comment || '', narration_edit: hasEdit ? c.narration_edit : null };
    const saved = el('span', { class: 'saved small muted' });
    let timer = null;
    const save = async () => {
      clearTimeout(timer); pending.delete(c.id);
      saved.textContent = '保存中…';
      try {
        await api('save_review', { cut_id: c.id, needs_fix: state.needs_fix, comment: state.comment, narration_edit: state.narration_edit, name: askName() });
        c.needs_fix = state.needs_fix; c.comment = state.comment; c.narration_edit = state.narration_edit;
        saved.textContent = '✓ 保存しました';
      } catch (e) { saved.textContent = '保存できませんでした'; toast(e.message, true); }
    };
    const later = () => { saved.textContent = '入力中…'; clearTimeout(timer); pending.set(c.id, save); timer = setTimeout(save, 900); };

    const fixArea = el('div', { class: 'fixarea' });
    const toggle = el('button', { class: 'btn fixbtn' });
    const paint = () => {
      card.classList.toggle('fix', !!state.needs_fix);
      toggle.textContent = state.needs_fix ? '✎ 修正あり（押すと取り消し）' : '✎ 修正あり';
      toggle.classList.toggle('on', !!state.needs_fix);
      fixArea.hidden = !state.needs_fix;
    };
    toggle.addEventListener('click', () => { state.needs_fix = state.needs_fix ? 0 : 1; paint(); save(); });

    const ta = el('textarea', { rows: 3, placeholder: '例：「〇〇」を「△△」に変えてください／この画面の写真を差し替えてください' });
    ta.value = state.comment;
    ta.addEventListener('input', () => { state.comment = ta.value; later(); });
    const ne = el('textarea', { rows: 4, class: 'narr-edit' });
    ne.value = state.narration_edit != null ? state.narration_edit : orig;
    ne.addEventListener('input', () => { state.narration_edit = ne.value === orig ? null : ne.value; showNarr(state.narration_edit); later(); });
    const resetBtn = el('button', { class: 'btn small', onclick: () => { ne.value = orig; state.narration_edit = null; showNarr(null); later(); } }, '元の文章に戻す');

    fixArea.append(
      el('label', { class: 'label', text: 'どう直したいか' }), ta,
      el('label', { class: 'label', text: 'ナレーションを直接書き換える（任意）' }), ne,
      el('div', { class: 'row small' }, resetBtn, el('span', { class: 'muted', text: '書き換えた部分は上に赤字で表示されます' })));
    right.append(el('div', { class: 'row' }, toggle, saved), fixArea);
    paint();
    return card;
  }

  function lightbox(src) {
    const lb = el('div', { class: 'lightbox', onclick: () => lb.remove() }, el('img', { src }));
    document.body.append(lb);
  }

  async function publish(b, mail) {
    if (!confirm(mail ? 'お客様に公開し、確認依頼のメールを送ります。よろしいですか？' : 'お客様に公開します（メールは送りません）。')) return;
    try { const r = await api('publish_board', { board_id: b.id, mail }); toast(mail ? '公開しました（メール ' + r.mailed + '件 送信）' : '公開しました'); load(); }
    catch (e) { toast(e.message, true); }
  }

  function exportCsv(b) {
    const esc = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
    const rows = [['CUT', '修正', 'コメント', '元のナレーション', '修正後のナレーション', '入力者', '更新日時']];
    for (const c of b.cuts) rows.push([c.no, +c.needs_fix ? '修正あり' : '', c.comment || '', c.narration, c.narration_edit != null ? c.narration_edit : '', c.reviewer_name || '', c.updated_at || '']);
    const csv = '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
    const a = el('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: S.project.title + '_第' + b.round_no + '稿_赤入れ.csv' });
    document.body.append(a); a.click(); a.remove();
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
    body.append(el('h2', { text: 'この動画の確認ページ' }),
      el('div', { class: 'row' }, url, el('button', { class: 'btn', onclick: () => { url.select(); try { navigator.clipboard.writeText(url.value); toast('コピーしました'); } catch (e) {} } }, 'コピー')),
      el('p', { class: 'small muted' }, '病院の暗証番号で開けます。暗証番号・病院全体のURL・代表メールは ',
        el('a', { href: 'client.php?id=' + S.project.client_id, text: '病院の設定' }), ' で変更します。'));
    const t = el('input', { value: S.project.title }), ce = el('input', { value: S.project.contact_emails || '', placeholder: '例：nyuin@hospital.example.jp' });
    body.append(el('h2', { text: '案件の情報' }),
      el('label', null, '動画の名前', t),
      el('label', null, 'この動画の担当者メール（任意・複数はカンマ区切り）', ce),
      el('p', { class: 'small muted', text: 'お知らせメールの宛先：病院の代表（' + (S.project.client_emails || '') + '）＋ここに入れた担当者' }),
      el('button', { class: 'btn primary', onclick: async () => { try { await api('update_project', { title: t.value, contact_emails: ce.value }); toast('保存しました'); load(); } catch (e) { toast(e.message, true); } } }, '保存'));
  }

  // ---------- 分割アップロード（レンタルサーバーの容量制限を避ける） ----------
  function uploader(kind, label, accept) {
    const input = el('input', { type: 'file', accept });
    const title = el('input', { placeholder: kind === 'board' ? 'タイトル（空ならExcelのタイトル）' : '動画のタイトル（例：初稿）' });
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
          fd.append('kind', kind); fd.append('name', f.name); fd.append('title', title.value);
          fd.append('chunk', f.slice(i * CH, (i + 1) * CH), 'chunk');
          r = await api('upload_chunk', fd, 'POST');
          bar.value = Math.round(((i + 1) / total) * 100);
        }
        toast(r.message || 'アップロードしました');
        boardIdx = null; videoIdx = 9999; load();
      } catch (e) { toast(e.message, true); btn.disabled = false; bar.hidden = true; }
    } }, 'アップロード');
    return el('div', { class: 'card uploader' }, el('b', { text: label }), el('div', { class: 'row' }, input, title, btn), bar);
  }

  load();
  // メッセージ・コメントを定期的に更新（入力中は止める）
  setInterval(() => {
    if (document.hidden || tab === 'board') return;
    const a = document.activeElement;
    if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT') && a.value) return;
    const v = app.querySelector('video');
    if (v && !v.paused) return;
    load();
  }, 30000);
})();
