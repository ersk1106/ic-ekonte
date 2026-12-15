<?php
// 病院（お客様）の入口：病院ごとのURL＋暗証番号 → 動画案件の一覧 → 各案件
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/shell.php';

$token = (string)($_GET['t'] ?? '');
$c = $token !== '' ? q('SELECT * FROM clients WHERE token=?', [$token])->fetch() : null;
if (!$c) { http_response_code(404); exit('このページは見つかりません。URLをご確認ください。'); }
$cid = (int)$c['id'];
$self = 'c.php?t=' . rawurlencode($token);

// ---- 暗証番号 ----
$err = '';
if (!client_logged_in($cid) && $_SERVER['REQUEST_METHOD'] === 'POST') {
    check_csrf();
    $locked = $c['locked_until'] && strtotime($c['locked_until']) > time();
    if ($locked) {
        $err = '暗証番号を続けて間違えたため、しばらく入れません。15分ほどしてからお試しください。';
    } elseif (password_verify(preg_replace('/\D/', '', mb_convert_kana((string)($_POST['pass'] ?? ''), 'n')), $c['passcode_hash'])) {
        q('UPDATE clients SET fail_count=0, locked_until=NULL WHERE id=?', [$cid]);
        session_regenerate_id(true);
        $_SESSION['client_org'][$cid] = true;
        $go = (int)($_GET['p'] ?? 0);
        header('Location: ' . $self . ($go ? '&p=' . $go : '')); exit;
    } else {
        $fails = (int)$c['fail_count'] + 1;
        if ($fails >= 5) q('UPDATE clients SET fail_count=0, locked_until=DATE_ADD(NOW(), INTERVAL 15 MINUTE) WHERE id=?', [$cid]);
        else q('UPDATE clients SET fail_count=? WHERE id=?', [$fails, $cid]);
        sleep(1);
        $err = $fails >= 5 ? '暗証番号を続けて間違えたため、15分ほど入れません。' : '暗証番号が違います。もう一度お試しください。';
    }
}

function page_head(string $title): void
{
    ?><!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title><?= h($title) ?></title><link rel="stylesheet" href="assets/app.css"></head>
<body class="client"><header class="bar"><b><?= h(COMPANY_NAME) ?></b></header><?php
}

if (!client_logged_in($cid)) {
    page_head($c['name']); ?>
<main class="narrow gate">
  <h1><?= h($c['name']) ?> 様</h1>
  <p>動画制作のご確認ページです。お知らせした<b>暗証番号（6けたの数字）</b>を入れて「開く」を押してください。</p>
  <?php if ($err): ?><p class="err"><?= h($err) ?></p><?php endif; ?>
  <form method="post" class="card">
    <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>">
    <input class="pass-input" name="pass" inputmode="numeric" autocomplete="one-time-code" maxlength="12" placeholder="000000" required autofocus>
    <button class="btn primary big">開く</button>
  </form>
  <p class="small muted">暗証番号がわからないときは、<?= h(COMPANY_NAME) ?>の担当者までお問い合わせください。</p>
</main></body></html><?php
    exit;
}

// ---- 案件を開く ----
$pid = (int)($_GET['p'] ?? 0);
if ($pid) {
    $p = load_project($pid);
    if (!$p || (int)$p['client_id'] !== $cid || $p['archived']) { http_response_code(404); exit('この動画のページは見つかりません。'); }
    render_shell($p, 'client', 'assets', '<a href="' . h($self) . '">← 動画の一覧へ</a>');
    exit;
}

// ---- 病院の動画一覧 ----
$projects = q("SELECT p.*,
  (SELECT status FROM boards b WHERE b.project_id=p.id AND b.status<>'draft' ORDER BY round_no DESC LIMIT 1) AS board_status,
  (SELECT round_no FROM boards b WHERE b.project_id=p.id AND b.status<>'draft' ORDER BY round_no DESC LIMIT 1) AS board_round,
  (SELECT COUNT(*) FROM videos v WHERE v.project_id=p.id) AS video_count,
  (SELECT sender FROM messages m WHERE m.project_id=p.id ORDER BY id DESC LIMIT 1) AS last_sender,
  (SELECT MAX(created_at) FROM messages m WHERE m.project_id=p.id) AS last_msg_at
  FROM projects p WHERE p.client_id=? AND p.archived=0 ORDER BY p.id DESC", [$cid])->fetchAll();
page_head($c['name']); ?>
<main>
  <h1><?= h($c['name']) ?> 様</h1>
  <p>ご依頼いただいている動画の一覧です。確認したい動画を押してください。</p>
  <div class="plist">
  <?php foreach ($projects as $p):
      $todo = $p['board_status'] === 'published';
      $reply = $p['last_sender'] === 'staff'; ?>
    <a class="pcard<?= $todo ? ' todo' : '' ?>" href="<?= h($self . '&p=' . $p['id']) ?>">
      <span class="ptitle"><?= h($p['title']) ?></span>
      <span class="pchips">
        <?php if ($todo): ?><span class="chip published">絵コンテ第<?= (int)$p['board_round'] ?>稿：ご確認ください</span>
        <?php elseif ($p['board_status'] === 'submitted'): ?><span class="chip submitted">第<?= (int)$p['board_round'] ?>稿：赤入れ送信済み</span>
        <?php else: ?><span class="chip">準備中</span><?php endif; ?>
        <?php if ($p['video_count']): ?><span class="chip">動画 <?= (int)$p['video_count'] ?>本</span><?php endif; ?>
        <?php if ($reply): ?><span class="chip published">制作会社からメッセージあり</span><?php endif; ?>
      </span>
      <span class="pgo">開く ›</span>
    </a>
  <?php endforeach; if (!$projects): ?>
    <p class="muted big-note">現在、確認していただく動画はありません。</p>
  <?php endif; ?>
  </div>
</main></body></html>
