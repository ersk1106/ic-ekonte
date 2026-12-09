"""絵コンテのPDF（Excelを印刷したもの）から、CUTごとの画像とナレーションを取り出す。

使い方: python3 tools/extract_pdf_pictures.py <絵コンテ.pdf> <出力フォルダ>
出力: cut01.png …・narration.json（CUT番号→ナレーション）・contact.png（確認用の一覧）
"""
import json, os, sys
import pdfplumber
from PIL import Image, ImageDraw

DPI = 220


def main(src, out):
    os.makedirs(out, exist_ok=True)
    cuts, narr = [], {}
    with pdfplumber.open(src) as pdf:
        for p in pdf.pages:
            nums = [w for w in p.extract_words() if w["x0"] < 60 and w["text"].isdigit()]
            boxes = []
            for im in p.images:
                b = (im["x0"], im["top"], im["x1"], im["bottom"])
                if b not in boxes and (b[2] - b[0]) > 100:
                    boxes.append(b)
            page_img = p.to_image(resolution=DPI).original
            k = DPI / 72
            for n in nums:
                no = int(n["text"])
                row = [b for b in boxes if b[1] - 2 <= n["top"] <= b[3] + 2]
                # ナレーション：同じ行の右側の文字
                top = min([b[1] for b in row], default=n["top"] - 50)
                bot = max([b[3] for b in row], default=n["top"] + 50)
                txt = p.crop((275, top, p.width - 20, bot)).extract_text() or ""
                narr[no] = txt.replace("\n", "")
                if row:
                    x0, y0, x1, y1 = min(b[0] for b in row), min(b[1] for b in row), max(b[2] for b in row), max(b[3] for b in row)
                    crop = page_img.crop((int(x0 * k), int(y0 * k), int(x1 * k), int(y1 * k))).convert("RGB")
                    name = f"cut{no:02d}.png"
                    crop.save(os.path.join(out, name))
                    cuts.append((no, crop))
    json.dump(narr, open(os.path.join(out, "narration.json"), "w", encoding="utf8"), ensure_ascii=False, indent=1)
    W, H, cols = 320, 180, 5
    rows = (len(cuts) + cols - 1) // cols
    sheet = Image.new("RGB", (W * cols, (H + 22) * max(rows, 1)), "white")
    d = ImageDraw.Draw(sheet)
    for i, (no, im) in enumerate(sorted(cuts, key=lambda x: x[0])):
        t = im.copy(); t.thumbnail((W, H))
        x, y = (i % cols) * W, (i // cols) * (H + 22)
        sheet.paste(t, (x, y + 22)); d.text((x + 4, y + 4), f"CUT{no}", fill="red")
    sheet.save(os.path.join(out, "contact.png"))
    print(len(cuts), "pictures,", len(narr), "cuts")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
