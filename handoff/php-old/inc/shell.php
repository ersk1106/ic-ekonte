<?php
// お客様画面・制作画面で共通の画面枠。中身は assets/app.js が描く。
function render_shell(array $p, string $role, string $assetBase, string $headerRight = ''): void
{
    $boot = [
        'role' => $role,
        'pid' => (int)$p['id'],
        'api' => BASE_URL . '/api.php',
        'file' => BASE_URL . '/file.php',
        'csrf' => csrf_token(),
        'company' => COMPANY_NAME,
        'title' => $p['title'],
        'client' => $p['client_name'],
    ];
    ?><!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title><?= h($p['title']) ?></title><link rel="stylesheet" href="<?= h($assetBase) ?>/app.css"></head>
<body class="<?= $role === 'staff' ? 'admin' : 'client' ?>">
<header class="bar"><b><?= h(COMPANY_NAME) ?><?= $role === 'staff' ? ' 管理画面' : '' ?></b><span><?= $headerRight ?></span></header>
<main id="app"><p class="muted">読み込み中…</p></main>
<script>window.BOOT = <?= json_encode($boot, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>;</script>
<script src="<?= h($assetBase) ?>/app.js"></script>
</body></html><?php
}
