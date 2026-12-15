<?php
// このファイルを config.php という名前でコピーして、値を書き換えてください。
// ※ config.php にはパスワードが入るので、他人に渡さないでください。

// --- データベース（レンタルサーバーの管理画面で作成した MySQL の情報） ---
define('DB_HOST', 'localhost');
define('DB_NAME', 'portal');
define('DB_USER', 'portal_user');
define('DB_PASS', 'ここにDBのパスワード');

// --- このポータルを置いたURL（最後の / は付けない） ---
// 例：https://www.example.co.jp/portal
define('BASE_URL', 'https://www.example.co.jp/portal');

// --- 会社名（画面とメールに表示） ---
define('COMPANY_NAME', '株式会社〇〇');

// --- メール送信 ---
define('MAIL_FROM', 'noreply@example.co.jp');      // 送信元（サーバーのドメインのアドレスにすると届きやすい）
define('MAIL_FROM_NAME', '株式会社〇〇 制作部');
define('STAFF_NOTIFY_EMAIL', 'seisaku@example.co.jp'); // お客様の返信・赤入れの通知を受け取るアドレス（カンマ区切りで複数可）

// --- ファイルの保存場所 ---
// 公開フォルダの外に置くのが安全です（例：/home/ユーザー名/portal_storage）。
// 公開フォルダ内に置く場合も storage/.htaccess で外から見えないようにしてあります。
define('STORAGE_DIR', __DIR__ . '/storage');
