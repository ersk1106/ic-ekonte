<?php
require dirname(__DIR__) . '/inc/bootstrap.php';
require dirname(__DIR__) . '/inc/shell.php';
$me = require_admin();
$p = load_project((int)($_GET['id'] ?? 0));
if (!$p) { http_response_code(404); exit('案件が見つかりません。'); }
render_shell($p, 'staff', '../assets',
    '<a href="index.php">案件一覧</a>　<a href="client.php?id=' . (int)$p['client_id'] . '">' . h($p['client_name']) . '</a>　' . h($me['name']) . '　<a href="logout.php">ログアウト</a>');
