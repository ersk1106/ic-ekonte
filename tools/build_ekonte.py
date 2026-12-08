"""絵コンテのExcelを書き出す（PICTURE欄は文字で画面と素材を指示する「B形式」）。

使い方: python3 tools/build_ekonte.py <絵コンテ.json> <出力.xlsx>

JSON:
{
  "title": "全身麻酔を受けられる方へ",
  "cps": 4.7,                      # 読む速さ（字/秒）。再生時間の目安に使う
  "note": "備考欄に足す文",
  "cuts": [{"chapter": "①術前の準備", "label": "一般的な合併症",
            "screen": ["●吐き気", "●嘔吐"], "telop": "…",
            "asset": {"kind": "流用|新規|資料|なし", "ref": "全身麻酔 CUT15", "instr": "…",
                      "image": "流用元の画像のパス（あれば PICTURE 欄に貼る）"},
            "narration": "…", "check": "要確認の内容"}],
  "questions": [{"to": "病院", "q": "…", "why": "…"}]
}
シート：絵コンテ（いつもの様式。修正欄はExcelのチェックボックス）／素材一覧／確認事項
"""
import json, re, sys, zipfile, shutil, os
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.drawing.image import Image as XLImage
from openpyxl.drawing.spreadsheet_drawing import OneCellAnchor, AnchorMarker
from openpyxl.drawing.xdr import XDRPositiveSize2D
from openpyxl.utils.units import pixels_to_EMU

FONT = "游ゴシック"
thin = Side(style="thin", color="808080")
BOX = Border(left=thin, right=thin, top=thin, bottom=thin)
HEAD = PatternFill("solid", fgColor="404040")
LABEL = PatternFill("solid", fgColor="595959")
CHK_FILL = PatternFill("solid", fgColor="FFFFFF")
IMG_W, IMG_H = 360, 203  # PICTURE欄に貼る画像の大きさ（px、16:9）
KIND_COLOR = {"流用": "1F5C99", "新規": "C00000", "資料": "7030A0", "なし": "595959"}


def picture_text(c):
    lines = []
    if c.get("chapter") or c.get("label"):
        lines.append("【" + "／".join(x for x in (c.get("chapter"), c.get("label")) if x) + "】")
    for s in c.get("screen", []):
        lines.append(s)
    if c.get("telop"):
        lines.append("テロップ：" + c["telop"])
    a = c.get("asset") or {}
    if a:
        t = "素材［" + a.get("kind", "") + "］"
        if a.get("ref"):
            t += a["ref"]
        if a.get("instr"):
            t += ("：" if a.get("ref") else "") + a["instr"]
        lines.append(t)
    return "\n".join(lines)


def est_lines(text, width_chars):
    n = 0
    for para in str(text).split("\n"):
        n += max(1, -(-len(para) // width_chars))
    return n


def build(spec, out):
    wb = Workbook()
    ws = wb.active
    ws.title = "絵コンテ"
    widths = {"A": 2.5, "B": 4.5, "C": 6, "D": 13, "E": 13, "F": 13, "G": 13,
              "H": 14, "I": 14, "J": 14, "K": 14, "L": 30}
    for k, v in widths.items():
        ws.column_dimensions[k].width = v
    f = lambda **kw: Font(name=FONT, **kw)
    cuts = spec["cuts"]
    first, last = 8, 7 + len(cuts)

    def label(cell, text, rng=None):
        ws[cell] = text
        ws[cell].font = f(color="FFFFFF", bold=True)
        ws[cell].fill = LABEL
        ws[cell].alignment = Alignment(horizontal="center", vertical="center")
        if rng:
            ws.merge_cells(rng)

    label("B2", "タイトル", "B2:D2")
    ws["E2"] = spec["title"]; ws["E2"].font = f(bold=True, size=14); ws.merge_cells("E2:K2")
    label("B3", "文字数", "B3:D3")
    ws["E3"] = f"=SUMPRODUCT(LEN(H{first}:H{last}))"; ws["E3"].font = f(size=12)
    ws["E3"].alignment = Alignment(horizontal="right"); ws.merge_cells("E3:G3")
    label("H3", "再生時間")
    cps = spec.get("cps", 4.7)
    ws["I3"] = f'=TEXT(E3/{cps}/86400,"m:ss")&"（目安）"'; ws.merge_cells("I3:K3")
    label("B4", "備考", "B4:D5")
    note = "※修正が必要なCUTには「修正」の欄にチェックを付けてください"
    if spec.get("note"):
        note += "\n" + spec["note"]
    ws["E4"] = note; ws["E4"].font = f(color="FF0000", bold=True)
    ws["E4"].alignment = Alignment(wrap_text=True, vertical="top"); ws.merge_cells("E4:K5")
    ws.row_dimensions[4].height = 22; ws.row_dimensions[5].height = 22
    for r in range(2, 6):
        for col in "BCDEFGHIJK":
            ws[f"{col}{r}"].border = BOX

    heads = [("B7", "CUT", None), ("C7", "修正", None), ("D7", "PICTURE", "D7:G7"),
             ("H7", "ナレーション", "H7:K7"), ("L7", "確認事項", None)]
    for cell, text, rng in heads:
        ws[cell] = text
        ws[cell].font = f(color="FFFFFF", bold=True); ws[cell].fill = HEAD
        ws[cell].alignment = Alignment(horizontal="center", vertical="center")
        if rng:
            ws.merge_cells(rng)
    for col in "BCDEFGHIJKL":
        ws[f"{col}7"].border = BOX; ws[f"{col}7"].fill = HEAD

    for i, c in enumerate(cuts):
        r = first + i
        ws[f"B{r}"] = i + 1
        ws[f"B{r}"].alignment = Alignment(horizontal="center", vertical="center")
        ws[f"B{r}"].font = f(bold=True)
        ws[f"C{r}"] = False
        ws[f"C{r}"].alignment = Alignment(horizontal="center", vertical="center")
        ws[f"C{r}"].fill = CHK_FILL
        ws[f"C{r}"].font = Font(name=FONT, size=10.5, color="000001")  # チェック欄の印（後でチェックボックスにする）
        a = c.get("asset") or {}
        img = a.get("image") if a.get("image") and os.path.exists(a.get("image")) else None
        pic = "" if img else picture_text(c)
        ws[f"D{r}"] = pic
        kind = a.get("kind", "なし")
        ws[f"D{r}"].font = f(size=10, color=KIND_COLOR.get(kind, "000000") if kind == "新規" else "000000")
        ws[f"D{r}"].alignment = Alignment(wrap_text=True, vertical="top")
        ws.merge_cells(f"D{r}:G{r}")
        ws[f"H{r}"] = c.get("narration", "")
        ws[f"H{r}"].font = f(size=11)
        ws[f"H{r}"].alignment = Alignment(wrap_text=True, vertical="top")
        ws.merge_cells(f"H{r}:K{r}")
        chk = c.get("check", "")
        if img and a.get("instr"):
            chk = ("画像：" + a["instr"] + ("\n" + chk if chk else ""))
        ws[f"L{r}"] = chk
        ws[f"L{r}"].font = f(size=10, color="C00000")
        ws[f"L{r}"].alignment = Alignment(wrap_text=True, vertical="top")
        for col in "BCDEFGHIJKL":
            ws[f"{col}{r}"].border = BOX
        n = max(est_lines(pic, 28), est_lines(c.get("narration", ""), 30), est_lines(chk, 16), 4)
        h = min(409, 15 * n + 8)
        if img:
            h = max(h, IMG_H * 0.75 + 10)
            pic_img = XLImage(img)
            w0, h0 = pic_img.width, pic_img.height
            pic_img.width, pic_img.height = IMG_W, int(IMG_W * h0 / w0)
            pic_img.anchor = OneCellAnchor(_from=AnchorMarker(col=3, colOff=pixels_to_EMU(4), row=r - 1, rowOff=pixels_to_EMU(4)),
                                           ext=XDRPositiveSize2D(pixels_to_EMU(pic_img.width), pixels_to_EMU(pic_img.height)))
            ws.add_image(pic_img)
        ws.row_dimensions[r].height = h

    ws.freeze_panes = "D8"
    ws.page_setup.orientation = "portrait"; ws.page_setup.paperSize = 9
    ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_title_rows = "7:7"
    ws.print_area = f"B2:L{last}"

    # 素材一覧
    m = wb.create_sheet("素材一覧")
    mh = ["CUT", "区分", "流用元・ファイル名", "作る素材（何を・向き・強調）", "形式"]
    m.append(mh)
    for i, c in enumerate(cuts):
        a = c.get("asset") or {}
        if not a or a.get("kind") == "なし":
            continue
        m.append([i + 1, a.get("kind", ""), a.get("ref", ""), a.get("instr", ""), "透過PNG" if a.get("kind") == "新規" else ("画像あり" if a.get("image") and os.path.exists(a["image"]) else "")])
    for j, w in enumerate([6, 8, 26, 70, 10], 1):
        m.column_dimensions[get_column_letter(j)].width = w
    for row in m.iter_rows():
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top"); cell.border = BOX; cell.font = f(size=10.5)
    for cell in m[1]:
        cell.font = f(color="FFFFFF", bold=True); cell.fill = HEAD
    m.freeze_panes = "A2"

    # 確認事項
    q = wb.create_sheet("確認事項")
    q.append(["No", "確認先", "確認すること", "理由・関係するCUT", "回答"])
    for i, it in enumerate(spec.get("questions", []), 1):
        q.append([i, it.get("to", ""), it.get("q", ""), it.get("why", ""), ""])
    for i, c in enumerate(cuts):
        if c.get("check"):
            q.append([q.max_row, "病院", c["check"], f"CUT{i + 1}", ""])
    for j, w in enumerate([5, 8, 60, 30, 30], 1):
        q.column_dimensions[get_column_letter(j)].width = w
    for row in q.iter_rows():
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top"); cell.border = BOX; cell.font = f(size=10.5)
    for cell in q[1]:
        cell.font = f(color="FFFFFF", bold=True); cell.fill = HEAD
    q.freeze_panes = "A2"

    wb.properties.creator = "株式会社メディカスタッフプロモーション"
    wb.properties.lastModifiedBy = "株式会社メディカスタッフプロモーション"
    wb.save(out)
    add_checkboxes(out, first, last)


FPB = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
       '<FeaturePropertyBags xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/featurepropertybag">'
       '<bag type="Checkbox"/><bag type="XFControls"><bagId k="CellControl">0</bagId></bag>'
       '<bag type="XFComplement"><bagId k="XFControls">1</bagId></bag>'
       '<bag type="XFComplements" extRef="XFComplementsMapperExtRef"><a k="MappedFeaturePropertyBags"><bagId>2</bagId></a></bag>'
       '</FeaturePropertyBags>')
EXT = ('<extLst><ext uri="{C7286773-470A-42A8-94C5-96B5CB345126}" '
       'xmlns:xfpb="http://schemas.microsoft.com/office/spreadsheetml/2022/featurepropertybag">'
       '<xfpb:xfComplement i="0"/></ext></extLst>')


def add_checkboxes(path, first, last):
    """修正欄（C列）を Excel のセルのチェックボックスにする（元の様式と同じ仕組み）。"""
    tmp = path + ".tmp"
    with zipfile.ZipFile(path) as z:
        files = {n: z.read(n) for n in z.namelist()}
    sheet = files["xl/worksheets/sheet1.xml"].decode("utf8")
    ids = set(re.findall(r'<c r="C(?:%s)" s="(\d+)"' % "|".join(str(r) for r in range(first, last + 1)), sheet))
    used_elsewhere = set(re.findall(r'<c r="(?!C)[A-Z]+\d+" s="(\d+)"', sheet))
    if ids & used_elsewhere:
        raise SystemExit("チェック欄の書式がほかのセルと共有されています")
    styles = files["xl/styles.xml"].decode("utf8")
    m = re.search(r"(<cellXfs[^>]*>)(.*?)(</cellXfs>)", styles, re.S)
    xfs = re.findall(r"<xf [^>]*?/>|<xf [^>]*?>.*?</xf>", m.group(2), re.S)
    for i in sorted(int(x) for x in ids):
        x = xfs[i]
        xfs[i] = (x[:-2] + ">" + EXT + "</xf>") if x.endswith("/>") else x.replace("</xf>", EXT + "</xf>")
    styles = styles[:m.start(2)] + "".join(xfs) + styles[m.end(2):]
    files["xl/styles.xml"] = styles.encode("utf8")
    files["xl/featurePropertyBag/featurePropertyBag.xml"] = FPB.encode("utf8")
    ct = files["[Content_Types].xml"].decode("utf8").replace(
        "</Types>", '<Override PartName="/xl/featurePropertyBag/featurePropertyBag.xml" '
        'ContentType="application/vnd.ms-excel.featurepropertybag+xml"/></Types>')
    files["[Content_Types].xml"] = ct.encode("utf8")
    rels = files["xl/_rels/workbook.xml.rels"].decode("utf8").replace(
        "</Relationships>", '<Relationship Id="rIdFpb1" Type="http://schemas.microsoft.com/office/2022/11/relationships/'
        'FeaturePropertyBag" Target="featurePropertyBag/featurePropertyBag.xml"/></Relationships>')
    files["xl/_rels/workbook.xml.rels"] = rels.encode("utf8")
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for n, b in files.items():
            z.writestr(n, b)
    shutil.move(tmp, path)


if __name__ == "__main__":
    spec = json.load(open(sys.argv[1], encoding="utf8"))
    build(spec, sys.argv[2])
    n = sum(len(c.get("narration", "")) for c in spec["cuts"])
    print(f"{sys.argv[2]}: {len(spec['cuts'])}カット・{n}字・約{int(n / spec.get('cps', 4.7) // 60)}分{int(n / spec.get('cps', 4.7) % 60):02d}秒")
