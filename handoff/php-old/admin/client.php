<?php
// 制作側：病院ごとの設定（URL・暗証番号・代表メール）
require dirname(__DIR__) . '/inc/bootstrap.php';
$me = require_admin();
$c = q('SELECT * FROM clients WHERE id=?', [(int)($_GET['id'] ?? 0)])->fetch();
if (!$c) { http_response_code(404); exit('病院が見つかりません。'); }

$err = ''; $notice = ''; $newPass = null;
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    check_csrf();
    $act = $_POST['act'] ?? '';
    if ($act === 'update') {
        $name = trim($_POST['name'] ?? ''); $emails = parse_emails((string)($_POST['emails'] ?? ''));
        if ($name === '' || !$emails) $err = '病院名と、正しいメールアドレスを入れてください。';
        else { q('UPDATE clients SET name=?, emails=? WHERE id=?', [$name, implode(',', $emails), $c['id']]); $notice = '保存しました。'; }
    } elseif ($act === 'reset_pass') {
        $newPass = (string)random_int(100000, 999999);
        q('UPDATE clients SET passcode_hash=?, fail_count=0, locked_until=NULL WHERE id=?', [password_hash($newPass, PASSWORD_DEFAULT), $c['id']]);
    } elseif ($act === 'reset_url') {
        q('UPDATE clients SET token=? WHERE id=?', [rand_token(24), $c['id']]);
        $notice = 'URLを作り直しました。前のURLは使えなくなりました。新しいURLを病院に伝えてください。';
    }
    $c = q('SELECT * FROM clients WHERE id=?', [$c['id']])->fetch();
}
$projects = q('SELECT id,title,archived FROM projects WHERE client_id=? ORDER BY id DESC', [$c['id']])->fetchAll();
$url = client_url($c['token']);
$locked = $c['locked_until'] && strtotime($c['locked_until']) > time();
?><!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title><?= h($c['name']) ?></title><link rel="stylesheet" href="../assets/app.css"></head><body class="admin">
<header class="bar"><b><?= h(COMPANY_NAME) ?> お客様ポータル 管理画面</b><span><a href="index.php">案件一覧</a>　<?= h($me['name']) ?>　<a href="logout.php">ログアウト</a></span></header>
<main>
<?php if ($err): ?><p class="err"><?= h($err) ?></p><?php endif; ?>
<?php if ($notice): ?><p class="ok"><?= h($notice) ?></p><?php endif; ?>
<h1><?= h($c['name']) ?></h1>

<section class="card">
  <h2>病院用のURL</h2>
  <div class="row"><input class="mono" value="<?= h($url) ?>" readonly onclick="this.select()"></div>
  <p class="small muted">この1つのURLから、病院の動画すべての確認ページに入れます。絵コンテを公開するときのお知らせメールには、各動画を直接開くURLが自動で入ります。</p>
</section>

<section class="card">
  <h2>暗証番号</h2>
  <?php if ($newPass): ?><p>新しい暗証番号：<span class="passcode"><?= h($newPass) ?></span></p><p class="small"><b>この画面でしか表示されません。</b>電話など、メール以外の方法で病院に伝えてください。</p><?php endif; ?>
  <?php if ($locked): ?><p class="err">現在、暗証番号の入力ミスでロック中です（<?= h(substr($c['locked_until'], 11, 5)) ?>まで）。再発行するとロックも解除されます。</p><?php endif; ?>
  <form method="post" class="inline" onsubmit="return confirm('暗証番号を新しく発行しますか？（前の番号は使えなくなります）')">
    <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="act" value="reset_pass">
    <button class="btn">暗証番号を再発行</button></form>
  <form method="post" class="inline" onsubmit="return confirm('URLを作り直しますか？前のURLは使えなくなります。')">
    <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="act" value="reset_url">
    <button class="btn danger">URLを作り直す（URLが漏れたときなど）</button></form>
</section>

<form method="post" class="card">
  <h2>病院の情報</h2>
  <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="act" value="update">
  <label>病院名<input name="name" value="<?= h($c['name']) ?>" required></label>
  <label>代表のメールアドレス（すべての動画のお知らせが届きます。複数はカンマ区切り）<input name="emails" value="<?= h($c['emails']) ?>" required></label>
  <button class="btn primary">保存</button>
</form>

<section class="card">
  <h2>この病院の動画</h2>
  <ul><?php foreach ($projects as $p): ?><li><a href="project.php?id=<?= $p['id'] ?>"><?= h($p['title']) ?></a><?= $p['archived'] ? '（アーカイブ）' : '' ?></li><?php endforeach; ?></ul>
  <?php if (!$projects): ?><p class="muted">まだありません。案件一覧の「新しい動画案件」から作れます。</p><?php endif; ?>
</section>
</main></body></html>
