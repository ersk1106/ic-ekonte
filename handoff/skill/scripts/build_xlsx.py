"""御社テンプレート(assets/template.xlsx)の形式のまま、新しい絵コンテxlsxを組み立てる。

使い方:
  python3 build_xlsx.py cuts.json FRAMES_DIR OUT.xlsx --title "大腸内視鏡検査(モビプレップ)"
  FRAMES_DIR には draw_frames.py が出力した cut01.png, cut02.png ... が入っていること。

- カット数に上限なし(行・セル内画像・結合セルを作り直す)
- 「修正」チェックボックス、文字数の自動計算(E3)、セル内画像(PICTURE)はテンプレートと同じ仕組み
- 再生時間(I3)はテンプレートの読み速度(2685字=10:59)から見積もる。
  テンプレートは「分:秒」を h:mm 書式のセルに入れているので、その慣習に合わせる。
"""
import argparse, json, os, re, shutil, tempfile, zipfile
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, '..', 'assets', 'template.xlsx')
SEC_PER_CHAR = 659 / 2685  # ニフレック版実績。過去データから更新したら references/house_style.md も直す

RV_BK = '<bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="%d"/></ext></extLst></bk>'
VM_BK = '<bk><rc t="2" v="%d"/></bk>'
ROW = ('<row r="{r}" spans="2:11" ht="117" customHeight="1" x14ac:dyDescent="0.4">'
       '<c r="B{r}" s="2"><v>{n}</v></c><c r="C{r}" s="3" t="b"><v>0</v></c>'
       '<c r="D{r}" s="7" t="e" vm="{n}"><v>#VALUE!</v></c><c r="E{r}" s="7"/><c r="F{r}" s="7"/><c r="G{r}" s="7"/>'
       '<c r="H{r}" s="8" t="s"><v>{si}</v></c><c r="I{r}" s="8"/><c r="J{r}" s="8"/><c r="K{r}" s="8"/></row>')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cuts'); ap.add_argument('frames'); ap.add_argument('out')
    ap.add_argument('--title', required=True)
    ap.add_argument('--template', default=TEMPLATE)
    a = ap.parse_args()
    cuts = json.load(open(a.cuts, encoding='utf-8'))
    N = len(cuts); LAST = 7 + N

    tmp = tempfile.mkdtemp()
    with zipfile.ZipFile(a.template) as z:
        z.extractall(tmp)
    rd = lambda p: open(os.path.join(tmp, p), encoding='utf-8').read()
    def wr(p, s): open(os.path.join(tmp, p), 'w', encoding='utf-8').write(s)

    # 共有文字列: テンプレートの見出し類は残し、末尾に新しい文字列を足す
    sst = rd('xl/sharedStrings.xml')
    base = len(re.findall(r'<si>', sst)); new = []
    def add(t):
        new.append('<si><t xml:space="preserve">%s</t></si>' % escape(t)); return base + len(new) - 1
    title_idx = add(a.title)
    narr_idx = [add(c.get('narration', '')) for c in cuts]
    sst = sst.replace('</sst>', ''.join(new) + '</sst>')
    sst = re.sub(r' count="\d+"', f' count="{base + len(new)}"', sst, count=1)
    sst = re.sub(r'uniqueCount="\d+"', f'uniqueCount="{base + len(new)}"', sst, count=1)
    wr('xl/sharedStrings.xml', sst)

    # シート
    sh = rd('xl/worksheets/sheet1.xml')
    sh = re.sub(r'(<c r="E2"[^>]*t="s"[^>]*><v>)\d+(</v>)', lambda m: m.group(1) + str(title_idx) + m.group(2), sh)
    rows = ''.join(ROW.format(r=8 + i, n=i + 1, si=narr_idx[i]) for i in range(N))
    first = sh.index('<row r="8" '); end = sh.index('</sheetData>')
    sh = sh[:first] + rows + sh[end:]
    mc = [m for m in re.findall(r'<mergeCell ref="([^"]+)"/>', sh) if int(re.findall(r'\d+', m.split(':')[-1])[0]) < 8]
    mc += [f'D{r}:G{r}' for r in range(8, LAST + 1)] + [f'H{r}:K{r}' for r in range(8, LAST + 1)]
    sh = re.sub(r'<mergeCells count="\d+">.*?</mergeCells>',
                '<mergeCells count="%d">%s</mergeCells>' % (len(mc), ''.join(f'<mergeCell ref="{m}"/>' for m in mc)), sh, flags=re.S)
    sh = re.sub(r'<dimension ref="[^"]+"/>', f'<dimension ref="B1:K{LAST}"/>', sh)
    chars = sum(len(c.get('narration', '')) for c in cuts)
    sec = round(chars * SEC_PER_CHAR)
    sh = re.sub(r'SUM\(LEN\(H8:H\d+\)\)</f><v>\d+</v>', f'SUM(LEN(H8:H{LAST}))</f><v>{chars}</v>', sh)
    sh = re.sub(r'(<c r="I3"[^>]*><v>)[^<]+(</v>)', lambda m: m.group(1) + repr(sec / 1440) + m.group(2), sh)
    wr('xl/worksheets/sheet1.xml', sh)

    # セル内画像(richData)を N 件で作り直す
    md = rd('xl/metadata.xml')
    md = re.sub(r'<futureMetadata name="XLRICHVALUE" count="\d+">.*?</futureMetadata>',
                f'<futureMetadata name="XLRICHVALUE" count="{N}">' + ''.join(RV_BK % i for i in range(N)) + '</futureMetadata>', md, flags=re.S)
    md = re.sub(r'<valueMetadata count="\d+">.*?</valueMetadata>',
                f'<valueMetadata count="{N}">' + ''.join(VM_BK % i for i in range(N)) + '</valueMetadata>', md, flags=re.S)
    wr('xl/metadata.xml', md)
    rv = rd('xl/richData/rdrichvalue.xml')
    rv = re.sub(r'(<rvData[^>]*?)count="\d+">.*</rvData>',
                lambda m: m.group(1) + f'count="{N}">' + ''.join(f'<rv s="0"><v>{i}</v><v>5</v></rv>' for i in range(N)) + '</rvData>', rv, flags=re.S)
    wr('xl/richData/rdrichvalue.xml', rv)
    rel = rd('xl/richData/richValueRel.xml')
    rel = re.sub(r'(<richValueRels[^>]*>).*(</richValueRels>)',
                 lambda m: m.group(1) + ''.join(f'<rel r:id="rId{i + 1}"/>' for i in range(N)) + m.group(2), rel, flags=re.S)
    wr('xl/richData/richValueRel.xml', rel)
    T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
    rr = rd('xl/richData/_rels/richValueRel.xml.rels')
    rr = re.sub(r'(<Relationships[^>]*>).*(</Relationships>)',
                lambda m: m.group(1) + ''.join(f'<Relationship Id="rId{i + 1}" Type="{T}" Target="../media/image{i + 1}.png"/>' for i in range(N)) + m.group(2), rr, flags=re.S)
    wr('xl/richData/_rels/richValueRel.xml.rels', rr)
    media = os.path.join(tmp, 'xl', 'media')
    shutil.rmtree(media); os.makedirs(media)
    for i in range(N):
        src = os.path.join(a.frames, f'cut{i + 1:02d}.png')
        shutil.copy(src, os.path.join(media, f'image{i + 1}.png'))

    wb = rd('xl/workbook.xml')
    if '<calcPr' in wb and 'fullCalcOnLoad' not in wb:
        wb = wb.replace('<calcPr', '<calcPr fullCalcOnLoad="1"', 1)
    wr('xl/workbook.xml', wb)

    if os.path.exists(a.out): os.remove(a.out)
    with zipfile.ZipFile(a.out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.write(os.path.join(tmp, '[Content_Types].xml'), '[Content_Types].xml')
        for root, _, files in os.walk(tmp):
            for fn in files:
                p = os.path.join(root, fn); arc = os.path.relpath(p, tmp)
                if arc != '[Content_Types].xml': z.write(p, arc)
    shutil.rmtree(tmp)
    print(f'{N} cuts, {chars}字, 再生時間見積 {sec // 60}:{sec % 60:02d} -> {a.out}')


if __name__ == '__main__':
    main()
