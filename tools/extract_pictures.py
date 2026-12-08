"""絵コンテのExcel（PICTURE欄に「セルに配置」した画像）から、CUTごとの画像を取り出す。

使い方: python3 tools/extract_pictures.py <展開したxlsxのフォルダ または .xlsx> <出力フォルダ>
出力: cut01.png, cut02.png …（CUT番号は B列の数字）と、確認用の一覧 contact.png
"""
import os, re, sys, zipfile, tempfile, shutil
from PIL import Image, ImageDraw


def main(src, out):
    tmp = None
    if src.endswith((".xlsx", ".xlsm")):
        tmp = tempfile.mkdtemp()
        zipfile.ZipFile(src).extractall(tmp)
        src = tmp
    os.makedirs(out, exist_ok=True)
    rd = lambda p: open(os.path.join(src, p), encoding="utf8").read()
    sheet = rd("xl/worksheets/sheet1.xml")
    rv = re.findall(r'<rv s="\d+"><v>(\d+)</v>', rd("xl/richData/rdrichvalue.xml"))
    rel = re.findall(r'r:id="(rId\d+)"', rd("xl/richData/richValueRel.xml"))
    rels = dict(re.findall(r'Id="(rId\d+)"[^>]*Target="\.\./media/([^"]+)"', rd("xl/richData/_rels/richValueRel.xml.rels")))
    cutno = {}
    for row, num in re.findall(r'<c r="B(\d+)"[^>]*><v>(\d+)</v></c>', sheet):
        cutno[int(row)] = int(num)
    done = []
    for col, row, vm in re.findall(r'<c r="([A-Z]+)(\d+)"[^>]*vm="(\d+)"', sheet):
        row = int(row)
        if row not in cutno:
            continue
        media = rels[rel[int(rv[int(vm) - 1])]]
        im = Image.open(os.path.join(src, "xl/media", media)).convert("RGB")
        name = f"cut{cutno[row]:02d}.png"
        im.save(os.path.join(out, name))
        done.append((cutno[row], name, im))
    W, H, cols = 320, 180, 5
    rows = (len(done) + cols - 1) // cols
    sheet_img = Image.new("RGB", (W * cols, (H + 22) * rows), "white")
    d = ImageDraw.Draw(sheet_img)
    for i, (n, name, im) in enumerate(sorted(done)):
        t = im.copy(); t.thumbnail((W, H))
        x, y = (i % cols) * W, (i // cols) * (H + 22)
        sheet_img.paste(t, (x, y + 22)); d.text((x + 4, y + 4), f"CUT{n}", fill="red")
    sheet_img.save(os.path.join(out, "contact.png"))
    if tmp:
        shutil.rmtree(tmp)
    print(len(done), "cuts")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
