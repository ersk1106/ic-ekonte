<?php
// 映像制作ダッシュボード：病院ごとの画面（絵コンテを作る・赤入れ・メッセージ・動画・設定）
require dirname(__DIR__) . '/inc/bootstrap.php';
require dirname(__DIR__) . '/inc/shell.php';
$me = require_staff_page();
$hp = load_hospital((int)($_GET['id'] ?? 0));
if (!$hp) { http_response_code(404); exit('病院が見つかりません。'); }
render_hospital($hp, 'staff', '<a href="index.php">← 病院の一覧</a>　' . h($me['name']));
