// build_assets.py で作ったファイル（元：handoff/tool/tool.js。画像の場所だけ本番用に変えた）
{
'use strict';
// =====================================================================
// 絵コンテ作成ツール（ブラウザ版）
// 共有データ（db）：
//   config/rules         {text, secPerChar, updatedAt, updatedBy}  御社のルール（育つ）
//   hospitals/<id>       {name, prefs, updatedAt}                    病院ごとの好み（育つ）
//   boards/<id>          {title, hospital, subtitle, cuts[], checks[], newAssets[], createdBy, updatedAt}
//   library/<id>         {assetId, kind, tags[], desc, used, addedBy, addedAt}   素材ライブラリ（育つ）
//   examples/<id>        {title, cuts[{no,narration}], chars, seconds, addedAt}  過去の絵コンテ（育つ）
//   feedback/<id>        {hospital, title, items[], lessons[], at}               赤入れの記録
// =====================================================================

const W = 961, H = 541;
const BLUE = '#1f5eff', CARD = '#2183fe', LB = '#58cbff', RED = '#d7191f', INK = '#232832';
const FONT = '"Noto Sans JP","Hiragino Sans","Yu Gothic",sans-serif';
const KINDS = ['人物', '場所', '物', '写真', '図解', '書類', 'アイコン', 'その他'];
const DEFAULT_SPC = 659 / 2685;

const $ = (s, r = document) => r.querySelector(s);
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'value') e.value = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
function toast(msg, bad) {
  const t = el('div', { class: 'toast' + (bad ? ' bad' : ''), text: msg });
  overlayRoot().append(t); setTimeout(() => t.remove(), bad ? 7000 : 2600);
}
const nowIso = () => new Date().toISOString();
const fmtDate = (s) => { if (!s) return ''; const d = new Date(s); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); };
const slugId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const sampleErr = (e) => ({
  not_granted: 'Claudeの利用が許可されていません。ページを開き直して「許可」を選んでください。',
  rate_limited: '少し時間をおいてからもう一度お試しください（Claudeの利用上限、または混み合っています）。',
  prompt_too_large: '資料が大きすぎます。ページ数を減らしてお試しください。',
  invalid_json: 'ナビ子様の返事をうまく読み取れませんでした。もう一度お試しください。',
  refused: 'ナビ子様がこの内容への回答を控えました。資料の内容を確認してください。',
  image_rejected: '画像を読み込めませんでした。別のファイルでお試しください。',
  cancelled: '中止しました。',
}[e && e.code] || 'ナビ子様の処理に失敗しました。もう一度お試しください。');

// ---------------------------------------------------------------------
// 起動：機能の準備
// ---------------------------------------------------------------------
// 埋め込み（お客様ポータルの制作側に組み込む）ときの設定
let CFG = window.TOOL_EMBED || null;
const MAIN = () => (CFG && CFG.mount) || $('#main');
const setStatus = (t) => { const x = $('#status'); if (x) x.textContent = t; };
function overlayRoot() { let r = document.getElementById('tl-overlay'); if (!r) { r = el('div', { id: 'tl-overlay', class: 'tl' }); document.body.append(r); } return r; }
const C = { db: null, sample: null, assets: null, downloads: null, user: null, me: null, limits: null };
const S = { rules: null, rulesLoaded: false, hospitals: [], boards: [], library: [], view: 'list', boardId: null, names: {} };

async function init() {
  const use = (n) => ((CFG && CFG.use) ? CFG.use(n) : (window.claude && window.claude.use ? window.claude.use(n) : Promise.resolve(null))).catch(() => null);
  [C.db, C.sample, C.assets, C.downloads, C.user] = await Promise.all(['db', 'sample', 'assets', 'downloads', 'user'].map(use));
  if (C.user) { try { C.me = await C.user.id(); } catch (e) {} }
  if (C.sample) { try { C.limits = await C.sample.limits(); } catch (e) {} }
  if (!C.db) { MAIN().replaceChildren(el('p', { class: 'warn', text: 'データの保存先に接続できません。Claudeにサインインした状態で、このページを開いてください。' })); return; }
  subscribe();
  render();
}

function subscribe() {
  const slow = setTimeout(() => { if (!S.rulesLoaded) setStatus('データの読み込みに時間がかかっています…'); }, 10000);
  C.db.doc('config/rules').onSnapshot((s) => { clearTimeout(slow); setStatus(''); S.rules = s.exists ? s.data() : null; S.rulesLoaded = !s.metadata.fromCache || S.rulesLoaded; refreshPassive(); }, (e) => { setStatus('ルールを読み込めませんでした'); });
  C.db.collection('hospitals').onSnapshot((s) => { S.hospitals = s.docs.map((d) => ({ id: d.id, ...d.data() })); refreshPassive(); }, () => {});
  C.db.collection('boards').orderBy('updatedAt', 'desc').limit(300).onSnapshot((s) => { S.boards = s.docs.map((d) => ({ id: d.id, ...d.data() })); resolveNames(S.boards.map((b) => b.createdBy)); refreshPassive('boards'); }, () => {});
  C.db.collection('library').onSnapshot((s) => { S.library = s.docs.map((d) => ({ id: d.id, ...d.data() })); refreshPassive('library'); }, () => {});
}

async function resolveNames(ids) {
  if (!C.user || !C.user.profiles) return;
  const need = [...new Set(ids.filter((x) => x && !(x in S.names)))];
  if (!need.length) return;
  try { const ps = await C.user.profiles(need); for (const id of need) S.names[id] = (ps[id] && ps[id].name) || ''; if (S.view === 'list') render(); } catch (e) {}
}

// 編集中の画面は勝手に作り直さない（入力中の文字が消えないように）
function refreshPassive(what) {
  if (S.view === 'list') render();
  else if (S.view === 'library' && what === 'library' && S.repaintLib && !document.activeElement.closest('.lib-grid')) S.repaintLib();
  else if (S.view === 'edit' && what === 'boards' && (!ed || ed.id !== S.boardId)) render(); // 開いた直後でまだ届いていなかった
  else if (S.view === 'edit' && what === 'boards' && ed) { const src = S.boards.find((x) => x.id === ed.id); if (src && src.pendingImages && Object.keys(src.pendingImages).length) { applyPending(ed.board, src.pendingImages); render(); flush(); } }
}

function go(view, id) { if (view !== 'edit' && ed) { clearTimeout(saveTimer); const cur = ed; ed = null; flush(cur); } S.view = view; S.boardId = id || null; window.scrollTo(0, 0); render(); }

function render() {
  document.querySelectorAll('nav#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.view || (S.view === 'edit' && b.dataset.v === 'list') || (S.view === 'new' && b.dataset.v === 'list')));
  const main = MAIN(); if (!main || !main.isConnected) return;
  const v = { list: viewList, new: viewNew, edit: viewEdit, library: viewLibrary, learn: viewLearn }[S.view];
  main.replaceChildren(v());
}

// ---------------------------------------------------------------------
// 絵を描く（PICTURE欄の画像。御社の画面ルール）
// ---------------------------------------------------------------------
const imgCache = new Map();
function libItem(id) { return S.library.find((x) => x.id === id); }
async function loadAsset(libId) {
  if (imgCache.has(libId)) return imgCache.get(libId);
  const it = libItem(libId);
  const p = (async () => {
    if (!it) return null;
    try { const r = await fetch(window.TOOL_BLOB_URL + it.assetId); if (!r.ok) return null; return await createImageBitmap(await r.blob()); }
    catch (e) { return null; }
  })();
  imgCache.set(libId, p);
  return p;
}

async function loadBlob(assetId) {
  const k = 'blob:' + assetId;
  if (imgCache.has(k)) return imgCache.get(k);
  const p = (async () => { try { const r = await fetch(window.TOOL_BLOB_URL + assetId); if (!r.ok) return null; return await createImageBitmap(await r.blob()); } catch (e) { return null; } })();
  imgCache.set(k, p); return p;
}

function wrapText(ctx, text, maxw) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > maxw && line) { out.push(line); line = ch; } else line += ch;
    }
    out.push(line);
  }
  return out;
}
function ctext(ctx, cx, y, t, size, weight, color) {
  ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillStyle = color; ctx.textBaseline = 'top';
  ctx.fillText(t, cx - ctx.measureText(t).width / 2, y);
}
function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function fit(ctx, bmp, x0, y0, x1, y1) {
  const bw = x1 - x0, bh = y1 - y0, r = Math.min(bw / bmp.width, bh / bmp.height);
  const w = bmp.width * r, h = bmp.height * r;
  ctx.drawImage(bmp, x0 + (bw - w) / 2, y0 + (bh - h) / 2, w, h);
}
function drawPoints(ctx, pts, red, x0, y0, x1, heading) {
  let y = y0;
  if (heading) { ctx.font = `700 30px ${FONT}`; for (const ln of wrapText(ctx, heading, x1 - x0)) { ctx.fillStyle = BLUE; ctx.fillText(ln, x0, y); y += 44; } y += 8; }
  const size = pts.length <= 4 ? 30 : pts.length <= 6 ? 26 : 22;
  ctx.font = `700 ${size}px ${FONT}`;
  pts.forEach((t, k) => {
    ctx.fillStyle = red.includes(k) ? RED : INK;
    ctx.fillText('◆', x0, y);
    for (const ln of wrapText(ctx, t, x1 - x0 - size)) { ctx.fillText(ln, x0 + size + 4, y); y += size * 1.45; }
    y += size * 0.35;
  });
}

async function drawFrame(canvas, cut, subtitle) {
  const ctx = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  const kind = cut.kind || 'normal';
  if (kind === 'chapter') {
    ctx.fillStyle = CARD; ctx.fillRect(0, 0, W, H);
    ctext(ctx, W / 2, 200, subtitle || '', 18, 400, '#fff');
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(240, 233); ctx.lineTo(720, 233); ctx.stroke();
    ctext(ctx, W / 2, 248, cut.picture || '', 40, 700, '#fff');
    return;
  }
  if (kind === 'title') {
    ctx.fillStyle = BLUE; ctx.fillRect(0, 205, W, 80);
    ctext(ctx, W / 2, 212, cut.picture || '', 52, 700, '#fff');
    ctext(ctx, W / 2, 300, cut.telop || '', 28, 700, '#000');
    return;
  }
  if (kind === 'closing') {
    const lines = String(cut.picture || subtitle || '').split('\n');
    lines.forEach((ln, k) => ctext(ctx, W / 2, 150 + k * 60, ln, 46, 700, BLUE));
    const y = 150 + lines.length * 60 + 30;
    String(cut.telop || '何かご不明な点・不安な事がございましたら\nお気軽にスタッフへお声がけください').split('\n').forEach((ln, k) => ctext(ctx, W / 2, y + k * 36, ln, 24, 700, '#282828'));
    return;
  }
  // normal
  ctx.strokeStyle = LB; ctx.lineWidth = 4; ctx.strokeRect(14, 26, W - 28, 426);
  const tab = cut.tab || '';
  const refs = [...(cut.image ? [{ blob: cut.image }] : []), ...(cut.assets || []).filter(Boolean)];
  const pts = (cut.points || []).filter((x) => String(x).trim());
  const red = cut.red || [];
  const top = tab ? 70 : 30, x0 = 16, x1 = W - 17, y1 = 448;
  if (refs.length || pts.length) {
    const bmps = await Promise.all(refs.map((r) => (r.blob ? loadBlob(r.blob) : loadAsset(r))));
    const lay = cut.layout || (refs.length && pts.length ? 'person_text' : pts.length ? 'text' : refs.length === 1 ? 'single' : refs.length === 2 ? 'pair' : 'trio');
    if (lay === 'text') drawPoints(ctx, pts, red, x0 + 70, top + 20, x1 - 70, cut.heading);
    else if (lay === 'person_text') {
      const split = x0 + (x1 - x0) * 0.42;
      if (bmps[0]) fit(ctx, bmps[0], x0 + 18, top + 6, split, y1 - 6); else missing(ctx, x0 + 18, top + 6, split, y1 - 6);
      drawPoints(ctx, pts, red, split + 20, top + 30, x1 - 18, cut.heading);
    } else {
      let t = top + 6;
      if (cut.heading) { ctext(ctx, W / 2, top + 4, cut.heading, 30, 700, BLUE); t += 48; }
      const n = bmps.length, gap = 20, labH = (cut.labels || []).some(Boolean) ? 40 : 0;
      const w = ((x1 - x0) - 36 - gap * (n - 1)) / n;
      bmps.forEach((b, k) => {
        const bx = x0 + 18 + k * (w + gap);
        if (b) fit(ctx, b, bx, t, bx + w, y1 - 6 - labH); else missing(ctx, bx, t, bx + w, y1 - 6 - labH);
        const lab = (cut.labels || [])[k];
        if (lab) ctext(ctx, bx + w / 2, y1 - labH, lab, 24, 700, BLUE);
      });
    }
  } else {
    ctx.fillStyle = '#f4f7fb'; ctx.strokeStyle = '#bec8d7'; ctx.lineWidth = 2; rrect(ctx, 60, 78, W - 121, 352, 10); ctx.fill(); ctx.stroke();
    ctx.font = `400 16px ${FONT}`; ctx.fillStyle = '#828c9b'; ctx.fillText('画面イメージ（ラフ）', 76, 88);
    ctx.font = `700 24px ${FONT}`;
    const memo = cut.imagePrompt ? 'ChatGPTの絵が入ります\n' + (cut.picture || cut.imagePrompt) : (cut.picture || '');
    const lines = wrapText(ctx, memo, W - 200).slice(0, 7);
    const y0 = 254 - lines.length * 19;
    lines.forEach((ln, k) => { const warn = ln.includes('※'); ctext(ctx, W / 2, y0 + k * 38, ln, warn ? 20 : 24, 700, warn ? RED : '#2d3746'); });
  }
  if (tab) {
    ctx.font = `700 20px ${FONT}`;
    const tw = ctx.measureText(tab).width + 70, tx = W / 2 - tw / 2;
    ctx.fillStyle = BLUE; rrect(ctx, tx, 32, tw, 32, 6); ctx.fill();
    ctext(ctx, W / 2, 36, tab, 20, 700, '#fff');
    ctx.fillStyle = LB;
    for (const s of [-1, 1]) { const bx = W / 2 + s * (tw / 2 + 8); ctx.beginPath(); ctx.moveTo(bx, 36); ctx.lineTo(bx + s * 12, 48); ctx.lineTo(bx, 60); ctx.lineTo(bx + s * 6, 48); ctx.fill(); }
  }
  ctx.fillStyle = BLUE; ctx.fillRect(0, 460, W, H - 460);
  ctx.font = `400 22px ${FONT}`;
  const tl = wrapText(ctx, cut.telop || '', W - 60);
  tl.forEach((ln, k) => ctext(ctx, W / 2, 486 - tl.length * 15 + k * 30, ln, 22, 400, '#fff'));
}
function missing(ctx, x0, y0, x1, y1) {
  ctx.fillStyle = '#fdecec'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctext(ctx, (x0 + x1) / 2, (y0 + y1) / 2 - 12, '素材が見つかりません', 20, 700, RED);
}

// ---------------------------------------------------------------------
// Excel（御社テンプレート形式）を組み立てる
// ---------------------------------------------------------------------
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function buildXlsx(board, pngs) {
  const zip = await JSZip.loadAsync(TEMPLATE_B64, { base64: true });
  const N = board.cuts.length, LAST = 7 + N;
  let sst = await zip.file('xl/sharedStrings.xml').async('string');
  const base = (sst.match(/<si>/g) || []).length;
  const add = []; const idx = (t) => { add.push('<si><t xml:space="preserve">' + xmlEsc(t) + '</t></si>'); return base + add.length - 1; };
  const titleIdx = idx(board.title || '');
  const narrIdx = board.cuts.map((c) => idx(c.narration || ''));
  sst = sst.replace('</sst>', add.join('') + '</sst>').replace(/ count="\d+"/, ' count="' + (base + add.length) + '"').replace(/uniqueCount="\d+"/, 'uniqueCount="' + (base + add.length) + '"');
  zip.file('xl/sharedStrings.xml', sst);

  let sh = await zip.file('xl/worksheets/sheet1.xml').async('string');
  sh = sh.replace(/(<c r="E2"[^>]*t="s"[^>]*><v>)\d+(<\/v>)/, '$1' + titleIdx + '$2');
  let rows = '';
  for (let i = 0; i < N; i++) {
    const r = 8 + i, n = i + 1;
    rows += `<row r="${r}" spans="2:11" ht="117" customHeight="1" x14ac:dyDescent="0.4"><c r="B${r}" s="2"><v>${n}</v></c><c r="C${r}" s="3" t="b"><v>0</v></c><c r="D${r}" s="7" t="e" vm="${n}"><v>#VALUE!</v></c><c r="E${r}" s="7"/><c r="F${r}" s="7"/><c r="G${r}" s="7"/><c r="H${r}" s="8" t="s"><v>${narrIdx[i]}</v></c><c r="I${r}" s="8"/><c r="J${r}" s="8"/><c r="K${r}" s="8"/></row>`;
  }
  sh = sh.slice(0, sh.indexOf('<row r="8" ')) + rows + sh.slice(sh.indexOf('</sheetData>'));
  const keep = [...sh.matchAll(/<mergeCell ref="([^"]+)"\/>/g)].map((m) => m[1]).filter((ref) => +ref.split(':').pop().replace(/\D/g, '') < 8);
  for (let r = 8; r <= LAST; r++) keep.push(`D${r}:G${r}`, `H${r}:K${r}`);
  sh = sh.replace(/<mergeCells count="\d+">[\s\S]*?<\/mergeCells>/, `<mergeCells count="${keep.length}">` + keep.map((m) => `<mergeCell ref="${m}"/>`).join('') + '</mergeCells>');
  sh = sh.replace(/<dimension ref="[^"]+"\/>/, `<dimension ref="B1:K${LAST}"/>`);
  const chars = board.cuts.reduce((a, c) => a + (c.narration || '').length, 0);
  const sec = Math.round(chars * spc());
  sh = sh.replace(/SUM\(LEN\(H8:H\d+\)\)<\/f><v>\d+<\/v>/, `SUM(LEN(H8:H${LAST}))</f><v>${chars}</v>`);
  sh = sh.replace(/(<c r="I3"[^>]*><v>)[^<]+(<\/v>)/, '$1' + (sec / 1440) + '$2');
  zip.file('xl/worksheets/sheet1.xml', sh);

  const rng = [...Array(N).keys()];
  let md = await zip.file('xl/metadata.xml').async('string');
  md = md.replace(/<futureMetadata name="XLRICHVALUE" count="\d+">[\s\S]*?<\/futureMetadata>/, `<futureMetadata name="XLRICHVALUE" count="${N}">` + rng.map((i) => `<bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="${i}"/></ext></extLst></bk>`).join('') + '</futureMetadata>');
  md = md.replace(/<valueMetadata count="\d+">[\s\S]*?<\/valueMetadata>/, `<valueMetadata count="${N}">` + rng.map((i) => `<bk><rc t="2" v="${i}"/></bk>`).join('') + '</valueMetadata>');
  zip.file('xl/metadata.xml', md);
  let rv = await zip.file('xl/richData/rdrichvalue.xml').async('string');
  rv = rv.replace(/(<rvData[^>]*?)count="\d+">[\s\S]*<\/rvData>/, `$1count="${N}">` + rng.map((i) => `<rv s="0"><v>${i}</v><v>5</v></rv>`).join('') + '</rvData>');
  zip.file('xl/richData/rdrichvalue.xml', rv);
  let rel = await zip.file('xl/richData/richValueRel.xml').async('string');
  rel = rel.replace(/(<richValueRels[^>]*>)[\s\S]*(<\/richValueRels>)/, '$1' + rng.map((i) => `<rel r:id="rId${i + 1}"/>`).join('') + '$2');
  zip.file('xl/richData/richValueRel.xml', rel);
  let rr = await zip.file('xl/richData/_rels/richValueRel.xml.rels').async('string');
  rr = rr.replace(/(<Relationships[^>]*>)[\s\S]*(<\/Relationships>)/, '$1' + rng.map((i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${i + 1}.png"/>`).join('') + '$2');
  zip.file('xl/richData/_rels/richValueRel.xml.rels', rr);
  zip.forEach((p) => { if (p.startsWith('xl/media/')) zip.remove(p); });
  pngs.forEach((b, i) => zip.file(`xl/media/image${i + 1}.png`, b));
  // 2枚目のシート「確認事項」
  const notes = (board.notes || []);
  if (notes.length || (board.newAssets || []).length) {
    const cell = (ref, t) => `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(t || '')}</t></is></c>`;
    const rowsN = [['種類', 'CUT', '内容', '提案・対応', '状態', '決めたこと・社内メモ']].concat(
      notes.map((n) => [n.kind, n.cuts, n.text, n.suggestion, n.done ? '済' : n.skip ? '対応不要' : '', [n.answer ? '決めたこと：' + n.answer : '', n.memo || ''].filter(Boolean).join('／')]),
      (board.newAssets || []).map((t) => ['写真・撮影が必要', '', t, '', '', '']));
    const body = rowsN.map((r, k) => `<row r="${k + 1}">` + r.map((v, j) => cell('ABCDEF'[j] + (k + 1), v)).join('') + '</row>').join('');
    zip.file('xl/worksheets/sheet2.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews><cols><col min="1" max="1" width="16" customWidth="1"/><col min="2" max="2" width="12" customWidth="1"/><col min="3" max="3" width="70" customWidth="1"/><col min="4" max="4" width="45" customWidth="1"/><col min="5" max="5" width="10" customWidth="1"/><col min="6" max="6" width="45" customWidth="1"/></cols><sheetData>' + body + '</sheetData></worksheet>');
    let wbx = await zip.file('xl/workbook.xml').async('string');
    wbx = wbx.replace(/<\/sheets>/, '<sheet name="確認事項" sheetId="2" r:id="rId99"/></sheets>');
    zip.file('xl/workbook.xml', wbx);
    let wrel = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    wrel = wrel.replace('</Relationships>', '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>');
    zip.file('xl/_rels/workbook.xml.rels', wrel);
    let ct = await zip.file('[Content_Types].xml').async('string');
    ct = ct.replace('</Types>', '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
    zip.file('[Content_Types].xml', ct);
  }
  let wb = await zip.file('xl/workbook.xml').async('string');
  if (wb.includes('<calcPr') && !wb.includes('fullCalcOnLoad')) wb = wb.replace('<calcPr', '<calcPr fullCalcOnLoad="1"');
  zip.file('xl/workbook.xml', wb);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

// 過去の絵コンテxlsxを読む（タイトル・カット番号・ナレーション・再生時間）
async function readXlsx(file) {
  const zip = await JSZip.loadAsync(file);
  const sstXml = zip.file('xl/sharedStrings.xml') ? await zip.file('xl/sharedStrings.xml').async('string') : '';
  const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const sst = [...sstXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => dec([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join('')));
  const sh = await zip.file('xl/worksheets/sheet1.xml').async('string');
  const cells = {};
  for (const m of sh.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const v = (m[4] || '').match(/<v>([^<]*)<\/v>/);
    let val = v ? v[1] : null;
    if (m[3].includes('t="s"') && val != null) val = sst[+val];
    else if (m[3].includes('t="inlineStr"')) val = dec([...(m[4] || '').matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join(''));
    cells[m[1] + m[2]] = val;
  }
  const cuts = [];
  for (const k in cells) {
    const m = k.match(/^B(\d+)$/);
    if (m && +m[1] >= 8 && /^\d+$/.test(String(cells[k]).trim())) cuts.push({ no: +cells[k], narration: cells['H' + m[1]] || '' });
  }
  cuts.sort((a, b) => a.no - b.no);
  const chars = cuts.reduce((a, c) => a + c.narration.length, 0);
  let seconds = null;
  const d = parseFloat(cells.I3);
  if (!isNaN(d) && d > 0) { const m = Math.round(d * 1440); seconds = Math.floor(m / 60) * 60 + (m % 60); }
  return { title: cells.E2 || file.name.replace(/\.xlsx$/i, ''), cuts, chars, seconds };
}

const spc = () => (S.rules && +S.rules.secPerChar > 0 ? +S.rules.secPerChar : DEFAULT_SPC);
const fmtDur = (chars) => { const s = Math.round(chars * spc()); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ---------------------------------------------------------------------
// 一覧
// ---------------------------------------------------------------------
function viewProjectList() {
  const mine = S.boards.filter((b) => b.projectId === CFG.projectId);
  return el('section', null,
    el('div', { class: 'hero' },
      el('div', null, el('h2', { class: 'm0', text: '絵コンテを作る' }),
        el('p', { text: '病院の資料からナビ子様と一緒に絵コンテを作ります。できたら「病院に公開」で、この病院の確認ページに届きます。' })),
      el('button', { class: 'btn primary big', onclick: () => { newState = { files: [], pages: [], text: '', hospital: CFG.hospital, title: CFG.title }; go('new'); } }, '＋ 資料から絵コンテを作る')),
    mine.length ? el('div', { class: 'boards' }, mine.map((b) => el('button', { class: 'board', onclick: () => go('edit', b.id) },
      el('span', { class: 'b-h', text: b.publishedRound ? `第${b.publishedRound}稿として公開済み` : '制作中（病院には未公開）' }),
      el('span', { class: 'b-t', text: b.title || '（無題）' }),
      el('span', { class: 'b-m', text: (b.cuts || []).length + 'カット ・ ' + fmtDate(b.updatedAt) })))) : el('p', { class: 'muted', text: 'この病院の絵コンテはまだありません。' }));
}
function viewList() {
  if (CFG) return viewProjectList();
  const wrap = el('section');
  wrap.append(el('div', { class: 'hero' },
    el('div', null, el('h1', { text: '絵コンテ作成ツール' }),
      el('p', { text: '病院の資料からナビ子様が絵コンテ（ナレーション・テロップ・確認事項）と、ChatGPTに渡す絵の指示を作ります。ChatGPTで描いた絵を貼れば、御社テンプレートのExcelで書き出せます。' })),
    el('button', { class: 'btn primary big', onclick: () => go('new') }, '＋ 新しい絵コンテを作る')));
  if (!S.rules && S.rulesLoaded) wrap.append(el('p', { class: 'warn', text: '御社のルールがまだ登録されていません。「📚 学習コーナー」で登録してください。' }));
  const q = el('input', { type: 'search', placeholder: '病院名・タイトルで探す', class: 'search' });
  const list = el('div', { class: 'boards' });
  const paint = () => {
    const k = q.value.trim();
    const bs = S.boards.filter((b) => !k || (b.title + ' ' + b.hospital).includes(k));
    list.replaceChildren(...bs.map((b) => el('button', { class: 'board', onclick: () => go('edit', b.id) },
      el('span', { class: 'b-h', text: b.hospital || '（病院名なし）' }),
      el('span', { class: 'b-t', text: b.title || '（無題）' }),
      el('span', { class: 'b-m', text: (b.cuts || []).length + 'カット ・ ' + fmtDur((b.cuts || []).reduce((a, c) => a + (c.narration || '').length, 0)) + ' ・ ' + (S.names[b.createdBy] || '') + ' ' + fmtDate(b.updatedAt) }))));
    if (!bs.length) list.append(el('p', { class: 'muted', text: S.boards.length ? '見つかりません。' : 'まだ絵コンテはありません。' }));
  };
  q.addEventListener('input', paint); paint();
  wrap.append(el('div', { class: 'row' }, el('h2', { text: 'みんなの絵コンテ' }), q), list);
  return wrap;
}

// ---------------------------------------------------------------------
// 新規作成：資料 → AIが案を作る
// ---------------------------------------------------------------------
let newState = { files: [], pages: [], text: '' };
function viewNew() {
  const wrap = el('section', { class: 'narrowish' });
  const hosp = el('input', { list: 'hosp-list', placeholder: '例：〇〇病院', value: newState.hospital || '', readonly: !!CFG });
  const dl = el('datalist', { id: 'hosp-list' }, S.hospitals.map((h) => el('option', { value: h.name })));
  const title = el('input', { placeholder: '例：麻酔を受けられる方へ', value: newState.title || '' });
  const subtitle = el('input', { placeholder: '章扉に小さく出る言葉（空ならタイトル）', value: newState.subtitle || '' });
  const req = el('textarea', { rows: 3, placeholder: '任意：「5分くらいに」「人物は看護師Aで統一」など' });
  const fileIn = el('input', { type: 'file', multiple: true, accept: '.pdf,image/*' });
  const preview = el('div', { class: 'pages' });
  const info = el('p', { class: 'small muted' });
  const showPages = () => {
    preview.replaceChildren(...newState.pages.map((p, i) => el('img', { src: p.url, title: 'p' + (i + 1) })));
    info.textContent = newState.pages.length ? `${newState.pages.length}ページを読み込みました（文字 ${newState.text.length}字）` : '';
  };
  fileIn.addEventListener('change', async () => {
    newState.pages = []; newState.text = ''; info.textContent = '読み込み中…';
    try {
      for (const f of fileIn.files) {
        if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') await readPdf(f, (m) => { info.textContent = m; });
        else { newState.pages.push({ blob: f, url: URL.createObjectURL(f) }); }
      }
    } catch (e) { toast('資料を読み込めませんでした：' + (e.message || e), true); }
    showPages();
  });
  showPages();
  // ---- 参考にする絵コンテ ----
  const refSel = el('select');
  const refFile = el('input', { type: 'file', accept: '.xlsx', hidden: true });
  const refInfo = el('div', { class: 'refinfo' });
  let exList = [];
  const boardsForRef = () => S.boards.filter((b) => (b.cuts || []).length);
  const fillRef = () => {
    const cur = newState.ref ? newState.ref.key : '';
    refSel.replaceChildren(el('option', { value: '' }, '使わない'),
      boardsForRef().length ? el('optgroup', { label: 'このツールで作った絵コンテ' }, boardsForRef().map((b) => el('option', { value: 'b:' + b.id }, `${b.title}（${b.hospital || '病院名なし'}・${b.cuts.length}カット）`))) : '',
      exList.length ? el('optgroup', { label: '取り込んだ過去の絵コンテ' }, exList.map((x) => el('option', { value: 'x:' + x.id }, `${x.title}（${(x.cuts || []).length}カット）`))) : '',
      el('option', { value: 'file' }, 'Excelファイル（.xlsx）から選ぶ…'));
    if (cur && cur.startsWith('f:')) refSel.prepend(el('option', { value: cur }, newState.ref.title + '（ファイル）'));
    refSel.value = cur;
  };
  const showRef = () => {
    const r = newState.ref;
    if (!r) { refInfo.replaceChildren(); return; }
    const chs = r.cuts.filter((c) => c.kind === 'chapter').map((c) => (c.picture || '').replace(/\n/g, ' ')).filter(Boolean);
    refInfo.replaceChildren(el('div', null, el('b', { text: `参考：${r.title}` }), r.hospital ? `（${r.hospital}）` : '', `　${r.cuts.length}カット`),
      chs.length ? el('div', { class: 'small muted', text: '章：' + chs.join(' → ') }) : el('div', { class: 'small muted', text: 'カット割りとナレーションの流れを参考にします' }),
      el('div', { class: 'small', text: '構成（章立て・順番・カット割り）だけを借ります。時間・量・薬・場所などの中身は、今回の資料から書きます。' }));
  };
  refSel.addEventListener('change', () => {
    const v = refSel.value;
    if (v === 'file') { refFile.click(); refSel.value = newState.ref ? newState.ref.key : ''; return; }
    if (!v) newState.ref = null;
    else if (v.startsWith('b:')) { const b = S.boards.find((x) => x.id === v.slice(2)); newState.ref = b ? { key: v, title: b.title, hospital: b.hospital || '', cuts: b.cuts.map((c, i) => ({ no: i + 1, kind: c.kind, tab: c.tab, picture: c.picture, narration: c.narration })) } : null; }
    else if (v.startsWith('x:')) { const x = exList.find((e) => e.id === v.slice(2)); newState.ref = x ? { key: v, title: x.title, hospital: '', cuts: (x.cuts || []).map((c) => ({ no: c.no, narration: c.narration })) } : null; }
    showRef();
  });
  refFile.addEventListener('change', async () => {
    const f = refFile.files[0]; refFile.value = ''; if (!f) return;
    try { const x = await readXlsx(f); if (!x.cuts.length) throw new Error('カットが見つかりませんでした'); newState.ref = { key: 'f:' + f.name, title: x.title, hospital: '', cuts: x.cuts }; fillRef(); showRef(); }
    catch (e) { toast('Excelを読めませんでした：' + (e.message || e), true); }
  });
  fillRef(); showRef();
  (async () => { try { const snap = await C.db.collection('examples').orderBy('addedAt', 'desc').limit(60).get(); exList = snap.docs.map((d) => ({ id: d.id, ...d.data() })); fillRef(); } catch (e) {} })();

  const out = el('div', { class: 'gen-out' });
  const readInputs = () => {
    Object.assign(newState, { hospital: hosp.value.trim(), title: title.value.trim(), subtitle: subtitle.value.trim(), req: [...(newState.reqs || []), req.value.trim()].filter(Boolean).join('\n') });
    if (!newState.hospital || !newState.title) { toast('病院名とタイトルを入れてください', true); return false; }
    if (!newState.pages.length && !newState.text) { toast('病院の資料（PDFか画像）を選んでください', true); return false; }
    if (!C.sample) { toast('この画面ではナビ子様を使えません', true); return false; }
    return true;
  };
  let ctl = null;
  const makeBoard = async (btnEl, where) => {
    if (!readInputs()) return;
    btnEl.disabled = true; ctl = new AbortController();
    const stop = el('button', { class: 'btn', onclick: () => ctl.abort() }, '中止');
    const prog = el('p', { class: 'thinking', text: 'ナビ子様が資料を読んで絵コンテを書いています…（1〜3分ほどかかります）' });
    where.replaceChildren(prog, stop);
    try {
      const res = await generateBoard(newState, ctl.signal, (n) => { prog.textContent = `ナビ子様が書いています…（${n}字）`; });
      const id = slugId();
      const board = { title: newState.title, hospital: newState.hospital, subtitle: newState.subtitle || newState.title, projectId: CFG ? CFG.projectId : null,
        cuts: sanitizeCuts(res.cuts), notes: sanitizeNotes(res.notes), newAssets: (res.newAssets || []).map(String), art: sanitizeArt(res.art),
        chat: (newState.talk || []).map((m) => ({ ...m, content: m.content.slice(0, 6000) })).concat((newState.talk || []).length ? [{ role: 'assistant', content: '（ここまでの相談で決めた方針で、絵コンテを作りました）', at: nowIso() }] : []),
        ...(newState.ref ? { ref: { title: newState.ref.title, hospital: newState.ref.hospital || '' } } : {}),
        createdBy: C.me || '', createdAt: nowIso(), updatedAt: nowIso() };
      if (!board.cuts.length) throw { code: 'invalid_json' };
      await C.db.doc('boards/' + id).set(board);
      await ensureHospital(newState.hospital);
      newState = { files: [], pages: [], text: '' };
      toast('絵コンテができました。内容を確認して直してください。');
      go('edit', id);
    } catch (e) {
      where.replaceChildren(el('p', { class: 'warn', text: sampleErr(e) }));
    } finally { btnEl.disabled = false; }
  };

  // ---- 壁打ち（まず方針を相談）：まとめた質問を1つずつ、A/B/Cで ----
  const talkBox = el('div', { class: 'talk' });
  const startBtn = el('button', { class: 'btn primary big' }, 'まず資料を読んで相談する');
  const quickBtn = el('button', { class: 'btn' }, '相談せずにすぐ絵コンテを作る');
  const makeBtn = el('button', { class: 'btn primary big' }, 'この方針で絵コンテを作る');
  const tbody = el('div'), tout = el('div');
  let tbusy = '', tctl = null;
  const talkContext = () => `あなたは医療系説明動画の制作会社の絵コンテ担当「ナビ子様」です（名乗るときはナビ子様）。制作会社で、絵コンテを書く担当です。これから絵コンテを作る前に、営業担当と方針を相談（壁打ち）します。まだ絵コンテは書かないこと。担当者は忙しいので、どれも短く書く。
# 御社のルール
${(S.rules && S.rules.text) || '（未登録）'}
# この病院（${newState.hospital}）の好み
${hospitalPrefs(newState.hospital) || '（まだありません）'}
${MED_RULES}
${refBlock(newState.ref)}
# 今回の動画
病院：${newState.hospital}／タイトル：${newState.title}／担当者からのお願い：${newState.req || 'なし'}
# 病院の資料（本文テキスト）
${newState.text.slice(0, 60000) || '（テキストなし。下の「資料の要点」を参照）'}`;
  const Q_SPEC = `{"q":"質問（40字以内）","covers":"この答えで決まること（30字以内。例：合併症の尺・見せ方・言い回し）","options":[{"key":"A","title":"選択肢（25字以内）"}]}`;
  const Q_RULES = `- 担当者が決めないと絵コンテを作れないことだけを聞く
- 関係する論点は1問にまとめ、1つ答えれば複数の点が決まるようにする
- 選択肢は2〜3個。おすすめをAにする
- 病院に聞くしかないこと（資料の矛盾・記載なし）は質問にしない`;
  const cleanQs = (qs, max) => (Array.isArray(qs) ? qs : []).slice(0, max).map((x) => ({ q: String(x.q || ''), covers: String(x.covers || ''), answer: '',
    options: (Array.isArray(x.options) ? x.options : []).slice(0, 3).map((o, i) => ({ key: 'ABC'[i], title: String(o.title || o) })).filter((o) => o.title) })).filter((x) => x.q);
  const briefText = (br) => [
    '【資料の要点】', ...br.summary.map((s) => '・' + s),
    '【構成案】' + (br.total || ''), ...br.plan.map((p) => `・${p.name}（${p.cuts}カット）`),
    br.hospital.length ? '【病院に確認すること（確認事項に入れる）】' : '', ...br.hospital.map((s) => '・' + s)].filter(Boolean).join('\n');
  const decisionsText = (br) => ['【決めた方針】', ...br.qs.filter((x) => x.answer).map((x) => `・${x.q} → ${x.answer}${x.answer === 'おまかせ' ? '（あなたの判断で）' : ''}`),
    ...br.notes.map((s) => '・' + s)].join('\n');
  const briefToTalk = () => {
    const br = newState.brief; if (!br) return [];
    return [{ role: 'assistant', content: briefText(br), at: nowIso() }, { role: 'user', content: decisionsText(br), by: C.me || '', at: nowIso() }];
  };
  const run = async (label, fn) => {
    if (!readInputs()) return;
    tbusy = label; tctl = new AbortController(); paintTalk();
    try { await fn(tctl.signal); } catch (e) { toast(sampleErr(e), true); }
    tbusy = ''; paintTalk();
  };
  const startTalk = () => run('資料を読んでいます…（1分ほど）', async (signal) => {
    const imgs = newState.pages.slice(0, Math.min(((C.limits && C.limits.images && C.limits.images.maxCount) || 0), 20)).map((p) => p.blob);
    const r = await C.sample.json(`${talkContext()}

# 頼みたいこと
資料を読んで、絵コンテを作る前の相談を始めてください。JSONだけを返す：
{"summary":["資料の要点。1行30字以内。多くても8行"],"plan":[{"name":"章の名前","cuts":カット数}],"total":"全体の目安（例：約6分・45カット）","hospital":["病院に聞くしかないこと。1行30字以内"],"questions":[${Q_SPEC}]}
questionsのルール（多くても4問）：
${Q_RULES}`, { images: imgs.length ? imgs : undefined, modelTier: 'default', cache: false, signal });
    newState.brief = { summary: (r.summary || []).map(String).slice(0, 10), plan: (r.plan || []).map((p) => ({ name: String(p.name || ''), cuts: Number(p.cuts) || 0 })).filter((p) => p.name),
      total: String(r.total || ''), hospital: (r.hospital || []).map(String).slice(0, 8), qs: cleanQs(r.questions, 4), notes: [], replies: [] };
    if (!newState.brief.summary.length && !newState.brief.qs.length) { newState.brief = null; throw { code: 'invalid_json' }; }
  });
  // 自由に伝えたこと（お願い・ほかに伝えたいこと）→ 短い返事と、必要なら追加の質問
  const tell = (text) => run('考えています…', async (signal) => {
    const br = newState.brief; br.notes.push(text);
    const r = await C.sample.json(`${talkContext()}

${briefText(br)}
${decisionsText(br)}

# 担当者から
${text}

# 頼みたいこと
受け取ったことを短く返事する。決め直しが必要な点があるときだけ質問を足す。JSONだけを返す：
{"reply":"返事（2文以内）","questions":[${Q_SPEC}]}
questionsのルール（多くても2問。いらなければ空）：
${Q_RULES}`, { modelTier: 'default', cache: false, signal });
    if (r.reply) br.replies.push(String(r.reply));
    br.qs.push(...cleanQs(r.questions, 2));
  });
  const paintTalk = () => {
    const br = newState.brief;
    startBtn.disabled = makeBtn.disabled = quickBtn.disabled = !!tbusy;
    const busy = tbusy ? el('div', { class: 'row' }, el('span', { class: 'thinking', text: tbusy }), el('button', { class: 'btn small', onclick: () => tctl && tctl.abort() }, '中止')) : null;
    if (!br) { tbody.replaceChildren(tbusy ? busy : startBtn); makeBtn.hidden = true; return; }
    makeBtn.hidden = false;
    const more = el('input', { placeholder: 'ほかに伝えたいこと（例：病院紹介はいらない）' });
    const sendMore = () => { const v = more.value.trim(); if (!v) { more.focus(); return; } tell(v); };
    more.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendMore(); } });
    const left = br.qs.filter((x) => !x.answer).length;
    tbody.replaceChildren(...[
      el('details', { class: 'brief' }, el('summary', null, el('b', { text: '構成案 ' }), br.total || `${br.plan.length}章`, el('span', { class: 'small muted', text: '　資料の要点・章ごとのカット数を見る' })),
        el('ul', { class: 'blist' }, br.summary.map((s) => el('li', { text: s }))),
        el('div', { class: 'chips' }, br.plan.map((p) => el('span', { class: 'chip', text: `${p.name} ${p.cuts}` })))),
      br.hospital.length ? el('details', { class: 'brief' }, el('summary', null, el('b', { text: `病院に確認すること ${br.hospital.length}件` }), el('span', { class: 'small muted', text: '　絵コンテの確認事項に入れます' })),
        el('ul', { class: 'blist' }, br.hospital.map((s) => el('li', { text: s })))) : null,
      qStepper(br.qs, { change: paintTalk, disabled: !!tbusy }),
      ...br.replies.slice(-1).map((t) => el('div', { class: 'reply' }, el('b', { text: 'ナビ子様：' }), t)),
      busy,
      !left && !tbusy ? el('div', { class: 'row qfree' }, more, el('button', { class: 'btn small primary', onclick: sendMore }, '送信')) : null].filter(Boolean));
    makeBtn.textContent = left ? `この方針で絵コンテを作る（残り${left}問はおまかせ）` : 'この方針で絵コンテを作る';
  };
  startBtn.addEventListener('click', startTalk);
  makeBtn.addEventListener('click', () => { newState.talk = briefToTalk(); makeBoard(makeBtn, tout); });
  quickBtn.addEventListener('click', () => { newState.talk = briefToTalk(); makeBoard(quickBtn, out); });
  const resetTalk = el('button', { class: 'btn small', onclick: () => { if (!confirm('相談をやり直しますか？')) return; newState.brief = null; paintTalk(); } }, '相談をやり直す');
  talkBox.append(el('div', { class: 'rv-head' }, el('h2', { text: '① まず方針を相談（壁打ち）' }), resetTalk),
    el('p', { class: 'small muted', text: 'ナビ子様が資料を読んで、決めたいことをまとめて1問ずつ聞きます。ボタンを押すだけで答えられます。' }),
    tbody, el('div', { class: 'make' }, el('h2', { text: '② 絵コンテにする' }), makeBtn, tout));
  paintTalk();

  // AIへの追加のお願い：送信すると一覧に残り、相談中ならClaudeが返事する
  newState.reqs = newState.reqs || [];
  const reqList = el('div', { class: 'chips' });
  const paintReqs = () => reqList.replaceChildren(...newState.reqs.map((t, i) => el('span', { class: 'chip req' }, t,
    el('button', { class: 'x', title: '取り消す', onclick: () => { newState.reqs.splice(i, 1); paintReqs(); } }, '×'))));
  const sendReq = () => {
    const v = req.value.trim(); if (!v) { req.focus(); return; }
    newState.reqs.push(v); req.value = ''; paintReqs();
    if (newState.brief) tell(v); else toast('お願いを受け付けました。相談と絵コンテ作りに反映します');
  };
  req.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) sendReq(); });
  paintReqs();

  wrap.append(el('h1', { text: '新しい絵コンテ' }),
    el('div', { class: 'card' },
      el('label', null, '病院名', hosp, dl), el('label', null, 'タイトル（動画の名前）', title), el('label', null, '章扉の小見出し', subtitle),
      el('label', null, '病院の資料（PDF・画像。複数可）', fileIn), info, preview,
      el('label', null, '参考にする絵コンテ（任意）', refSel), refFile, refInfo,
      el('p', { class: 'small muted m0', text: '他の病院で作った絵コンテの「構成」を下敷きにできます。中身は今回の資料から作ります。' }),
      el('label', null, 'ナビ子様へのお願い'), el('div', { class: 'reqrow' }, req, el('button', { class: 'btn primary', onclick: sendReq }, '送信')), reqList,
      el('p', { class: 'small muted', text: '資料の内容はナビ子様（中身はClaude）に送られ、案を作るのに使われます。医療的な内容は資料に書いてあることだけで作り、足りない点は確認事項として一覧にします。絵は描かず、ChatGPT用の絵の指示を書きます。' })),
    el('div', { class: 'card' }, talkBox),
    el('div', { class: 'row' }, quickBtn, el('span', { class: 'small muted', text: '相談を飛ばして、資料からそのまま作ります。' })), out);
  return wrap;
}

async function readPdf(file, onMsg) {
  if (!window.pdfjsLib) throw new Error('PDFを読む部品を読み込めませんでした');
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise;
  for (let i = 1; i <= pdf.numPages; i++) {
    onMsg(`${file.name}：${i}/${pdf.numPages}ページ`);
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    newState.text += `\n--- ${file.name} p.${i} ---\n` + tc.items.map((x) => x.str + (x.hasEOL ? '\n' : '')).join('');
    const vp = page.getViewport({ scale: 1 });
    const scale = Math.min(2, 1600 / Math.max(vp.width, vp.height));
    const v2 = page.getViewport({ scale });
    const cv = document.createElement('canvas'); cv.width = v2.width; cv.height = v2.height;
    await page.render({ canvasContext: cv.getContext('2d'), viewport: v2 }).promise;
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.85));
    newState.pages.push({ blob, url: URL.createObjectURL(blob) });
  }
}

function libraryCatalog(limit = 500) {
  return S.library.filter((x) => (x.tags || []).length).slice(0, limit)
    .map((x) => `${x.id}｜${x.kind}｜${(x.tags || []).join('・')}｜${x.desc || ''}`).join('\n');
}
async function examplesText(maxChars = 7000) {
  try {
    const snap = await C.db.collection('examples').orderBy('addedAt', 'desc').limit(8).get();
    let out = '';
    for (const d of snap.docs) {
      const x = d.data();
      const part = `■ ${x.title}\n` + (x.cuts || []).map((c) => `CUT${c.no}：${c.narration}`).join('\n') + '\n';
      if (out.length + part.length > maxChars) break;
      out += part;
    }
    return out;
  } catch (e) { return ''; }
}
// 参考にする絵コンテ：構成（章立て・順番・カット割り）だけを借りる
function refBlock(ref) {
  if (!ref || !ref.cuts || !ref.cuts.length) return '';
  const lines = ref.cuts.map((c, i) => `CUT${c.no || i + 1}｜${c.kind || ''}｜${c.tab || ''}｜${c.kind === 'chapter' || c.kind === 'title' || c.kind === 'closing' ? (c.picture || '').replace(/\n/g, ' ') : ''}｜${c.narration || ''}`);
  let body = ''; for (const l of lines) { if (body.length + l.length > 24000) { body += '\n（以下省略）'; break; } body += l + '\n'; }
  return `# 参考にする絵コンテ（構成の下敷き）：「${ref.title}」${ref.hospital ? `（${ref.hospital}で作ったもの）` : ''}
担当者は、この絵コンテの構成を下敷きにしたいと言っています。使い方：
- 借りるのは、章立て・章の順番・カット割り（1動作1カット、どこに章扉を入れるか、何カットで見せるか）と、言い回しの調子だけ
- 中身（時間・量・薬の名前・飲み方・手順・場所の名前・受付方法・連絡先や連絡時間・費用・持ち物など）は、すべて今回の病院の資料から書く。参考の絵コンテの中身は1つも使わない
- 参考にある章でも、今回の資料に内容がなければ作らない。確認事項（構成）に「参考の『〇〇』の章は今回の資料に記載なし」と書く
- 今回の資料にあって参考にない内容は、流れに合う場所に章やカットを足す
（CUT番号｜種類｜タブ｜章扉などの見出し｜ナレーション）
${body}`;
}
function hospitalPrefs(name) { const h = S.hospitals.find((x) => x.name === name); return h && h.prefs ? h.prefs : ''; }

const CUT_SPEC = `各カットは次の形のJSONオブジェクト：
{"kind":"title|chapter|normal|closing","tab":"時系列タブ（検査前日など。不要なら空）","heading":"絵の中の青い見出し（任意）","points":["絵の中の箇条書き"],"red":[赤字にするpointsの番号],"imagePrompt":"ChatGPTに絵を描かせるための指示","picture":"title/chapter/closingでは見出しの文字。normalでは絵の内容の短いメモ（例：『看護師が下剤の飲み方を説明』）","telop":"下の青帯のテロップ（30字以内・句読点なし・区切りは全角スペース）","narration":"ナレーション"}
- title：picture=大見出し、telop=副題 / chapter：picture=章タイトル / closing：picture=青い大見出し（改行可）。この3つはimagePromptを空にする
- 絵は別の人がChatGPTで描く。あなたは絵を描かず、imagePromptに指示を書く
- imagePrompt：日本語で、だれが（登場人物の名前で）・何をしているか・表情・構図（寄り／引き、向き）・背景・小物を具体的に。1〜3文。画像の中に文字は入れない指示にする（文字はツールが重ねる）。血や傷口などのリアルな描写は避け、やさしいイラストにする。書類は本物を写さず伏せ字のモックにする
- 絵の横に箇条書きを出すカットは、imagePromptとpointsの両方を書く（左に絵、右に箇条書きになる）。文字だけの図解にするカットはimagePromptを空にしてpointsだけ書く`;
const MED_RULES = `【医療的な内容のルール（最優先）】
- 薬の名前・量・時間・飲み方・禁止事項・症状・連絡先や連絡時間・費用は、病院の資料に書いてあることだけから作る。推測や一般知識で補わない。
- 過去の絵コンテや他の病院の文言は言い回しの手本にとどめ、場所の名前・受付方法・連絡時間・費用・持ち物・薬の種類は持ち込まない。
- 資料にないが動画に必要そうな内容は作らない。pictureに「※〇〇は資料に記載なし。病院に確認」と書き、notesにも入れる。
- 数字・単位・時刻は資料と1字ずつ照合する。`;

const NOTE_KINDS = ['病院の赤入れ', '資料の矛盾', '資料に記載なし', '分量・尺', '構成', '表現', '素材'];
const NOTE_SPEC = `確認事項（notes）は、制作の担当者が病院や社内で確認・判断すべきことを、次の形で書く：
{"kind":"資料の矛盾|資料に記載なし|分量・尺|構成|表現|素材","cuts":"関係するCUT番号（例：\"12-26\" \"5,31\"。なければ空）","text":"何が問題か（60字以内。資料の矛盾なら両方の記述とページを短く）","suggestion":"どうするかの提案（30字以内。例：リストで1〜2カットにまとめる／病院に確認）"}
- 資料の矛盾：資料の中で食い違っている点
- 資料に記載なし：動画に必要だが資料に書いていない点（病院に確認）
- 分量・尺：ある章・話題のカット数や時間が多すぎる／少なすぎる、全体の尺が長すぎる など。章ごとのカット数と全体に占める割合を根拠に書く
- 構成：順番が分かりにくい、章の切り方、重複している説明 など
- 表現：患者さんに伝わりにくい言葉、専門用語、怖がらせすぎる表現 など
- 素材：絵にしにくいカット、撮影が必要なカット など
重要なものから順に、多くても12件まで。当てはまらない種類は無理に書かない。`;

function sanitizeNotes(notes) {
  return (Array.isArray(notes) ? notes : []).slice(0, 20).map((n) => typeof n === 'string' ? { kind: '構成', cuts: '', text: n, suggestion: '', done: false } : {
    kind: NOTE_KINDS.includes(n.kind) ? n.kind : '構成', cuts: String(n.cuts || ''), text: String(n.text || ''), suggestion: String(n.suggestion || ''), done: false,
  }).filter((n) => n.text);
}

// 章ごとの分量（章扉で区切る）
function chapters(b) {
  const out = []; let cur = { name: '冒頭', from: 1, cuts: 0, chars: 0 };
  b.cuts.forEach((c, i) => {
    if (c.kind === 'chapter') { if (cur.cuts) out.push(cur); cur = { name: c.picture || '（無題の章）', from: i + 1, cuts: 0, chars: 0 }; }
    cur.cuts++; cur.chars += (c.narration || '').length;
  });
  if (cur.cuts) out.push(cur);
  return out;
}

async function reviewBoard(b, signal) {
  const chs = chapters(b);
  const total = b.cuts.reduce((a, c) => a + (c.narration || '').length, 0);
  const prompt = `医療系説明動画の絵コンテを、制作会社のディレクターの目で見直してください。
# 御社のルール
${(S.rules && S.rules.text) || ''}
# この病院（${b.hospital}）の好み
${hospitalPrefs(b.hospital) || '（なし）'}
# 章ごとの分量
${chs.map((c) => `${c.name}：CUT${c.from}〜${c.from + c.cuts - 1}（${c.cuts}カット・${c.chars}字・約${fmtDur(c.chars)}・全体の${Math.round(c.chars / Math.max(1, total) * 100)}%）`).join('\n')}
全体：${b.cuts.length}カット・${total}字・約${fmtDur(total)}
# 絵コンテ（CUT番号｜種類｜タブ｜テロップ｜ナレーション）
${b.cuts.map((c, i) => `CUT${i + 1}｜${c.kind}｜${c.tab || ''}｜${c.telop || ''}｜${c.narration || ''}`).join('\n').slice(0, 120000)}
# 見るところ
- 絵コンテの中での食い違い（前半と後半で数字・言い方・手順が違う、同じ説明の重複）は「資料の矛盾」または「構成」に書く（元の資料はここにないので、絵コンテ内の矛盾として書く）
- 分量の偏り、尺、構成、表現、素材
# 出力
JSONだけを返す：{"notes":[確認事項,...]}
${NOTE_SPEC}`;
  const r = await C.sample.json(prompt, { modelTier: 'complex', cache: false, signal });
  return sanitizeNotes(r && r.notes);
}

async function generateBoard(st, signal, onLen) {
  const maxImg = (C.limits && C.limits.images && C.limits.images.maxCount) || 0;
  const imgs = st.pages.slice(0, Math.min(maxImg, 20)).map((p) => p.blob);
  const ex = await examplesText();
  const prompt = `あなたは医療系説明動画の制作会社で、絵コンテを書く担当です。病院の資料から、御社のルールどおりの絵コンテを作ってください。

# 御社のルール
${(S.rules && S.rules.text) || '（未登録）'}

# この病院（${st.hospital}）の好み
${hospitalPrefs(st.hospital) || '（まだありません）'}

${MED_RULES}

# 過去の絵コンテ（言い回し・カット割りの手本）
${ex || '（まだありません）'}

${refBlock(st.ref)}

# 今回の動画
病院：${st.hospital}
タイトル：${st.title}
担当者からのお願い：${st.req || 'なし'}
${(st.talk || []).length ? `\n# 担当者と相談して決めた方針（最優先で従う。資料の要点もここにある）\n${st.talk.map((m) => (m.role === 'user' ? '担当者：' : 'あなた：') + m.content).join('\n\n').slice(-30000)}\n` : ''}
# 病院の資料（本文テキスト。画像として${imgs.length}ページも添付。スキャンや図はそちらを読むこと）
${st.text.slice(0, 60000) || '（テキストなし。添付画像を読むこと）'}
${st.pages.length > imgs.length ? `\n※資料は全${st.pages.length}ページですが、画像は最初の${imgs.length}ページ分だけ添付しています。` : ''}

# 出力
次のJSONだけを返す：{"art":{"style":"全カット共通の画風（例：やさしい水彩風のフラットイラスト、白背景、淡い青を基調）","characters":[{"name":"看護師A","look":"見た目（年代・性別・髪型・服装）。全カットで同じ人に見えるよう具体的に"}]},"cuts":[カット,...],"notes":[確認事項,...],"newAssets":["ChatGPTの絵では難しく、実物の写真や撮影が必要なもの（どのカットか付きで。例：CUT14 製品パッケージの写真）"]}
${NOTE_SPEC}
- 資料そのものの矛盾（同じことが前半と後半で違う、数字が食い違う、ページ間で手順の順番が違う など）は必ず探して「資料の矛盾」に入れる
${CUT_SPEC}
- 1カット目はtitle、最後はclosing。章の頭にはchapter。手順は1動作1カット。`;
  let n = 0;
  return C.sample.json(prompt, { images: imgs.length ? imgs : undefined, modelTier: 'complex', signal, cache: false, onText: ({ text }) => { if (text.length - n > 200) { n = text.length; onLen(n); } } });
}

function sanitizeArt(a) {
  a = a || {};
  return { style: String(a.style || ''), characters: (Array.isArray(a.characters) ? a.characters : []).map((c) => ({ name: String(c.name || ''), look: String(c.look || '') })).filter((c) => c.name) };
}
function sanitizeCuts(cuts) {
  const ids = new Set(S.library.map((x) => x.id));
  return (Array.isArray(cuts) ? cuts : []).map((c) => ({
    kind: ['title', 'chapter', 'normal', 'closing'].includes(c.kind) ? c.kind : 'normal',
    tab: String(c.tab || ''), heading: String(c.heading || ''),
    points: (Array.isArray(c.points) ? c.points : []).map(String).filter(Boolean),
    red: (Array.isArray(c.red) ? c.red : []).map(Number).filter((x) => x >= 0),
    assets: (Array.isArray(c.assets) ? c.assets : []).map(String).filter((x) => ids.has(x)),
    imagePrompt: String(c.imagePrompt || ''), image: c.image ? String(c.image) : '',
    labels: (Array.isArray(c.labels) ? c.labels : []).map(String),
    picture: String(c.picture || ''), telop: String(c.telop || ''), narration: String(c.narration || ''),
  }));
}
const ensuring = new Set();
async function ensureHospital(name) {
  if (!name || S.hospitals.some((h) => h.name === name) || ensuring.has(name)) return;
  ensuring.add(name);
  try { await C.db.doc('hospitals/' + slugId()).set({ name, prefs: '', updatedAt: nowIso() }); } catch (e) { ensuring.delete(name); }
}

// ---------------------------------------------------------------------
// 編集
// ---------------------------------------------------------------------
let ed = null; // {id, board, dirty, saving}
function viewEdit() {
  const src = S.boards.find((b) => b.id === S.boardId);
  if (!src) return el('p', { class: 'muted', text: '読み込み中…（見つからない場合は一覧に戻ってください）' });
  if (!ed || ed.id !== src.id) {
    ed = { id: src.id, board: JSON.parse(JSON.stringify(src)), saving: false, queued: false };
    if (src.pendingImages && Object.keys(src.pendingImages).length) { applyPending(ed.board, src.pendingImages); setTimeout(() => flush(), 0); }
  }
  const b = ed.board;
  const wrap = el('section');
  const stat = el('span', { class: 'small muted', id: 'savestat' });
  const sum = el('span', { class: 'sum' });
  const paintSum = () => { const ch = b.cuts.reduce((a, c) => a + (c.narration || '').length, 0); sum.textContent = `${b.cuts.length}カット ・ ${ch}字 ・ 約${fmtDur(ch)}`; };
  paintSum();
  const title = el('input', { class: 'title-in', value: b.title, oninput: (e) => { b.title = e.target.value; save(); } });
  const hosp = el('input', { value: b.hospital, oninput: (e) => { b.hospital = e.target.value; save(); } });
  const sub = el('input', { value: b.subtitle || '', oninput: (e) => { b.subtitle = e.target.value; save(); redrawAll(); } });
  const exportBtn = el('div', { class: 'row m0' },
    CFG && CFG.onPublish ? el('button', { class: 'btn primary', onclick: async (e) => {
      const open = (b.notes || []).filter((n) => !n.done).length, noImg = b.cuts.filter((c) => c.imagePrompt && !c.image).length;
      if (!confirm(`この絵コンテを病院に公開します。${open ? `\n・未対応の確認事項が${open}件あります` : ''}${noImg ? `\n・絵が入っていないカットが${noImg}件あります` : ''}\nよろしいですか？`)) return;
      e.target.disabled = true; e.target.textContent = '公開の準備中…';
      try { await flush(); const round = await CFG.onPublish(JSON.parse(JSON.stringify(b))); b.publishedRound = round; save(); }
      catch (er) { toast('公開できませんでした', true); }
      e.target.disabled = false; e.target.textContent = '病院に公開';
    } }, b.publishedRound ? `病院に公開（第${b.publishedRound}稿の次へ）` : '病院に公開') : null,
    el('button', { class: CFG ? 'btn' : 'btn primary', onclick: () => exportXlsx(b) }, 'Excelで書き出す'));
  wrap.append(el('div', { class: 'edit-head' },
    el('div', { class: 'eh-l' }, el('button', { class: 'btn small', onclick: () => go('list') }, CFG ? '← 戻る' : '← 一覧'), title),
    el('div', { class: 'eh-r' }, sum, stat, exportBtn)));
  wrap.append(el('div', { class: 'row small' }, el('label', { class: 'inline' }, '病院 ', hosp), el('label', { class: 'inline' }, '章扉の小見出し ', sub),
    el('button', { class: 'btn small danger', onclick: async () => { if (!confirm('この絵コンテを削除しますか？（元に戻せません）')) return; await C.db.doc('boards/' + ed.id).delete(); ed = null; go('list'); } }, 'この絵コンテを削除')));
  const ui = { rebuild: () => rebuild() };
  const rp = reviewPanel(b, ui);
  wrap.append(rp, chatPanel(b, ui), artPanel(b, save, ui));
  const list = el('div', { class: 'cuts' });
  const cards = [];
  const redrawAll = () => cards.forEach((c) => c.redraw());
  const rebuild = () => { if (rp._paint) rp._paint(); cards.length = 0; list.replaceChildren(...b.cuts.map((c, i) => { const k = cutCard(b, i, { save, rebuild, paintSum }); cards.push(k); return k.node; })); paintSum(); };
  rebuild();
  wrap.append(list, el('p', null, el('button', { class: 'btn', onclick: () => { b.cuts.push(blankCut()); save(); rebuild(); } }, '＋ 最後にカットを追加')));
  return wrap;
}

// まとめた質問を1問ずつ。A/B/Cを押すか、その場で書いて送信。チャットには移らない
function qStepper(qs, opt = {}) {
  const wrap = el('div', { class: 'qstep' });
  const i = qs.findIndex((x) => !x.answer);
  const set = (x, a) => { x.answer = a; opt.change(); };
  if (i >= 0) {
    const x = qs[i];
    const free = el('input', { placeholder: 'ほかの答え（ここに書いて送信）' });
    const sendFree = () => { const v = free.value.trim(); if (!v) { free.focus(); return; } set(x, v); };
    free.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendFree(); } });
    wrap.append(el('div', { class: 'qcard' },
      el('div', { class: 'qnum' }, `質問 ${i + 1} / ${qs.length}`, el('span', { class: 'qdots' }, qs.map((y, k) => el('i', { class: y.answer ? 'on' : k === i ? 'cur' : '' })))),
      el('div', { class: 'qq', text: x.q }),
      x.covers ? el('div', { class: 'qcov', text: 'これで決まる：' + x.covers }) : null,
      opt.extra ? opt.extra(x) : null,
      el('div', { class: 'opts' }, x.options.map((o) => el('button', { class: 'opt', disabled: !!opt.disabled, onclick: () => set(x, o.key + '：' + o.title) },
        el('b', { text: o.key }), el('span', null, el('span', { class: 'ot', text: o.title }))))),
      el('div', { class: 'row qfree' }, free, el('button', { class: 'btn small primary', disabled: !!opt.disabled, onclick: sendFree }, '送信'),
        el('button', { class: 'btn small', disabled: !!opt.disabled, onclick: () => set(x, 'おまかせ') }, 'おまかせ'))));
  }
  const done = qs.filter((x) => x.answer);
  if (done.length) wrap.append(el('div', { class: 'qdone' }, el('div', { class: 'small muted', text: '決まったこと' }),
    done.map((x) => el('div', { class: 'qa' }, el('span', { class: 'qa-q', text: x.q }), el('span', { class: 'qa-a', text: x.answer }),
      opt.disabled ? null : el('button', { class: 'nedit', onclick: () => set(x, '') }, '変える')))));
  return wrap;
}

function reviewPanel(b, ui = {}) {
  // 以前の形式（checks: 文字列の配列）も表示できるように
  if (!b.notes && (b.checks || []).length) b.notes = sanitizeNotes(b.checks.map((t) => ({ kind: '資料に記載なし', text: t })));
  b.notes = b.notes || [];
  if (b.batch && b.batch.loading) b.batch = null;
  const box = el('section', { class: 'review' });
  let editing = null, howLoading = null, lastFixed = null, batchBusy = false;
  const peek = new Set(), busy = new Set();
  const CHL = /^\s*\[\[\s*([A-Z])\s*[:：]\s*(.+?)\s*\]\]\s*$/;
  // Claudeに直してもらう（相談欄には移らず、この場で結果を出す）
  const fix = async (targets, text, label) => {
    if (!ui.askChat) return;
    targets.forEach((n) => busy.add(n)); paint();
    const r = await ui.askChat(`${text}
（確認事項の画面から頼んでいます。質問で返さず、決めた方針どおりに絵コンテを直し、対応した確認事項を対応済み（done: true）にして、何をしたかを1〜2文で報告してください。どうしても決められないときだけ、最後に [[A: …]] [[B: …]] の形で選択肢を出してください）`, { quiet: true, label });
    targets.forEach((n) => busy.delete(n));
    if (!r) { paint(); return; }
    const t = targets[0];
    if (b.notes.includes(t)) { t.result = r.text.slice(0, 600); lastFixed = r.changes ? t : null; }
    save(); paint();
    if (r.changes) toast(`絵コンテを${r.changes}か所直しました`);
  };
  const resultBox = (n) => {
    if (busy.has(n)) return el('div', { class: 'nres' }, el('span', { class: 'thinking small', text: 'ナビ子様が直しています…' }));
    if (!n.result) return null;
    const lines = n.result.split('\n');
    const ch = lines.map((l) => l.match(CHL)).filter(Boolean);
    const body = lines.filter((l) => !CHL.test(l)).join('\n').trim();
    const k = b.notes.indexOf(n) + 1;
    return el('div', { class: 'nres' }, el('div', null, el('b', { text: 'ナビ子様：' }), body),
      ch.length && !n.done ? el('div', { class: 'opts' }, ch.map(([, key, t]) => el('button', { class: 'opt', onclick: () => fix([n], `確認事項${k}について：${key}：${t}`, `確認事項${k}：${key} ${t}`) }, el('b', { text: key }), el('span', null, el('span', { class: 'ot', text: t }))))) : null,
      el('div', { class: 'row m0' }, n === lastFixed && ui.undo ? el('button', { class: 'nedit', onclick: () => { ui.undo(); lastFixed = null; } }, 'いまの変更を元に戻す') : null,
        el('button', { class: 'nedit', onclick: () => { n.result = ''; save(); paint(); } }, '表示を消す')));
  };
  const paint = () => {
    const chs = chapters(b);
    const total = Math.max(1, b.cuts.reduce((a, c) => a + (c.narration || '').length, 0));
    const fair = 1 / Math.max(1, chs.length);
    const bars = el('div', { class: 'chbars' }, chs.map((c) => {
      const pct = c.chars / total;
      const heavy = chs.length > 2 && pct > Math.max(0.35, fair * 2);
      return el('div', { class: 'chrow' + (heavy ? ' heavy' : '') },
        el('button', { class: 'chname', onclick: () => jumpCut(c.from), text: c.name }),
        el('div', { class: 'chtrack' }, el('div', { class: 'chfill', style: `width:${Math.max(2, pct * 100).toFixed(1)}%` })),
        el('span', { class: 'chval', text: `${c.cuts}カット・${fmtDur(c.chars)}（${Math.round(pct * 100)}%）${heavy ? '　多め' : ''}` }));
    }));
    const open = b.notes.filter((n) => !n.done && !n.skip).length;
    const order = (k) => NOTE_KINDS.indexOf(k);
    const rank = (n) => (n.done ? 2 : n.skip ? 1 : 0);
    const notes = [...b.notes.map((n, i) => [n, i])].sort((x, y) => (rank(x[0]) - rank(y[0])) || (order(x[0].kind) - order(y[0].kind)));
    const noteView = (n) => el('div', { class: 'note' + (n.done ? ' done' : '') + (n.skip ? ' skip' : '') },
      el('label', { class: 'ndone', title: '対応済み' }, el('input', { type: 'checkbox', checked: n.done, onchange: (e) => { n.done = e.target.checked; if (n.done) n.skip = false; save(); paint(); } })),
      el('div', null,
        el('div', { class: 'nhead' }, el('span', { class: 'kind k' + order(n.kind), text: n.kind }),
          n.cuts ? cutLinks(n.cuts) : null,
          n.done ? el('span', { class: 'state', text: '対応済み' }) : n.skip ? el('span', { class: 'state', text: '対応不要' }) : null,
          el('span', { class: 'nbtns' },
            !n.done && !n.skip && !busy.has(n) ? el('button', { class: 'nedit how', onclick: () => howTo(n) }, 'どうする？（A/B/C）') : null,
            el('button', { class: 'nedit', onclick: () => { n.skip = !n.skip; if (n.skip) n.done = false; save(); paint(); } }, n.skip ? '対応不要を取り消す' : '対応不要'),
            el('button', { class: 'nedit', onclick: () => { editing = n; paint(); } }, '書き換える'))),
        el('div', { class: 'ntext', text: n.text }),
        n.suggestion ? el('div', { class: 'nsug', text: '→ ' + n.suggestion }) : null,
        n.memo ? el('div', { class: 'nmemo', text: 'メモ：' + n.memo }) : null,
        n.answer ? el('div', { class: 'nmemo', text: '決めたこと：' + n.answer }) : null,
        cutPeek(n, (n.options && !n.done && !n.skip) || n === howLoading),
        optionsBox(n),
        resultBox(n)));
    const cutPeek = (n, auto) => {
      const nos = parseCuts(n.cuts, b.cuts.length);
      if (!nos.length) return null;
      const open = peek.has(n) || !!auto;
      const tog = el('button', { class: 'peek-tog', onclick: () => { if (peek.has(n)) peek.delete(n); else peek.add(n); paint(); } }, (open ? '▲ 閉じる' : '▼ 該当カットを見る') + `（${nos.length}）`);
      if (!open) return tog;
      const shown = nos.slice(0, 8);
      return el('div', null, tog, el('div', { class: 'peek' }, shown.map((no) => {
        const c = b.cuts[no - 1];
        const cv = el('canvas', { class: 'peek-cv' });
        drawFrame(cv, c, b.subtitle || b.title);
        return el('div', { class: 'peek-card' },
          el('div', { class: 'peek-head' }, el('b', { text: 'CUT' + no }), c.tab ? el('span', { class: 'small muted', text: c.tab }) : null,
            el('button', { class: 'clink', onclick: () => jumpCut(no) }, 'このカットへ ↓')),
          cv,
          c.telop ? el('div', { class: 'peek-telop', text: c.telop }) : null,
          el('div', { class: 'peek-narr', text: c.narration || '（ナレーションなし）' }));
      }), nos.length > shown.length ? el('p', { class: 'small muted', text: `ほか${nos.length - shown.length}カット` }) : null));
    };
    const optionsBox = (n) => {
      if (n === howLoading) return el('div', { class: 'opts' }, el('span', { class: 'thinking small', text: '直し方を考えています…' }));
      if (!n.options || n.done || n.skip) return null;
      const free = el('input', { placeholder: 'ほかの答え（ここに書いて送信）' });
      free.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && free.value.trim()) { e.preventDefault(); choose('', free.value.trim()); } });
      const choose = (label, text) => {
        n.answer = label ? `${label}：${text}` : text; n.options = null; save();
        const k = b.notes.indexOf(n) + 1;
        fix([n], `確認事項${k}（${n.kind}・CUT${n.cuts || '-'}「${n.text}」）について、次の方針で進めます。\n${n.answer}`, `確認事項${k}：${n.answer}`);
      };
      return el('div', { class: 'opts' },
        n.options.map((o) => el('button', { class: 'opt', onclick: () => choose(o.key, o.title + (o.detail ? '（' + o.detail + '）' : '')) },
          el('b', { text: o.key }), el('span', null, el('span', { class: 'ot', text: o.title }), o.detail ? el('span', { class: 'od', text: o.detail }) : null))),
        el('div', { class: 'row' }, free, el('button', { class: 'btn small primary', onclick: () => { if (!free.value.trim()) { free.focus(); return; } choose('', free.value.trim()); } }, '送信'),
          el('button', { class: 'btn small', onclick: () => { n.options = null; save(); paint(); } }, '閉じる')));
    };
    const howTo = async (n) => {
      if (!C.sample) { toast('この画面ではナビ子様を使えません', true); return; }
      howLoading = n; paint();
      const nums = (String(n.cuts || '').match(/\d+/g) || []).map(Number);
      const lo = Math.max(1, Math.min(...(nums.length ? nums : [1])) - 2), hi = Math.min(b.cuts.length, Math.max(...(nums.length ? nums : [b.cuts.length])) + 2);
      try {
        const r = await C.sample.json(`医療系説明動画の絵コンテの確認事項について、担当者が選ぶだけで決められるよう、直し方の選択肢を2〜3個出してください。
${MED_RULES}
- 選択肢は、カットの移動・削除・まとめ・分割・見せ方やタブの変更・言い回しの調整・病院に確認する、のように具体的な作業にする
- 資料にない医療的な内容を足す選択肢は出さない
- 担当者のメモや決めたことがあれば、それに沿った選択肢を先頭（A）にする
# 確認事項
[${n.kind}] CUT${n.cuts || '-'}：${n.text}
提案：${n.suggestion || 'なし'}　メモ：${n.memo || 'なし'}
# 関係するカット（CUT${lo}〜${hi}）
${b.cuts.slice(lo - 1, hi).map((c, i) => 'CUT' + (lo + i) + ' ' + JSON.stringify({ kind: c.kind, tab: c.tab, heading: c.heading, points: c.points, telop: c.telop, narration: c.narration })).join('\n')}
JSONだけを返す：{"options":[{"key":"A","title":"短い見出し（20字以内）","detail":"何をどう変えるか（30字以内）"}]}`, { modelTier: 'default', cache: false });
        n.options = (Array.isArray(r.options) ? r.options : []).slice(0, 3).map((o, i) => ({ key: 'ABC'[i], title: String(o.title || ''), detail: String(o.detail || '') })).filter((o) => o.title);
        if (!n.options.length) toast('選択肢を作れませんでした', true);
        save();
      } catch (e) { toast(sampleErr(e), true); }
      howLoading = null; paint();
    };
    const noteForm = (n) => {
      const kind = el('select', null, NOTE_KINDS.map((k) => el('option', { value: k, selected: n.kind === k }, k)));
      const cuts = el('input', { value: n.cuts || '', placeholder: '例：12-26 または 5,31' });
      const text = el('textarea', { rows: 2 }); text.value = n.text || '';
      const sug = el('textarea', { rows: 2 }); sug.value = n.suggestion || '';
      const memo = el('textarea', { rows: 2, placeholder: '例：12/15 病院の田中さんに電話で確認済み。9時以降が正しい' }); memo.value = n.memo || '';
      return el('div', { class: 'note editing' }, el('div'), el('div', null,
        el('div', { class: 'grid2' }, el('label', null, '種類', kind), el('label', null, '関係するCUT', cuts)),
        el('label', null, '内容', text), el('label', null, '提案・対応', sug), el('label', null, '社内メモ（確認した結果など）', memo),
        el('div', { class: 'row' },
          el('button', { class: 'btn small primary', onclick: () => {
            if (!text.value.trim()) { toast('内容を入れてください', true); return; }
            Object.assign(n, { kind: kind.value, cuts: cuts.value.trim(), text: text.value.trim(), suggestion: sug.value.trim(), memo: memo.value.trim() });
            if (!b.notes.includes(n)) { n.manual = true; b.notes.unshift(n); }
            editing = null; save(); paint();
          } }, '保存'),
          el('button', { class: 'btn small', onclick: () => { editing = null; paint(); } }, 'やめる'),
          b.notes.includes(n) ? el('button', { class: 'btn small danger', onclick: () => { if (!confirm('この確認事項を削除しますか？')) return; b.notes.splice(b.notes.indexOf(n), 1); editing = null; save(); paint(); } }, '削除') : null)));
    };
    const list = el('div', { class: 'nlist' },
      editing && !b.notes.includes(editing) ? noteForm(editing) : null,
      notes.map(([n]) => (n === editing ? noteForm(n) : noteView(n))));
    const btn = el('button', { class: 'btn' }, 'ナビ子様にチェックしてもらう');
    const prog = el('span', { class: 'small muted' });
    btn.addEventListener('click', async () => {
      if (!C.sample) { toast('この画面ではナビ子様を使えません', true); return; }
      btn.disabled = true; prog.textContent = 'ナビ子様が絵コンテ全体を見直しています…（1分ほど）';
      try {
        const fresh = await reviewBoard(b);
        const keep = b.notes.filter((n) => n.done || n.skip || n.memo || n.manual || n.answer);
        b.notes = [...fresh, ...keep];
        save(); paint();
        toast(`確認事項が${fresh.length}件見つかりました`);
      } catch (e) { prog.textContent = ''; toast(sampleErr(e), true); btn.disabled = false; }
    });
    const openNotes = b.notes.filter((n) => !n.done && !n.skip);
    const batchBtn = openNotes.length >= 2 && !b.batch ? el('button', { class: 'btn primary', onclick: () => makeBatch() }, 'まとめて順番に決める') : null;
    box.replaceChildren(...[
      el('div', { class: 'rv-head' }, el('h2', { text: `確認事項 ${open}件` }), batchBtn, btn,
        el('button', { class: 'btn', onclick: () => { editing = { kind: '資料に記載なし', cuts: '', text: '', suggestion: '', memo: '', done: false }; paint(); } }, '＋ 自分で追加'),
        b.notes.length ? el('button', { class: 'btn primary', onclick: () => mailDialog(b) }, '✉ 病院への確認メールを作る') : null, prog),
      batchView(cutPeek),
      b.notes.length || editing ? list : el('p', { class: 'muted small', text: '確認事項はまだありません。「ナビ子様にチェックしてもらう」で見直せます。' }),
      el('details', { class: 'chwrap', open: true }, el('summary', { text: '章ごとの分量' }), bars),
      (b.newAssets || []).length ? el('details', { class: 'chwrap' }, el('summary', { text: `写真・撮影が必要なもの ${b.newAssets.length}件` }), el('ul', null, b.newAssets.map((x) => el('li', { text: x })))) : null].filter(Boolean));
  };
  // ---- まとめて順番に決める：関係する確認事項を少ない質問にまとめ、1問ずつ聞く ----
  const noteNo = (n) => b.notes.indexOf(n) + 1;
  const makeBatch = async () => {
    if (!C.sample) { toast('この画面ではナビ子様を使えません', true); return; }
    const openNotes = b.notes.filter((n) => !n.done && !n.skip);
    b.batch = { loading: true, qs: [], hospital: [] }; paint();
    try {
      const r = await C.sample.json(`医療系説明動画の絵コンテの確認事項を、担当者が少ない質問で決められるようにまとめてください。
${MED_RULES}
- 1つの答えで複数の確認事項が片付くよう、関係するものは1問にまとめる。多くても4問
- 選択肢は2〜3個。おすすめをAにする。資料にない医療的な内容を足す選択肢は出さない
- 病院に聞くしかないもの（資料の矛盾・記載なしで、こちらでは決められないもの）は質問にせず、hospital に番号を入れる
- 文章は短く
# 確認事項
${openNotes.map((n) => `${noteNo(n)}. [${n.kind}] CUT${n.cuts || '-'}：${n.text}${n.suggestion ? ' → ' + n.suggestion : ''}${n.memo ? '（メモ：' + n.memo + '）' : ''}`).join('\n')}
# 章の分量
${chapters(b).map((c) => `${c.name}：CUT${c.from}〜 ${c.cuts}カット`).join('\n')}
JSONだけを返す：{"questions":[{"q":"質問（40字以内）","notes":[確認事項の番号],"options":[{"key":"A","title":"選択肢（25字以内）"}]}],"hospital":[番号]}`, { modelTier: 'default', cache: false });
      const pick = (arr) => (Array.isArray(arr) ? arr : []).map((x) => b.notes[Math.round(Number(x)) - 1]).filter((n) => n && openNotes.includes(n));
      const qs = (Array.isArray(r.questions) ? r.questions : []).slice(0, 4).map((x) => {
        const ns = pick(x.notes);
        return { q: String(x.q || ''), ids: ns.map(noteNo), cuts: ns.map((n) => n.cuts).filter(Boolean).join(','),
          covers: ns.map((n) => n.text.length > 22 ? n.text.slice(0, 22) + '…' : n.text).join('／'), answer: '',
          options: (Array.isArray(x.options) ? x.options : []).slice(0, 3).map((o, i) => ({ key: 'ABC'[i], title: String(o.title || o) })).filter((o) => o.title) };
      }).filter((x) => x.q && x.options.length);
      b.batch = qs.length ? { qs, hospital: pick(r.hospital).map(noteNo) } : null;
      if (!qs.length) toast('まとめられる質問がありませんでした。1件ずつ「どうする？」で決めてください');
    } catch (e) { b.batch = null; toast(sampleErr(e), true); }
    save(); paint();
  };
  const batchView = (peekFn) => {
    const bt = b.batch; if (!bt) return null;
    if (bt.loading) return el('div', { class: 'batch' }, el('span', { class: 'thinking', text: '確認事項をまとめて、質問を考えています…' }));
    const left = bt.qs.filter((x) => !x.answer).length;
    const apply = async () => {
      const ans = bt.qs.filter((x) => x.answer);
      const targets = ans.flatMap((x) => x.ids.map((k) => b.notes[k - 1])).filter(Boolean);
      ans.forEach((x) => x.ids.forEach((k) => { const n = b.notes[k - 1]; if (n) n.answer = x.answer; }));
      batchBusy = true; paint();
      const text = '確認事項について、次のとおり決めました。この方針でまとめて絵コンテを直してください。\n' +
        ans.map((x) => `・確認事項${x.ids.join('・')}（${x.q}）→ ${x.answer}${x.answer === 'おまかせ' ? '（あなたの判断で）' : ''}`).join('\n');
      const tgt = targets.length ? targets : [];
      await fix(tgt, text, `まとめて決めた${ans.length}問で直す`);
      batchBusy = false; b.batch = null; save(); paint();
    };
    return el('div', { class: 'batch' },
      el('div', { class: 'rv-head' }, el('b', { text: `まとめて決める（${bt.qs.length}問で${bt.qs.reduce((a, x) => a + x.ids.length, 0)}件）` }),
        el('button', { class: 'btn small', disabled: batchBusy, onclick: () => { b.batch = null; save(); paint(); } }, 'やめる')),
      qStepper(bt.qs, { change: () => { save(); paint(); }, disabled: batchBusy, extra: (x) => peekFn(x, false) }),
      bt.hospital.length ? el('p', { class: 'small muted', text: `ほかに${bt.hospital.length}件は病院に聞くしかないので、質問から外しました（「✉ 病院への確認メールを作る」で聞けます）。` }) : null,
      batchBusy ? el('span', { class: 'thinking', text: 'ナビ子様がまとめて直しています…' })
        : el('div', { class: 'row' }, el('button', { class: 'btn primary', disabled: left === bt.qs.length, onclick: apply }, left && left < bt.qs.length ? `答えた${bt.qs.length - left}問だけで直す` : 'この内容でまとめて直す'),
          left ? el('span', { class: 'small muted', text: `あと${left}問` }) : null));
  };
  paint();
  box._paint = paint;
  return box;
}

// ---- 病院への確認メール ----
function mailDialog(b) {
  const store = { get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  const open = (b.notes || []).filter((n) => !n.done && !n.skip);
  const pool = open.length ? open : (b.notes || []);
  const dlg = el('div', { class: 'modal' });
  const close = () => dlg.remove();
  const picks = pool.map((n) => {
    const cb = el('input', { type: 'checkbox', checked: n.kind !== '素材' });
    return { n, cb, row: el('label', { class: 'check' }, cb, el('span', null, el('span', { class: 'kind k' + NOTE_KINDS.indexOf(n.kind), text: n.kind }), ' ', n.text)) };
  });
  const to = el('input', { placeholder: '例：〇〇病院 麻酔科 田中様', value: store.get('mail_to_' + b.hospital) });
  const from = el('input', { placeholder: '例：株式会社〇〇 営業部 山田', value: store.get('mail_from') });
  const due = el('input', { placeholder: '例：12月20日（金）まで（任意）' });
  const extra = el('textarea', { rows: 2, placeholder: '任意：一緒に伝えたいこと（例：絵コンテ第1稿を添付します）' });
  const subj = el('input', { class: 'mail-subj' });
  const body = el('textarea', { rows: 16, class: 'mail-body' });
  const result = el('div', { class: 'mail-out', hidden: true },
    el('label', null, '件名', subj), el('div', { class: 'row' }, el('button', { class: 'btn small', onclick: () => copyText(subj.value) }, '件名をコピー')),
    el('label', null, '本文（ここで直してからコピーできます）', body),
    el('div', { class: 'row' }, el('button', { class: 'btn primary', onclick: () => copyText(body.value) }, '本文をコピー'),
      el('span', { class: 'small muted', text: '送る前に、宛名・数字・CUTの内容をもう一度確認してください。' })));
  const go = el('button', { class: 'btn primary' }, 'メールの文面を作る');
  const prog = el('span', { class: 'small muted' });
  go.addEventListener('click', async () => {
    const chosen = picks.filter((p) => p.cb.checked).map((p) => p.n);
    if (!chosen.length) { toast('病院に聞く項目を選んでください', true); return; }
    if (!C.sample) { toast('この画面ではナビ子様を使えません', true); return; }
    store.set('mail_to_' + b.hospital, to.value); store.set('mail_from', from.value);
    go.disabled = true; prog.textContent = '文面を作っています…';
    const detail = chosen.map((n, k) => {
      const nums = String(n.cuts || '').match(/\d+/g) || [];
      const ctx = nums.slice(0, 3).map((x) => b.cuts[+x - 1]).filter(Boolean).map((c) => '「' + (c.narration || c.telop || '').slice(0, 80) + '」').join(' ');
      return `${k + 1}. [${n.kind}] ${n.text}\n　提案：${n.suggestion || 'なし'}\n　該当箇所のナレーション：${ctx || 'なし'}${n.memo ? '\n　社内メモ（メールには書かない）：' + n.memo : ''}`;
    }).join('\n');
    try {
      const r = await C.sample.json(`医療系説明動画の制作会社の営業担当として、病院のご担当者に送る確認メールを書いてください。
# 状況
病院：${b.hospital}
動画：${b.title}
宛名：${to.value || '（ご担当者様）'}
差出人：${from.value || '（差出人）'}
回答の期限：${due.value || '書かない'}
一緒に伝えたいこと：${extra.value || 'なし'}
# 確認したいこと
${detail}
# 書き方
- ビジネスメールの丁寧な日本語。冒頭のあいさつ→用件（絵コンテ作成にあたり確認したい点がある）→確認事項の番号付きリスト→結び→署名
- 病院の方はCUT番号を知らないので、各項目は「動画のどの場面の話か」をナレーションの一部や話題で分かるように書く。必要ならCUT番号は（ ）で補足する
- 各項目は、何が分からない／どちらが正しいかを具体的に書き、選択肢があれば「AとBのどちらでしょうか」の形にして、答えやすくする
- 制作側の内部の事情（AI、ツール、社内メモの内容、素材の制作方法）は書かない
- 病院の資料の誤りを責める書き方はしない
- 長くしすぎない
JSONだけを返す：{"subject":"件名","body":"本文"}`, { modelTier: 'default', cache: false });
      subj.value = String(r.subject || ''); body.value = String(r.body || '');
      result.hidden = false; prog.textContent = '';
      result.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { prog.textContent = ''; toast(sampleErr(e), true); }
    go.disabled = false;
  });
  dlg.append(el('div', { class: 'modal-box narrowbox' },
    el('div', { class: 'row' }, el('h2', { class: 'm0', text: '病院への確認メールを作る' }), el('button', { class: 'btn small', onclick: close }, '閉じる')),
    el('p', { class: 'small muted', text: open.length ? '対応済みにしていない確認事項です。病院に聞くものを選んでください。' : 'すべて対応済みです。聞き直したいものを選んでください。' }),
    el('div', { class: 'mail-picks' }, picks.map((p) => p.row)),
    el('div', { class: 'grid2' }, el('label', null, '宛名', to), el('label', null, '差出人（署名）', from)),
    el('div', { class: 'grid2' }, el('label', null, '回答の期限', due), el('label', null, '一緒に伝えたいこと', extra)),
    el('div', { class: 'row' }, go, prog), result));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  overlayRoot().append(dlg);
}

function parseCuts(spec, max) {
  const out = [];
  for (const part of String(spec || '').replace(/[〜～~ー－]/g, '-').split(/[,、\s]+/).filter(Boolean)) {
    const m = part.match(/(\d+)\s*-\s*(\d+)/);
    if (m) { for (let i = +m[1]; i <= Math.min(+m[2], +m[1] + 60); i++) out.push(i); }
    else { const k = part.match(/(\d+)/); if (k) out.push(+k[1]); }
  }
  return [...new Set(out)].filter((x) => x >= 1 && x <= max);
}
function cutLinks(spec) {
  const span = el('span', { class: 'clinks' });
  for (const part of String(spec).split(/[,、\s]+/).filter(Boolean)) {
    const m = part.match(/(\d+)/);
    span.append(m ? el('button', { class: 'clink', onclick: () => jumpCut(+m[1]), text: 'CUT' + part.replace(/^CUT/i, '') }) : el('span', { text: part }));
  }
  return span;
}
function jumpCut(n) {
  const card = document.getElementById('cut-' + n);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1600);
}


// ---- ChatGPTに描かせるための指示文 ----
function artText(b) {
  const a = b.art || {};
  return `画風：${a.style || '（指定なし）'}\n登場人物：\n` + ((a.characters || []).map((c) => `- ${c.name}：${c.look}`).join('\n') || '（なし）');
}
function buildImagePrompt(b, c, i) {
  const a = b.art || {};
  const used = (a.characters || []).filter((ch) => (c.imagePrompt || '').includes(ch.name));
  return `次の絵を1枚描いてください。
【画風】${a.style || 'やさしいフラットなイラスト'}
${used.length ? '【登場人物】\n' + used.map((ch) => `${ch.name}：${ch.look}`).join('\n') + '\n' : ''}【場面】${c.imagePrompt}
【条件】横長（16:9）。画像の中に文字・数字・ロゴは入れない。医療の説明動画用の、やさしく落ち着いたイラスト。`;
}
function buildAllPrompts(b) {
  const a = b.art || {};
  const list = b.cuts.map((c, i) => [c, i]).filter(([c]) => c.imagePrompt);
  return `医療の説明動画用に、次の${list.length}枚の絵を1枚ずつ順番に描いてください（1回に1枚。私が「次」と言ったら次を描いてください）。
【全カット共通の画風】${a.style || 'やさしいフラットなイラスト'}
【登場人物（全カットで同じ見た目に）】
${(a.characters || []).map((ch) => `${ch.name}：${ch.look}`).join('\n') || 'なし'}
【条件】横長（16:9）。画像の中に文字・数字・ロゴは入れない。

` + list.map(([c, i]) => `■ CUT${i + 1}：${c.imagePrompt}`).join('\n');
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('コピーしました。ChatGPTに貼り付けてください'); return; } catch (e) {}
  const ta = el('textarea', { rows: 14, readonly: true }); ta.value = text;
  const dlg = el('div', { class: 'modal', onclick: (e) => { if (e.target === dlg) dlg.remove(); } },
    el('div', { class: 'modal-box' }, el('div', { class: 'row' }, el('b', { text: '下の文を全部選んでコピーしてください' }), el('button', { class: 'btn small', onclick: () => dlg.remove() }, '閉じる')), ta));
  overlayRoot().append(dlg); ta.focus(); ta.select();
}
function artPanel(b, onChange, ui) {
  b.art = b.art || { style: '', characters: [] };
  const style = el('textarea', { rows: 2, placeholder: '例：やさしい水彩風のフラットイラスト、白背景、淡い青を基調' }); style.value = b.art.style || '';
  const chars = el('textarea', { rows: 3, placeholder: '1行に1人。例：看護師A：30代女性、ショートヘア、白いナース服' });
  chars.value = (b.art.characters || []).map((c) => `${c.name}：${c.look}`).join('\n');
  style.addEventListener('input', () => { b.art.style = style.value; onChange(); });
  chars.addEventListener('input', () => { b.art.characters = chars.value.split('\n').map((l) => l.split(/[：:]/)).filter((x) => x[0].trim()).map(([n, ...r]) => ({ name: n.trim(), look: r.join('：').trim() })); onChange(); });
  const n = b.cuts.filter((c) => c.imagePrompt).length, done = b.cuts.filter((c) => c.imagePrompt && c.image).length;
  return el('details', { class: 'art', open: true },
    el('summary', null, el('b', { text: 'ChatGPTで描く絵の設定' }), el('span', { class: 'small muted', text: `　絵が必要なカット ${n} ／ 入れた絵 ${done}` })),
    el('div', { class: 'grid2' }, el('label', null, '全カット共通の画風', style), el('label', null, '登場人物（全カットで同じ見た目にする）', chars)),
    el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => copyText(buildAllPrompts(b)) }, '全カットの絵の指示をまとめてコピー'),
      el('button', { class: 'btn primary', onclick: () => bulkImageDialog(b, ui) }, '描けた絵をまとめて入れる（zip可）'),
      el('span', { class: 'small muted', text: 'ChatGPTに貼ると、1枚ずつ順番に描いてくれます。描けた絵は各カットに貼り付けてください。' })));
}

// ---- 絵をまとめて入れる（zip・複数画像） ----
function bulkImageDialog(b, ui) {
  const dlg = el('div', { class: 'modal' });
  const close = () => dlg.remove();
  const fileIn = el('input', { type: 'file', multiple: true, accept: '.zip,image/png,image/jpeg,image/webp' });
  const startSel = el('select');
  const need = b.cuts.map((c, i) => [c, i]).filter(([c]) => (c.kind || 'normal') === 'normal');
  const cutOpts = (sel) => [el('option', { value: '' }, '（入れない）'), ...need.map(([c, i]) => el('option', { value: i, selected: sel === i }, `CUT${i + 1}${c.image ? '（絵あり）' : ''}　${(c.picture || c.imagePrompt || '').slice(0, 18)}`))];
  startSel.append(...need.map(([c, i]) => el('option', { value: i }, `CUT${i + 1}`)));
  const table = el('div', { class: 'bulk' });
  const info = el('p', { class: 'small muted' });
  let items = []; // {name, blob, url, sel}
  const natural = (a, b2) => a.name.localeCompare(b2.name, 'ja', { numeric: true });
  const numIn = (name) => { const base = name.replace(/\.[a-z]+$/i, ''); const m = base.match(/(?:cut|カット)[\s_-]*0*(\d{1,3})/i) || base.match(/^0*(\d{1,3})$/); return m ? +m[1] : null; };
  const autoAssign = (mode) => {
    const used = new Set();
    if (mode === 'name') {
      for (const it of items) { const n = numIn(it.name); const ok = n && need.some(([, i]) => i === n - 1) && !used.has(n - 1); it.sel = ok ? n - 1 : null; if (ok) used.add(n - 1); }
    } else {
      const start = +startSel.value;
      const order = need.map(([, i]) => i).filter((i) => i >= start && b.cuts[i].imagePrompt);
      items.forEach((it, k) => { it.sel = k < order.length ? order[k] : null; });
    }
    paint();
  };
  const paint = () => {
    table.replaceChildren(...items.map((it) => {
      const sel = el('select', { onchange: (e) => { it.sel = e.target.value === '' ? null : +e.target.value; } }, cutOpts(it.sel));
      return el('div', { class: 'bulk-row' }, el('img', { src: it.url, alt: '' }), el('div', null, el('div', { class: 'small muted', text: it.name }), sel));
    }));
    const n = items.filter((x) => x.sel != null).length;
    info.textContent = items.length ? `${items.length}枚のうち ${n}枚をカットに割り当てています。違っていたら右の欄で直してください。` : '';
    go.disabled = !n;
  };
  fileIn.addEventListener('change', async () => {
    items.forEach((x) => URL.revokeObjectURL(x.url)); items = [];
    info.textContent = '読み込み中…';
    try {
      for (const f of fileIn.files) {
        if (/\.zip$/i.test(f.name)) {
          const zip = await JSZip.loadAsync(f);
          const ents = [];
          zip.forEach((path, e) => { if (!e.dir && /\.(png|jpe?g|webp)$/i.test(path) && !/(^|\/)(__MACOSX|\.)/.test(path)) ents.push([path, e]); });
          for (const [path, e] of ents) {
            const ext = path.split('.').pop().toLowerCase();
            const blob = new Blob([await e.async('uint8array')], { type: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg' });
            items.push({ name: path.split('/').pop(), blob, url: URL.createObjectURL(blob), sel: null });
          }
        } else if (f.type.startsWith('image/')) items.push({ name: f.name, blob: f, url: URL.createObjectURL(f), sel: null });
      }
    } catch (e) { toast('zipを開けませんでした', true); }
    items.sort(natural);
    const byName = items.filter((it) => numIn(it.name)).length === items.length;
    autoAssign(byName ? 'name' : 'order');
    modeNote.textContent = byName ? 'ファイル名の番号でカットに割り当てました。' : 'ファイル名に番号がないため、「割り当て開始のCUT」から順番に、絵の指示があるカットへ割り当てました。';
  });
  const modeNote = el('p', { class: 'small' });
  const go = el('button', { class: 'btn primary', disabled: true }, 'この割り当てで絵を入れる');
  const prog = el('span', { class: 'small muted' });
  go.addEventListener('click', async () => {
    if (!C.assets) { toast('あなたの権限では絵を入れられません（Contributor以上が必要です）', true); return; }
    const todo = items.filter((x) => x.sel != null);
    const over = todo.filter((x) => b.cuts[x.sel].image).length;
    if (over && !confirm(`すでに絵が入っているカットが${over}件あります。差し替えますか？`)) return;
    go.disabled = true; let ok = 0;
    for (const [k, it] of todo.entries()) {
      prog.textContent = `入れています ${k + 1}/${todo.length}`;
      try { const a = await C.assets.upload(await shrink(it.blob)); b.cuts[it.sel].image = a.id; ok++; }
      catch (e) { toast(it.name + ' を入れられませんでした', true); }
    }
    save(); ui.rebuild(); close();
    toast(`${ok}枚の絵を入れました`);
  });
  dlg.append(el('div', { class: 'modal-box narrowbox' },
    el('div', { class: 'row' }, el('h2', { class: 'm0', text: '絵をまとめて入れる' }), el('button', { class: 'btn small', onclick: close }, '閉じる')),
    el('p', { class: 'small muted', text: 'ChatGPTで描いた絵のzip、または画像を複数まとめて選んでください。ファイル名にCUT番号（例：cut06.png、CUT6_〇〇.png）があれば、その番号のカットに入ります。' }),
    el('div', { class: 'row' }, fileIn, el('label', { class: 'inline' }, '割り当て開始のCUT ', startSel), el('button', { class: 'btn small', onclick: () => { autoAssign('order'); modeNote.textContent = '選んだCUTから順番に割り当て直しました。'; } }, '順番に割り当て直す')),
    modeNote, info, table, el('div', { class: 'row' }, go, prog)));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  overlayRoot().append(dlg);
}

let hoverCut = null;
document.addEventListener('paste', (e) => {
  if (S.view !== 'edit' || !hoverCut) return;
  const t = e.target; if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
  const f = [...(e.clipboardData ? e.clipboardData.files : [])].find((x) => x.type.startsWith('image/'));
  if (f) { e.preventDefault(); hoverCut(f); }
});


// ---- 相談窓口（この絵コンテについてClaudeに相談・直してもらう） ----
function chatPanel(b, ui) {
  b.chat = b.chat || [];
  const box = el('section', { class: 'chat' });
  const log = el('div', { class: 'clog' });
  const ta = el('textarea', { rows: 3, placeholder: '例：合併症のところ（CUT12〜26）が長いので、リストで見せる形にして2カットにまとめて／確認事項の2番目、病院にどう聞けばいい？／もっと患者さんに優しい言い方にしたい' });
  const send = el('button', { class: 'btn primary' }, '相談する');
  const stop = el('button', { class: 'btn small', hidden: true }, '中止');
  const undo = el('button', { class: 'btn small', hidden: true }, '今の変更を元に戻す');
  let before = null, ctl = null;
  const CH = /^\s*\[\[\s*([A-Z])\s*[:：]\s*(.+?)\s*\]\]\s*$/;
  const paintLog = () => {
    const shown = b.chat.slice(-30);
    log.replaceChildren(...shown.map((m, idx) => {
      const text = m.label || m.content;
      const lines = String(text).split('\n');
      const choices = m.role === 'assistant' ? lines.map((l) => l.match(CH)).filter(Boolean) : [];
      const bodyText = choices.length ? lines.filter((l) => !CH.test(l)).join('\n').trim() : text;
      const isLast = idx === shown.length - 1;
      return el('div', { class: 'msg ' + m.role },
        el('div', { class: 'who', text: (m.role === 'user' ? (S.names[m.by] || 'あなた') : 'ナビ子様') + (m.changes ? '　✎ 絵コンテを' + m.changes + '件変更' : '') }),
        el('div', { class: 'bubble', text: bodyText }),
        choices.length ? el('div', { class: 'opts' }, choices.map(([, k, t]) => el('button', { class: 'opt', disabled: !isLast || send.disabled, onclick: () => { ta.value = `${k}：${t}`; ask(); } }, el('b', { text: k }), el('span', null, el('span', { class: 'ot', text: t }))))) : null);
    }));
    if (!b.chat.length) log.append(el('p', { class: 'small muted', text: 'この絵コンテ・確認事項・資料の読み方について、何でも相談できます。「〇〇して」と頼めば、絵コンテや確認事項をそのまま直します。' }));
    log.scrollTop = log.scrollHeight;
  };
  const context = () => `あなたは医療系説明動画の制作会社の絵コンテ担当「ナビ子様」です（名乗るときはナビ子様）。制作会社で、この絵コンテを一緒に作っている相談役です。担当者（営業）からの相談に、日本語で簡潔に答えてください。
- 頼まれたら、道具（tools）を使って絵コンテや確認事項を直接直す。直したら、何をどう変えたかを短く報告する
- 相談だけのときは、直さずに答える。判断に迷う大きな変更は、先に案を示して「直しますか？」と聞く
- 担当者に選んでもらうときは、返事の最後に選択肢を1行ずつ [[A: 選択肢の内容]] [[B: …]] [[C: …]] の形で書く（2〜4個）。担当者はボタンを押すだけで答えられる
${MED_RULES}
- 医療的な内容（数字・薬・手順など）を新しく足したり変えたりするときは、元の資料にあるか担当者に確認する。資料はここにないので、推測で書かない

# 御社のルール
${(S.rules && S.rules.text) || ''}
# この病院（${b.hospital}）の好み
${hospitalPrefs(b.hospital) || '（なし）'}
# 画風・登場人物
${artText(b)}
# 確認事項
${(b.notes || []).map((n, k) => `${k + 1}. [${n.kind}]${n.done ? '（対応済み）' : n.skip ? '（対応不要）' : ''} CUT${n.cuts || '-'}：${n.text} → ${n.suggestion || ''}${n.memo ? '（メモ：' + n.memo + '）' : ''}${n.answer ? '（決めたこと：' + n.answer + '）' : ''}`).join('\n') || '（なし）'}
# 絵コンテ（${b.title}）全${b.cuts.length}カット
${b.cuts.map((c, k) => 'CUT' + (k + 1) + ' ' + JSON.stringify({ kind: c.kind, tab: c.tab, heading: c.heading, points: c.points, red: c.red, imagePrompt: c.imagePrompt, picture: c.picture, telop: c.telop, narration: c.narration, hasImage: !!c.image })).join('\n')}
${CUT_SPEC}`;
  let changes = 0;
  const touch = () => { changes++; save(); ui.rebuild(); };
  const cutNo = (x) => { const n = Math.round(Number(x)); if (!(n >= 1 && n <= b.cuts.length)) throw new Error('CUT番号は1〜' + b.cuts.length + 'で指定してください'); return n; };
  const tools = [
    { name: 'update_cut', description: '1つのカットの項目を書き換える。fieldsには変えたい項目だけを入れる（kind, tab, heading, points, red, imagePrompt, picture, telop, narration）。返り値は変更後のカット。',
      inputSchema: { type: 'object', properties: { cut: { type: 'number', description: 'CUT番号（1から）' }, fields: { type: 'object' } }, required: ['cut', 'fields'] },
      execute: ({ cut, fields }) => { const i = cutNo(cut) - 1; const c = b.cuts[i]; const [nc] = sanitizeCuts([{ ...c, ...(fields || {}) }]); Object.assign(c, nc, { image: c.image, assets: c.assets }); touch(); return { cut: i + 1, ...nc }; } },
    { name: 'replace_cuts', description: 'CUT from〜to（両端を含む）を、新しいカットの配列に置き換える。まとめる・分ける・並べ替える・挿入（from=to+1で挿入）・削除（cutsを空）に使う。置き換えた範囲の絵は消える。',
      inputSchema: { type: 'object', properties: { from: { type: 'number' }, to: { type: 'number' }, cuts: { type: 'array', items: { type: 'object' } } }, required: ['from', 'to', 'cuts'] },
      execute: ({ from, to, cuts }) => { const f = Math.max(1, Math.round(Number(from))), t = Math.min(b.cuts.length, Math.round(Number(to))); if (!(f >= 1 && f <= b.cuts.length + 1) || t < f - 1) throw new Error('範囲が正しくありません'); const nc = sanitizeCuts(cuts); b.cuts.splice(f - 1, Math.max(0, t - f + 1), ...nc); touch(); return { ok: true, total: b.cuts.length, inserted: nc.length }; } },
    { name: 'set_notes', description: '確認事項を追加・変更・対応済みにする。add=追加する確認事項の配列、update=[{index（1から）, fields}]。',
      inputSchema: { type: 'object', properties: { add: { type: 'array', items: { type: 'object' } }, update: { type: 'array', items: { type: 'object' } } } },
      execute: ({ add, update }) => { b.notes = b.notes || []; for (const u of (update || [])) { const n = b.notes[Math.round(Number(u.index)) - 1]; if (n) Object.assign(n, { ...u.fields, kind: NOTE_KINDS.includes((u.fields || {}).kind) ? u.fields.kind : n.kind }); } b.notes.unshift(...sanitizeNotes(add || [])); touch(); return { ok: true, count: b.notes.length }; } },
    { name: 'set_art', description: '全カット共通の画風（style）と登場人物（characters: [{name, look}]）を書き換える。',
      inputSchema: { type: 'object', properties: { style: { type: 'string' }, characters: { type: 'array', items: { type: 'object' } } } },
      execute: ({ style, characters }) => { b.art = sanitizeArt({ style: style != null ? style : (b.art || {}).style, characters: characters || (b.art || {}).characters }); touch(); return b.art; } },
  ];
  const ask = async (given, o = {}) => {
    const fromBox = typeof given !== 'string';
    const q = (fromBox ? ta.value : given).trim(); if (!q) { if (fromBox) ta.focus(); return null; }
    if (!C.sample) { toast('この画面ではナビ子様を使えません', true); return null; }
    if (send.disabled) { toast('ナビ子様が作業中です。終わってからもう一度押してください', true); return null; }
    before = JSON.stringify({ cuts: b.cuts, notes: b.notes, art: b.art }); changes = 0;
    b.chat.push({ role: 'user', content: q, by: C.me || '', at: nowIso(), ...(o.label ? { label: o.label } : {}) });
    if (fromBox) ta.value = '';
    paintLog();
    const live = el('div', { class: 'msg assistant' }, el('div', { class: 'who', text: 'ナビ子様' }), el('div', { class: 'bubble thinking', text: '考えています…' }));
    log.append(live); log.scrollTop = log.scrollHeight;
    send.disabled = true; stop.hidden = false; undo.hidden = true; ctl = new AbortController();
    const turns = [{ role: 'user', content: context() }, { role: 'assistant', content: '絵コンテの内容を把握しました。ご相談をどうぞ。' },
      ...b.chat.slice(-12).map((m) => ({ role: m.role, content: m.content }))];
    const canTools = !!(C.limits && C.limits.tools);
    try {
      const r = await C.sample(turns, { modelTier: 'default', signal: ctl.signal, ...(canTools ? { tools } : { cache: false }),
        onText: ({ text }) => { live.lastChild.className = 'bubble'; live.lastChild.textContent = text; log.scrollTop = log.scrollHeight; } });
      b.chat.push({ role: 'assistant', content: r.text.trim(), at: nowIso(), changes: changes || undefined });
    } catch (e) {
      const partial = e && e.text ? e.text.trim() : '';
      b.chat.push({ role: 'assistant', content: (partial ? partial + '\n\n' : '') + '（' + sampleErr(e) + '）', at: nowIso(), changes: changes || undefined });
    }
    if (b.chat.length > 60) b.chat = b.chat.slice(-60);
    send.disabled = false; stop.hidden = true; undo.hidden = !changes;
    save(); paintLog();
    return { text: b.chat[b.chat.length - 1].content, changes };
  };
  send.addEventListener('click', () => ask());
  ui.askChat = (text, o = {}) => { if (!o.quiet) box.scrollIntoView({ behavior: 'smooth', block: 'start' }); return ask(text, o); };
  ui.undo = () => undo.click();
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ask(); });
  stop.addEventListener('click', () => ctl && ctl.abort());
  undo.addEventListener('click', () => {
    if (!before) return;
    const o = JSON.parse(before); b.cuts = o.cuts; b.notes = o.notes; b.art = o.art;
    b.chat.push({ role: 'assistant', content: '（直前の変更を元に戻しました）', at: nowIso() });
    before = null; undo.hidden = true; save(); ui.rebuild(); paintLog(); toast('元に戻しました');
  });
  const clear = el('button', { class: 'btn small', onclick: () => { if (!confirm('相談のやり取りを消しますか？（絵コンテはそのまま）')) return; b.chat = []; save(); paintLog(); } }, '履歴を消す');
  box.append(el('div', { class: 'rv-head' }, el('h2', { text: 'ナビ子様に相談' }), el('span', { class: 'small muted', text: 'やり取りはこの絵コンテを開いた全員に見えます' }), clear),
    log, el('div', { class: 'cin' }, ta, el('div', { class: 'row' }, send, stop, undo, el('span', { class: 'small muted', text: 'Ctrl+Enter（Macは⌘+Enter）でも送れます' }))));
  paintLog();
  return box;
}

// Claude（チャット側）から届いた「CUT番号→絵」を、開いたときに各カットへ入れる
function applyPending(board, pending) {
  let n = 0;
  for (const [no, assetId] of Object.entries(pending || {})) {
    const c = board.cuts[+no - 1];
    if (c && assetId) { c.image = String(assetId); n++; }
  }
  delete board.pendingImages;
  if (n) toast(`${n}枚の絵を各カットに入れました`);
}
function blankCut() { return { kind: 'normal', tab: '', heading: '', points: [], red: [], assets: [], labels: [], picture: '', telop: '', narration: '' }; }

let saveTimer = null;
function save() {
  const st = $('#savestat'); if (st) st.textContent = '編集中…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flush(), 900);
}
async function flush(target) {
  const cur = target || ed;
  if (!cur) return;
  if (cur.saving) { cur.queued = true; return; }
  cur.saving = true;
  const st = $('#savestat');
  try {
    const latest = S.boards.find((x) => x.id === cur.id);
    if (latest && latest.pendingImages && Object.keys(latest.pendingImages).length) applyPending(cur.board, latest.pendingImages);
    cur.board.updatedAt = nowIso();
    const { id, ...body } = cur.board;
    delete body.pendingImages;
    await C.db.doc('boards/' + cur.id).set(body);
    if (st && cur === ed) st.textContent = '✓ 保存しました';
  } catch (e) { if (st) st.textContent = '保存できませんでした'; toast(e.code === 'quota_exceeded' ? '保存容量がいっぱいです' : '保存できませんでした', true); }
  cur.saving = false;
  if (cur.queued) { cur.queued = false; flush(cur); }
}

function cutCard(b, i, h) {
  const c = b.cuts[i];
  const cv = el('canvas', { class: 'frame' });
  let drawing = Promise.resolve();
  const redraw = () => { drawing = drawing.then(() => drawFrame(cv, c, b.subtitle || b.title)); };
  redraw();
  const changed = (redrawToo = true) => { h.save(); h.paintSum(); if (redrawToo) redraw(); };
  const inp = (label, key, opts = {}) => {
    const f = opts.area ? el('textarea', { rows: opts.rows || 2 }) : el('input');
    f.value = c[key] || '';
    f.addEventListener('input', () => { c[key] = f.value; changed(key !== 'narration'); });
    return el('label', { class: opts.cls || '' }, label, f);
  };
  // 箇条書き：1行1項目。先頭に ! を付けると赤字
  const pts = el('textarea', { rows: 3, placeholder: '1行に1項目。先頭に ! を付けると赤字' });
  pts.value = (c.points || []).map((p, k) => ((c.red || []).includes(k) ? '!' : '') + p).join('\n');
  pts.addEventListener('input', () => {
    const lines = pts.value.split('\n').filter((x) => x.trim());
    c.points = lines.map((x) => x.replace(/^[!！]\s*/, '')); c.red = lines.map((x, k) => (/^[!！]/.test(x) ? k : -1)).filter((k) => k >= 0); changed();
  });
  const kind = el('select', { onchange: (e) => { c.kind = e.target.value; changed(); h.rebuild(); } },
    [['normal', '本編'], ['title', 'タイトル'], ['chapter', '章扉'], ['closing', '締め']].map(([v, t]) => el('option', { value: v, selected: c.kind === v }, t)));
  const chips = el('div', { class: 'chips' });
  const paintChips = () => {
    chips.replaceChildren(...(c.assets || []).map((id, k) => {
      const it = libItem(id);
      return el('span', { class: 'chip' }, it ? (it.tags || []).slice(0, 3).join('・') || it.id : '（削除された素材）',
        el('button', { class: 'x', title: '外す', onclick: () => { c.assets.splice(k, 1); paintChips(); changed(); } }, '×'));
    }), el('button', { class: 'btn small', onclick: () => pickAsset((id) => { c.assets = [...(c.assets || []), id]; paintChips(); changed(); bumpUsed(id); }) }, '＋ 選ぶ'));
  };
  paintChips();
  const labels = el('input', { placeholder: '素材の下の青字（カンマ区切り・任意）', value: (c.labels || []).join('、') });
  labels.addEventListener('input', () => { c.labels = labels.value.split(/[、,]/).map((x) => x.trim()); changed(); });
  const ask = el('input', { placeholder: '例：箇条書きを3つに減らして／テロップを短く' });
  const askBtn = el('button', { class: 'btn small' }, 'ナビ子様に直してもらう');
  askBtn.addEventListener('click', async () => {
    if (!ask.value.trim()) { ask.focus(); return; }
    askBtn.disabled = true; askBtn.textContent = '考え中…';
    try {
      const r = await C.sample.json(`医療系説明動画の絵コンテの1カットを、担当者の指示どおりに直してください。\n\n# 御社のルール\n${(S.rules && S.rules.text) || ''}\n\n${MED_RULES}\n- ナレーションの医療的な内容は、元のカットに書いてあること以外を足さない。\n\n# 画風・登場人物\n${artText(b)}\n\n# 前後のカット\n前：${JSON.stringify(b.cuts[i - 1] || null)}\n後：${JSON.stringify(b.cuts[i + 1] || null)}\n\n# 直すカット\n${JSON.stringify(c)}\n\n# 指示\n${ask.value}\n\n# 出力\n直したカット1つだけをJSONで返す。\n${CUT_SPEC}`, { modelTier: 'default', cache: false });
      const [nc] = sanitizeCuts([r]);
      const keepImg = c.image, keepAssets = c.assets;
      Object.assign(c, nc, { image: keepImg, assets: keepAssets }); ask.value = ''; h.save(); h.rebuild();
      toast('直しました。内容を確認してください。');
    } catch (e) { toast(sampleErr(e), true); askBtn.disabled = false; askBtn.textContent = 'ナビ子様に直してもらう'; }
  });
  const isNormal = (c.kind || 'normal') === 'normal';
  const putImage = async (file) => {
    if (!C.assets) { toast('あなたの権限では絵を入れられません（Contributor以上が必要です）', true); return; }
    try {
      toast('絵を入れています…');
      const a = await C.assets.upload(await shrink(file));
      c.image = a.id; changed(); h.rebuild();
    } catch (e) { toast('絵を入れられませんでした', true); }
  };
  const imgIn = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: () => { if (imgIn.files[0]) putImage(imgIn.files[0]); } });
  const ip = el('textarea', { rows: 3, placeholder: 'ChatGPTに描かせる絵の内容（だれが・何をしている・構図・背景）' }); ip.value = c.imagePrompt || '';
  ip.addEventListener('input', () => { c.imagePrompt = ip.value; changed(); });
  const imageBox = isNormal ? el('div', { class: 'imgbox' },
    el('label', null, 'ChatGPTへの絵の指示', ip),
    el('div', { class: 'row small' },
      el('button', { class: 'btn small', onclick: () => { if (!c.imagePrompt) { toast('絵の指示が空です', true); return; } copyText(buildImagePrompt(b, c, i)); } }, '指示をコピー'),
      el('button', { class: 'btn small primary', onclick: () => imgIn.click() }, c.image ? '絵を差し替える' : 'ChatGPTの絵を入れる'),
      c.image ? el('button', { class: 'btn small danger', onclick: () => { c.image = ''; changed(); h.rebuild(); } }, '絵を外す') : null,
      imgIn),
    el('p', { class: 'small muted', text: '描けた絵は、このカットにドラッグするか、絵をコピーしてこのカットの上で Ctrl+V（Macは ⌘+V）でも入ります。' })) : null;
  const node = el('article', { class: 'cut', id: 'cut-' + (i + 1) },
    el('div', { class: 'cut-side' },
      el('div', { class: 'cut-no', text: 'CUT ' + (i + 1) }),
      el('div', { class: 'mv' },
        el('button', { class: 'btn small', title: '上へ', disabled: i === 0, onclick: () => { [b.cuts[i - 1], b.cuts[i]] = [b.cuts[i], b.cuts[i - 1]]; h.save(); h.rebuild(); } }, '↑'),
        el('button', { class: 'btn small', title: '下へ', disabled: i === b.cuts.length - 1, onclick: () => { [b.cuts[i + 1], b.cuts[i]] = [b.cuts[i], b.cuts[i + 1]]; h.save(); h.rebuild(); } }, '↓'),
        el('button', { class: 'btn small', title: '下にカットを挿入', onclick: () => { b.cuts.splice(i + 1, 0, blankCut()); h.save(); h.rebuild(); } }, '＋'),
        el('button', { class: 'btn small danger', title: '削除', onclick: () => { if (!confirm('CUT ' + (i + 1) + ' を削除しますか？')) return; b.cuts.splice(i, 1); h.save(); h.rebuild(); } }, '削除'))),
    el('div', { class: 'cut-pic' }, cv),
    el('div', { class: 'cut-form' },
      el('div', { class: 'grid2' }, el('label', null, '種類', kind), isNormal ? inp('時系列タブ', 'tab') : inp(c.kind === 'chapter' ? '章タイトル' : '見出し', 'picture', { area: c.kind === 'closing', rows: 2 })),
      imageBox,
      isNormal ? el('div', { class: 'grid2' }, inp('絵の中の見出し', 'heading'), el('label', null, '絵の中の箇条書き', pts)) : null,
      isNormal ? el('details', { class: 'more' }, el('summary', { text: 'そのほか（絵のメモ・素材ライブラリの絵・ラベル）' }),
        el('div', { class: 'grid2' }, inp('絵の内容のメモ', 'picture', { area: true }), el('div', null, el('label', null, '素材ライブラリから足す', chips), el('label', null, '素材のラベル', labels)))) : null,
      c.kind !== 'chapter' ? inp(c.kind === 'title' ? '副題' : c.kind === 'closing' ? '下の文（空なら定型文）' : 'テロップ', 'telop') : null,
      inp('ナレーション', 'narration', { area: true, rows: 3, cls: 'narr' }),
      el('div', { class: 'row small ai' }, ask, askBtn)));
  node.addEventListener('mouseenter', () => { hoverCut = isNormal ? putImage : null; });
  node.addEventListener('dragover', (e) => { if (isNormal) { e.preventDefault(); node.classList.add('drop'); } });
  node.addEventListener('dragleave', () => node.classList.remove('drop'));
  node.addEventListener('drop', (e) => { node.classList.remove('drop'); if (!isNormal) return; const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); putImage(f); } });
  return { node, redraw };
}

function bumpUsed(id) {
  const it = libItem(id); if (!it) return;
  C.db.doc('library/' + id).update({ used: (it.used || 0) + 1 }).catch(() => {});
}

function pickAsset(onPick) {
  const dlg = el('div', { class: 'modal' });
  const q = el('input', { type: 'search', placeholder: '探す：看護師 説明 女性 など' });
  const kindSel = el('select', null, el('option', { value: '' }, 'すべての種類'), KINDS.map((k) => el('option', { value: k }, k)));
  const grid = el('div', { class: 'pick-grid' });
  const paint = () => {
    const words = q.value.split(/[\s　、,]+/).filter(Boolean);
    const scored = S.library.filter((x) => !kindSel.value || x.kind === kindSel.value).map((x) => {
      let s = 0; const tags = (x.tags || []).join(' '); const hay = tags + ' ' + (x.desc || '') + ' ' + x.kind;
      for (const w of words) s += (x.tags || []).includes(w) ? 3 : tags.includes(w) ? 2 : hay.includes(w) ? 1 : 0;
      return [words.length ? s : 1, x];
    }).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0] || (b[1].used || 0) - (a[1].used || 0)).slice(0, 60);
    grid.replaceChildren(...scored.map(([, x]) => el('button', { class: 'pick', onclick: () => { close(); onPick(x.id); } },
      el('img', { src: window.TOOL_BLOB_URL + x.assetId, alt: '' }), el('span', { text: (x.tags || []).join('・') || '（タグなし）' }))));
    if (!scored.length) grid.append(el('p', { class: 'muted', text: S.library.length ? '見つかりません。言葉を変えてみてください。' : 'まだ素材がありません。「素材ライブラリ」タブで登録できます。' }));
  };
  const close = () => dlg.remove();
  q.addEventListener('input', paint); kindSel.addEventListener('change', paint);
  dlg.append(el('div', { class: 'modal-box' }, el('div', { class: 'row' }, el('b', { text: '素材を選ぶ' }), q, kindSel, el('button', { class: 'btn small', onclick: close }, '閉じる')), grid));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  overlayRoot().append(dlg); paint(); q.focus();
}

async function exportXlsx(b) {
  if (!C.downloads) { toast('この画面ではファイルを保存できません', true); return; }
  const btns = [...document.querySelectorAll('.edit-head .btn')].filter((x) => x.textContent.startsWith('Excel')); btns.forEach((x) => { x.disabled = true; x.textContent = '書き出し中…'; });
  try {
    await flush();
    await document.fonts.ready;
    const pngs = [];
    const cv = document.createElement('canvas');
    for (const c of b.cuts) { await drawFrame(cv, c, b.subtitle || b.title); pngs.push(await new Promise((r) => cv.toBlob(r, 'image/png'))); }
    const blob = await buildXlsx(b, pngs);
    const name = ((b.hospital ? b.hospital + '_' : '') + (b.title || '絵コンテ')).replace(/[\\/:*?"<>|&#'()（）]/g, '') + '_絵コンテ.xlsx';
    await C.downloads.save({ filename: name, data: blob });
    toast('書き出しました');
  } catch (e) {
    if (e && e.code === 'declined') toast('保存を取りやめました');
    else toast('書き出せませんでした' + (e && e.message ? '：' + e.message : ''), true);
  } finally { btns.forEach((x) => { x.disabled = false; x.textContent = 'Excelで書き出す'; }); }
}

// ---------------------------------------------------------------------
// 素材ライブラリ
// ---------------------------------------------------------------------
function viewLibrary() {
  const wrap = el('section');
  const untagged = S.library.filter((x) => !(x.tags || []).length);
  wrap.append(el('h1', { text: '素材ライブラリ' }),
    el('p', { text: '手持ちのイラストや写真を登録しておくと、絵コンテの各カットに手で足せます（「そのほか」→「素材ライブラリから足す」）。登録するとナビ子様がタグを付けます。' }));
  if (C.assets) {
    const kind = el('select', null, KINDS.map((k) => el('option', { value: k }, k)));
    const fileIn = el('input', { type: 'file', multiple: true, accept: 'image/png,image/jpeg,image/webp,image/gif' });
    const prog = el('span', { class: 'small muted' });
    const up = el('button', { class: 'btn primary' }, '登録する');
    up.addEventListener('click', async () => {
      const files = [...fileIn.files]; if (!files.length) { toast('画像を選んでください', true); return; }
      up.disabled = true; const added = [];
      for (let k = 0; k < files.length; k++) {
        prog.textContent = `アップロード中 ${k + 1}/${files.length}`;
        try {
          const small = await shrink(files[k]);
          const a = await C.assets.upload(small);
          const id = slugId();
          await C.db.doc('library/' + id).set({ assetId: a.id, kind: kind.value, tags: [], desc: '', used: 0, source: files[k].name, addedBy: C.me || '', addedAt: nowIso() });
          added.push({ id, blob: small });
        } catch (e) { toast(files[k].name + '：' + (e.message || '登録できませんでした'), true); }
      }
      prog.textContent = `${added.length}件を登録しました`;
      up.disabled = false; fileIn.value = '';
      if (added.length && C.sample) await autoTag(added, prog);
    });
    wrap.append(el('div', { class: 'card row' }, el('label', { class: 'inline' }, '種類 ', kind), fileIn, up, prog));
  } else {
    wrap.append(el('p', { class: 'warn', text: 'あなたの権限では素材を登録できません。ページの持ち主に「Contributor（共同作業者）」以上にしてもらってください。' }));
  }
  if (untagged.length && C.sample) {
    const p = el('span', { class: 'small muted' });
    wrap.append(el('div', { class: 'row' }, el('span', { text: `タグのない素材が ${untagged.length}件あります。` }),
      el('button', { class: 'btn small', onclick: async (e) => { e.target.disabled = true; const items = []; for (const x of untagged.slice(0, 40)) { try { items.push({ id: x.id, blob: await (await fetch(window.TOOL_BLOB_URL + x.assetId)).blob() }); } catch (er) {} } await autoTag(items, p); e.target.disabled = false; } }, 'ナビ子様でタグを付ける'), p));
  }
  const q = el('input', { type: 'search', placeholder: '探す', class: 'search' });
  const kf = el('select', null, el('option', { value: '' }, 'すべて'), KINDS.map((k) => el('option', { value: k }, k)));
  const grid = el('div', { class: 'lib-grid' });
  const paint = () => {
    const w = q.value.trim();
    const xs = S.library.filter((x) => (!kf.value || x.kind === kf.value) && (!w || ((x.tags || []).join(' ') + ' ' + (x.desc || '')).includes(w)));
    grid.replaceChildren(...xs.map(libCard));
    if (!xs.length) grid.append(el('p', { class: 'muted', text: S.library.length ? '見つかりません。' : 'まだ素材はありません。' }));
  };
  q.addEventListener('input', paint); kf.addEventListener('change', paint);
  const h2 = el('h2'), cnt = el('span', { class: 'small muted' });
  S.repaintLib = () => {
    h2.textContent = `登録済み ${S.library.length}件`;
    cnt.textContent = KINDS.map((k) => [k, S.library.filter((x) => x.kind === k).length]).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(' ・ ');
    paint();
  };
  wrap.append(el('div', { class: 'row' }, h2, cnt, q, kf), grid);
  S.repaintLib();
  return wrap;
}
function libCard(x) {
  const tags = el('input', { value: (x.tags || []).join('、'), placeholder: 'タグ（、区切り）' });
  const desc = el('input', { value: x.desc || '', placeholder: '説明' });
  const kind = el('select', null, KINDS.map((k) => el('option', { value: k, selected: x.kind === k }, k)));
  const saveIt = () => C.db.doc('library/' + x.id).update({ tags: tags.value.split(/[、,\s]+/).map((t) => t.trim()).filter(Boolean), desc: desc.value, kind: kind.value }).then(() => toast('保存しました')).catch(() => toast('保存できませんでした', true));
  tags.addEventListener('change', saveIt); desc.addEventListener('change', saveIt); kind.addEventListener('change', saveIt);
  return el('div', { class: 'lib-card' + ((x.tags || []).length ? '' : ' untagged') },
    el('div', { class: 'lib-img' }, el('img', { src: window.TOOL_BLOB_URL + x.assetId, alt: '', loading: 'lazy' })),
    kind, tags, desc,
    el('div', { class: 'row small' }, el('span', { class: 'muted', text: `使用 ${x.used || 0}回` }),
      C.assets ? el('button', { class: 'btn small danger', onclick: async () => {
        if (!confirm('この素材を削除しますか？（使っている絵コンテでは「素材が見つかりません」になります）')) return;
        try { await C.assets.delete(x.assetId); } catch (e) {}
        await C.db.doc('library/' + x.id).delete();
      } }, '削除') : null));
}
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const r = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
  if (r === 1 && file.size < 1.5e6) return file;
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * r); cv.height = Math.round(bmp.height * r);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  const png = /png|gif|webp/.test(file.type);
  return new Promise((res) => cv.toBlob(res, png ? 'image/png' : 'image/jpeg', 0.88));
}
async function autoTag(items, prog) {
  const max = (C.limits && C.limits.images && C.limits.images.maxCount) || 0;
  if (!max) { prog.textContent = 'この画面ではナビ子様に画像を見せられないため、タグは手で付けてください'; return; }
  const per = Math.min(max, 10);
  for (let k = 0; k < items.length; k += per) {
    const batch = items.slice(k, k + per);
    prog.textContent = `ナビ子様がタグを付けています ${Math.min(k + per, items.length)}/${items.length}`;
    try {
      const r = await C.sample.json(`医療系説明動画で使う素材画像が${batch.length}枚あります（添付の順に1〜${batch.length}番）。絵コンテを作るときに検索して選べるよう、それぞれにタグと説明を付けてください。
- tags：5〜8個。誰か（看護師・医師・患者・家族・高齢者・子ども・男性・女性など）、何をしているか（説明・指さし・お辞儀・飲む・痛がる・電話・受付など）、表情、場所、物の名前。日本語の短い言葉
- desc：見た目が分かる1文（服装・髪型・向き・ポーズ）。同じ人物の別ポーズと分かるように特徴を書く
- kind：人物・場所・物・写真・図解・書類・アイコン・その他 のどれか
JSONの配列だけを返す：[{"n":1,"kind":"人物","tags":["看護師","女性"],"desc":"…"}]`, { images: batch.map((x) => x.blob), modelTier: 'default' });
      for (const t of Array.isArray(r) ? r : []) {
        const it = batch[(+t.n || 0) - 1]; if (!it) continue;
        const upd = { tags: (Array.isArray(t.tags) ? t.tags : []).map(String).slice(0, 10), desc: String(t.desc || '') };
        if (KINDS.includes(t.kind)) upd.kind = t.kind;
        await C.db.doc('library/' + it.id).update(upd).catch(() => {});
      }
    } catch (e) { toast(sampleErr(e), true); break; }
  }
  prog.textContent = 'タグ付けが終わりました。違っていたら直してください。';
}

// ---------------------------------------------------------------------
// 育てる：ルール・病院の好み・過去の絵コンテ・赤入れ
// ---------------------------------------------------------------------
function viewLearn() {
  const wrap = el('section');
  wrap.append(el('h1', { text: '📚 ナビ子様の学習コーナー' }),
    el('p', { text: 'ここで教えたことを、ナビ子様が毎回読んでから絵コンテを作ります。過去の絵コンテ・病院の資料・病院の赤入れを読ませると、ナビ子様が「学んだこと」の案を出すので、確認して採用してください。' }));
  const missing = ((CFG && CFG.hospitalNames) || []).filter((n) => n && !S.hospitals.some((h) => h.name === n) && !ensuring.has(n));
  if (missing.length) Promise.all(missing.map((n) => ensureHospital(n))).then(() => { if (S.view === 'learn') render(); }).catch(() => {});
  const stats = el('div', { class: 'lstats' });
  wrap.append(stats);
  (async () => {
    let ex = 0, fb = 0;
    try { ex = (await C.db.collection('examples').limit(500).get()).docs.length; } catch (e) {}
    try { fb = (await C.db.collection('feedback').limit(500).get()).docs.length; } catch (e) {}
    const hp = S.hospitals.filter((h) => (h.prefs || '').trim()).length;
    const rl = ((S.rules && S.rules.text) || '').split('\n').filter((x) => x.trim().startsWith('-')).length;
    stats.replaceChildren(...[['読んだ過去の絵コンテ', ex + '本'], ['学んだ赤入れ', fb + '回'], ['好みを覚えた病院', hp + '院'], ['絵コンテのルール', rl + '項目']].map(([k, v]) => el('div', null, el('b', { text: v }), el('span', { text: k }))));
  })();

  // ルール
  const rules = el('textarea', { rows: 16, class: 'rules' });
  rules.value = (S.rules && S.rules.text) || '';
  const spcIn = el('input', { type: 'number', step: '0.001', min: '0.05', max: '1', value: (S.rules && S.rules.secPerChar) || DEFAULT_SPC.toFixed(3), class: 'num' });
  const rstat = el('span', { class: 'small muted', text: S.rules && S.rules.updatedAt ? '最終更新 ' + fmtDate(S.rules.updatedAt) : '' });
  const saveRules = async (text) => {
    try { await C.db.doc('config/rules').set({ text, secPerChar: +spcIn.value || DEFAULT_SPC, updatedAt: nowIso(), updatedBy: C.me || '' }); rstat.textContent = '✓ 保存しました'; }
    catch (e) { toast('保存できませんでした', true); }
  };
  const rulesCard = el('div', { class: 'card' }, el('h2', { text: '④ 御社の絵コンテルール（ナビ子様が覚えたこと）' }),
    el('p', { class: 'small muted', text: '画面の型・テロップ・ナレーションの書き方・構成の流れ・赤入れから学んだこと など。' }),
    rules, el('div', { class: 'row' }, el('label', { class: 'inline' }, '読み速度（秒／字） ', spcIn), el('button', { class: 'btn primary', onclick: () => saveRules(rules.value) }, '保存'), rstat));

  // 病院の好み
  const hBox = el('div', { class: 'card' }, el('h2', { text: '⑤ 病院ごとの好み' }), el('p', { class: 'small muted', text: 'その病院の絵コンテを作るとき、ナビ子様が必ず読みます。' }));
  if (!S.hospitals.length) hBox.append(el('p', { class: 'muted', text: '絵コンテを作ると、病院がここに増えます。' }));
  for (const hh of [...S.hospitals].sort((a, b) => a.name.localeCompare(b.name, 'ja'))) {
    const t = el('textarea', { rows: 3 }); t.value = hh.prefs || '';
    hBox.append(el('div', { class: 'hosp' }, el('b', { text: hh.name }), t,
      el('button', { class: 'btn small', onclick: () => C.db.doc('hospitals/' + hh.id).update({ prefs: t.value, updatedAt: nowIso() }).then(() => toast('保存しました')).catch(() => toast('保存できませんでした', true)) }, '保存')));
  }
  const newH = el('input', { placeholder: '病院名を追加' });
  hBox.append(el('div', { class: 'row' }, newH, el('button', { class: 'btn small', onclick: async () => { if (newH.value.trim()) { await ensureHospital(newH.value.trim()); render(); } } }, '追加')));

  // 過去の絵コンテ
  const exIn = el('input', { type: 'file', multiple: true, accept: '.xlsx' });
  const exInfo = el('p', { class: 'small muted' });
  const exOut = el('div');
  const exBtn = el('button', { class: 'btn primary' }, '取り込んで、ルールの更新案を出す');
  exBtn.addEventListener('click', async () => {
    const files = [...exIn.files]; if (!files.length) { toast('Excelを選んでください', true); return; }
    exBtn.disabled = true; const got = [];
    for (const f of files) {
      try { const x = await readXlsx(f); await C.db.doc('examples/' + slugId()).set({ ...x, cuts: x.cuts.slice(0, 120), addedAt: nowIso(), addedBy: C.me || '' }); got.push(x); }
      catch (e) { toast(f.name + ' を読めませんでした', true); }
    }
    exInfo.textContent = `${got.length}本を取り込みました。`;
    const timed = got.filter((x) => x.seconds && x.chars);
    if (timed.length) { const med = timed.map((x) => x.seconds / x.chars).sort((a, b) => a - b)[Math.floor(timed.length / 2)]; spcIn.value = med.toFixed(3); exInfo.textContent += ` 読み速度の目安：${med.toFixed(3)}秒／字（保存すると反映）`; }
    if (got.length && C.sample) await proposeRules(exOut, '過去の絵コンテ', got.map((x) => `■ ${x.title}\n` + x.cuts.map((c) => `CUT${c.no}：${c.narration}`).join('\n')).join('\n\n').slice(0, 80000), rules, saveRules);
    exBtn.disabled = false;
  });
  const exCard = el('div', { class: 'card' }, el('h2', { text: '① 過去の絵コンテを読ませる' }),
    el('p', { class: 'small muted', text: '御社テンプレートのExcelを選んでください（複数可）。言い回し・カット割りの手本として貯まり、ナビ子様がルールの更新案を出します。' }),
    el('div', { class: 'row' }, exIn, exBtn), exInfo, exOut);

  // 赤入れ
  const fbHosp = el('input', { list: 'hosp-list2', placeholder: '病院名' });
  const fbDl = el('datalist', { id: 'hosp-list2' }, S.hospitals.map((h) => el('option', { value: h.name })));
  const fbBoard = el('select', null, el('option', { value: '' }, '比べる絵コンテ（このツールで作ったもの）'), S.boards.map((b) => el('option', { value: b.id }, `${b.hospital}／${b.title}`)));
  const fbIn = el('input', { type: 'file', accept: '.csv,.xlsx' });
  const fbOut = el('div');
  const fbBtn = el('button', { class: 'btn primary' }, '直された点を読み取って学ぶ');
  const learnItems = async (items, hospital, title) => {
      fbOut.replaceChildren(el('p', { class: 'thinking', text: 'ナビ子様が赤入れを読んで、学ぶことを整理しています…' }));
      const txt = items.map((x) => `CUT${x.cut}${x.comment ? '　コメント：' + x.comment : ''}${x.after && x.after !== x.before ? `\n　元：${x.before}\n　後：${x.after}` : ''}`).join('\n');
      const r = await C.sample.json(`医療系説明動画の絵コンテに対する、病院（${hospital || '不明'}）からの赤入れです。次から最初の案で同じ直しをされないよう、学ぶことを整理してください。
- general：どの病院でも守るべき書き方のルール（言い回し・カット割り・テロップ・画面の見せ方）。1行ずつ
- hospital：この病院だけの好み。1行ずつ
- 医療的な内容の訂正（数字・薬・手順）はルールにしない。読み違いの注意としてcautionに書く
# 今のルール（重複は出さない）
${(S.rules && S.rules.text) || ''}
# この病院の今の好み
${hospitalPrefs(hospital)}
# 赤入れ
${txt.slice(0, 60000)}
JSONだけを返す：{"general":["…"],"hospital":["…"],"caution":["…"]}`, { modelTier: 'default', cache: false });
      await C.db.doc('feedback/' + slugId()).set({ hospital, title, items: items.slice(0, 200), lessons: r, at: nowIso(), by: C.me || '' }).catch(() => {});
      fbOut.replaceChildren(lessonPicker(r, hospital, rules, saveRules));
  };
  fbBtn.addEventListener('click', async () => {
    const f = fbIn.files[0]; if (!f) { toast('CSVかExcelを選んでください', true); return; }
    fbBtn.disabled = true;
    try {
      const board = S.boards.find((b) => b.id === fbBoard.value);
      const hospital = fbHosp.value.trim() || (board && board.hospital) || '';
      let items = [];
      if (/\.csv$/i.test(f.name)) {
        const rows = parseCsv(await f.text());
        const hd = rows.shift() || [];
        const ix = (n) => hd.indexOf(n);
        for (const r of rows) if (r[ix('修正')] === '修正あり') items.push({ cut: r[ix('CUT')], comment: r[ix('コメント')] || '', before: r[ix('元のナレーション')] || '', after: r[ix('修正後のナレーション')] || '' });
      } else {
        if (!board) { toast('最終版のExcelと比べる絵コンテを選んでください', true); fbBtn.disabled = false; return; }
        const fin = await readXlsx(f);
        board.cuts.forEach((c, k) => { const g = fin.cuts[k]; if (g && g.narration !== c.narration) items.push({ cut: k + 1, comment: '', before: c.narration, after: g.narration }); });
        if (fin.cuts.length !== board.cuts.length) items.push({ cut: '-', comment: `カット数：${board.cuts.length} → ${fin.cuts.length}`, before: '', after: '' });
      }
      if (!items.length) { fbOut.replaceChildren(el('p', { class: 'muted', text: '直された点は見つかりませんでした。' })); fbBtn.disabled = false; return; }
      await learnItems(items, hospital, board ? board.title : f.name);
    } catch (e) { toast(e.code ? sampleErr(e) : '読み取れませんでした', true); }
    fbBtn.disabled = false;
  });
  const fbCard = el('div', { class: 'card' }, el('h2', { text: '③ 病院の赤入れから学ぶ' }),
    el('p', { class: 'small muted', text: CFG ? '病院の画面の「この赤入れをナビ子様に学ばせる」からも読ませられます。ここでは、赤入れのCSVか、確認が済んだ最終版のExcelを選べます。' : 'お客様ポータルの「赤入れをCSV（Excel用）で保存」のCSV、または病院の確認が済んだ最終版のExcelを選んでください。' }),
    el('div', { class: 'row' }, fbHosp, fbDl, fbBoard), el('div', { class: 'row' }, fbIn, fbBtn), fbOut);

  // 病院の資料を読ませる（資料そのものは保存しない。取り出した決まりごとだけ「病院ごとの好み」へ）
  const hdNames = [...new Set([...S.hospitals.map((h) => h.name), ...((CFG && CFG.hospitalNames) || [])])].sort((a, b) => a.localeCompare(b, 'ja'));
  const mHosp = el('select', null, el('option', { value: '' }, '病院を選ぶ'), hdNames.map((n) => el('option', { value: n }, n)));
  const mIn = el('input', { type: 'file', multiple: true, accept: '.pdf,image/*' });
  const mOut = el('div');
  const mBtn = el('button', { class: 'btn primary' }, '読ませて、病院の決まりごとを取り出す');
  mBtn.addEventListener('click', async () => {
    const hospital = mHosp.value; const files = [...mIn.files];
    if (!hospital) { toast('病院を選んでください', true); return; }
    if (!files.length) { toast('資料（PDFか画像）を選んでください', true); return; }
    if (!C.sample) { toast('この画面ではナビ子様を使えません', true); return; }
    mBtn.disabled = true; mOut.replaceChildren(el('p', { class: 'thinking', text: '資料を読み込んでいます…' }));
    try {
      let text = ''; const imgs = [];
      for (const f of files) {
        if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
          const pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer(), isEvalSupported: false }).promise;
          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i); const tc = await page.getTextContent();
            const t = tc.items.map((x) => x.str + (x.hasEOL ? '\n' : '')).join('');
            text += `\n--- ${f.name} p.${i} ---\n` + t;
            if (t.trim().length < 80 && imgs.length < 8) { const vp = page.getViewport({ scale: 1 }); const v2 = page.getViewport({ scale: Math.min(2, 1600 / Math.max(vp.width, vp.height)) }); const cv = document.createElement('canvas'); cv.width = v2.width; cv.height = v2.height; await page.render({ canvasContext: cv.getContext('2d'), viewport: v2 }).promise; imgs.push(await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.85))); }
          }
        } else if (imgs.length < 8) imgs.push(f);
      }
      mOut.replaceChildren(el('p', { class: 'thinking', text: 'ナビ子様が資料を読んで、この病院の決まりごとを取り出しています…' }));
      const r = await C.sample.json(`医療系説明動画の制作会社です。「${hospital}」の資料を読んで、この病院の動画をこれから作るときにいつも守るべき「病院の決まりごと」を取り出してください。
- hospital：この病院の呼び方・場所や部署の正式な名前（例：「B病棟1階 総合受付」）・病院の自称（当院 など）・患者さんの呼び方・案内の言い回しの好み・表記のくせ（数字・カタカナ・敬語）など。1行ずつ、短く
- general：どの病院でも使えそうな、説明動画の書き方の工夫があれば。なければ空
- caution：資料の中で食い違っている点や、古そうな情報があれば
- 薬の名前・量・時間・手順・費用など、動画ごとに資料から確認すべき医療的な中身は取り出さない（動画ごとにその時の資料から書くため）
# 今のこの病院の好み（重複は出さない）
${hospitalPrefs(hospital) || '（なし）'}
# 資料
${text.slice(0, 80000) || '（テキストなし。画像を読むこと）'}
JSONだけを返す：{"hospital":["…"],"general":["…"],"caution":["…"]}`, { images: imgs.length ? imgs : undefined, modelTier: 'default', cache: false });
      mOut.replaceChildren(lessonPicker(r, hospital, rules, saveRules));
    } catch (e) { mOut.replaceChildren(el('p', { class: 'warn', text: e.code ? sampleErr(e) : '資料を読めませんでした' })); }
    mBtn.disabled = false; mIn.value = '';
  });
  const matCard = el('div', { class: 'card' }, el('h2', { text: '② 病院の資料を読ませる' }),
    el('p', { class: 'small muted', text: 'パンフレットや案内など、病院からもらった資料を読ませると、場所の名前・呼び方・言い回しなど「この病院の決まりごと」を覚えます。資料そのものは保存しません（取り出した決まりごとだけが残ります）。薬の量や時間などの中身は、動画ごとにその時の資料から書きます。' }),
    el('div', { class: 'row' }, mHosp, mIn, mBtn), mOut);

  wrap.append(exCard, matCard, fbCard, rulesCard, hBox);
  // 病院の画面から「この赤入れを学ばせる」で来たとき
  if (CFG && CFG.redlines) {
    const rd = CFG.redlines; CFG.redlines = null;
    fbHosp.value = rd.hospital || '';
    setTimeout(() => { fbCard.scrollIntoView({ behavior: 'smooth', block: 'start' }); learnItems(rd.items, rd.hospital, rd.title).catch((e) => fbOut.replaceChildren(el('p', { class: 'warn', text: sampleErr(e) }))); }, 50);
  }
  return wrap;
}

async function proposeRules(out, what, material, rulesBox, saveRules) {
  const prog = el('p', { class: 'thinking', text: 'ナビ子様が読んで、ルールの更新案を作っています…' });
  out.replaceChildren(prog);
  try {
    const r = await C.sample(`医療系説明動画の制作会社の「絵コンテルール」を、${what}をもとに見直してください。
- 今のルールの構成（見出し）を保ったまま、${what}から読み取れる書き方の傾向（言い回し・カット割り・章立て・タブの名前・テロップ）を足したり直したりする
- 作品ごとにぶれている点は「〇〇の場合は△△」と書き分ける
- 薬の量や時間など医療的な中身はルールにしない（病院ごとに違うため）
- 更新後のルール全文だけを返す（説明や前置きは書かない）
# 今のルール
${(S.rules && S.rules.text) || '（なし）'}
# ${what}
${material}`, { modelTier: 'complex', cache: false, onText: ({ text }) => { prog.textContent = `ナビ子様が書いています…（${text.length}字）`; } });
    const ta = el('textarea', { rows: 16, class: 'rules' }); ta.value = r.text.trim();
    out.replaceChildren(el('h3', { text: 'ルールの更新案（直してから採用できます）' }), ta,
      el('div', { class: 'row' }, el('button', { class: 'btn primary', onclick: async () => { await saveRules(ta.value); rulesBox.value = ta.value; out.replaceChildren(el('p', { class: 'ok', text: '採用しました。次の絵コンテから使われます。' })); } }, 'この案を採用する'),
        el('button', { class: 'btn', onclick: () => out.replaceChildren() }, '採用しない')));
  } catch (e) { out.replaceChildren(el('p', { class: 'warn', text: sampleErr(e) })); }
}

function lessonPicker(r, hospital, rulesBox, saveRules) {
  const box = el('div', { class: 'lessons' });
  const mk = (arr, label) => (Array.isArray(arr) && arr.length) ? el('div', null, el('b', { text: label }), ...arr.map((t) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: true, 'data-t': String(t) }), String(t)))) : null;
  const g = mk(r.general, 'どの病院でも守るルールに追加'), hsp = mk(r.hospital, `「${hospital || '病院'}」の好みに追加`);
  box.append(g || el('p', { class: 'muted', text: '全体のルールに足すことはありませんでした。' }), hsp || '',
    (r.caution || []).length ? el('div', { class: 'notes' }, el('b', { text: '注意（ルールにはしません）' }), el('ul', null, r.caution.map((x) => el('li', { text: String(x) })))) : '');
  box.append(el('button', { class: 'btn primary', onclick: async () => {
    const picked = (node) => node ? [...node.querySelectorAll('input:checked')].map((x) => x.dataset.t) : [];
    const gl = picked(g), hl = picked(hsp);
    if (gl.length) {
      let t = rulesBox.value || (S.rules && S.rules.text) || '';
      const head = '## 赤入れから学んだこと';
      const add = gl.map((x) => '- ' + x).join('\n');
      t = t.includes(head) ? t.replace(/(## 赤入れから学んだこと[^\n]*(?:\n(?!## )[^\n]*)*)/, (m) => m.replace(/\n- （まだありません）/, '').replace(/\s+$/, '') + '\n' + add + '\n') : t + `\n\n${head}\n${add}`;
      await saveRules(t); rulesBox.value = t;
    }
    if (hl.length && hospital) {
      await ensureHospital(hospital);
      const hh = S.hospitals.find((x) => x.name === hospital);
      if (hh) await C.db.doc('hospitals/' + hh.id).update({ prefs: ((hh.prefs || '') + '\n' + hl.map((x) => '- ' + x).join('\n')).trim(), updatedAt: nowIso() });
    }
    box.replaceChildren(el('p', { class: 'ok', text: `採用しました（ルール ${gl.length}件・病院の好み ${hl.length}件）。次の絵コンテから使われます。` }));
    toast(`ナビ子様が覚えました（ルール ${gl.length}件・病院の好み ${hl.length}件）`);
    if (S.view === 'learn') setTimeout(() => { if (S.view === 'learn') render(); }, 600);
  } }, 'チェックしたものを採用する'));
  return box;
}

function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ''));
}

// ---------------------------------------------------------------------
document.querySelectorAll('nav#tabs button').forEach((b) => b.addEventListener('click', () => go(b.dataset.v)));
window.addEventListener('beforeunload', () => { if (ed) flush(); });
if (CFG) {
  // ポータルの画面から呼ぶ入口：mount(要素, {projectId, hospital, title, onPublish})
  let started = null;
  window.TOOL = {
    mount(elm, opts) {
      if (ed) { clearTimeout(saveTimer); flush(ed); }
      CFG = Object.assign(CFG, { redlines: null, view: null }, opts, { mount: elm });
      elm.classList.add('tl');
      S.view = opts.view || 'list'; S.boardId = null; ed = null;
      if (!started) started = init(); else render();
    },
    drawFrame: (cv, cut, sub) => drawFrame(cv, cut, sub),
    // 病院の赤入れを絵コンテに入れる：ナレーションの書き換えは反映、それ以外は確認事項（病院の赤入れ）に入れる
    async applyRedlines(id, items) {
      await started;
      const cur = ed && ed.id === id ? ed : null;
      let b = cur ? cur.board : null;
      if (!b) { const d = await C.db.doc('boards/' + id).get(); if (!d.exists) throw new Error('絵コンテが見つかりません'); b = d.data(); }
      b.notes = b.notes || [];
      let applied = 0;
      for (const it of items) {
        const c = b.cuts[it.no - 1]; if (!c) continue;
        if (it.narration != null && it.narration !== c.narration) { c.narration = it.narration; applied++; }
        const rest = [it.comment, (it.files || []).length ? '参考資料：' + it.files.join('、') : '', it.hold ? '（病院で確認中・あとで連絡）' : ''].filter(Boolean).join('／');
        if (rest || it.narration != null) b.notes.unshift({ kind: '病院の赤入れ', cuts: String(it.no), text: rest || 'ナレーションの書き換え（反映済み）', suggestion: it.narration != null ? 'ナレーションは反映済み。絵・テロップも合わせて確認' : '', done: !rest && !it.hold, memo: '', manual: true });
      }
      b.updatedAt = nowIso();
      if (cur) { clearTimeout(saveTimer); await flush(cur); } else await C.db.doc('boards/' + id).set(b);
      const copy = { id, ...JSON.parse(JSON.stringify(b)) };
      const i = S.boards.findIndex((x) => x.id === id);
      if (i >= 0) S.boards[i] = copy; else S.boards.unshift(copy);
      if (cur) { ed = null; }
      return applied;
    },
    async open(id) { await started; go('edit', id); },
  };
} else init();
}
