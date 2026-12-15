<?php
// ナビ子様の学習コーナー（過去の絵コンテ・素材・赤入れ・ルール）
require dirname(__DIR__) . '/inc/bootstrap.php';
require dirname(__DIR__) . '/inc/shell.php';
$me = require_staff_page();
$names = array_column(q('SELECT name FROM hospitals ORDER BY name')->fetchAll(), 'name');
page_start('ナビ子様の学習コーナー', 'admin', h(COMPANY_NAME) . '｜' . h(SERVICE_NAME) . ' 映像制作ダッシュボード', '<a href="index.php">← 病院の一覧</a>　' . h($me['name']));
echo '<main id="app"><div id="learn"></div></main>';
echo '<script>window.BOOT = ' . boot_json(['role' => 'staff', 'base' => BASE_URL, 'api' => BASE_URL . '/api.php', 'ai' => BASE_URL . '/ai.php', 'csrf' => csrf_token(), 'me' => $me['name'], 'aiOff' => ANTHROPIC_API_KEY === '', 'hospitalNames' => $names]) . ';</script>';
scripts(true);
?>
<script>
(function () {
  let rd = null;
  try { rd = JSON.parse(sessionStorage.getItem('learnRedlines') || 'null'); sessionStorage.removeItem('learnRedlines'); } catch (e) {}
  if (window.TOOL) window.TOOL.mount(document.getElementById('learn'), { projectId: null, hospital: '', title: '', view: 'learn', hospitalNames: window.BOOT.hospitalNames, redlines: rd });
})();
</script>
</body></html>
