<?php
// テーブルの定義。install.php が使う（何度実行しても大丈夫）
function schema_sql(): array
{
    $t = ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4';
    return [
"CREATE TABLE IF NOT EXISTS staff (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  fail_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  created_at DATETIME NOT NULL
)$t",
// 病院：病院ごとのURL（token）と暗証番号（ハッシュで保存）
"CREATE TABLE IF NOT EXISTS hospitals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  rep VARCHAR(100) NOT NULL DEFAULT '',
  emails VARCHAR(1000) NOT NULL DEFAULT '',
  token VARCHAR(64) NOT NULL UNIQUE,
  pass_hash VARCHAR(255) NOT NULL,
  fail_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  ai_day DATE NULL,
  ai_count INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL
)$t",
// 絵コンテ（稿）。kind：NULL=通常、check=修正版、revision=完成後の修正依頼
"CREATE TABLE IF NOT EXISTS boards (
  id INT AUTO_INCREMENT PRIMARY KEY,
  hospital_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  round_no INT NOT NULL,
  kind VARCHAR(20) NULL,
  base_id INT NULL,
  tool_id VARCHAR(80) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  scope MEDIUMTEXT NULL,
  created_at DATETIME NOT NULL,
  published_at DATETIME NULL,
  submitted_at DATETIME NULL,
  final_at DATETIME NULL,
  INDEX (hospital_id)
)$t",
// カットと、病院の赤入れ
"CREATE TABLE IF NOT EXISTS cuts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  board_id INT NOT NULL,
  no INT NOT NULL,
  image_path VARCHAR(255) NULL,
  narration TEXT NOT NULL,
  needs_fix TINYINT NOT NULL DEFAULT 0,
  ok TINYINT NOT NULL DEFAULT 0,
  hold TINYINT NOT NULL DEFAULT 0,
  comment TEXT NULL,
  narration_edit TEXT NULL,
  reviewer_name VARCHAR(100) NULL,
  updated_at DATETIME NULL,
  changed TINYINT NOT NULL DEFAULT 0,
  prev_narration TEXT NULL,
  request TEXT NULL,
  done TINYINT NOT NULL DEFAULT 0,
  INDEX (board_id)
)$t",
// 病院がカットにつけた参考資料
"CREATE TABLE IF NOT EXISTS cut_files (
  id VARCHAR(40) PRIMARY KEY,
  cut_id INT NOT NULL,
  name VARCHAR(255) NOT NULL,
  size INT NOT NULL,
  type VARCHAR(120) NOT NULL,
  path VARCHAR(255) NOT NULL,
  by_name VARCHAR(100) NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX (cut_id)
)$t",
"CREATE TABLE IF NOT EXISTS messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  hospital_id INT NOT NULL,
  sender VARCHAR(10) NOT NULL,
  sender_name VARCHAR(100) NOT NULL,
  body TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX (hospital_id)
)$t",
"CREATE TABLE IF NOT EXISTS videos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  hospital_id INT NOT NULL,
  program VARCHAR(200) NOT NULL DEFAULT '',
  title VARCHAR(200) NOT NULL,
  path VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX (hospital_id)
)$t",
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
)$t",
// 絵コンテ作成ツールのデータ（絵コンテ・ルール・素材・過去の絵コンテ・学習）。path は「種類/ID」
"CREATE TABLE IF NOT EXISTS tool_docs (
  path VARCHAR(200) PRIMARY KEY,
  coll VARCHAR(40) NOT NULL,
  data LONGTEXT NULL,
  deleted TINYINT NOT NULL DEFAULT 0,
  updated_at DATETIME(6) NOT NULL,
  INDEX (coll),
  INDEX (updated_at)
)$t",
// 絵コンテ作成ツールの画像
"CREATE TABLE IF NOT EXISTS tool_assets (
  id VARCHAR(40) PRIMARY KEY,
  path VARCHAR(255) NOT NULL,
  mime VARCHAR(60) NOT NULL,
  size INT NOT NULL,
  staff_id INT NULL,
  created_at DATETIME NOT NULL
)$t",
// AIを使った記録（費用の確認用）
"CREATE TABLE IF NOT EXISTS ai_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  at DATETIME NOT NULL,
  role VARCHAR(10) NOT NULL,
  staff_id INT NULL,
  hospital_id INT NULL,
  model VARCHAR(60) NOT NULL,
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  status VARCHAR(40) NOT NULL,
  INDEX (at)
)$t",
    ];
}
