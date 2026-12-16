<?php
// 映像制作ダッシュボード（御社）：ログイン → 病院の一覧
require dirname(__DIR__) . '/inc/bootstrap.php';
require dirname(__DIR__) . '/inc/shell.php';

$err = '';
if (!staff() && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $t = $_POST['csrf'] ?? '';
    $email = trim((string)($_POST['email'] ?? ''));
    $u = q('SELECT * FROM staff WHERE email=?', [$email])->fetch();
    if (!is_string($t) || !hash_equals(csrf_token(), $t)) {
        $err = '画面が古くなっていました。もう一度入れてください。';
    } elseif ($u && $u['locked_until'] && strtotime($u['locked_until']) > time()) {
        $err = 'パスワードを続けて間違えたため、15分ほどログインできません。';
    } elseif ($u && password_verify((string)($_POST['password'] ?? ''), $u['password_hash'])) {
        q('UPDATE staff SET fail_count=0, locked_until=NULL WHERE id=?', [$u['id']]);
        session_regenerate_id(true);
        $_SESSION['staff_id'] = (int)$u['id'];
        header('Location: ' . BASE_URL . '/admin/index.php'); exit;
    } else {
        if ($u) {
            $f = (int)$u['fail_count'] + 1;
            if ($f >= 8) q('UPDATE staff SET fail_count=0, locked_until=? WHERE id=?', [date('Y-m-d H:i:s', time() + 900), $u['id']]);
            else q('UPDATE staff SET fail_count=? WHERE id=?', [$f, $u['id']]);
        }
        sleep(1);
        $err = 'メールアドレスかパスワードが違います。';
    }
}

$title = h(COMPANY_NAME) . '｜' . h(SERVICE_NAME) . ' 映像制作ダッシュボード';
$me = staff();
if (!$me) {
    page_start('ログイン', 'admin', $title); ?>
<main class="narrow">
  <h1>ログイン</h1>
  <?php if ($err): ?><p class="err"><?= h($err) ?></p><?php endif; ?>
  <form method="post" class="card">
    <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>">
    <label>メールアドレス<input name="email" type="email" required autofocus></label>
    <label>パスワード<input name="password" type="password" required></label>
    <button class="btn primary big">ログイン</button>
  </form>
</main></body></html><?php
    exit;
}

page_start('病院の一覧', 'admin', $title, h($me['name']) . '　<a href="staff.php">スタッフ・設定</a>　<a href="logout.php">ログアウト</a>');
echo '<main id="app"><p class="muted">読み込み中…</p></main>';
echo '<script>window.BOOT = ' . boot_json(['base' => BASE_URL, 'api' => BASE_URL . '/api.php', 'csrf' => csrf_token(), 'me' => $me['name']]) . ';</script>';
echo '<script src="' . h(BASE_URL) . '/assets/staff.js?v=' . h(asset_ver()) . '"></script></body></html>';
