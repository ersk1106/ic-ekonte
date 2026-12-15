<?php
// 絵コンテの絵・動画・参考資料の配信。制作スタッフか、その病院に暗証番号で入った方だけが見られる。
require __DIR__ . '/inc/bootstrap.php';

$hid = (int)($_GET['pid'] ?? 0);
$isStaff = (bool)staff();
if (!$hid || !($isStaff || client_hospital_id() === $hid)) { http_response_code(403); exit; }

// 参考資料
if (isset($_GET['att'])) {
    $f = q('SELECT f.*, b.hospital_id FROM cut_files f JOIN cuts c ON c.id=f.cut_id JOIN boards b ON b.id=c.board_id WHERE f.id=?', [(string)$_GET['att']])->fetch();
    if (!$f || (int)$f['hospital_id'] !== $hid) { http_response_code(404); exit; }
    send_file(storage_path($f['path']), 'application/octet-stream', $f['name']);
}

$rel = (string)($_GET['f'] ?? '');
if (!preg_match('#^h' . $hid . '/(b(\d+)|v)/[A-Za-z0-9_\-]+\.(png|jpe?g|gif|webp|mp4|m4v|mov|webm)$#', $rel, $m)) { http_response_code(404); exit; }
// 下書きの絵コンテの絵は病院の方に見せない
if (!$isStaff && $m[1] !== 'v') {
    $st = q('SELECT status FROM boards WHERE id=? AND hospital_id=?', [(int)$m[2], $hid])->fetch();
    if (!$st || in_array($st['status'], ['draft', 'uploading'], true)) { http_response_code(404); exit; }
}
$types = ['png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'gif' => 'image/gif', 'webp' => 'image/webp',
          'mp4' => 'video/mp4', 'm4v' => 'video/mp4', 'mov' => 'video/quicktime', 'webm' => 'video/webm'];
send_file(storage_path($rel), $types[strtolower($m[3])]);
