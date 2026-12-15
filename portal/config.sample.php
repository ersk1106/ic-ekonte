<?php
// このファイルを config.php という名前でコピーして、値を書き換えてください。
// ※ config.php にはパスワードとAPIキーが入るので、他人に渡さないでください。

// --- データベース（レンタルサーバーの管理画面で作成した MySQL の情報） ---
define('DB_HOST', 'localhost');
define('DB_NAME', 'icnavi');
define('DB_USER', 'icnavi_user');
define('DB_PASS', 'ここにDBのパスワード');

// --- このシステムを置いたURL（最後の / は付けない） ---
// 例：https://www.example.co.jp/icnavi
define('BASE_URL', 'https://www.example.co.jp/icnavi');

// --- 会社名・サービス名（画面とメールに表示） ---
define('COMPANY_NAME', 'MSP Co.,Ltd.');
define('SERVICE_NAME', 'ICナビ');

// --- メール送信 ---
define('MAIL_FROM', 'noreply@example.co.jp');          // 送信元（サーバーのドメインのアドレスにすると届きやすい）
define('MAIL_FROM_NAME', 'MSP Co.,Ltd. ICナビ');
define('STAFF_NOTIFY_EMAIL', 'seisaku@example.co.jp'); // 病院から赤入れ・メッセージが届いたときの通知先（カンマ区切りで複数可）

// --- ファイルの保存場所 ---
// 公開フォルダの外に置くのが安全です（例：/home/ユーザー名/icnavi_storage）。
// 公開フォルダ内に置く場合も storage/.htaccess で外から見えないようにしてあります。
define('STORAGE_DIR', __DIR__ . '/storage');

// --- ナビ子様・ナビ子（Claude API） ---
// Claude Console（https://console.anthropic.com/）で作ったAPIキーを入れます。
// 空のままだと、AIを使う機能（絵コンテ作成・ナビ子への相談・見積もり判定など）は使えません。
define('ANTHROPIC_API_KEY', '');
define('AI_MODEL', 'claude-opus-5-5');
// 病院の方が「ナビ子に相談」を使える回数の上限（1病院あたり1日）。使いすぎ・いたずら防止
define('AI_CLIENT_DAILY_LIMIT', 60);
