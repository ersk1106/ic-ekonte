<?php
// config.php がまだないときに install.php から呼ばれる：画面で設定を入れて config.php を作る。
// （config.php を手で書き写すと、値の欠けや記号の打ち間違いでつながらないことがあるため）
declare(strict_types=1);
mb_internal_encoding('UTF-8');
session_name('ICNAVISETUP');
session_start();
if (empty($_SESSION['setup_csrf'])) $_SESSION['setup_csrf'] = bin2hex(random_bytes(16));
$e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
$root = dirname(__DIR__);
$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
$guessUrl = ($https ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost') . rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
$guessStore = preg_match('#^(/home/[^/]+)/#', $root, $m) ? $m[1] . '/icnavi_storage' : $root . '/storage';
$v = array_merge([
    'db_host' => 'localhost', 'db_name' => '', 'db_user' => '', 'db_pass' => '',
    'base_url' => $guessUrl, 'company' => 'MSP Co.,Ltd.', 'service' => 'ICナビ',
    'mail_from' => '', 'mail_from_name' => 'MSP Co.,Ltd. ICナビ', 'notify' => '',
    'storage' => $guessStore, 'api_key' => '',
], array_map(fn($x) => is_string($x) ? trim($x) : '', array_intersect_key($_POST, array_flip(['db_host', 'db_name', 'db_user', 'db_pass', 'base_url', 'company', 'service', 'mail_from', 'mail_from_name', 'notify', 'storage', 'api_key']))));
$errs = []; $download = null;

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!hash_equals($_SESSION['setup_csrf'], (string)($_POST['csrf'] ?? ''))) $errs[] = 'ページを再読み込みしてから、もう一度入れてください。';
    foreach (['db_name' => 'データベース名', 'db_user' => 'データベースのユーザー名', 'db_pass' => 'データベースのパスワード', 'base_url' => 'このシステムのURL', 'mail_from' => '送信元のメールアドレス', 'storage' => '保存フォルダ'] as $k => $label)
        if ($v[$k] === '') $errs[] = $label . 'を入れてください。';
    $v['base_url'] = rtrim($v['base_url'], '/');
    if ($v['base_url'] !== '' && !preg_match('#^https?://[^\s]+$#', $v['base_url'])) $errs[] = 'URLは https:// から入れてください。';
    if ($v['mail_from'] !== '' && !filter_var($v['mail_from'], FILTER_VALIDATE_EMAIL)) $errs[] = '送信元のメールアドレスの形が違います。';
    foreach (array_filter(array_map('trim', explode(',', $v['notify']))) as $x) if (!filter_var($x, FILTER_VALIDATE_EMAIL)) $errs[] = '通知先のメールアドレスの形が違います：' . $x;
    if ($v['api_key'] !== '' && !preg_match('/^sk-ant-[A-Za-z0-9_\-]{20,200}$/', $v['api_key'])) $errs[] = 'APIキーの形が違います（sk-ant- で始まります）。まだ無ければ空のままで大丈夫です。';
    if (!$errs) {
        try {
            new PDO('mysql:host=' . $v['db_host'] . ';dbname=' . $v['db_name'] . ';charset=utf8mb4', $v['db_user'], $v['db_pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 5]);
        } catch (Throwable $ex) {
            $errs[] = 'データベースにつながりませんでした。データベース名・ユーザー名・パスワード・ホスト名を確かめてください。（' . mb_substr($ex->getMessage(), 0, 160) . '）';
        }
    }
    if (!$errs) {
        if (!is_dir($v['storage'])) @mkdir($v['storage'], 0750, true);
        if (!is_dir($v['storage']) || !is_writable($v['storage'])) $errs[] = '保存フォルダを作れませんでした（' . $v['storage'] . '）。場所を変えるか、ファイルマネージャでフォルダを作ってください。';
    }
    if (!$errs) {
        $x = fn($s) => var_export((string)$s, true);
        $cfg = "<?php\n// 設定（install.php の画面で作成：" . date('Y-m-d H:i') . "）。パスワードが入っているので、他人に渡さないでください。\n"
            . "define('DB_HOST', {$x($v['db_host'])});\ndefine('DB_NAME', {$x($v['db_name'])});\ndefine('DB_USER', {$x($v['db_user'])});\ndefine('DB_PASS', {$x($v['db_pass'])});\n"
            . "define('BASE_URL', {$x($v['base_url'])});\n"
            . "define('COMPANY_NAME', {$x($v['company'] ?: 'MSP Co.,Ltd.')});\ndefine('SERVICE_NAME', {$x($v['service'] ?: 'ICナビ')});\n"
            . "define('MAIL_FROM', {$x($v['mail_from'])});\ndefine('MAIL_FROM_NAME', {$x($v['mail_from_name'])});\ndefine('STAFF_NOTIFY_EMAIL', {$x($v['notify'])});\n"
            . "define('STORAGE_DIR', {$x(rtrim($v['storage'], '/'))});\n"
            . "// Claude API のキー。空のときは、ダッシュボードの「スタッフ・設定」から入れたキーを使います\n"
            . "define('ANTHROPIC_API_KEY', {$x($v['api_key'])});\ndefine('AI_MODEL', 'claude-opus-5-5');\ndefine('AI_CLIENT_DAILY_LIMIT', 60);\n";
        if (@file_put_contents($root . '/config.php', $cfg, LOCK_EX) !== false) {
            @chmod($root . '/config.php', 0600);
            header('Location: install.php'); exit;
        }
        $download = base64_encode($cfg);
    }
}
?><!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>初期設定（1/2）</title><link rel="stylesheet" href="assets/app.css"></head>
<body class="admin"><header class="top"><div class="brand">ICナビ 映像制作ダッシュボード</div></header>
<main class="narrow">
<h1>初期設定（1/2）：サーバーの情報</h1>
<?php if ($download): ?>
  <p class="err">設定ファイル（config.php）をサーバーに書き込めませんでした。下のボタンで保存し、ファイルマネージャで install.php と同じフォルダにアップロードしてから、このページを再読み込みしてください。</p>
  <p><a class="btn primary" download="config.php" href="data:application/octet-stream;base64,<?= $e($download) ?>">config.php を保存する</a></p>
<?php else: ?>
  <p>レンタルサーバーの管理画面で作ったデータベースの情報などを入れてください。入れた内容は、このフォルダの <code>config.php</code> に保存されます。</p>
<?php endif; ?>
<?php foreach ($errs as $x): ?><p class="err"><?= $e($x) ?></p><?php endforeach; ?>
<form method="post" class="card">
  <input type="hidden" name="csrf" value="<?= $e($_SESSION['setup_csrf']) ?>">
  <h2 class="m0">データベース（MySQL）</h2>
  <label>ホスト名<input name="db_host" value="<?= $e($v['db_host']) ?>" required></label>
  <label>データベース名<input name="db_name" value="<?= $e($v['db_name']) ?>" placeholder="例：xs123456_icnavi" required></label>
  <label>ユーザー名<input name="db_user" value="<?= $e($v['db_user']) ?>" placeholder="例：xs123456_icnavi" required></label>
  <label>パスワード<input name="db_pass" type="password" value="<?= $e($v['db_pass']) ?>" autocomplete="off" required></label>
  <h2>このシステム</h2>
  <label>このシステムのURL（最後の / はなし）<input name="base_url" value="<?= $e($v['base_url']) ?>" required></label>
  <label>会社名（画面とメールに表示）<input name="company" value="<?= $e($v['company']) ?>"></label>
  <label>サービス名<input name="service" value="<?= $e($v['service']) ?>"></label>
  <label>ファイルの保存フォルダ（公開フォルダの外が安全）<input name="storage" value="<?= $e($v['storage']) ?>" required></label>
  <h2>メール</h2>
  <label>送信元のメールアドレス（このサーバーのドメインのアドレスにすると届きやすい）<input name="mail_from" type="email" value="<?= $e($v['mail_from']) ?>" required></label>
  <label>送信元の名前<input name="mail_from_name" value="<?= $e($v['mail_from_name']) ?>"></label>
  <label>病院から赤入れ・メッセージが届いたときの通知先（カンマ区切りで複数可）<input name="notify" value="<?= $e($v['notify']) ?>"></label>
  <h2>ナビ子（任意）</h2>
  <label>Claude API のキー（まだ無ければ空のままで大丈夫。あとで画面から入れられます）<input name="api_key" type="password" value="<?= $e($v['api_key']) ?>" autocomplete="off"></label>
  <button class="btn primary">つながるか確かめて保存する</button>
</form>
</main></body></html>
