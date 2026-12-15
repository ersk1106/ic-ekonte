<?php
// スタッフ（営業・制作）のアカウント：追加と、自分のパスワード変更
require dirname(__DIR__) . '/inc/bootstrap.php';
$me = require_staff_page();
$msg = ''; $err = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $t = $_POST['csrf'] ?? '';
    if (!is_string($t) || !hash_equals(csrf_token(), $t)) { $err = 'ページを再読み込みしてください。'; }
    elseif (($_POST['do'] ?? '') === 'add') {
        $email = trim((string)($_POST['email'] ?? '')); $name = trim((string)($_POST['name'] ?? '')); $pw = (string)($_POST['password'] ?? '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $name === '' || strlen($pw) < 10) $err = 'メールアドレス・名前を入れ、パスワードは10文字以上にしてください。';
        elseif (q('SELECT id FROM staff WHERE email=?', [$email])->fetch()) $err = 'このメールアドレスはもう登録されています。';
        else { q('INSERT INTO staff (email,name,password_hash,created_at) VALUES (?,?,?,?)', [$email, $name, password_hash($pw, PASSWORD_DEFAULT), now()]); $msg = $name . ' さんを追加しました。パスワードは本人に直接お伝えください。'; }
    } elseif (($_POST['do'] ?? '') === 'pw') {
        $u = q('SELECT * FROM staff WHERE id=?', [$me['id']])->fetch();
        $pw = (string)($_POST['new'] ?? '');
        if (!password_verify((string)($_POST['old'] ?? ''), $u['password_hash'])) $err = '今のパスワードが違います。';
        elseif (strlen($pw) < 10) $err = '新しいパスワードは10文字以上にしてください。';
        else { q('UPDATE staff SET password_hash=? WHERE id=?', [password_hash($pw, PASSWORD_DEFAULT), $me['id']]); $msg = 'パスワードを変えました。'; }
    } elseif (($_POST['do'] ?? '') === 'del') {
        $id = (int)($_POST['id'] ?? 0);
        if ($id === (int)$me['id']) $err = '自分は削除できません。';
        else { q('DELETE FROM staff WHERE id=?', [$id]); $msg = '削除しました。'; }
    }
}
$list = q('SELECT id,email,name,created_at FROM staff ORDER BY id')->fetchAll();
page_start('スタッフ', 'admin', h(COMPANY_NAME) . '｜' . h(SERVICE_NAME) . ' 映像制作ダッシュボード', '<a href="index.php">← 病院の一覧</a>　' . h($me['name']));
?>
<main class="narrow">
<h1>スタッフ</h1>
<?php if ($msg): ?><p class="ok"><?= h($msg) ?></p><?php endif; ?>
<?php if ($err): ?><p class="err"><?= h($err) ?></p><?php endif; ?>
<div class="card">
  <?php foreach ($list as $s): ?>
    <div class="row spread"><span><b><?= h($s['name']) ?></b>　<span class="small muted"><?= h($s['email']) ?></span></span>
    <?php if ((int)$s['id'] !== (int)$me['id']): ?><form method="post" onsubmit="return confirm('<?= h($s['name']) ?> さんを削除しますか？')"><input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="do" value="del"><input type="hidden" name="id" value="<?= (int)$s['id'] ?>"><button class="btn small danger">削除</button></form><?php endif; ?></div>
  <?php endforeach; ?>
</div>
<h2>スタッフを追加</h2>
<form method="post" class="card">
  <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="do" value="add">
  <label>お名前<input name="name" required></label>
  <label>メールアドレス（ログインID）<input name="email" type="email" required></label>
  <label>パスワード（10文字以上）<input name="password" type="password" minlength="10" required></label>
  <button class="btn primary">追加する</button>
</form>
<h2>自分のパスワードを変える</h2>
<form method="post" class="card">
  <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="do" value="pw">
  <label>今のパスワード<input name="old" type="password" required></label>
  <label>新しいパスワード（10文字以上）<input name="new" type="password" minlength="10" required></label>
  <button class="btn primary">変える</button>
</form>
</main></body></html>
