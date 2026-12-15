"""過去の絵コンテxlsxから、カットごとの画像とナレーションを抜き出す(素材カタログ作り用)。

使い方: python3 extract_past.py IN_DIR_OR_FILES... --out OUT_DIR
出力:
  OUT_DIR/<作品名>/cutNN.png       各カットのPICTURE画像
  OUT_DIR/<作品名>/_overview.png   一覧画像(カット番号入り)。これを見て素材の内容を書き起こす
  OUT_DIR/catalog.tsv              作品名 / CUT / タイトル / 画像パス / ナレーション
  OUT_DIR/stats.tsv                作品ごとの 文字数 / 再生時間 / 秒per字
"""
import argparse, glob, os, re, zipfile, csv
from xml.etree import ElementTree as ET
from PIL import Image, ImageDraw

NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}


def read_book(path):
    z = zipfile.ZipFile(path)
    names = set(z.namelist())
    rdx = lambda p: z.read(p).decode('utf-8')
    sst = []
    if 'xl/sharedStrings.xml' in names:
        for si in ET.fromstring(rdx('xl/sharedStrings.xml')).findall('m:si', NS):
            sst.append(''.join(t.text or '' for t in si.iter('{%s}t' % NS['m'])))
    sh = rdx('xl/worksheets/sheet1.xml')
    cells = {}
    for m in re.finditer(r'<c r="([A-Z]+)(\d+)"([^>]*?)(?:/>|>(.*?)</c>)', sh, re.S):
        col, row, attrs, inner = m.group(1), int(m.group(2)), m.group(3), m.group(4) or ''
        v = re.search(r'<v>([^<]*)</v>', inner)
        val = v.group(1) if v else None
        if 't="s"' in attrs and val is not None: val = sst[int(val)]
        elif 't="inlineStr"' in attrs: val = ''.join(re.findall(r'<t[^>]*>([^<]*)</t>', inner))
        vm = re.search(r'vm="(\d+)"', attrs)
        cells[(col, row)] = (val, int(vm.group(1)) if vm else None)
    # vm -> 画像
    img_of_vm = {}
    if 'xl/richData/rdrichvalue.xml' in names:
        rvs = re.findall(r'<rv [^>]*>(.*?)</rv>', rdx('xl/richData/rdrichvalue.xml'))
        rids = re.findall(r'r:id="(rId\d+)"', rdx('xl/richData/richValueRel.xml'))
        rels = rdx('xl/richData/_rels/richValueRel.xml.rels')
        tgt = {}
        for it in re.findall(r'<Relationship [^>]*/>', rels):
            tgt[re.search(r'Id="(rId\d+)"', it).group(1)] = re.search(r'Target="([^"]+)"', it).group(1)
        md = rdx('xl/metadata.xml')
        a = md.find('<valueMetadata')
        vmb = re.findall(r'<rc t="\d+" v="(\d+)"/>', md[a:]) if a >= 0 else []
        fut = md[md.find('name="XLRICHVALUE"'):] if 'name="XLRICHVALUE"' in md else ''
        rvb = re.findall(r'rvb i="(\d+)"', fut)
        for vm_i, fut_i in enumerate(vmb, 1):
            try:
                rv_i = int(rvb[int(fut_i)])
                rel_i = int(re.findall(r'<v>(\d+)</v>', rvs[rv_i])[0])
                img_of_vm[vm_i] = 'xl/' + tgt[rids[rel_i]].replace('../', '')
            except (IndexError, KeyError):
                pass
    return z, cells, img_of_vm


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('inputs', nargs='+'); ap.add_argument('--out', required=True)
    a = ap.parse_args()
    files = []
    for p in a.inputs:
        files += sorted(glob.glob(os.path.join(p, '**', '*.xlsx'), recursive=True)) if os.path.isdir(p) else [p]
    files = [f for f in files if not os.path.basename(f).startswith('~$')]
    os.makedirs(a.out, exist_ok=True)
    cat = open(os.path.join(a.out, 'catalog.tsv'), 'w', encoding='utf-8', newline='')
    st = open(os.path.join(a.out, 'stats.tsv'), 'w', encoding='utf-8', newline='')
    cw, sw = csv.writer(cat, delimiter='\t'), csv.writer(st, delimiter='\t')
    cw.writerow(['work', 'cut', 'title', 'image', 'narration']); sw.writerow(['work', 'title', 'cuts', 'chars', 'duration', 'sec_per_char'])
    for path in files:
        try:
            z, cells, img_of_vm = read_book(path)
        except Exception as e:
            print('skip', path, e); continue
        work = os.path.splitext(os.path.basename(path))[0]
        wdir = os.path.join(a.out, work); os.makedirs(wdir, exist_ok=True)
        title = (cells.get(('E', 2)) or (None,))[0] or work
        rows = sorted(r for (c, r) in cells if c == 'B' and r >= 8 and (cells[(c, r)][0] or '').strip().isdigit())
        thumbs = []; chars = 0
        for r in rows:
            n = int(cells[('B', r)][0]); narr = (cells.get(('H', r)) or ('',))[0] or ''
            chars += len(narr)
            vm = (cells.get(('D', r)) or (None, None))[1]
            ip = ''
            if vm in img_of_vm:
                ip = os.path.join(wdir, f'cut{n:02d}.png')
                open(ip, 'wb').write(z.read(img_of_vm[vm]))
                thumbs.append((n, ip))
            cw.writerow([work, n, title, ip, narr.replace('\n', '⏎')])
        dur = (cells.get(('I', 3)) or (None,))[0]
        dstr, spc = '', ''
        try:
            # テンプレ慣習: 「分:秒」を h:mm 書式のセルに入れている
            mm, ss = divmod(round(float(dur) * 1440), 60)
            dstr = f'{mm}:{ss:02d}'; total = mm * 60 + ss
            spc = f'{total / chars:.3f}' if chars else ''
        except (TypeError, ValueError):
            pass
        sw.writerow([work, title, len(rows), chars, dstr, spc])
        if thumbs:
            tw, th = 320, 180
            sh = Image.new('RGB', (tw * 5, (th + 20) * ((len(thumbs) + 4) // 5)), 'white'); d = ImageDraw.Draw(sh)
            for k, (n, ip) in enumerate(thumbs):
                t = Image.open(ip).convert('RGB'); t.thumbnail((tw, th))
                x, y = (k % 5) * tw, (k // 5) * (th + 20)
                sh.paste(t, (x, y + 20)); d.text((x + 4, y + 4), f'CUT {n}', fill='black')
            sh.save(os.path.join(wdir, '_overview.png'))
        print(f'{work}: {len(rows)} cuts, {len(thumbs)} images')
    cat.close(); st.close()


if __name__ == '__main__':
    main()
