<?php
// 御社テンプレートの絵コンテxlsx（セル内画像）から、タイトル・カット番号・ナレーション・画像を取り出す。
// 戻り値：['title'=>..., 'cuts'=>[['no'=>1,'narration'=>'...','image'=>'相対パス or null'], ...]]

function xlsx_import(string $xlsxPath, string $destDir, string $destRel): array
{
    $z = new ZipArchive();
    if ($z->open($xlsxPath) !== true) throw new RuntimeException('Excelファイルを開けませんでした。');
    $read = function (string $name) use ($z): ?string {
        $s = $z->getFromName($name);
        return $s === false ? null : $s;
    };

    // 共有文字列
    $sst = [];
    if ($x = $read('xl/sharedStrings.xml')) {
        $doc = simplexml_load_string($x);
        foreach ($doc->si as $si) {
            $t = '';
            if (isset($si->t)) $t = (string)$si->t;
            foreach ($si->r as $r) $t .= (string)$r->t;
            $sst[] = $t;
        }
    }

    $sheet = $read('xl/worksheets/sheet1.xml');
    if ($sheet === null) throw new RuntimeException('シートが見つかりません。');
    $cells = [];
    preg_match_all('/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>(.*?)<\/c>)/s', $sheet, $m, PREG_SET_ORDER);
    foreach ($m as $c) {
        [$all, $col, $row, $attrs] = $c;
        $inner = $c[4] ?? '';
        $val = null;
        if (preg_match('/<v>([^<]*)<\/v>/', $inner, $v)) $val = html_entity_decode($v[1], ENT_QUOTES | ENT_XML1, 'UTF-8');
        if (strpos($attrs, 't="s"') !== false && $val !== null) $val = $sst[(int)$val] ?? '';
        elseif (strpos($attrs, 't="inlineStr"') !== false) {
            preg_match_all('/<t[^>]*>([^<]*)<\/t>/', $inner, $ts);
            $val = html_entity_decode(implode('', $ts[1]), ENT_QUOTES | ENT_XML1, 'UTF-8');
        }
        $vm = preg_match('/vm="(\d+)"/', $attrs, $vv) ? (int)$vv[1] : null;
        $cells[$col . $row] = [$val, $vm];
    }

    // セル内画像：vm → valueMetadata → futureMetadata(XLRICHVALUE) → rich value → rel → 画像ファイル
    $imgOfVm = [];
    $md = $read('xl/metadata.xml');
    $rv = $read('xl/richData/rdrichvalue.xml');
    $rel = $read('xl/richData/richValueRel.xml');
    $rels = $read('xl/richData/_rels/richValueRel.xml.rels');
    if ($md && $rv && $rel && $rels) {
        preg_match_all('/<rv [^>]*>(.*?)<\/rv>/s', $rv, $rvs);
        preg_match_all('/r:id="(rId\d+)"/', $rel, $rids);
        $tgt = [];
        preg_match_all('/<Relationship [^>]*\/>/', $rels, $items);
        foreach ($items[0] as $it) {
            if (preg_match('/Id="(rId\d+)"/', $it, $a) && preg_match('/Target="([^"]+)"/', $it, $b)) $tgt[$a[1]] = $b[1];
        }
        $vmPos = strpos($md, '<valueMetadata');
        preg_match_all('/<rc t="\d+" v="(\d+)"\/>/', $vmPos !== false ? substr($md, $vmPos) : '', $vmb);
        $fPos = strpos($md, '<futureMetadata name="XLRICHVALUE"');
        $fEnd = $fPos !== false ? strpos($md, '</futureMetadata>', $fPos) : false;
        preg_match_all('/rvb i="(\d+)"/', $fPos !== false ? substr($md, $fPos, $fEnd - $fPos) : '', $rvb);
        foreach ($vmb[1] as $k => $futIdx) {
            $rvIdx = $rvb[1][(int)$futIdx] ?? null;
            if ($rvIdx === null || !isset($rvs[1][(int)$rvIdx])) continue;
            if (!preg_match('/<v>(\d+)<\/v>/', $rvs[1][(int)$rvIdx], $relIdx)) continue;
            $rid = $rids[1][(int)$relIdx[1]] ?? null;
            if ($rid && isset($tgt[$rid])) $imgOfVm[$k + 1] = 'xl/' . str_replace('../', '', $tgt[$rid]);
        }
    }

    @mkdir($destDir, 0750, true);
    $cuts = [];
    for ($r = 8; $r < 2000; $r++) {
        $no = $cells['B' . $r][0] ?? null;
        if ($no === null || !preg_match('/^\d+$/', trim((string)$no))) {
            if ($r > 8 && !isset($cells['B' . ($r + 1)])) break;
            continue;
        }
        $narr = (string)($cells['H' . $r][0] ?? '');
        $vm = $cells['D' . $r][1] ?? null;
        $imgRel = null;
        if ($vm !== null && isset($imgOfVm[$vm])) {
            $data = $read($imgOfVm[$vm]);
            if ($data !== null) {
                $ext = strtolower(pathinfo($imgOfVm[$vm], PATHINFO_EXTENSION));
                if (!in_array($ext, ['png', 'jpg', 'jpeg', 'gif', 'webp'], true)) $ext = 'png';
                $fn = sprintf('cut%03d.%s', (int)$no, $ext);
                file_put_contents($destDir . '/' . $fn, $data);
                $imgRel = $destRel . '/' . $fn;
            }
        }
        $cuts[] = ['no' => (int)$no, 'narration' => $narr, 'image' => $imgRel];
    }
    $z->close();
    if (!$cuts) throw new RuntimeException('カットが見つかりませんでした。御社テンプレートの絵コンテか確認してください。');
    return ['title' => (string)($cells['E2'][0] ?? ''), 'cuts' => $cuts];
}
