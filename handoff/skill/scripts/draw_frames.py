"""cuts.json からPICTURE欄用のラフ画像(961x541 PNG)を描く。

使い方: python3 draw_frames.py cuts.json OUT_DIR [--subtitle "大腸内視鏡検査を受けられる方へ"]
cuts.json の各要素:
  {"kind": "title|chapter|normal|closing|image",
   "tab": "検査当日",            # normal のみ。空なら出さない
   "picture": "画面に置く素材の説明", # normal: 説明文 / chapter: 章タイトル / title, closing: 見出し
   "telop": "下の青帯のテロップ",
   "narration": "ナレーション",
   "image": "既存素材PNGのパス",   # kind=image のときだけ。その画像をそのまま使う
   # --- 素材ライブラリを使って完成に近い絵にする（normal のとき）---
   "assets": ["<素材id or パス>", ...],   # library.json のid（--lib を指定）か画像パス
   "layout": "single|pair|trio|person_text|text",  # 省略時は assets と points から自動
   "heading": "①のどの痛みや声のかすれ",     # 絵の中の見出し（任意）
   "points": ["お腹の痛み", "嘔吐"],          # 箇条書き（◆付きで描く）
   "red": [0],                                 # 赤字にする points の番号
   "labels": ["ピコスルファート1本", "ニフレック1袋"]}  # 素材の下に付ける青字ラベル
  assets も points もないカットは、従来どおり「画面イメージ（ラフ）」として picture の説明文を描く。
"""
import json, os, sys, argparse
from PIL import Image, ImageDraw, ImageFont

W, H = 961, 541
BLUE = (31, 94, 255); CARD = (33, 131, 254); LB = (88, 203, 255)
FONT_DIR = '/usr/share/fonts/opentype/noto/'
FB = FONT_DIR + 'NotoSansCJK-Bold.ttc'
FR = FONT_DIR + 'NotoSansCJK-Regular.ttc'


def f(p, s):
    return ImageFont.truetype(p, s, index=0)  # index 0 = JP


def ctext(d, cx, y, t, font, fill):
    d.text((cx - d.textlength(t, font=font) / 2, y), t, font=font, fill=fill)


def wrap(d, t, font, maxw):
    out = []
    for para in t.split('\n'):
        line = ''
        for ch in para:
            if d.textlength(line + ch, font=font) > maxw:
                out.append(line); line = ch
            else:
                line += ch
        out.append(line)
    return out


LIB = {}


def resolve(ref):
    if ref in LIB:
        return LIB[ref]
    if os.path.exists(ref):
        return ref
    raise SystemExit(f'素材が見つかりません: {ref}（--lib を指定したか、idが正しいか確認）')


def paste_fit(im, path, box):
    """box=(x0,y0,x1,y1) に縦横比を保って収め、中央寄せで貼る（透過対応）"""
    src = Image.open(path)
    src = src.convert('RGBA')
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    r = min(bw / src.width, bh / src.height)
    src = src.resize((max(1, int(src.width * r)), max(1, int(src.height * r))), Image.LANCZOS)
    im.paste(src, (int(x0 + (bw - src.width) / 2), int(y0 + (bh - src.height) / 2)), src)


def draw_points(d, pts, red, box, heading=''):
    x0, y0, x1, y1 = box
    y = y0
    if heading:
        hf = f(FB, 30)
        for ln in wrap(d, heading, hf, x1 - x0):
            d.text((x0, y), ln, font=hf, fill=BLUE); y += 44
        y += 8
    n = max(1, len(pts))
    size = 30 if n <= 4 else 26 if n <= 6 else 22
    pf = f(FB, size)
    for k, t in enumerate(pts):
        col = (215, 25, 31) if k in red else (35, 40, 50)
        lines = wrap(d, t, pf, x1 - x0 - size)
        d.text((x0, y), '◆', font=pf, fill=col)
        for j, ln in enumerate(lines):
            d.text((x0 + size + 4, y), ln, font=pf, fill=col); y += int(size * 1.45)
        y += int(size * 0.35)


def compose(im, d, cut, area):
    """素材と箇条書きで、枠の中（area）を組む"""
    x0, y0, x1, y1 = area
    assets = [resolve(r) for r in cut.get('assets', [])]
    pts = cut.get('points', []); red = set(cut.get('red', [])); labels = cut.get('labels', [])
    heading = cut.get('heading', '')
    lay = cut.get('layout') or ('person_text' if assets and pts else 'text' if pts else
                                {1: 'single', 2: 'pair'}.get(len(assets), 'trio'))
    pad = 18
    if lay == 'text':
        draw_points(d, pts, red, (x0 + 70, y0 + 20, x1 - 70, y1), heading)
        return
    if lay == 'person_text':
        split = x0 + int((x1 - x0) * 0.42)
        paste_fit(im, assets[0], (x0 + pad, y0 + 6, split, y1 - 6))
        draw_points(d, pts, red, (split + 20, y0 + 30, x1 - pad, y1), heading)
        return
    top = y0 + 6
    if heading:
        ctext(d, (x0 + x1) / 2, y0 + 4, heading, f(FB, 30), BLUE); top += 48
    n = len(assets); gap = 20
    lab_h = 40 if labels else 0
    w = ((x1 - x0) - pad * 2 - gap * (n - 1)) / n
    for k, a in enumerate(assets):
        bx = x0 + pad + k * (w + gap)
        paste_fit(im, a, (bx, top, bx + w, y1 - 6 - lab_h))
        if k < len(labels) and labels[k]:
            ctext(d, bx + w / 2, y1 - lab_h, labels[k], f(FB, 24), BLUE)


def draw(cut, subtitle):
    kind = cut.get('kind', 'normal')
    if kind == 'image':
        im = Image.open(cut['image']).convert('RGB')
        return im.resize((W, H)) if im.size != (W, H) else im
    tab, pic, telop = cut.get('tab', ''), cut.get('picture', ''), cut.get('telop', '')
    im = Image.new('RGB', (W, H), 'white'); d = ImageDraw.Draw(im)
    if kind == 'chapter':
        d.rectangle((0, 0, W, H), fill=CARD)
        ctext(d, W / 2, 200, subtitle, f(FR, 18), 'white')
        d.line((240, 232, 720, 232), fill='white', width=2)
        ctext(d, W / 2, 248, pic, f(FB, 40), 'white')
    elif kind == 'title':
        head = pic or '大腸内視鏡検査'
        sub = telop or 'を受けられる方へ'
        d.rectangle((0, 205, W, 285), fill=BLUE)
        ctext(d, W / 2, 212, head, f(FB, 52), 'white')
        ctext(d, W / 2, 300, sub, f(FB, 28), 'black')
    elif kind == 'closing':
        lines = (pic or subtitle).split('\n')
        for k, ln in enumerate(lines):
            ctext(d, W / 2, 150 + k * 60, ln, f(FB, 46), BLUE)
        y = 150 + len(lines) * 60 + 30
        for k, ln in enumerate((telop or '何かご不明な点・不安な事がございましたら\nお気軽にスタッフへお声がけください').split('\n')):
            ctext(d, W / 2, y + k * 36, ln, f(FB, 24), (40, 40, 40))
    else:
        d.rectangle((12, 24, W - 13, 452), outline=LB, width=4)
        if cut.get('assets') or cut.get('points'):
            compose(im, d, cut, (16, 70 if tab else 30, W - 17, 448))
        else:
            d.rounded_rectangle((60, 78, W - 61, 430), radius=10, fill=(244, 247, 251), outline=(190, 200, 215), width=2)
            d.text((76, 88), '画面イメージ（ラフ）', font=f(FR, 16), fill=(130, 140, 155))
            font = f(FB, 24)
            lines = wrap(d, pic, font, W - 200)
            lh = 38; y0 = 254 - len(lines) * lh / 2
            for k, ln in enumerate(lines):
                warn = '※' in ln
                ctext(d, W / 2, y0 + k * lh, ln, f(FB, 20) if warn else font, (210, 30, 40) if warn else (45, 55, 70))
        if tab:
            tf = f(FB, 20); tw = d.textlength(tab, font=tf) + 70; x0 = W / 2 - tw / 2
            d.rounded_rectangle((x0, 32, x0 + tw, 64), radius=6, fill=BLUE)
            ctext(d, W / 2, 33, tab, tf, 'white')
            for s in (-1, 1):
                bx = W / 2 + s * (tw / 2 + 8)
                d.polygon([(bx, 36), (bx + s * 12, 48), (bx, 60), (bx + s * 6, 48)], fill=LB)
        d.rectangle((0, 460, W, H), fill=BLUE)
        tf = f(FR, 22)
        tl = wrap(d, telop, tf, W - 60)
        for k, ln in enumerate(tl):
            ctext(d, W / 2, 500 - len(tl) * 15 + k * 30, ln, tf, 'white')
    return im


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cuts'); ap.add_argument('out')
    ap.add_argument('--subtitle', default='大腸内視鏡検査を受けられる方へ')
    ap.add_argument('--lib', help='素材ライブラリのフォルダ（assets/library）')
    a = ap.parse_args()
    if a.lib and os.path.exists(os.path.join(a.lib, 'library.json')):
        for it in json.load(open(os.path.join(a.lib, 'library.json'), encoding='utf-8')):
            LIB[it['id']] = os.path.join(a.lib, it['file'])
    cuts = json.load(open(a.cuts, encoding='utf-8'))
    os.makedirs(a.out, exist_ok=True)
    ims = []
    for i, c in enumerate(cuts, 1):
        im = draw(c, a.subtitle); p = os.path.join(a.out, f'cut{i:02d}.png'); im.save(p); ims.append(im)
    # 確認用の一覧画像
    tw, th = 320, 180
    sh = Image.new('RGB', (tw * 5, (th + 6) * ((len(ims) + 4) // 5)), (200, 200, 200))
    for k, im in enumerate(ims):
        t = im.copy(); t.thumbnail((tw, th)); sh.paste(t, ((k % 5) * tw, (k // 5) * (th + 6)))
    sh.save(os.path.join(a.out, '_overview.png'))
    print(f'{len(ims)} frames -> {a.out}')


if __name__ == '__main__':
    main()
