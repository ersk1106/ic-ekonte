<?php
// 画面（assets/app.js・assets/staff.js・assets/bridge.js）から呼ばれるAPI。
// 役割は「制作側（staff＝御社）」と「病院の方（client）」。病院の方は自分の病院のデータだけを扱える。
require __DIR__ . '/inc/bootstrap.php';

$a = (string)($_GET['a'] ?? '');
if ($_SERVER['REQUEST_METHOD'] === 'POST') check_csrf();
$in = json_in();
$me = staff();

function need(bool $ok, string $msg = '権限がありません', int $code = 403): void { if (!$ok) json_out(['error' => $msg], $code); }
function clean_name($s, string $fallback): string { $s = trim(mb_substr((string)$s, 0, 50)); return $s === '' ? $fallback : $s; }
function txt($s, int $max = 5000): string { return mb_substr((string)$s, 0, $max); }

// ---------- 病院の一覧・登録（制作側だけ。病院を選ぶ前） ----------
if ($a === 'hospitals') {
    need((bool)$me, 'ログインし直してください', 401);
    $out = [];
    foreach (q('SELECT id,name,rep,created_at FROM hospitals ORDER BY id')->fetchAll() as $hp) {
        $hid = (int)$hp['id'];
        $boards = q("SELECT id,title,status FROM boards WHERE hospital_id=? AND status<>'uploading' ORDER BY id", [$hid])->fetchAll();
        $latest = [];
        foreach ($boards as $b) $latest[$b['title']] = $b;   // 題名ごとの最新の稿
        $red = 0; $ok = 0; $wait = 0;
        foreach ($latest as $b) {
            if ($b['status'] === 'published') $wait++;
            if ($b['status'] === 'submitted') {
                $n = (int)q('SELECT COUNT(*) c FROM cuts WHERE board_id=? AND needs_fix=1', [$b['id']])->fetch()['c'];
                if ($n) $red++; else $ok++;
            }
        }
        $last = q('SELECT sender FROM messages WHERE hospital_id=? ORDER BY id DESC LIMIT 1', [$hid])->fetch();
        $open = (int)q("SELECT COUNT(*) c FROM video_comments vc JOIN videos v ON v.id=vc.video_id WHERE v.hospital_id=? AND vc.sender='client' AND vc.resolved=0", [$hid])->fetch()['c'];
        $out[] = ['id' => $hid, 'name' => $hp['name'], 'rep' => $hp['rep'], 'titles' => array_keys($latest),
            'red' => $red, 'ok' => $ok, 'wait' => $wait, 'reply' => $last && $last['sender'] === 'client', 'open' => $open];
    }
    json_out(['hospitals' => $out, 'me' => $me['name']]);
}
if ($a === 'create_hospital') {
    need((bool)$me, 'ログインし直してください', 401);
    $name = trim(txt($in['name'] ?? '', 200));
    need($name !== '', '病院名を入れてください', 400);
    need(!q('SELECT id FROM hospitals WHERE name=?', [$name])->fetch(), '同じ名前の病院がもう登録されています', 409);
    $emails = parse_emails((string)($in['emails'] ?? ''));
    need($emails !== null, 'メールアドレスの形が正しくないものがあります', 400);
    $pass = new_pass();
    q('INSERT INTO hospitals (name,rep,emails,token,pass_hash,created_at) VALUES (?,?,?,?,?,?)',
        [$name, trim(txt($in['rep'] ?? '', 100)), implode(',', $emails), rand_token(18), password_hash($pass, PASSWORD_DEFAULT), now()]);
    $hid = (int)db()->lastInsertId();
    $_SESSION['newpass'][$hid] = $pass;   // この画面を見ているスタッフにだけ、作った番号を見せる
    json_out(['ok' => true, 'id' => $hid]);
}

// ---------- ここから先は病院ごと ----------
$hid = (int)($_GET['pid'] ?? 0);
$hp = $hid ? load_hospital($hid) : null;
if (!$hp) json_out(['error' => '病院が見つかりません'], 404);
if ($me) $role = 'staff';
elseif (client_hospital_id() === $hid) $role = 'client';
else json_out(['error' => 'ログインし直してください', 'relogin' => true], 401);
$isStaff = $role === 'staff';
$myName = $isStaff ? $me['name'] : clean_name($in['name'] ?? ($_POST['name'] ?? ''), 'お客様');

function board(int $bid, int $hid): ?array
{
    return q('SELECT * FROM boards WHERE id=? AND hospital_id=?', [$bid, $hid])->fetch() ?: null;
}
function cut_with_board(int $cid, int $hid): ?array
{
    return q('SELECT c.*, b.status AS b_status, b.id AS b_id FROM cuts c JOIN boards b ON b.id=c.board_id WHERE c.id=? AND b.hospital_id=?', [$cid, $hid])->fetch() ?: null;
}
function next_round(int $hid, string $title): int
{
    return (int)q('SELECT COALESCE(MAX(round_no),0)+1 n FROM boards WHERE hospital_id=? AND title=?', [$hid, $title])->fetch()['n'];
}
function add_message(int $hid, string $sender, string $name, string $body): void
{
    q('INSERT INTO messages (hospital_id,sender,sender_name,body,created_at) VALUES (?,?,?,?,?)', [$hid, $sender, $name, $body, now()]);
}
function delete_board_files(int $bid, int $hid): void
{
    foreach (q('SELECT c.image_path FROM cuts c WHERE c.board_id=?', [$bid])->fetchAll() as $c) {
        if ($c['image_path'] && strpos($c['image_path'], "h{$hid}/b{$bid}/") === 0) @unlink(storage_path($c['image_path']));
    }
    @rmdir(storage_path("h{$hid}/b{$bid}"));
}
// 前の稿のカットを写す（修正版・修正依頼）
function copy_cuts(array $base, int $newBid, bool $markChanged): void
{
    foreach (q('SELECT * FROM cuts WHERE board_id=? ORDER BY no', [$base['id']])->fetchAll() as $c) {
        $narr = $c['narration_edit'] !== null ? $c['narration_edit'] : $c['narration'];
        $chg = $markChanged && (int)$c['needs_fix'];
        q('INSERT INTO cuts (board_id,no,image_path,narration,changed,prev_narration,request) VALUES (?,?,?,?,?,?,?)', [
            $newBid, $c['no'], $c['image_path'], $narr, $chg ? 1 : 0, $chg ? $c['narration'] : null,
            $chg ? ($c['comment'] ?: ($c['narration_edit'] !== null ? 'ナレーションの書き換え' : '')) : null]);
    }
}

switch ($a) {

case 'state':
    $boards = q("SELECT * FROM boards WHERE hospital_id=? AND status<>'uploading' " . ($isStaff ? '' : "AND status<>'draft'") . ' ORDER BY id', [$hid])->fetchAll();
    foreach ($boards as &$b) {
        $b['scope'] = $b['scope'] ? json_decode($b['scope'], true) : null;
        $b['cuts'] = q('SELECT id,no,image_path,narration,needs_fix,ok,hold,comment,narration_edit,reviewer_name,updated_at,changed,prev_narration,request,done FROM cuts WHERE board_id=? ORDER BY no', [$b['id']])->fetchAll();
        foreach ($b['cuts'] as &$c) {
            $c['files'] = q('SELECT id,name,size,type,by_name AS `by`,created_at AS `at` FROM cut_files WHERE cut_id=? ORDER BY created_at', [$c['id']])->fetchAll();
        }
        unset($c);
    }
    unset($b);
    $videos = q('SELECT id,program,title,path,created_at FROM videos WHERE hospital_id=? ORDER BY id', [$hid])->fetchAll();
    foreach ($videos as &$v) $v['comments'] = q('SELECT id,sender,sender_name,t_sec,body,resolved,created_at FROM video_comments WHERE video_id=? ORDER BY t_sec,id', [$v['id']])->fetchAll();
    unset($v);
    $project = ['title' => $hp['name'], 'client_name' => $hp['name']];
    if ($isStaff) {
        $reps = array_column(q("SELECT DISTINCT rep FROM hospitals WHERE rep<>'' ORDER BY rep")->fetchAll(), 'rep');
        $project += ['rep' => $hp['rep'], 'reps' => $reps, 'client_emails' => $hp['emails'], 'url' => hospital_url($hp),
            'pass' => $_SESSION['newpass'][$hid] ?? null];
    }
    json_out(['role' => $role, 'me' => $isStaff ? $me['name'] : null, 'project' => $project, 'boards' => $boards,
        'messages' => q('SELECT id,sender,sender_name,body,created_at FROM messages WHERE hospital_id=? ORDER BY id', [$hid])->fetchAll(),
        'videos' => $videos, 'ai' => ANTHROPIC_API_KEY !== '']);

case 'save_review':
    need(!$isStaff, '病院の方だけが入力できます');
    $c = cut_with_board((int)($in['cut_id'] ?? 0), $hid);
    need((bool)$c, 'カットが見つかりません', 404);
    need($c['b_status'] === 'published', 'この絵コンテはすでに送信済みです', 409);
    $fix = !empty($in['needs_fix']) ? 1 : 0;
    $edit = $in['narration_edit'] ?? null;
    q('UPDATE cuts SET needs_fix=?, ok=?, hold=?, comment=?, narration_edit=?, reviewer_name=?, updated_at=? WHERE id=?', [
        $fix, !$fix && !empty($in['ok']) ? 1 : 0, $fix && !empty($in['hold']) ? 1 : 0, txt($in['comment'] ?? ''),
        $edit === null ? null : txt($edit), $myName, now(), $c['id']]);
    json_out(['ok' => true]);

case 'attach_file':   // 参考資料（multipart：file, cut_id）
    $c = cut_with_board((int)($_POST['cut_id'] ?? 0), $hid);
    need((bool)$c, 'カットが見つかりません', 404);
    need($isStaff || $c['b_status'] === 'published', 'この絵コンテはすでに送信済みです', 409);
    need(isset($_FILES['file']) && $_FILES['file']['error'] === UPLOAD_ERR_OK, 'アップロードに失敗しました（20MBまで）', 400);
    need($_FILES['file']['size'] <= 20 * 1024 * 1024, 'ファイルが大きすぎます（20MBまで）', 400);
    need((int)q('SELECT COUNT(*) c FROM cut_files WHERE cut_id=?', [$c['id']])->fetch()['c'] < 10, '1カットにつけられる資料は10個までです', 400);
    $orig = txt(basename((string)$_FILES['file']['name']), 200);
    $ext = strtolower(pathinfo($orig, PATHINFO_EXTENSION));
    need(in_array($ext, ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt'], true), 'この種類のファイルはつけられません（PDF・画像・Office）', 400);
    $id = 'att' . bin2hex(random_bytes(8));
    $rel = "h{$hid}/a/{$id}.{$ext}";
    ensure_dir("h{$hid}/a");
    need(move_uploaded_file($_FILES['file']['tmp_name'], storage_path($rel)), '保存できませんでした', 500);
    $type = txt($_FILES['file']['type'] ?? '', 100);
    q('INSERT INTO cut_files (id,cut_id,name,size,type,path,by_name,created_at) VALUES (?,?,?,?,?,?,?,?)',
        [$id, $c['id'], $orig, (int)$_FILES['file']['size'], $type, $rel, $myName, now()]);
    json_out(['ok' => true, 'id' => $id, 'name' => $orig, 'size' => (int)$_FILES['file']['size'], 'type' => $type]);

case 'remove_file':
    $c = cut_with_board((int)($in['cut_id'] ?? 0), $hid);
    need((bool)$c, 'カットが見つかりません', 404);
    need($isStaff || $c['b_status'] === 'published', 'この絵コンテはすでに送信済みです', 409);
    $f = q('SELECT * FROM cut_files WHERE id=? AND cut_id=?', [(string)($in['id'] ?? ''), $c['id']])->fetch();
    if ($f) { @unlink(storage_path($f['path'])); q('DELETE FROM cut_files WHERE id=?', [$f['id']]); }
    json_out(['ok' => true]);

case 'submit_board':
    need(!$isStaff, '病院の方だけが送信できます');
    $b = board((int)($in['board_id'] ?? 0), $hid);
    need($b && $b['status'] === 'published', '送信できる状態ではありません', 409);
    q("UPDATE boards SET status='submitted', submitted_at=? WHERE id=?", [now(), $b['id']]);
    $n = (int)q('SELECT COUNT(*) c FROM cuts WHERE board_id=? AND needs_fix=1', [$b['id']])->fetch()['c'];
    $held = (int)q('SELECT COUNT(*) c FROM cuts WHERE board_id=? AND needs_fix=1 AND hold=1', [$b['id']])->fetch()['c'];
    $check = $b['kind'] === 'check';
    $body = $n ? ($check ? "「{$b['title']}」の修正版を確認しました。まだ直してほしいところがあります（{$n}カット）。" : "「{$b['title']}」の赤入れを送信しました（修正あり {$n}カット）。")
               : ($check ? "「{$b['title']}」の修正版を確認しました。OKです。" : "「{$b['title']}」は直すところがありません。このまま進めてください。");
    if ($held) $body .= "\n（うち{$held}カットは院内で確認中・あとで連絡）";
    add_message($hid, 'client', $myName, $body);
    notify_staff($hp, $n ? "「{$b['title']}」第{$b['round_no']}稿の赤入れが届きました（修正あり {$n}カット）" : "「{$b['title']}」第{$b['round_no']}稿にOKが届きました", '送信者：' . $myName);
    json_out(['ok' => true]);

case 'request_revision':   // 完成した動画の内容を変えたい（病院の方）
    need(!$isStaff, '病院の方だけが依頼できます');
    $base = board((int)($in['board_id'] ?? 0), $hid);
    need($base && $base['status'] === 'final', '完成した絵コンテが見つかりません', 404);
    $open = q("SELECT id FROM boards WHERE hospital_id=? AND title=? AND kind='revision' AND status='published'", [$hid, $base['title']])->fetch();
    if ($open) json_out(['ok' => true, 'board_id' => (int)$open['id']]);
    db()->beginTransaction();
    q("INSERT INTO boards (hospital_id,title,round_no,kind,base_id,status,created_at,published_at) VALUES (?,?,?,'revision',?,'published',?,?)",
        [$hid, $base['title'], next_round($hid, $base['title']), $base['id'], now(), now()]);
    $nb = (int)db()->lastInsertId();
    copy_cuts($base, $nb, false);
    add_message($hid, 'client', $myName, "「{$base['title']}」の内容を変えたいので、修正の赤入れを始めました。");
    db()->commit();
    notify_staff($hp, "「{$base['title']}」の修正の依頼が始まりました", '入力者：' . $myName);
    json_out(['ok' => true, 'board_id' => $nb]);

case 'send_message':
    $body = trim(txt($in['body'] ?? ''));
    need($body !== '', 'メッセージが空です', 400);
    add_message($hid, $role, $myName, $body);
    if ($isStaff) mail_hospital($hp, 'メッセージが届きました', COMPANY_NAME . "の{$myName}からメッセージが届きました。");
    else notify_staff($hp, 'メッセージが届きました', "{$myName}：\n{$body}");
    json_out(['ok' => true]);

case 'video_comment':
    $vid = (int)($in['video_id'] ?? 0);
    need((bool)q('SELECT id FROM videos WHERE id=? AND hospital_id=?', [$vid, $hid])->fetch(), '動画が見つかりません', 404);
    $body = trim(txt($in['body'] ?? '', 3000));
    need($body !== '', 'コメントが空です', 400);
    q('INSERT INTO video_comments (video_id,sender,sender_name,t_sec,body,created_at) VALUES (?,?,?,?,?,?)', [$vid, $role, $myName, max(0, (float)($in['t'] ?? 0)), $body, now()]);
    if (!$isStaff && (time() - ($_SESSION['vc_notified'][$hid] ?? 0)) > 900) {
        $_SESSION['vc_notified'][$hid] = time();
        notify_staff($hp, '動画にコメントが届きました', "{$myName}：{$body}");
    }
    json_out(['ok' => true]);
}

// ---------- ここから先は制作側だけ ----------
need($isStaff);

switch ($a) {

case 'resolve_comment':
    q('UPDATE video_comments vc JOIN videos v ON v.id=vc.video_id SET vc.resolved=1-vc.resolved WHERE vc.id=? AND v.hospital_id=?', [(int)($in['id'] ?? 0), $hid]);
    json_out(['ok' => true]);

case 'finalize_board':
    $b = board((int)($in['board_id'] ?? 0), $hid);
    need((bool)$b, '見つかりません', 404);
    q("UPDATE boards SET status='final', final_at=? WHERE id=?", [now(), $b['id']]);
    json_out(['ok' => true]);

case 'save_scope':
    $b = board((int)($in['board_id'] ?? 0), $hid);
    need((bool)$b, '見つかりません', 404);
    q('UPDATE boards SET scope=? WHERE id=?', [isset($in['scope']) ? json_encode($in['scope'], JSON_UNESCAPED_UNICODE) : null, $b['id']]);
    json_out(['ok' => true]);

case 'staff_edit_cut':
    $c = cut_with_board((int)($in['cut_id'] ?? 0), $hid);
    need($c && $c['b_status'] === 'draft', '下書きの絵コンテだけ直せます', 409);
    if (isset($in['narration'])) q('UPDATE cuts SET narration=? WHERE id=?', [txt($in['narration']), $c['id']]);
    if (isset($in['done'])) q('UPDATE cuts SET done=? WHERE id=?', [$in['done'] ? 1 : 0, $c['id']]);
    json_out(['ok' => true]);

case 'make_fixed_round':   // 絵コンテ作成ツールを使わずに、赤入れを反映した修正版の下書きを作る
    $base = board((int)($in['board_id'] ?? 0), $hid);
    need($base && $base['status'] === 'submitted', '赤入れが届いた絵コンテが見つかりません', 404);
    db()->beginTransaction();
    q("INSERT INTO boards (hospital_id,title,round_no,kind,base_id,tool_id,status,created_at) VALUES (?,?,?,'check',?,?,'draft',?)",
        [$hid, $base['title'], next_round($hid, $base['title']), $base['id'], $base['tool_id'], now()]);
    copy_cuts($base, (int)db()->lastInsertId(), true);
    db()->commit();
    json_out(['ok' => true]);

case 'publish_board':
    $b = board((int)($in['board_id'] ?? 0), $hid);
    need($b && $b['status'] === 'draft', '公開できる状態ではありません', 409);
    q("UPDATE boards SET status='published', published_at=? WHERE id=?", [now(), $b['id']]);
    add_message($hid, 'staff', $me['name'], $b['kind'] === 'check'
        ? "「{$b['title']}」の修正版（第{$b['round_no']}稿）をお送りしました。直したカットをご確認のうえ、「OK」か「NO」を押してください。"
        : "「{$b['title']}」の絵コンテ（第{$b['round_no']}稿）をお送りしました。ご確認よろしくお願いいたします。");
    $sent = !empty($in['mail']) ? mail_hospital($hp, "「{$b['title']}」の絵コンテ（第{$b['round_no']}稿）のご確認のお願い",
        "「{$b['title']}」の絵コンテ（第{$b['round_no']}稿）ができましたので、ご確認をお願いいたします。") : 0;
    json_out(['ok' => true, 'mailed' => $sent]);

case 'reopen_board':
    q("UPDATE boards SET status='published', submitted_at=NULL WHERE id=? AND hospital_id=? AND status='submitted'", [(int)($in['board_id'] ?? 0), $hid]);
    json_out(['ok' => true]);

case 'delete_board':
    $b = q("SELECT * FROM boards WHERE id=? AND hospital_id=? AND status='draft'", [(int)($in['board_id'] ?? 0), $hid])->fetch();
    need((bool)$b, '削除できるのは下書きだけです', 409);
    delete_board_files((int)$b['id'], $hid);
    foreach (q('SELECT f.path FROM cut_files f JOIN cuts c ON c.id=f.cut_id WHERE c.board_id=?', [$b['id']])->fetchAll() as $f) @unlink(storage_path($f['path']));
    q('DELETE f FROM cut_files f JOIN cuts c ON c.id=f.cut_id WHERE c.board_id=?', [$b['id']]);
    q('DELETE FROM cuts WHERE board_id=?', [$b['id']]);
    q('DELETE FROM boards WHERE id=?', [$b['id']]);
    json_out(['ok' => true]);

case 'delete_video':
    $v = q('SELECT * FROM videos WHERE id=? AND hospital_id=?', [(int)($in['video_id'] ?? 0), $hid])->fetch();
    if ($v) { @unlink(storage_path($v['path'])); q('DELETE FROM video_comments WHERE video_id=?', [$v['id']]); q('DELETE FROM videos WHERE id=?', [$v['id']]); }
    json_out(['ok' => true]);

case 'update_hospital':
    $name = trim(txt($in['name'] ?? '', 200));
    $emails = parse_emails((string)($in['emails'] ?? ''));
    need($emails !== null, 'メールアドレスの形が正しくないものがあります', 400);
    if ($name !== '') {
        need(!q('SELECT id FROM hospitals WHERE name=? AND id<>?', [$name, $hid])->fetch(), '同じ名前の病院がもう登録されています', 409);
        q('UPDATE hospitals SET name=? WHERE id=?', [$name, $hid]);
    }
    q('UPDATE hospitals SET emails=? WHERE id=?', [implode(',', $emails), $hid]);
    if (isset($in['rep'])) q('UPDATE hospitals SET rep=? WHERE id=?', [trim(txt($in['rep'], 100)), $hid]);
    json_out(['ok' => true]);

case 'new_pass':
    $pass = new_pass();
    q('UPDATE hospitals SET pass_hash=?, fail_count=0, locked_until=NULL WHERE id=?', [password_hash($pass, PASSWORD_DEFAULT), $hid]);
    $_SESSION['newpass'][$hid] = $pass;
    json_out(['ok' => true, 'pass' => $pass]);

case 'new_url':   // URLが関係ない人に渡ってしまったとき
    q('UPDATE hospitals SET token=? WHERE id=?', [rand_token(18), $hid]);
    json_out(['ok' => true]);

case 'upload_chunk':   // 動画の分割アップロード（レンタルサーバーの容量制限を避ける）
    $uid = (string)($_POST['upload_id'] ?? '');
    need((bool)preg_match('/^[A-Za-z0-9]{16,40}$/', $uid), '不正なアップロードです', 400);
    $idx = (int)($_POST['idx'] ?? -1); $total = (int)($_POST['total'] ?? 0);
    need(isset($_FILES['chunk']) && $_FILES['chunk']['error'] === UPLOAD_ERR_OK, 'アップロードに失敗しました（サーバーの容量制限の可能性）', 400);
    ensure_dir('tmp');
    $part = storage_path("tmp/{$uid}.part");
    if ($idx === 0 && file_exists($part)) unlink($part);
    need($idx === 0 || file_exists($part), 'アップロードが途切れました。もう一度お試しください', 400);
    file_put_contents($part, file_get_contents($_FILES['chunk']['tmp_name']), FILE_APPEND);
    if ($idx < $total - 1) json_out(['ok' => true, 'next' => $idx + 1]);
    foreach (glob(storage_path('tmp/*.part')) ?: [] as $old) if (filemtime($old) < time() - 86400) @unlink($old);
    $name = (string)($_POST['name'] ?? '');
    $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    if (!in_array($ext, ['mp4', 'm4v', 'mov', 'webm'], true)) { @unlink($part); json_out(['error' => '動画は mp4 / mov / webm をアップロードしてください。'], 400); }
    ensure_dir("h{$hid}/v");
    $rel = "h{$hid}/v/" . bin2hex(random_bytes(10)) . '.' . $ext;
    rename($part, storage_path($rel));
    $title = trim(txt($_POST['title'] ?? '', 200)) ?: pathinfo($name, PATHINFO_FILENAME);
    q('INSERT INTO videos (hospital_id,program,title,path,created_at) VALUES (?,?,?,?,?)', [$hid, trim(txt($_POST['program'] ?? '', 200)), $title, $rel, now()]);
    json_out(['ok' => true, 'done' => true, 'message' => '動画を追加しました（病院の方にもすぐ見えます）']);

// ---- 絵コンテ作成ツールから「病院に公開」：①始める ②カットの絵を1枚ずつ ③公開 ----
case 'tool_publish_begin':
    $title = trim(txt($in['title'] ?? '', 200)) ?: '絵コンテ';
    $cuts = is_array($in['cuts'] ?? null) ? array_values($in['cuts']) : [];
    need(count($cuts) > 0 && count($cuts) <= 400, 'カットがありません', 400);
    $prev = q("SELECT * FROM boards WHERE hospital_id=? AND title=? AND status<>'draft' ORDER BY id DESC LIMIT 1", [$hid, $title])->fetch();
    $prevCuts = $prev ? q('SELECT * FROM cuts WHERE board_id=? ORDER BY no', [$prev['id']])->fetchAll() : [];
    // 公開の途中で止まった下書きは片づける
    foreach (q("SELECT id FROM boards WHERE hospital_id=? AND title=? AND status='uploading'", [$hid, $title])->fetchAll() as $old) {
        delete_board_files((int)$old['id'], $hid); q('DELETE FROM cuts WHERE board_id=?', [$old['id']]); q('DELETE FROM boards WHERE id=?', [$old['id']]);
    }
    db()->beginTransaction();
    $round = next_round($hid, $title);
    q("INSERT INTO boards (hospital_id,title,round_no,kind,tool_id,status,created_at) VALUES (?,?,?,?,?,'uploading',?)",
        [$hid, $title, $round, $prev ? 'check' : null, txt($in['tool_id'] ?? '', 80), now()]);
    $bid = (int)db()->lastInsertId();
    foreach ($cuts as $k => $c) {
        $narr = txt($c['narration'] ?? '');
        $pc = $prevCuts[$k] ?? null;
        $chg = $prev ? (!$pc || (int)$pc['needs_fix'] || (string)$pc['narration'] !== $narr) : false;
        q('INSERT INTO cuts (board_id,no,narration,changed,prev_narration,request) VALUES (?,?,?,?,?,?)', [$bid, $k + 1, $narr,
            $chg ? 1 : 0, $chg ? ($pc ? $pc['narration'] : '') : null, $chg ? ($pc ? (string)$pc['comment'] : '新しいカット') : null]);
    }
    db()->commit();
    json_out(['ok' => true, 'board_id' => $bid, 'round' => $round]);

case 'tool_publish_frame':
    $b = board((int)($_POST['board_id'] ?? 0), $hid);
    need($b && $b['status'] === 'uploading', '公開の準備中の絵コンテが見つかりません', 409);
    $no = (int)($_POST['no'] ?? 0);
    need(isset($_FILES['frame']) && $_FILES['frame']['error'] === UPLOAD_ERR_OK, '絵を送れませんでした', 400);
    need(sniff_mime($_FILES['frame']['tmp_name']) === 'image/jpeg', '絵の形式が正しくありません', 400);
    ensure_dir("h{$hid}/b{$b['id']}");
    $rel = "h{$hid}/b{$b['id']}/cut{$no}.jpg";
    need(move_uploaded_file($_FILES['frame']['tmp_name'], storage_path($rel)), '保存できませんでした', 500);
    q('UPDATE cuts SET image_path=? WHERE board_id=? AND no=?', [$rel, $b['id'], $no]);
    json_out(['ok' => true]);

case 'tool_publish_finish':
    $b = board((int)($in['board_id'] ?? 0), $hid);
    need($b && $b['status'] === 'uploading', '公開の準備中の絵コンテが見つかりません', 409);
    q("UPDATE boards SET status='published', published_at=? WHERE id=?", [now(), $b['id']]);
    add_message($hid, 'staff', $me['name'], $b['kind'] === 'check'
        ? "「{$b['title']}」の修正版（第{$b['round_no']}稿）をお送りしました。直したカットをご確認のうえ、「OK」か「NO」を押してください。"
        : "「{$b['title']}」の絵コンテ（第{$b['round_no']}稿）をお送りしました。ご確認よろしくお願いいたします。");
    $sent = !empty($in['mail']) ? mail_hospital($hp, "「{$b['title']}」の絵コンテ（第{$b['round_no']}稿）のご確認のお願い",
        "「{$b['title']}」の絵コンテ（第{$b['round_no']}稿）ができましたので、ご確認をお願いいたします。") : 0;
    json_out(['ok' => true, 'round' => (int)$b['round_no'], 'mailed' => $sent]);
}
json_out(['error' => '不明な操作です'], 400);
