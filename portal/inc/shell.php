<?php
// 病院の画面（病院の方・制作側で共通）。中身は assets/app.js が描く。
function render_hospital(array $hp, string $role, string $headerRight): void
{
    $base = BASE_URL;
    $boot = [
        'role' => $role,
        'pid' => (int)$hp['id'],
        'base' => $base,
        'api' => $base . '/api.php',
        'file' => $base . '/file.php',
        'ai' => $base . '/ai.php',
        'csrf' => csrf_token(),
        'company' => COMPANY_NAME,
        'service' => SERVICE_NAME,
        'title' => '',
        'client' => $hp['name'],
        'learnUrl' => $base . '/admin/learn.php',
        'me' => $role === 'staff' ? (staff()['name'] ?? '') : '',
        'aiOff' => ANTHROPIC_API_KEY === '',
    ];
    $left = h(COMPANY_NAME) . '｜' . h(SERVICE_NAME) . ($role === 'staff' ? ' 映像制作ダッシュボード' : '');
    page_start($hp['name'], $role === 'staff' ? 'admin' : 'client', $left, $headerRight);
    echo '<main id="app"><p class="muted">読み込み中…</p></main>' . "\n";
    echo '<script>window.BOOT = ' . boot_json($boot) . ';</script>' . "\n";
    scripts($role === 'staff');
    echo '<script src="' . h($base) . '/assets/app.js?v=' . h(asset_ver()) . '"></script>' . "\n</body></html>";
}

// 絵コンテ作成ツールと、ナビ子（AI）につなぐ部品
function scripts(bool $withTool): void
{
    $b = h(BASE_URL); $v = h(asset_ver());
    echo "<script src=\"{$b}/assets/bridge.js?v={$v}\"></script>\n";
    if (!$withTool) return;
    echo "<script src=\"{$b}/vendor-js/jszip.min.js\"></script>\n<script src=\"{$b}/vendor-js/pdf.min.js\"></script>\n";
    echo "<script>if (window.pdfjsLib) { try { pdfjsLib.GlobalWorkerOptions.workerSrc = \"{$b}/vendor-js/pdf.worker.min.js\"; } catch (e) {} }</script>\n";
    echo "<script src=\"{$b}/assets/template.js?v={$v}\"></script>\n<script src=\"{$b}/assets/tool.js?v={$v}\"></script>\n";
}
