<?php
// 画像・動画の配信。ログインした制作スタッフか、その案件に暗証番号で入ったお客様だけが見られる。
require __DIR__ . '/inc/bootstrap.php';
session_write_close(); // 動画の読み込み中も他の操作を止めない

$pid = (int)($_GET['pid'] ?? 0);
$rel = (string)($_GET['f'] ?? '');
if (!$pid || !(admin_id() || client_ok($pid))) { http_response_code(403); exit; }
if (!preg_match('#^p' . $pid . '/(b\d+|v)/[A-Za-z0-9_\-]+\.(png|jpe?g|gif|webp|mp4|m4v|mov|webm)$#', $rel, $m)) { http_response_code(404); exit; }
// 下書きの絵コンテ画像はお客様に見せない
if (!admin_id() && $m[1][0] === 'b') {
    $st = q('SELECT status FROM boards WHERE id=? AND project_id=?', [(int)substr($m[1], 1), $pid])->fetch();
    if (!$st || $st['status'] === 'draft') { http_response_code(404); exit; }
}
$path = storage_path($rel);
if (!is_file($path)) { http_response_code(404); exit; }

$types = ['png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'gif' => 'image/gif', 'webp' => 'image/webp',
          'mp4' => 'video/mp4', 'm4v' => 'video/mp4', 'mov' => 'video/quicktime', 'webm' => 'video/webm'];
$size = filesize($path);
$start = 0; $end = $size - 1;
header('Content-Type: ' . $types[strtolower($m[2])]);
header('Accept-Ranges: bytes');
header('Cache-Control: private, max-age=3600');
if (isset($_SERVER['HTTP_RANGE']) && preg_match('/bytes=(\d*)-(\d*)/', $_SERVER['HTTP_RANGE'], $r)) {
    if ($r[1] === '' && $r[2] !== '') { $start = max(0, $size - (int)$r[2]); }
    else { $start = (int)$r[1]; if ($r[2] !== '') $end = min((int)$r[2], $size - 1); }
    if ($start > $end || $start >= $size) { http_response_code(416); header("Content-Range: bytes */$size"); exit; }
    http_response_code(206);
    header("Content-Range: bytes $start-$end/$size");
}
header('Content-Length: ' . ($end - $start + 1));
$fh = fopen($path, 'rb');
fseek($fh, $start);
$left = $end - $start + 1;
while ($left > 0 && !feof($fh)) {
    $buf = fread($fh, (int)min(1 << 16, $left));
    echo $buf; $left -= strlen($buf);
    flush();
}
fclose($fh);
