<?php
// 初回だけ使う設定画面：テーブルを作り、制作側の管理者アカウントを作る。
// 終わったら、このファイルはサーバーから削除してください。
require __DIR__ . '/inc/bootstrap.php';

$schema = [
"CREATE TABLE IF NOT EXISTS admins (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
"CREATE TABLE IF NOT EXISTS clients (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  emails VARCHAR(1000) NOT NULL,
  token VARCHAR(64) NOT NULL UNIQUE,
  passcode_hash VARCHAR(255) NOT NULL,
  fail_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
"CREATE TABLE IF NOT EXISTS projects (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  contact_emails VARCHAR(1000) NOT NULL DEFAULT '',
  archived TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  INDEX (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
"CREATE TABLE IF NOT EXISTS boards (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  round_no INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  created_at DATETIME NOT NULL,
  published_at DATETIME NULL,
  submitted_at DATETIME NULL,
  INDEX (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
"CREATE TABLE IF NOT EXISTS cuts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  board_id INT NOT NULL,
  no INT NOT NULL,
  image_path VARCHAR(255) NULL,
  narration TEXT NOT NULL,
  INDEX (board_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
"CREATE TABLE IF NOT EXISTS cut_reviews (
  cut_id INT PRIMARY KEY,
  needs_fix TINYINT NOT NULL DEFAULT 0,
  comment TEXT NULL,
  narration_edit TEXT NULL,
  reviewer_name VARCHAR(100) NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
"CREATE TABLE IF NOT EXISTS messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  sender VARCHAR(10) NOT NULL,
  sender_name VARCHAR(100) NOT NULL,
  body TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
"CREATE TABLE IF NOT EXISTS videos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  path VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
"CREATE TABLE IF NOT EXISTS video_comments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  video_id INT NOT NULL,
  sender VARCHAR(10) NOT NULL,
  sender_name VARCHAR(100) NOT NULL,
  t_sec DOUBLE NOT NULL,
  body TEXT NOT NULL,
  resolved TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  INDEX (video_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
];

$msg = '';
foreach ($schema as $sql) db()->exec($sql);
$hasAdmin = (int)q('SELECT COUNT(*) c FROM admins')->fetch()['c'] > 0;

if (!$hasAdmin && $_SERVER['REQUEST_METHOD'] === 'POST') {
    check_csrf();
    $email = trim($_POST['email'] ?? '');
    $name = trim($_POST['name'] ?? '');
    $pw = $_POST['password'] ?? '';
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $name === '' || strlen($pw) < 10) {
        $msg = 'メールアドレス・名前を入れ、パスワードは10文字以上にしてください。';
    } else {
        q('INSERT INTO admins (email,name,password_hash,created_at) VALUES (?,?,?,NOW())', [$email, $name, password_hash($pw, PASSWORD_DEFAULT)]);
        $hasAdmin = true;
    }
}
@mkdir(STORAGE_DIR, 0750, true);
@mkdir(storage_path('tmp'), 0750, true);
?><!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>初期設定</title><link rel="stylesheet" href="assets/app.css"></head><body class="admin">
<main class="narrow">
<h1>お客様ポータル 初期設定</h1>
<?php if ($hasAdmin): ?>
  <p class="ok">設定は完了しています。<strong>この install.php をサーバーから削除してください。</strong></p>
  <p><a class="btn" href="admin/index.php">管理画面へ</a></p>
  <p class="small">保存フォルダ：<?= h(STORAGE_DIR) ?>（<?= is_writable(STORAGE_DIR) ? '書き込みOK' : '<b class="err">書き込みできません。パーミッションを確認してください</b>' ?>）</p>
<?php else: ?>
  <p>テーブルを作成しました。最初の管理者（制作側）のアカウントを作ってください。</p>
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
