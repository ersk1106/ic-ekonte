<?php
// 設置用：同じフォルダに置いた icnavi-portal.zip をサーバーの上で展開する（ファイルを1つずつアップロードしなくて済むように）。
// 展開が終わると、このファイルと ZIP は自動で消えます。
declare(strict_types=1);
$zip = __DIR__ . '/icnavi-portal.zip';
$e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
$out = ''; $ok = false;
if (!is_file($zip)) $out = 'icnavi-portal.zip が見つかりません。この unzip.php と同じフォルダにアップロードしてください。';
elseif (!class_exists('ZipArchive')) $out = 'このサーバーでは展開できません（ZipArchive がありません）。パソコンで展開してから、icnavi フォルダをアップロードしてください。';
elseif ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $z = new ZipArchive();
    if ($z->open($zip) !== true) $out = 'ZIPを開けませんでした。アップロードし直してください。';
    else {
        $bad = false;
        for ($i = 0; $i < $z->numFiles; $i++) { $n = (string)$z->getNameIndex($i); if (strpos($n, 'icnavi/') !== 0 || strpos($n, '..') !== false) { $bad = true; break; } }
        if ($bad) $out = 'ZIPの中身が想定と違うため、展開しませんでした。';
        elseif (!$z->extractTo(__DIR__)) $out = '展開に失敗しました（容量・書き込みの権限を確認してください）。';
        else { $ok = true; $out = $z->numFiles . '個のファイルを展開しました。'; }
        $z->close();
        if ($ok) { @unlink($zip); @unlink(__FILE__); }
    }
}
$dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
?><!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>展開</title>
<style>body{font-family:sans-serif;max-width:640px;margin:40px auto;padding:0 16px;line-height:1.7}button,a.b{font-size:18px;padding:10px 20px;background:#1f5eff;color:#fff;border:0;border-radius:8px;text-decoration:none;display:inline-block}.err{color:#c92a2a}</style></head><body>
<h1>ICナビ ダッシュボードの展開</h1>
<?php if ($ok): ?>
  <p><?= $e($out) ?> この unzip.php と ZIP は消しました。</p>
  <p><a class="b" href="<?= $e($dir) ?>/icnavi/install.php">初期設定へ進む</a></p>
<?php else: ?>
  <?php if ($out): ?><p class="err"><?= $e($out) ?></p><?php endif; ?>
  <p>同じフォルダの icnavi-portal.zip を展開して、icnavi フォルダを作ります。</p>
  <form method="post"><button>展開する</button></form>
<?php endif; ?>
</body></html>
