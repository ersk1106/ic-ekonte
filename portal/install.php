<?php
// 初回だけ使う設定画面：テーブルを作り、最初のスタッフのアカウントを作る。
// 終わったら、このファイルはサーバーから削除してください。
if (!file_exists(__DIR__ . '/config.php')) { require __DIR__ . '/inc/setup_wizard.php'; exit; }
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/schema.php';

$msg = '';
foreach (schema_sql() as $sql) db()->exec($sql);
$has = (int)q('SELECT COUNT(*) c FROM staff')->fetch()['c'] > 0;

if (!$has && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $t = $_POST['csrf'] ?? '';
    if (!is_string($t) || !hash_equals(csrf_token(), $t)) exit('ページを再読み込みしてください。');
    $email = trim((string)($_POST['email'] ?? ''));
    $name = trim((string)($_POST['name'] ?? ''));
    $pw = (string)($_POST['password'] ?? '');
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $name === '' || strlen($pw) < 10) {
        $msg = 'メールアドレス・名前を入れ、パスワードは10文字以上にしてください。';
    } else {
        q('INSERT INTO staff (email,name,password_hash,created_at) VALUES (?,?,?,?)', [$email, $name, password_hash($pw, PASSWORD_DEFAULT), now()]);
        $has = true;
    }
}
@mkdir(STORAGE_DIR, 0750, true);
@mkdir(storage_path('tmp'), 0750, true);
// 最初の「御社の絵コンテルール」（前任者が作ったもの）を入れる
$seed = __DIR__ . '/inc/seed_rules.json';
if (is_file($seed) && !q("SELECT path FROM tool_docs WHERE path='config/rules'")->fetch()) {
    $j = json_decode((string)file_get_contents($seed), true);
    if (is_array($j) && isset($j['data'])) q("INSERT INTO tool_docs (path,coll,data,deleted,updated_at) VALUES ('config/rules','config',?,0,NOW(6))", [json_encode($j['data'], JSON_UNESCAPED_UNICODE)]);
}
page_start('初期設定（2/2）', 'admin', h(COMPANY_NAME) . '｜' . h(SERVICE_NAME) . ' 映像制作ダッシュボード');
?>
<main class="narrow">
<h1>初期設定（2/2）：最初のスタッフ</h1>
<?php if ($has): ?>
  <p class="ok">設定は完了しています。<strong>この install.php をサーバーから削除してください。</strong></p>
  <p><a class="btn" href="admin/index.php">ダッシュボードへ</a></p>
  <p class="small">保存フォルダ：<?= h(STORAGE_DIR) ?>（<?= is_writable(STORAGE_DIR) ? '書き込みOK' : '<b class="err">書き込みできません。パーミッションを確認してください</b>' ?>）</p>
  <p class="small">ナビ子様（Claude API）：<?= ai_key() !== '' ? 'APIキーが入っています' : '<b class="err">APIキーはまだです（あとで、ダッシュボードの「スタッフ・設定」から入れられます）</b>' ?></p>
  <p class="small">PHP：<?= h(PHP_VERSION) ?>（8.1以上が必要）／アップロードの上限 post_max_size：<?= h(ini_get('post_max_size')) ?>（40M以上を推奨）</p>
<?php else: ?>
  <p>テーブルを作成しました。最初のスタッフ（営業・制作）のアカウントを作ってください。</p>
  <?php if ($msg): ?><p class="err"><?= h($msg) ?></p><?php endif; ?>
  <form method="post" class="card">
    <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>">
    <label>お名前<input name="name" required></label>
    <label>メールアドレス（ログインID）<input name="email" type="email" required></label>
    <label>パスワード（10文字以上）<input name="password" type="password" minlength="10" required></label>
    <button class="btn primary">作成する</button>
  </form>
<?php endif; ?>
</main></body></html>
