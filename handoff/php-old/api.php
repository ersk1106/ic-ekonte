<?php
// 画面（assets/app.js）から呼ばれるAPI。役割は「制作側（staff）」と「お客様（client）」。
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/xlsx_import.php';

$pid = (int)($_GET['pid'] ?? $_POST['pid'] ?? 0);
$p = $pid ? load_project($pid) : null;
if (!$p) json_out(['error' => '案件が見つかりません'], 404);

$admin = admin_id() ? q('SELECT id,name FROM admins WHERE id=?', [admin_id()])->fetch() : null;
if ($admin) $role = 'staff';
elseif (!$p['archived'] && client_logged_in((int)$p['client_id'])) $role = 'client';
else json_out(['error' => 'ログインし直してください', 'relogin' => true], 401);

$a = $_GET['a'] ?? '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') check_csrf();
$in = [];
if ($_SERVER['REQUEST_METHOD'] === 'POST' && strpos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== false) {
    $in = json_decode(file_get_contents('php://input'), true) ?: [];
}
function need_staff(string $role): void { if ($role !== 'staff') json_out(['error' => '権限がありません'], 403); }
function clean_name($s, string $fallback): string { $s = trim(mb_substr((string)$s, 0, 50)); return $s === '' ? $fallback : $s; }

function board_of_cut(int $cutId, int $pid): ?array
{
    return q('SELECT b.* FROM cuts c JOIN boards b ON b.id=c.board_id WHERE c.id=? AND b.project_id=?', [$cutId, $pid])->fetch() ?: null;
}

switch ($a) {

case 'state':
    $boards = q('SELECT * FROM boards WHERE project_id=? ' . ($role === 'client' ? "AND status<>'draft'" : '') . ' ORDER BY round_no', [$pid])->fetchAll();
    foreach ($boards as &$b) {
        $b['cuts'] = q('SELECT c.id,c.no,c.image_path,c.narration,r.needs_fix,r.comment,r.narration_edit,r.reviewer_name,r.updated_at
            FROM cuts c LEFT JOIN cut_reviews r ON r.cut_id=c.id WHERE c.board_id=? ORDER BY c.no', [$b['id']])->fetchAll();
    }
    unset($b);
    $videos = q('SELECT id,title,path,created_at FROM videos WHERE project_id=? ORDER BY id', [$pid])->fetchAll();
    foreach ($videos as &$v) {
        $v['comments'] = q('SELECT id,sender,sender_name,t_sec,body,resolved,created_at FROM video_comments WHERE video_id=? ORDER BY t_sec,id', [$v['id']])->fetchAll();
    }
    unset($v);
    $out = [
        'role' => $role,
        'me' => $role === 'staff' ? $admin['name'] : null,
        'project' => ['title' => $p['title'], 'client_name' => $p['client_name']],
        'boards' => $boards,
        'messages' => q('SELECT id,sender,sender_name,body,created_at FROM messages WHERE project_id=? ORDER BY id', [$pid])->fetchAll(),
        'videos' => $videos,
    ];
    if ($role === 'staff') { $out['project'] += ['contact_emails' => $p['contact_emails'], 'client_emails' => $p['client_emails'], 'client_id' => (int)$p['client_id'], 'url' => project_url($p)]; }
    json_out($out);

case 'save_review':
    if ($role !== 'client') json_out(['error' => 'お客様のみ入力できます'], 403);
    $cid = (int)($in['cut_id'] ?? 0);
    $b = board_of_cut($cid, $pid);
    if (!$b) json_out(['error' => 'カットが見つかりません'], 404);
    if ($b['status'] !== 'published') json_out(['error' => 'この絵コンテはすでに送信済みです'], 409);
    $edit = $in['narration_edit'] ?? null;
    q('REPLACE INTO cut_reviews (cut_id,needs_fix,comment,narration_edit,reviewer_name,updated_at) VALUES (?,?,?,?,?,NOW())', [
        $cid, !empty($in['needs_fix']) ? 1 : 0, mb_substr((string)($in['comment'] ?? ''), 0, 5000),
        $edit === null ? null : mb_substr((string)$edit, 0, 5000), clean_name($in['name'] ?? '', 'お客様'),
    ]);
    json_out(['ok' => true]);

case 'submit_board':
    if ($role !== 'client') json_out(['error' => 'お客様のみ送信できます'], 403);
    $b = q('SELECT * FROM boards WHERE id=? AND project_id=?', [(int)($in['board_id'] ?? 0), $pid])->fetch();
    if (!$b || $b['status'] !== 'published') json_out(['error' => '送信できる状態ではありません'], 409);
    q("UPDATE boards SET status='submitted', submitted_at=NOW() WHERE id=?", [$b['id']]);
    $n = (int)q('SELECT COUNT(*) c FROM cuts c JOIN cut_reviews r ON r.cut_id=c.id WHERE c.board_id=? AND r.needs_fix=1', [$b['id']])->fetch()['c'];
    notify_staff($p, "絵コンテ第{$b['round_no']}稿の赤入れが届きました（修正あり {$n}カット）", '送信者：' . clean_name($in['name'] ?? '', 'お客様'));
    json_out(['ok' => true]);

case 'send_message':
    $body = trim(mb_substr((string)($in['body'] ?? ''), 0, 5000));
    if ($body === '') json_out(['error' => 'メッセージが空です'], 400);
    $name = $role === 'staff' ? $admin['name'] : clean_name($in['name'] ?? '', 'お客様');
    q('INSERT INTO messages (project_id,sender,sender_name,body,created_at) VALUES (?,?,?,?,NOW())', [$pid, $role, $name, $body]);
    if ($role === 'client') {
        notify_staff($p, 'メッセージが届きました', "{$name}：\n{$body}");
    } else {
        foreach (project_emails($p) as $to) {
            send_mail($to, '【' . COMPANY_NAME . '】' . $p['title'] . '：メッセージが届きました',
                "{$p['client_name']} 様\n\n" . COMPANY_NAME . "の{$name}からメッセージが届きました。\n下記のページでご確認ください（暗証番号が必要です）。\n\n" . project_url($p));
        }
    }
    json_out(['ok' => true]);

case 'video_comment':
    $vid = (int)($in['video_id'] ?? 0);
    if (!q('SELECT id FROM videos WHERE id=? AND project_id=?', [$vid, $pid])->fetch()) json_out(['error' => '動画が見つかりません'], 404);
    $body = trim(mb_substr((string)($in['body'] ?? ''), 0, 3000));
    if ($body === '') json_out(['error' => 'コメントが空です'], 400);
    $name = $role === 'staff' ? $admin['name'] : clean_name($in['name'] ?? '', 'お客様');
    q('INSERT INTO video_comments (video_id,sender,sender_name,t_sec,body,created_at) VALUES (?,?,?,?,?,NOW())', [$vid, $role, $name, max(0, (float)($in['t'] ?? 0)), $body]);
    if ($role === 'client' && (time() - ($_SESSION['vc_notified'][$pid] ?? 0)) > 900) {
        $_SESSION['vc_notified'][$pid] = time();
        notify_staff($p, '動画にコメントが届きました', "{$name}：{$body}");
    }
    json_out(['ok' => true]);

case 'resolve_comment':
    need_staff($role);
    q('UPDATE video_comments vc JOIN videos v ON v.id=vc.video_id SET vc.resolved=1-vc.resolved WHERE vc.id=? AND v.project_id=?', [(int)($in['id'] ?? 0), $pid]);
    json_out(['ok' => true]);

case 'upload_chunk':
    need_staff($role);
    $uid = (string)($_POST['upload_id'] ?? '');
    if (!preg_match('/^[A-Za-z0-9]{16,40}$/', $uid)) json_out(['error' => '不正なアップロードです'], 400);
    $idx = (int)($_POST['idx'] ?? -1); $total = (int)($_POST['total'] ?? 0);
    if (!isset($_FILES['chunk']) || $_FILES['chunk']['error'] !== UPLOAD_ERR_OK) json_out(['error' => 'アップロードに失敗しました（サーバーの容量制限の可能性）'], 400);
    @mkdir(storage_path('tmp'), 0750, true);
    $part = storage_path("tmp/{$uid}.part");
    if ($idx === 0 && file_exists($part)) unlink($part);
    if ($idx > 0 && !file_exists($part)) json_out(['error' => 'アップロードが途切れました。もう一度お試しください'], 400);
    file_put_contents($part, file_get_contents($_FILES['chunk']['tmp_name']), FILE_APPEND);
    if ($idx < $total - 1) json_out(['ok' => true, 'next' => $idx + 1]);

    // 最後の分割が届いた
    foreach (glob(storage_path('tmp/*.part')) ?: [] as $old) if (filemtime($old) < time() - 86400) @unlink($old);
    $kind = $_POST['kind'] ?? '';
    $name = (string)($_POST['name'] ?? '');
    $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    try {
        if ($kind === 'board') {
            if ($ext !== 'xlsx') throw new RuntimeException('絵コンテは .xlsx ファイルをアップロードしてください。');
            $round = (int)q('SELECT COALESCE(MAX(round_no),0)+1 n FROM boards WHERE project_id=?', [$pid])->fetch()['n'];
            db()->beginTransaction();
            q("INSERT INTO boards (project_id,round_no,title,status,created_at) VALUES (?,?,?,'draft',NOW())", [$pid, $round, '']);
            $bid = (int)db()->lastInsertId();
            $rel = "p{$pid}/b{$bid}";
            $res = xlsx_import($part, storage_path($rel), $rel);
            $title = trim($_POST['title'] ?? '') ?: ($res['title'] ?: pathinfo($name, PATHINFO_FILENAME));
            q('UPDATE boards SET title=? WHERE id=?', [mb_substr($title, 0, 200), $bid]);
            foreach ($res['cuts'] as $c) q('INSERT INTO cuts (board_id,no,image_path,narration) VALUES (?,?,?,?)', [$bid, $c['no'], $c['image'], $c['narration']]);
            db()->commit();
            @unlink($part);
            json_out(['ok' => true, 'done' => true, 'message' => "第{$round}稿として " . count($res['cuts']) . ' カットを取り込みました（まだお客様には見えません）']);
        } elseif ($kind === 'video') {
            if (!in_array($ext, ['mp4', 'm4v', 'mov', 'webm'], true)) throw new RuntimeException('動画は mp4 / mov / webm をアップロードしてください。');
            $rel = "p{$pid}/v";
            @mkdir(storage_path($rel), 0750, true);
            $fn = rand_token(12) . '.' . $ext;
            rename($part, storage_path("$rel/$fn"));
            $title = trim($_POST['title'] ?? '') ?: pathinfo($name, PATHINFO_FILENAME);
            q('INSERT INTO videos (project_id,title,path,created_at) VALUES (?,?,?,NOW())', [$pid, mb_substr($title, 0, 200), "$rel/$fn"]);
            json_out(['ok' => true, 'done' => true, 'message' => '動画を追加しました（お客様にもすぐ見えます）']);
        }
        throw new RuntimeException('不明なアップロードです。');
    } catch (Throwable $e) {
        if (db()->inTransaction()) db()->rollBack();
        @unlink($part);
        json_out(['error' => $e instanceof RuntimeException ? $e->getMessage() : '取り込みに失敗しました'], 400);
    }

case 'publish_board':
    need_staff($role);
    $b = q('SELECT * FROM boards WHERE id=? AND project_id=?', [(int)($in['board_id'] ?? 0), $pid])->fetch();
    if (!$b || $b['status'] !== 'draft') json_out(['error' => '公開できる状態ではありません'], 409);
    q("UPDATE boards SET status='published', published_at=NOW() WHERE id=?", [$b['id']]);
    $sent = 0;
    if (!empty($in['mail'])) {
        foreach (project_emails($p) as $to) {
            $sent += send_mail($to, '【' . COMPANY_NAME . '】' . $p['title'] . '：絵コンテ（第' . $b['round_no'] . '稿）のご確認のお願い',
                "{$p['client_name']} 様\n\nいつもお世話になっております。" . COMPANY_NAME . "です。\n「{$p['title']}」の絵コンテ（第{$b['round_no']}稿）ができましたので、ご確認をお願いいたします。\n\n下記のページを開き、別途お知らせした暗証番号を入れてください。\n修正したいカットに「修正あり」を付けてコメントを書き、最後に「修正を送信する」を押してください。\n\n" . project_url($p)) ? 1 : 0;
        }
    }
    json_out(['ok' => true, 'mailed' => $sent]);

case 'reopen_board':
    need_staff($role);
    q("UPDATE boards SET status='published', submitted_at=NULL WHERE id=? AND project_id=? AND status='submitted'", [(int)($in['board_id'] ?? 0), $pid]);
    json_out(['ok' => true]);

case 'delete_board':
    need_staff($role);
    $b = q("SELECT * FROM boards WHERE id=? AND project_id=? AND status='draft'", [(int)($in['board_id'] ?? 0), $pid])->fetch();
    if (!$b) json_out(['error' => '削除できるのは下書きだけです'], 409);
    foreach (q('SELECT image_path FROM cuts WHERE board_id=?', [$b['id']])->fetchAll() as $c) if ($c['image_path']) @unlink(storage_path($c['image_path']));
    @rmdir(storage_path("p{$pid}/b{$b['id']}"));
    q('DELETE FROM cuts WHERE board_id=?', [$b['id']]);
    q('DELETE FROM boards WHERE id=?', [$b['id']]);
    json_out(['ok' => true]);

case 'delete_video':
    need_staff($role);
    $v = q('SELECT * FROM videos WHERE id=? AND project_id=?', [(int)($in['video_id'] ?? 0), $pid])->fetch();
    if ($v) { @unlink(storage_path($v['path'])); q('DELETE FROM video_comments WHERE video_id=?', [$v['id']]); q('DELETE FROM videos WHERE id=?', [$v['id']]); }
    json_out(['ok' => true]);

case 'update_project':
    need_staff($role);
    $emails = parse_emails((string)($in['contact_emails'] ?? ''));
    if ($emails === null) json_out(['error' => 'メールアドレスの形が正しくないものがあります'], 400);
    $t = trim((string)($in['title'] ?? ''));
    if ($t === '') json_out(['error' => '案件名が空です'], 400);
    q('UPDATE projects SET title=?, contact_emails=? WHERE id=?', [mb_substr($t, 0, 200), implode(',', $emails), $pid]);
    json_out(['ok' => true]);
}
json_out(['error' => '不明な操作です'], 400);
