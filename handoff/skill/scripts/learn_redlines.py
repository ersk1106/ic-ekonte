"""病院の赤入れ結果から「直された点」を抜き出して、成長の記録（references/feedback_log.md）に追記する。

入力は次のどちらか：
  A) お客様ポータルの「赤入れをCSV（Excel用）で保存」で出したCSV
     python3 learn_redlines.py csv <赤入れ.csv> --hospital "〇〇病院" --title "麻酔を受けられる方へ" --log <スキル>/references/feedback_log.md
  B) 最初に出した絵コンテxlsxと、病院の確認が済んだ最終版xlsx（同じテンプレート形式）
     python3 learn_redlines.py xlsx <初稿.xlsx> <最終版.xlsx> --hospital ... --title ... --log ...

追記した内容は画面にも出す。それを読んで、繰り返し出てくる直しを house_style.md の
「赤入れから学んだこと」「病院ごとの好み」にまとめるのは Claude の仕事（SKILL.md 参照）。
"""
import argparse, csv, datetime, difflib, os, re, sys, zipfile


def read_xlsx_narr(path):
    z = zipfile.ZipFile(path)
    sst = []
    if 'xl/sharedStrings.xml' in z.namelist():
        x = z.read('xl/sharedStrings.xml').decode('utf-8')
        for si in re.findall(r'<si>(.*?)</si>', x, re.S):
            sst.append(''.join(re.findall(r'<t[^>]*>([^<]*)</t>', si)))
    sh = z.read('xl/worksheets/sheet1.xml').decode('utf-8')
    cells = {}
    for m in re.finditer(r'<c r="([A-Z]+)(\d+)"([^>]*?)(?:/>|>(.*?)</c>)', sh, re.S):
        v = re.search(r'<v>([^<]*)</v>', m.group(4) or '')
        val = v.group(1) if v else None
        if 't="s"' in m.group(3) and val is not None: val = sst[int(val)]
        elif 't="inlineStr"' in m.group(3): val = ''.join(re.findall(r'<t[^>]*>([^<]*)</t>', m.group(4) or ''))
        cells[(m.group(1), int(m.group(2)))] = val
    out = {}
    for (c, r), v in cells.items():
        if c == 'B' and r >= 8 and v and str(v).strip().isdigit():
            out[int(v)] = cells.get(('H', r)) or ''
    unesc = lambda s: s.replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>').replace('&quot;', '"').replace('&apos;', "'")
    return {k: unesc(v) for k, v in out.items()}


def mark(a, b):
    """変更箇所を［削除→追加］で示した1行"""
    sm = difflib.SequenceMatcher(None, a, b)
    out = []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == 'equal': out.append(a[i1:i2])
        else: out.append('［' + a[i1:i2] + '→' + b[j1:j2] + '］')
    return ''.join(out).replace('\n', '⏎')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('mode', choices=['csv', 'xlsx']); ap.add_argument('files', nargs='+')
    ap.add_argument('--hospital', required=True); ap.add_argument('--title', required=True); ap.add_argument('--log', required=True)
    a = ap.parse_args()
    entries = []
    if a.mode == 'csv':
        with open(a.files[0], encoding='utf-8-sig') as fh:
            for row in csv.DictReader(fh):
                if row.get('修正') != '修正あり': continue
                before, after = row.get('元のナレーション', ''), row.get('修正後のナレーション', '')
                entries.append((row.get('CUT'), row.get('コメント', '').strip(), mark(before, after) if after and after != before else ''))
    else:
        first, final = read_xlsx_narr(a.files[0]), read_xlsx_narr(a.files[1])
        if len(first) != len(final):
            entries.append(('-', f'カット数が変わった：{len(first)} → {len(final)}', ''))
        for no in sorted(set(first) & set(final)):
            if first[no] != final[no]:
                entries.append((no, '', mark(first[no], final[no])))
    today = datetime.date.today().isoformat()
    lines = [f'\n## {today}｜{a.hospital}｜{a.title}（{len(entries)}件）\n']
    for no, com, diff in entries:
        s = f'- CUT{no}'
        if com: s += f'：{com}'
        if diff: s += f'\n  - ナレーション：{diff}'
        lines.append(s + '\n')
    if not entries: lines.append('- 直しなし\n')
    new = not os.path.exists(a.log)
    with open(a.log, 'a', encoding='utf-8') as fh:
        if new: fh.write('# 赤入れの記録（成長ログ）\n\n病院の赤入れから自動で追記。［元→直し後］で変更箇所を示す。まとめは house_style.md へ。\n')
        fh.writelines(lines)
    sys.stdout.write(''.join(lines))


if __name__ == '__main__':
    main()
