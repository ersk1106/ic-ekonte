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
    } elseif (($_POST['do'] ?? '') === 'aikey') {
        $k = trim((string)($_POST['key'] ?? ''));
        if (!preg_match('/^sk-ant-[A-Za-z0-9_\-]{20,200}$/', $k)) $err = 'APIキーの形が違います（sk-ant- で始まる文字列をそのまま貼り付けてください）。';
        else {
            ensure_dir(STORAGE_DIR);
            if (@file_put_contents(ai_key_file(), "<?php\nreturn " . var_export($k, true) . ";\n", LOCK_EX) === false) $err = '保存できませんでした。保存フォルダに書き込めるか確認してください。';
            else { @chmod(ai_key_file(), 0600); $msg = 'APIキーを保存しました。「つながるか試す」で確認してください。'; }
        }
    } elseif (($_POST['do'] ?? '') === 'aikey_del') {
        @unlink(ai_key_file()); $msg = '保存したAPIキーを消しました。';
    } elseif (($_POST['do'] ?? '') === 'aitest') {
        require_once dirname(__DIR__) . '/vendor/autoload.php';
        if (ai_key() === '') $err = 'APIキーが入っていません。';
        else {
            try {
                $client = new Anthropic\Client(apiKey: ai_key());
                $client->messages->create(maxTokens: 64, messages: [['role' => 'user', 'content' => '「OK」とだけ返してください。']], model: AI_MODEL);
                $msg = 'ナビ子につながりました（' . AI_MODEL . '）。';
            } catch (Anthropic\Core\Exceptions\AuthenticationException $e) { $err = 'APIキーが正しくありません。Claude Console でキーを確かめてください。';
            } catch (Anthropic\Core\Exceptions\PermissionDeniedException $e) { $err = 'このキーではモデルを使えません。Claude Console の設定（支払い・権限）を確かめてください。';
            } catch (Anthropic\Core\Exceptions\APIConnectionException $e) { $err = 'サーバーから Claude API につながりませんでした（通信）。';
            } catch (Throwable $e) { $err = 'つながりませんでした：' . mb_substr($e->getMessage(), 0, 200); }
        }
    } elseif (($_POST['do'] ?? '') === 'del') {
        $id = (int)($_POST['id'] ?? 0);
        if ($id === (int)$me['id']) $err = '自分は削除できません。';
        else { q('DELETE FROM staff WHERE id=?', [$id]); $msg = '削除しました。'; }
    }
}
$list = q('SELECT id,email,name,created_at FROM staff ORDER BY id')->fetchAll();
page_start('スタッフ・設定', 'admin', h(COMPANY_NAME) . '｜' . h(SERVICE_NAME) . ' 映像制作ダッシュボード', '<a href="index.php">← 病院の一覧</a>　' . h($me['name']));
?>
<main class="narrow">
<h1>スタッフ・設定</h1>
<?php if ($msg): ?><p class="ok"><?= h($msg) ?></p><?php endif; ?>
<?php if ($err): ?><p class="err"><?= h($err) ?></p><?php endif; ?>
<div class="card">
  <?php foreach ($list as $s): ?>
    <div class="row spread"><span><b><?= h($s['name']) ?></b>　<span class="small muted"><?= h($s['email']) ?></span></span>
    <?php if ((int)$s['id'] !== (int)$me['id']): ?><form method="post" onsubmit="return confirm('<?= h($s['name']) ?> さんを削除しますか？')"><input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="do" value="del"><input type="hidden" name="id" value="<?= (int)$s['id'] ?>"><button class="btn small danger">削除</button></form><?php endif; ?></div>
  <?php endforeach; ?>
</div>
<?php
$inConfig = (string)ANTHROPIC_API_KEY !== '';
$k = ai_key();
?>
<h2>ナビ子（Claude API）のキー</h2>
<div class="card">
  <p class="small">今の状態：<?php if ($k === ''): ?><b class="err">まだ入っていません</b>（ナビ子・ナビ子様は使えません。ほかの機能は使えます）<?php else: ?><b>入っています</b>（末尾 …<?= h(substr($k, -4)) ?>）<?= $inConfig ? '　※ config.php に書いてあります' : '' ?><?php endif; ?></p>
  <?php if (!$inConfig): ?>
  <form method="post">
    <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="do" value="aikey">
    <label>APIキー（Claude Console で作った sk-ant- で始まる文字列）<input name="key" type="password" autocomplete="off" required></label>
    <button class="btn primary"><?= $k === '' ? '保存する' : '入れ替える' ?></button>
  </form>
  <?php endif; ?>
  <?php if ($k !== ''): ?>
  <div class="row">
    <form method="post"><input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="do" value="aitest"><button class="btn">つながるか試す</button></form>
    <?php if (!$inConfig): ?><form method="post" onsubmit="return confirm('保存したAPIキーを消しますか？')"><input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="do" value="aikey_del"><button class="btn small danger">キーを消す</button></form><?php endif; ?>
  </div>
  <?php endif; ?>
  <p class="small muted">キーはサーバーの保存フォルダにだけ置き、画面やメールには出しません。キーが漏れたかもしれないときは、Claude Console でそのキーを無効にして、新しいキーを入れ直してください。</p>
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
