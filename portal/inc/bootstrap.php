<?php
// 共通処理：設定の読み込み・DB・セッション・セキュリティ・メール
declare(strict_types=1);

$cfg = dirname(__DIR__) . '/config.php';
if (!file_exists($cfg)) {
    http_response_code(500);
    exit('config.php がありません。config.sample.php をコピーして設定してください。');
}
require $cfg;
if (!defined('SERVICE_NAME')) define('SERVICE_NAME', 'ICナビ');
if (!defined('ANTHROPIC_API_KEY')) define('ANTHROPIC_API_KEY', '');
if (!defined('AI_MODEL')) define('AI_MODEL', 'claude-opus-5-5');
if (!defined('AI_CLIENT_DAILY_LIMIT')) define('AI_CLIENT_DAILY_LIMIT', 60);

// Claude API のキー：config.php に書いてあればそれを、なければ管理画面（スタッフ）から入れたもの（保存フォルダの ai_key.php）を使う
function ai_key_file(): string { return rtrim(STORAGE_DIR, '/') . '/ai_key.php'; }
function ai_key(): string
{
    static $k = null;
    if ($k !== null) return $k;
    $k = (string)ANTHROPIC_API_KEY;
    if ($k === '' && is_file(ai_key_file())) { $v = include ai_key_file(); $k = is_string($v) ? $v : ''; }
    return $k;
}

mb_language('Japanese');
mb_internal_encoding('UTF-8');
date_default_timezone_set('Asia/Tokyo');

// --- セッション（HTTPSのときだけ送るクッキー、JSから読めない） ---
$secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
$cookiePath = (string)(parse_url(BASE_URL, PHP_URL_PATH) ?: '/');
session_name('ICNAVISESS');
session_set_cookie_params(['lifetime' => 0, 'path' => rtrim($cookiePath, '/') . '/', 'secure' => $secure, 'httponly' => true, 'samesite' => 'Lax']);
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
        $pdo->exec("SET time_zone = '+09:00'");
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

function now(): string
{
    return date('Y-m-d H:i:s');
}

function rand_token(int $bytes = 24): string
{
    return rtrim(strtr(base64_encode(random_bytes($bytes)), '+/', '-_'), '=');
}

function new_pass(): string
{
    return (string)random_int(100000, 999999);
}

function csrf_token(): string
{
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = rand_token();
    return $_SESSION['csrf'];
}

function check_csrf(): void
{
    $t = $_SERVER['HTTP_X_CSRF'] ?? ($_POST['csrf'] ?? '');
    if (!is_string($t) || !hash_equals(csrf_token(), $t)) json_out(['error' => '画面が古くなっています。ページを再読み込みしてください。', 'relogin' => true], 403);
}

function json_out($data, int $code = 200): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function json_in(): array
{
    if (strpos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') === false) return [];
    $d = json_decode((string)file_get_contents('php://input'), true);
    return is_array($d) ? $d : [];
}

// ---- 制作側（御社スタッフ） ----
function staff(): ?array
{
    static $s = false;
    if ($s === false) {
        $id = (int)($_SESSION['staff_id'] ?? 0);
        $s = $id ? (q('SELECT id, email, name FROM staff WHERE id=?', [$id])->fetch() ?: null) : null;
    }
    return $s;
}

function require_staff_page(): array
{
    $s = staff();
    if (!$s) { header('Location: ' . BASE_URL . '/admin/index.php'); exit; }
    return $s;
}

// ---- 病院の方（暗証番号で入った病院） ----
function client_hospital_id(): ?int
{
    $id = (int)($_SESSION['hospital_id'] ?? 0);
    return $id ?: null;
}

function load_hospital(int $hid): ?array
{
    return q('SELECT * FROM hospitals WHERE id=?', [$hid])->fetch() ?: null;
}

function hospital_url(array $hp): string
{
    return BASE_URL . '/c.php?k=' . $hp['token'];
}

function parse_emails(string $s): ?array
{
    $list = array_values(array_unique(array_filter(array_map('trim', preg_split('/[,、\s]+/u', $s) ?: []))));
    foreach ($list as $e) if (!filter_var($e, FILTER_VALIDATE_EMAIL)) return null;
    return $list;
}

function send_mail(string $to, string $subject, string $body): bool
{
    $to = trim($to);
    if ($to === '' || !filter_var($to, FILTER_VALIDATE_EMAIL)) return false;
    $from = mb_encode_mimeheader(MAIL_FROM_NAME) . ' <' . MAIL_FROM . '>';
    $body .= "\n\n----\n" . COMPANY_NAME . '　' . SERVICE_NAME . "\n※このメールは送信専用です。ご返信は確認ページのメッセージからお願いいたします。";
    return @mb_send_mail($to, $subject, $body, 'From: ' . $from, '-f' . MAIL_FROM);
}

function mail_hospital(array $hp, string $subject, string $lead): int
{
    $n = 0;
    foreach (parse_emails((string)$hp['emails']) ?? [] as $to) {
        $n += send_mail($to, '【' . SERVICE_NAME . '】' . $subject,
            "{$hp['name']} 様\n\nいつもお世話になっております。" . COMPANY_NAME . "です。\n{$lead}\n\n下記のページを開き、別途お知らせした暗証番号を入れてください。\n" . hospital_url($hp)) ? 1 : 0;
    }
    return $n;
}

function notify_staff(array $hp, string $what, string $detail = ''): void
{
    $body = "病院の確認ページで動きがありました。\n\n病院：{$hp['name']}\n営業担当：" . ($hp['rep'] ?: '未設定') . "\n内容：{$what}\n";
    if ($detail !== '') $body .= "\n{$detail}\n";
    $body .= "\n映像制作ダッシュボード：" . BASE_URL . '/admin/hospital.php?id=' . $hp['id'];
    foreach (explode(',', STAFF_NOTIFY_EMAIL) as $to) send_mail($to, "【" . SERVICE_NAME . "】{$hp['name']}：{$what}", $body);
}

function storage_path(string $rel): string
{
    return rtrim(STORAGE_DIR, '/') . '/' . ltrim($rel, '/');
}

function ensure_dir(string $rel): string
{
    $p = storage_path($rel);
    if (!is_dir($p)) @mkdir($p, 0750, true);
    return $p;
}

// アップロードされたファイルの中身から種類を確かめる（拡張子だけを信じない）
function sniff_mime(string $path): string
{
    if (function_exists('finfo_open')) {
        $f = finfo_open(FILEINFO_MIME_TYPE);
        $m = $f ? (string)finfo_file($f, $path) : '';
        if ($m !== '') return $m;
    }
    $head = (string)file_get_contents($path, false, null, 0, 16);
    if (strncmp($head, "\xFF\xD8\xFF", 3) === 0) return 'image/jpeg';
    if (strncmp($head, "\x89PNG", 4) === 0) return 'image/png';
    if (strncmp($head, 'GIF8', 4) === 0) return 'image/gif';
    if (strncmp($head, 'RIFF', 4) === 0 && substr($head, 8, 4) === 'WEBP') return 'image/webp';
    if (strncmp($head, '%PDF', 4) === 0) return 'application/pdf';
    return 'application/octet-stream';
}

// ファイルを（範囲指定に対応して）送る
function send_file(string $path, string $type, ?string $downloadName = null): void
{
    if (!is_file($path)) { http_response_code(404); exit; }
    session_write_close();
    $size = filesize($path);
    $start = 0; $end = $size - 1;
    header('Content-Type: ' . $type);
    header('Accept-Ranges: bytes');
    header('Cache-Control: private, max-age=3600');
    if ($downloadName !== null) header("Content-Disposition: attachment; filename*=UTF-8''" . rawurlencode($downloadName));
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
    exit;
}

// 画面の枠（ヘッダー・CSS・共通の設定）
function page_start(string $title, string $bodyClass, string $headerLeft, string $headerRight = ''): void
{
    ?><!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title><?= h($title) ?></title>
<link rel="stylesheet" href="<?= h(BASE_URL) ?>/assets/app.css?v=<?= h(asset_ver()) ?>"></head>
<body class="<?= h($bodyClass) ?>">
<header class="bar" id="bar"><b><?= $headerLeft ?></b><span><?= $headerRight ?></span></header>
<?php
}

function asset_ver(): string
{
    $f = dirname(__DIR__) . '/assets/app.js';
    return is_file($f) ? (string)filemtime($f) : '1';
}

function boot_json(array $boot): string
{
    return json_encode($boot, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
}
