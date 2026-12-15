<?php
// ナビ子様（御社のスタッフ用）・ナビ子（病院の方用）：御社の Claude API につなぐ窓口。
// APIキーはサーバーの config.php にだけ置き、画面（ブラウザ）には出さない。
// 画面から会話（messages）と道具（tools）の定義を受け取り、Claude の返事を少しずつ（ストリーミングで）画面へ流す。
// 道具の実行（絵コンテの書き換えなど）は画面側で行い、結果を付けてもう一度ここを呼ぶ。
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/vendor/autoload.php';

use Anthropic\Client;
use Anthropic\Core\Exceptions\APIConnectionException;
use Anthropic\Core\Exceptions\APIStatusException;
use Anthropic\Core\Exceptions\AuthenticationException;
use Anthropic\Core\Exceptions\BadRequestException;
use Anthropic\Core\Exceptions\ContentTooLargeException;
use Anthropic\Core\Exceptions\OverloadedException;
use Anthropic\Core\Exceptions\PermissionDeniedException;
use Anthropic\Core\Exceptions\RateLimitException;

if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['error' => 'POST で呼んでください'], 405);
check_csrf();
$me = staff();
$hid = (int)($_GET['pid'] ?? 0);
if ($me) $role = 'staff';
elseif ($hid && client_hospital_id() === $hid) $role = 'client';
else json_out(['error' => 'ログインし直してください', 'relogin' => true, 'code' => 'not_granted'], 401);
if (ANTHROPIC_API_KEY === '') json_out(['error' => 'ナビ子が使えるように設定されていません（APIキーがありません）', 'code' => 'not_granted'], 503);

$raw = (string)file_get_contents('php://input');
$maxBytes = $role === 'staff' ? 30 * 1024 * 1024 : 6 * 1024 * 1024;
if (strlen($raw) > $maxBytes) json_out(['error' => '資料が大きすぎます', 'code' => 'prompt_too_large'], 413);
$in = json_decode($raw, true);
if (!is_array($in) || !is_array($in['messages'] ?? null) || !$in['messages']) json_out(['error' => '内容が空です'], 400);

// 病院の方は1日の回数に上限（いたずら・使いすぎ防止）。道具は使わない
if ($role === 'client') {
    $hp = load_hospital($hid);
    $today = date('Y-m-d');
    $count = $hp['ai_day'] === $today ? (int)$hp['ai_count'] : 0;
    if ($count >= AI_CLIENT_DAILY_LIMIT) json_out(['error' => '今日はこれ以上ナビ子を使えません。明日またお試しください', 'code' => 'rate_limited'], 429);
    q('UPDATE hospitals SET ai_day=?, ai_count=? WHERE id=?', [$today, $count + 1, $hid]);
    $in['tools'] = [];
    $in['tier'] = 'default';
}
session_write_close();   // 長い返事の間も、ほかの操作を止めない

// JSONの空のオブジェクト {} は PHP では空の配列になるので、APIに送る前に {} に戻す
function obj($v) { return (is_array($v) && !$v) ? new stdClass() : $v; }
function clean_messages(array $msgs): array
{
    $out = [];
    foreach ($msgs as $m) {
        if (!is_array($m) || !in_array($m['role'] ?? '', ['user', 'assistant'], true)) continue;
        $c = $m['content'] ?? '';
        if (is_array($c)) {
            foreach ($c as &$b) {
                if (is_array($b) && ($b['type'] ?? '') === 'tool_use') $b['input'] = obj($b['input'] ?? []);
            }
            unset($b);
        } else $c = (string)$c;
        $out[] = ['role' => $m['role'], 'content' => $c];
    }
    return $out;
}
$tools = [];
foreach (($in['tools'] ?? []) as $t) {
    if (!is_array($t) || !preg_match('/^[a-zA-Z0-9_-]{1,64}$/', (string)($t['name'] ?? ''))) continue;
    $schema = is_array($t['input_schema'] ?? null) ? $t['input_schema'] : ['type' => 'object'];
    if (isset($schema['properties'])) $schema['properties'] = obj($schema['properties']);
    $tools[] = ['name' => $t['name'], 'description' => mb_substr((string)($t['description'] ?? ''), 0, 2000), 'input_schema' => $schema];
}
$complex = ($in['tier'] ?? '') === 'complex';
$maxTokens = $role === 'client' ? 4000 : ($complex ? 48000 : 16000);

header('Content-Type: text/event-stream; charset=utf-8');
header('Cache-Control: no-store');
header('X-Accel-Buffering: no');   // サーバーが返事をためずに流すように
@ini_set('zlib.output_compression', '0');
@ini_set('output_buffering', '0');
while (ob_get_level() > 0) @ob_end_flush();
@set_time_limit(0);
$send = function (array $ev): void { echo 'data: ' . json_encode($ev, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE) . "\n\n"; @flush(); };
echo ': ' . str_repeat(' ', 2048) . "\n\n"; @flush();   // 途中でためこむサーバー向けに、最初に少し流す

$usage = ['in' => 0, 'out' => 0]; $status = 'ok';
try {
    $client = new Client(apiKey: ANTHROPIC_API_KEY);
    $params = [
        'model' => AI_MODEL,
        'maxTokens' => $maxTokens,
        'messages' => clean_messages($in['messages']),
        'outputConfig' => ['effort' => $complex ? 'high' : 'medium'],
        // 安全のための判定で断られたときは、自動で別のモデルが引き継ぐ
        'betas' => ['server-side-fallback-2026-07-01'],
        'fallbacks' => 'default',
    ];
    if ($tools) $params['tools'] = $tools;
    if (is_string($in['system'] ?? null) && $in['system'] !== '') $params['system'] = mb_substr($in['system'], 0, 200000);
    $stream = $client->beta->messages->createStream(...$params);
    foreach ($stream as $ev) {
        $arr = json_decode((string)json_encode($ev), true);
        if (($arr['type'] ?? '') === 'message_start') $usage['in'] = (int)($arr['message']['usage']['input_tokens'] ?? 0);
        if (($arr['type'] ?? '') === 'message_delta') $usage['out'] = (int)($arr['usage']['output_tokens'] ?? $usage['out']);
        $send($arr);
        if (connection_aborted()) { $status = 'cancelled'; break; }
    }
} catch (RateLimitException | OverloadedException $e) {
    $status = 'rate_limited'; $send(['type' => 'error', 'error' => ['code' => 'rate_limited', 'message' => '混み合っています']]);
} catch (ContentTooLargeException $e) {
    $status = 'prompt_too_large'; $send(['type' => 'error', 'error' => ['code' => 'prompt_too_large', 'message' => '資料が大きすぎます']]);
} catch (AuthenticationException | PermissionDeniedException $e) {
    $status = 'auth'; $send(['type' => 'error', 'error' => ['code' => 'not_granted', 'message' => 'APIキーを確認してください']]);
} catch (BadRequestException $e) {
    $msg = $e->getMessage();
    $code = stripos($msg, 'too long') !== false || stripos($msg, 'too large') !== false ? 'prompt_too_large' : (stripos($msg, 'image') !== false ? 'image_rejected' : 'bad_request');
    $status = $code; error_log('[ai.php] ' . $msg);
    $send(['type' => 'error', 'error' => ['code' => $code, 'message' => 'うまく送れませんでした']]);
} catch (APIStatusException $e) {
    $status = 'api_error'; error_log('[ai.php] ' . $e->getMessage());
    $send(['type' => 'error', 'error' => ['code' => 'api_error', 'message' => 'ナビ子につながりませんでした']]);
} catch (APIConnectionException $e) {
    $status = 'connection'; error_log('[ai.php] ' . $e->getMessage());
    $send(['type' => 'error', 'error' => ['code' => 'api_error', 'message' => 'ナビ子につながりませんでした（通信）']]);
} catch (Throwable $e) {
    $status = 'error'; error_log('[ai.php] ' . get_class($e) . ' ' . $e->getMessage());
    $send(['type' => 'error', 'error' => ['code' => 'api_error', 'message' => 'ナビ子の処理に失敗しました']]);
}
try {
    q('INSERT INTO ai_log (at,role,staff_id,hospital_id,model,input_tokens,output_tokens,status) VALUES (?,?,?,?,?,?,?,?)',
        [now(), $role, $me['id'] ?? null, $hid ?: null, AI_MODEL, $usage['in'], $usage['out'], $status]);
} catch (Throwable $e) {}
