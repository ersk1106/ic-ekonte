<?php
// 制作側：ログイン・病院と案件の一覧・作成・スタッフ追加
require dirname(__DIR__) . '/inc/bootstrap.php';

$err = ''; $notice = ''; $created = null;

if (!admin_id()) {
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        check_csrf();
        $a = q('SELECT * FROM admins WHERE email=?', [trim($_POST['email'] ?? '')])->fetch();
        if ($a && password_verify($_POST['password'] ?? '', $a['password_hash'])) {
            session_regenerate_id(true);
            $_SESSION['admin_id'] = (int)$a['id'];
            header('Location: index.php'); exit;
        }
        sleep(2);
        $err = 'メールアドレスかパスワードが違います。';
    }
    ?><!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>管理画面ログイン</title><link rel="stylesheet" href="../assets/app.css"></head><body class="admin">
<main class="narrow"><h1><?= h(COMPANY_NAME) ?> お客様ポータル 管理画面</h1>
<?php if ($err): ?><p class="err"><?= h($err) ?></p><?php endif; ?>
<form method="post" class="card"><input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>">
<label>メールアドレス<input name="email" type="email" required autofocus></label>
<label>パスワード<input name="password" type="password" required></label>
<button class="btn primary">ログイン</button></form></main></body></html><?php
    exit;
}

$me = require_admin();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    check_csrf();
    $act = $_POST['act'] ?? '';
    if ($act === 'create_client') {
        $name = trim($_POST['name'] ?? ''); $emails = parse_emails((string)($_POST['emails'] ?? ''));
        if ($name === '' || !$emails) $err = '病院名と、正しいメールアドレスを入れてください。';
        else {
            $pass = (string)random_int(100000, 999999);
            q('INSERT INTO clients (name,emails,token,passcode_hash,created_at) VALUES (?,?,?,?,NOW())', [$name, implode(',', $emails), rand_token(24), password_hash($pass, PASSWORD_DEFAULT)]);
            $created = ['id' => (int)db()->lastInsertId(), 'pass' => $pass, 'name' => $name];
        }
    } elseif ($act === 'create_project') {
        $cid = (int)($_POST['client_id'] ?? 0); $title = trim($_POST['title'] ?? '');
        $emails = parse_emails((string)($_POST['contact_emails'] ?? ''));
        if (!q('SELECT id FROM clients WHERE id=?', [$cid])->fetch() || $title === '' || $emails === null) $err = '病院を選び、動画の名前を入れてください（担当者メールは任意）。';
        else {
            q('INSERT INTO projects (client_id,title,contact_emails,created_at) VALUES (?,?,?,NOW())', [$cid, $title, implode(',', $emails)]);
            header('Location: project.php?id=' . db()->lastInsertId()); exit;
        }
    } elseif ($act === 'add_staff') {
        $email = trim($_POST['email'] ?? ''); $name = trim($_POST['name'] ?? ''); $pw = $_POST['password'] ?? '';
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $name === '' || strlen($pw) < 10) $err = 'スタッフ追加：メール・名前・10文字以上のパスワードが必要です。';
        elseif (q('SELECT id FROM admins WHERE email=?', [$email])->fetch()) $err = 'そのメールアドレスは登録済みです。';
        else { q('INSERT INTO admins (email,name,password_hash,created_at) VALUES (?,?,?,NOW())', [$email, $name, password_hash($pw, PASSWORD_DEFAULT)]); $notice = "スタッフ「{$name}」を追加しました。"; }
    } elseif ($act === 'archive') {
        q('UPDATE projects SET archived=1-archived WHERE id=?', [(int)$_POST['id']]);
    }
}

$showArchived = !empty($_GET['archived']);
$clients = q('SELECT * FROM clients ORDER BY name')->fetchAll();
$rows = q("SELECT p.*,
  (SELECT status FROM boards b WHERE b.project_id=p.id ORDER BY round_no DESC LIMIT 1) AS last_status,
  (SELECT MAX(round_no) FROM boards b WHERE b.project_id=p.id) AS rounds,
  (SELECT sender FROM messages m WHERE m.project_id=p.id ORDER BY id DESC LIMIT 1) AS last_sender,
  (SELECT MAX(created_at) FROM messages m WHERE m.project_id=p.id) AS last_msg_at,
  (SELECT COUNT(*) FROM video_comments vc JOIN videos v ON v.id=vc.video_id WHERE v.project_id=p.id AND vc.sender='client' AND vc.resolved=0) AS open_vc
  FROM projects p WHERE archived=? ORDER BY p.id DESC", [$showArchived ? 1 : 0])->fetchAll();
$byClient = [];
foreach ($rows as $r) $byClient[$r['client_id']][] = $r;
$label = ['draft' => '下書き', 'published' => 'お客様確認中', 'submitted' => '赤入れが届きました'];
?><!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>案件一覧</title><link rel="stylesheet" href="../assets/app.css"></head><body class="admin">
<header class="bar"><b><?= h(COMPANY_NAME) ?> お客様ポータル 管理画面</b><span><?= h($me['name']) ?>　<a href="logout.php">ログアウト</a></span></header>
<main>
<?php if ($err): ?><p class="err"><?= h($err) ?></p><?php endif; ?>
<?php if ($notice): ?><p class="ok"><?= h($notice) ?></p><?php endif; ?>
<?php if ($created): ?>
  <div class="card highlight">
    <h2>「<?= h($created['name']) ?>」を登録しました</h2>
    <p>病院の暗証番号：<span class="passcode"><?= h($created['pass']) ?></span></p>
    <p class="small">暗証番号はこの画面でしか表示されません。<b>メールには載せず、電話など別の方法で病院のご担当者に伝えてください。</b>この番号で、病院の動画すべての確認ページに入れます。忘れた場合は病院の画面で再発行できます。</p>
    <a class="btn" href="client.php?id=<?= $created['id'] ?>">病院の画面を開く</a>
  </div>
<?php endif; ?>

<h1>病院と動画案件<?= $showArchived ? '（アーカイブ）' : '' ?></h1>
<p><a href="?archived=<?= $showArchived ? 0 : 1 ?>"><?= $showArchived ? '← 進行中の案件へ' : 'アーカイブした案件を見る' ?></a></p>

<?php foreach ($clients as $c): if ($showArchived && empty($byClient[$c['id']])) continue; ?>
<section class="card">
  <div class="row spread"><h2 class="m0"><a href="client.php?id=<?= $c['id'] ?>"><?= h($c['name']) ?></a></h2><a class="btn small" href="client.php?id=<?= $c['id'] ?>">病院の設定・URL・暗証番号</a></div>
  <table class="list">
  <tr><th>動画</th><th>絵コンテ</th><th>メッセージ</th><th>動画コメント</th><th></th></tr>
  <?php foreach ($byClient[$c['id']] ?? [] as $p): ?>
  <tr>
    <td><a href="project.php?id=<?= $p['id'] ?>"><b><?= h($p['title']) ?></b></a></td>
    <td><?php if ($p['rounds']): ?><span class="chip <?= h($p['last_status']) ?>">第<?= (int)$p['rounds'] ?>稿：<?= h($label[$p['last_status']] ?? '') ?></span><?php else: ?><span class="muted">未アップロード</span><?php endif; ?></td>
    <td><?= $p['last_sender'] === 'client' ? '<span class="chip submitted">返信待ち</span> ' : '' ?><span class="small muted"><?= h(substr((string)$p['last_msg_at'], 0, 16)) ?></span></td>
    <td><?= $p['open_vc'] ? '<span class="chip submitted">未対応 ' . (int)$p['open_vc'] . '件</span>' : '' ?></td>
    <td><form method="post" class="inline"><input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="act" value="archive"><input type="hidden" name="id" value="<?= $p['id'] ?>"><button class="btn small"><?= $showArchived ? '戻す' : 'アーカイブ' ?></button></form></td>
  </tr>
  <?php endforeach; if (empty($byClient[$c['id']])): ?><tr><td colspan="5" class="muted">案件はありません。</td></tr><?php endif; ?>
  </table>
</section>
<?php endforeach; if (!$clients): ?><p class="muted">まず下の「病院を登録」から始めてください。</p><?php endif; ?>

<div class="cols">
<?php if ($clients): ?>
<form method="post" class="card"><h2>新しい動画案件</h2>
  <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="act" value="create_project">
  <label>病院<select name="client_id" required><?php foreach ($clients as $c): ?><option value="<?= $c['id'] ?>"><?= h($c['name']) ?></option><?php endforeach; ?></select></label>
  <label>動画の名前<input name="title" placeholder="例：入院案内" required></label>
  <label>この動画の担当者メール（任意・複数はカンマ区切り）<input name="contact_emails" placeholder="例：nyuin@hospital.example.jp"></label>
  <p class="small muted">お知らせメールは、病院の代表アドレスと、ここに入れた担当者の両方に届きます。</p>
  <button class="btn primary">作成</button>
</form>
<?php endif; ?>
<form method="post" class="card"><h2>病院を登録</h2>
  <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="act" value="create_client">
  <label>病院名<input name="name" placeholder="例：〇〇病院" required></label>
  <label>代表のメールアドレス（複数はカンマ区切り）<input name="emails" required></label>
  <button class="btn primary">登録（暗証番号を発行）</button>
</form>
<form method="post" class="card"><h2>制作スタッフを追加</h2>
  <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>"><input type="hidden" name="act" value="add_staff">
  <label>お名前<input name="name" required></label>
  <label>メールアドレス<input name="email" type="email" required></label>
  <label>パスワード（10文字以上）<input name="password" type="password" minlength="10" required></label>
  <button class="btn">追加</button>
</form>
</div>
</main></body></html>
