<?php
// 病院の方の入口：病院ごとのURL＋暗証番号 → その病院の確認ページ
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/shell.php';

$token = (string)($_GET['k'] ?? '');
$hp = $token !== '' ? (q('SELECT * FROM hospitals WHERE token=?', [$token])->fetch() ?: null) : null;
if (!$hp) { http_response_code(404); exit('このページは見つかりません。URLをご確認ください。'); }
$hid = (int)$hp['id'];
$self = BASE_URL . '/c.php?k=' . rawurlencode($token);

if (isset($_GET['logout'])) {
    unset($_SESSION['hospital_id']);
    header('Location: ' . $self); exit;
}

$err = '';
if (client_hospital_id() !== $hid && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $t = $_POST['csrf'] ?? '';
    $locked = $hp['locked_until'] && strtotime($hp['locked_until']) > time();
    if (!is_string($t) || !hash_equals(csrf_token(), $t)) {
        $err = '画面が古くなっていました。もう一度入れてください。';
    } elseif ($locked) {
        $err = '暗証番号を続けて間違えたため、しばらく入れません。15分ほどしてからお試しください。';
    } elseif (password_verify(preg_replace('/\D/', '', mb_convert_kana((string)($_POST['pass'] ?? ''), 'n')), $hp['pass_hash'])) {
        q('UPDATE hospitals SET fail_count=0, locked_until=NULL WHERE id=?', [$hid]);
        session_regenerate_id(true);
        $_SESSION['hospital_id'] = $hid;   // 入れるのは1度に1つの病院だけ
        header('Location: ' . $self); exit;
    } else {
        $fails = (int)$hp['fail_count'] + 1;
        if ($fails >= 5) q('UPDATE hospitals SET fail_count=0, locked_until=? WHERE id=?', [date('Y-m-d H:i:s', time() + 900), $hid]);
        else q('UPDATE hospitals SET fail_count=? WHERE id=?', [$fails, $hid]);
        sleep(1);
        $err = $fails >= 5 ? '暗証番号を続けて間違えたため、15分ほど入れません。' : '暗証番号が違います。もう一度お試しください。';
    }
}

if (client_hospital_id() !== $hid) {
    page_start($hp['name'], 'client', h(COMPANY_NAME) . '｜' . h(SERVICE_NAME)); ?>
<main class="narrow gate">
  <h1>動画制作のご確認ページ</h1>
  <p><?= h($hp['name']) ?> 様。お知らせした<b>暗証番号（6けたの数字）</b>を入れて「開く」を押してください。</p>
  <?php if ($err): ?><p class="err"><?= h($err) ?></p><?php endif; ?>
  <form method="post" class="card" action="<?= h($self) ?>">
    <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>">
    <input class="pass-input" name="pass" inputmode="numeric" autocomplete="one-time-code" maxlength="12" placeholder="000000" required autofocus>
    <button class="btn primary big">開く</button>
  </form>
  <p class="small muted">暗証番号がわからないときは、<?= h(COMPANY_NAME) ?> の担当者までお問い合わせください。</p>
</main></body></html><?php
    exit;
}

render_hospital($hp, 'client', '<a href="' . h($self) . '&amp;logout=1">閉じる</a>');
