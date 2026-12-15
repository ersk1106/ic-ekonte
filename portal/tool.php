<?php
// 絵コンテ作成ツールのデータ（絵コンテ・御社のルール・素材ライブラリ・過去の絵コンテ・学習内容）と画像の保存。
// 制作スタッフだけが使える。データはスタッフ全員で共有する。
require __DIR__ . '/inc/bootstrap.php';

if (!staff()) json_out(['error' => 'ログインし直してください', 'relogin' => true], 401);
$a = (string)($_GET['a'] ?? '');
if ($_SERVER['REQUEST_METHOD'] === 'POST') check_csrf();
$in = json_in();

const COLLS = ['config', 'hospitals', 'boards', 'library', 'examples', 'feedback'];
function check_path(string $p): array
{
    if (!preg_match('#^([a-z]+)/([A-Za-z0-9_\-]{1,80})$#', $p, $m) || !in_array($m[1], COLLS, true)) json_out(['error' => '保存先が正しくありません', 'code' => 'invalid_argument'], 400);
    return [$m[1], $m[2]];
}
function db_now(): string { return (string)q('SELECT NOW(6) t')->fetch()['t']; }
function save_doc(string $path, string $coll, $data): void
{
    q('INSERT INTO tool_docs (path,coll,data,deleted,updated_at) VALUES (?,?,?,0,NOW(6)) ON DUPLICATE KEY UPDATE data=VALUES(data), deleted=0, updated_at=VALUES(updated_at)',
        [$path, $coll, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)]);
}
function decode_doc(?string $s) { $d = $s === null ? null : json_decode($s); return $d === null ? new stdClass() : $d; }

switch ($a) {
case 'get':
    [$coll] = check_path((string)($_GET['path'] ?? ''));
    $r = q('SELECT data FROM tool_docs WHERE path=? AND deleted=0', [(string)$_GET['path']])->fetch();
    json_out(['exists' => (bool)$r, 'data' => $r ? decode_doc($r['data']) : null]);

case 'list':
    $coll = (string)($_GET['coll'] ?? '');
    if (!in_array($coll, COLLS, true)) json_out(['error' => '保存先が正しくありません'], 400);
    $t = db_now();
    $docs = [];
    foreach (q('SELECT path,data FROM tool_docs WHERE coll=? AND deleted=0', [$coll])->fetchAll() as $r) $docs[] = ['path' => $r['path'], 'data' => decode_doc($r['data'])];
    json_out(['docs' => $docs, 't' => $t]);

case 'since':   // ほかのスタッフが変えた分だけを取りに来る（画面の自動更新用）
    $since = (string)($_GET['t'] ?? '');
    if (!preg_match('/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?$/', $since)) json_out(['error' => '時刻が正しくありません'], 400);
    $t = db_now();
    $ch = [];
    // 書き込みとの行き違いを避けるため、少し前から取り直す（同じものは画面側で無視する）
    foreach (q('SELECT path,data,deleted FROM tool_docs WHERE updated_at > DATE_SUB(?, INTERVAL 3 SECOND) ORDER BY updated_at LIMIT 500', [$since])->fetchAll() as $r) {
        $ch[] = ['path' => $r['path'], 'data' => (int)$r['deleted'] ? null : decode_doc($r['data'])];
    }
    json_out(['changes' => $ch, 't' => $t]);

case 'set':
    [$coll] = check_path((string)($in['path'] ?? ''));
    save_doc($in['path'], $coll, $in['data'] ?? new stdClass());
    json_out(['ok' => true]);

case 'update':   // 指定した項目だけを書き換える
    [$coll] = check_path((string)($in['path'] ?? ''));
    db()->beginTransaction();
    $r = q('SELECT data FROM tool_docs WHERE path=? AND deleted=0 FOR UPDATE', [$in['path']])->fetch();
    if (!$r) { db()->rollBack(); json_out(['error' => '見つかりません', 'code' => 'invalid_argument'], 404); }
    $cur = json_decode((string)$r['data'], true) ?: [];
    save_doc($in['path'], $coll, array_merge($cur, is_array($in['data'] ?? null) ? $in['data'] : []));
    db()->commit();
    json_out(['ok' => true]);

case 'delete':
    check_path((string)($in['path'] ?? ''));
    q('UPDATE tool_docs SET deleted=1, data=NULL, updated_at=NOW(6) WHERE path=?', [$in['path']]);
    json_out(['ok' => true]);

case 'upload':   // 絵・素材の画像（multipart：file）
    if (!isset($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) json_out(['error' => '画像を送れませんでした'], 400);
    if ($_FILES['file']['size'] > 25 * 1024 * 1024) json_out(['error' => '画像が大きすぎます（25MBまで）'], 400);
    $mime = sniff_mime($_FILES['file']['tmp_name']);
    $ext = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'][$mime] ?? null;
    if (!$ext) json_out(['error' => '画像（JPEG・PNG・WebP・GIF）だけ保存できます'], 400);
    $id = 'd' . bin2hex(random_bytes(10));
    $rel = 'tool/' . substr($id, 1, 2) . '/' . $id . '.' . $ext;
    ensure_dir(dirname($rel));
    if (!move_uploaded_file($_FILES['file']['tmp_name'], storage_path($rel))) json_out(['error' => '保存できませんでした'], 500);
    q('INSERT INTO tool_assets (id,path,mime,size,staff_id,created_at) VALUES (?,?,?,?,?,?)', [$id, $rel, $mime, (int)$_FILES['file']['size'], staff()['id'], now()]);
    json_out(['id' => $id, 'url' => BASE_URL . '/tool.php?a=blob&id=' . $id]);

case 'blob':
    $r = q('SELECT * FROM tool_assets WHERE id=?', [(string)($_GET['id'] ?? '')])->fetch();
    if (!$r) { http_response_code(404); exit; }
    header('Cache-Control: private, max-age=86400');
    send_file(storage_path($r['path']), $r['mime']);

case 'blob_delete':
    $r = q('SELECT * FROM tool_assets WHERE id=?', [(string)($in['id'] ?? '')])->fetch();
    if ($r) { @unlink(storage_path($r['path'])); q('DELETE FROM tool_assets WHERE id=?', [$r['id']]); }
    json_out(['ok' => true]);
}
json_out(['error' => '不明な操作です'], 400);
