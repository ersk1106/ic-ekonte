<?php
// 共通処理：設定読み込み・DB・セッション・セキュリティ・メール
declare(strict_types=1);

$cfg = dirname(__DIR__) . '/config.php';
if (!file_exists($cfg)) {
    http_response_code(500);
    exit('config.php がありません。config.sample.php をコピーして設定してください。');
}
require $cfg;

mb_language('Japanese');
mb_internal_encoding('UTF-8');
date_default_timezone_set('Asia/Tokyo');

// --- セッション（HTTPSのときだけ送るクッキー、JSから読めない） ---
$secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
session_name('PORTALSESS');
session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => $secure, 'httponly' => true, 'samesite' => 'Lax']);
session_start();

header('X-Frame-Options: SAMEORIGIN');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    }
    return $pdo;
}

function q(string $sql, array $args = []): PDOStatement
{
    $st = db()->prepare($sql);
    $st->execute($args);
    return $st;
}

function h($s): string
{
    return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
}

function rand_token(int $bytes = 24): string
{
    return rtrim(strtr(base64_encode(random_bytes($bytes)), '+/', '-_'), '=');
}

function csrf_token(): string
{
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = rand_token();
    return $_SESSION['csrf'];
}

function check_csrf(): void
{
    $t = $_SERVER['HTTP_X_CSRF'] ?? ($_POST['csrf'] ?? '');
    if (!is_string($t) || !hash_equals(csrf_token(), $t)) {
        http_response_code(403);
        exit('不正なリクエストです。ページを再読み込みしてください。');
    }
}

function json_out($data, int $code = 200): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function admin_id(): ?int
{
    return isset($_SESSION['admin_id']) ? (int)$_SESSION['admin_id'] : null;
}

function require_admin(): array
{
    $id = admin_id();
    $a = $id ? q('SELECT id, email, name FROM admins WHERE id=?', [$id])->fetch() : null;
    if (!$a) {
        header('Location: ' . BASE_URL . '/admin/index.php');
        exit;
    }
    return $a;
}

// 病院（お客様）として暗証番号で入っているか
function client_logged_in(int $cid): bool
{
    return !empty($_SESSION['client_org'][$cid]);
}

// 案件をお客様（病院）の情報付きで読む
function load_project(int $pid): ?array
{
    $p = q('SELECT p.*, c.name AS client_name, c.emails AS client_emails, c.token AS client_token
            FROM projects p JOIN clients c ON c.id=p.client_id WHERE p.id=?', [$pid])->fetch();
    return $p ?: null;
}

// その案件を見てよいお客様か
function client_ok(int $pid): bool
{
    $p = load_project($pid);
    return $p && !$p['archived'] && client_logged_in((int)$p['client_id']);
}

function client_url(string $token, ?int $pid = null): string
{
    return BASE_URL . '/c.php?t=' . $token . ($pid ? '&p=' . $pid : '');
}

function project_url(array $p): string
{
    return client_url($p['client_token'], (int)$p['id']);
}

// 案件の連絡先：病院の代表アドレス＋案件ごとの担当者アドレス（重複は除く）
function project_emails(array $p): array
{
    $all = array_merge(explode(',', $p['client_emails']), explode(',', $p['contact_emails'] ?? ''));
    return array_values(array_unique(array_filter(array_map('trim', $all))));
}

function parse_emails(string $s): ?array
{
    $list = array_values(array_unique(array_filter(array_map('trim', preg_split('/[,、\s]+/u', $s)))));
    foreach ($list as $e) if (!filter_var($e, FILTER_VALIDATE_EMAIL)) return null;
    return $list;
}

function send_mail(string $to, string $subject, string $body): bool
{
    $to = trim($to);
    if ($to === '') return false;
    $from = mb_encode_mimeheader(MAIL_FROM_NAME) . ' <' . MAIL_FROM . '>';
    $body .= "\n\n----\n" . COMPANY_NAME . "\n※このメールは送信専用です。ご返信はポータルのメッセージからお願いいたします。";
    return @mb_send_mail($to, $subject, $body, 'From: ' . $from, '-f' . MAIL_FROM);
}

function notify_staff(array $p, string $what, string $detail = ''): void
{
    $body = "お客様ポータルで動きがありました。\n\nお客様：{$p['client_name']}\n案件：{$p['title']}\n内容：{$what}\n";
    if ($detail !== '') $body .= "\n{$detail}\n";
    $body .= "\n管理画面：" . BASE_URL . '/admin/project.php?id=' . $p['id'];
    foreach (explode(',', STAFF_NOTIFY_EMAIL) as $to) send_mail($to, "【ポータル】{$p['client_name']}／{$p['title']}：{$what}", $body);
}

function storage_path(string $rel): string
{
    return rtrim(STORAGE_DIR, '/') . '/' . ltrim($rel, '/');
}
