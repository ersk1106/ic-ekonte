"""素材ライブラリ（人物イラスト・写真・小物・図解など）の登録・タグ付け・検索。

ライブラリの実体：
  assets/library/<種類>/<id>.png        素材画像（透過PNG推奨。長辺1000pxに縮小して保存）
  assets/library/library.json           素材の目録（id・ファイル・種類・タグ・説明・使った回数）

使い方：
  # 1) フォルダの画像をまとめて登録（タグは空のまま。一覧画像が出る）
  python3 library.py add <画像フォルダ or ファイル...> --kind 人物 --lib <スキルのフォルダ>/assets/library --sheet out/sheet
  # 2) 一覧画像(out/sheet_01.png …)を見てタグを書いた JSON を作り、反映する
  #    tags.json = {"<id>": {"tags": ["看護師","女性","説明","指さし"], "desc": "胸元で資料を指さして説明する女性看護師"}}
  python3 library.py tag tags.json --lib ...
  # 3) カットに合う素材を探す（スペース区切りの言葉。上位を表示）
  python3 library.py search "看護師 説明 女性" --lib ... [--kind 人物] [--top 8] [--sheet out/cand]
  # 4) 一覧・タグ未設定の確認
  python3 library.py list --lib ... [--untagged] [--sheet out/all]
  # 5) 使った素材の回数を記録（よく使う素材ほど検索で上に出る）
  python3 library.py used <id> [<id>...] --lib ...
"""
import argparse, json, os, re, shutil, sys, hashlib
from PIL import Image, ImageDraw, ImageFont

KINDS = ['人物', '場所', '物', '写真', '図解', '書類', 'アイコン', 'その他']
EXT = ('.png', '.jpg', '.jpeg', '.webp', '.gif')
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'


def load(lib):
    p = os.path.join(lib, 'library.json')
    return json.load(open(p, encoding='utf-8')) if os.path.exists(p) else []


def save(lib, items):
    os.makedirs(lib, exist_ok=True)
    json.dump(items, open(os.path.join(lib, 'library.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


def slug(name):
    base = re.sub(r'[^0-9A-Za-z_\-]+', '_', os.path.splitext(os.path.basename(name))[0]).strip('_').lower()
    h = hashlib.md5(name.encode('utf-8')).hexdigest()[:5]
    return (base[:30] or 'asset') + '_' + h


def sheet(lib, items, out, label_desc=False):
    """番号とidを入れた一覧画像（30枚ずつ）を作る"""
    if not items:
        return []
    try:
        f = ImageFont.truetype(FONT, 14, index=0)
    except OSError:
        f = ImageFont.load_default()
    paths = []
    tw, th, cols = 240, 200, 6
    for page in range(0, len(items), 30):
        chunk = items[page:page + 30]
        rows = (len(chunk) + cols - 1) // cols
        sh = Image.new('RGB', (tw * cols, (th + 34) * rows), 'white')
        d = ImageDraw.Draw(sh)
        for k, it in enumerate(chunk):
            x, y = (k % cols) * tw, (k // cols) * (th + 34)
            im = Image.open(os.path.join(lib, it['file']))
            bg = Image.new('RGB', im.size, (236, 240, 245))  # 透過部分が分かるよう薄いグレー
            if im.mode in ('RGBA', 'LA', 'P'):
                im = im.convert('RGBA'); bg.paste(im, mask=im.split()[3])
            else:
                bg = im.convert('RGB')
            bg.thumbnail((tw - 10, th - 10))
            sh.paste(bg, (x + (tw - bg.width) // 2, y + 4))
            d.text((x + 4, y + th - 2), f'{page + k + 1}. {it["id"]}', font=f, fill='black')
            if label_desc and it.get('tags'):
                d.text((x + 4, y + th + 15), ' '.join(it['tags'])[:18], font=f, fill=(90, 90, 90))
        p = f'{out}_{page // 30 + 1:02d}.png'
        os.makedirs(os.path.dirname(p) or '.', exist_ok=True)
        sh.save(p); paths.append(p)
    return paths


def cmd_add(a):
    items = load(a.lib); known = {i['src_hash'] for i in items if 'src_hash' in i}
    files = []
    for p in a.inputs:
        if os.path.isdir(p):
            for root, _, fs in os.walk(p):
                files += [os.path.join(root, f) for f in sorted(fs) if f.lower().endswith(EXT)]
        elif p.lower().endswith(EXT):
            files.append(p)
    added = []
    for src in files:
        raw = open(src, 'rb').read(); hsh = hashlib.md5(raw).hexdigest()
        if hsh in known:
            continue
        kind = a.kind or 'その他'
        iid = slug(os.path.relpath(src))
        rel = f'{kind}/{iid}.png'
        os.makedirs(os.path.join(a.lib, kind), exist_ok=True)
        im = Image.open(src)
        im = im.convert('RGBA') if im.mode in ('RGBA', 'LA', 'P') else im.convert('RGB')
        im.thumbnail((1000, 1000))
        im.save(os.path.join(a.lib, rel), optimize=False)
        it = {'id': iid, 'file': rel, 'kind': kind, 'tags': [], 'desc': '', 'source': os.path.basename(src), 'src_hash': hsh, 'used': 0}
        items.append(it); added.append(it); known.add(hsh)
    save(a.lib, items)
    print(f'{len(added)} 件を登録（重複 {len(files) - len(added)} 件はスキップ）。合計 {len(items)} 件')
    if a.sheet and added:
        for p in sheet(a.lib, added, a.sheet): print('一覧画像:', p)


def cmd_tag(a):
    items = load(a.lib); by = {i['id']: i for i in items}
    data = json.load(open(a.json, encoding='utf-8'))
    n = 0
    for iid, v in data.items():
        if iid not in by:
            print('見つからないid:', iid); continue
        if 'tags' in v: by[iid]['tags'] = [t.strip() for t in v['tags'] if t.strip()]
        if 'desc' in v: by[iid]['desc'] = v['desc']
        if v.get('kind') in KINDS and v['kind'] != by[iid]['kind']:
            old = by[iid]['file']; new = f"{v['kind']}/{os.path.basename(old)}"
            os.makedirs(os.path.join(a.lib, v['kind']), exist_ok=True)
            shutil.move(os.path.join(a.lib, old), os.path.join(a.lib, new))
            by[iid].update(kind=v['kind'], file=new)
        n += 1
    save(a.lib, items)
    print(f'{n} 件のタグを更新。タグ未設定：{sum(1 for i in items if not i["tags"])} 件')


def score(it, words):
    s = 0.0
    hay_tags = ' '.join(it['tags']); hay = hay_tags + ' ' + it.get('desc', '') + ' ' + it['kind']
    for w in words:
        if w in it['tags']: s += 3
        elif w in hay_tags: s += 2
        elif w in hay: s += 1
    return s + min(it.get('used', 0), 20) * 0.05 if s else 0


def cmd_search(a):
    items = load(a.lib)
    if a.kind: items = [i for i in items if i['kind'] == a.kind]
    words = [w for w in re.split(r'[\s　、,]+', a.query) if w]
    ranked = sorted(((score(i, words), i) for i in items), key=lambda x: -x[0])
    hits = [i for s, i in ranked if s > 0][:a.top]
    for i in hits:
        print(f"{i['id']}\t{i['kind']}\t{' '.join(i['tags'])}\t{i.get('desc', '')}\tused={i.get('used', 0)}")
    if not hits: print('（該当なし）')
    if a.sheet and hits:
        for p in sheet(a.lib, hits, a.sheet, label_desc=True): print('候補画像:', p)


def cmd_list(a):
    items = load(a.lib)
    if a.untagged: items = [i for i in items if not i['tags']]
    from collections import Counter
    print('種類別:', dict(Counter(i['kind'] for i in load(a.lib))), '／ 表示', len(items), '件')
    for i in items: print(f"{i['id']}\t{i['kind']}\t{' '.join(i['tags'])}\t{i.get('desc', '')}")
    if a.sheet:
        for p in sheet(a.lib, items, a.sheet, label_desc=True): print('一覧画像:', p)


def cmd_used(a):
    items = load(a.lib)
    for i in items:
        if i['id'] in a.ids: i['used'] = i.get('used', 0) + 1
    save(a.lib, items)


def main():
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('add'); p.add_argument('inputs', nargs='+'); p.add_argument('--kind', choices=KINDS); p.add_argument('--lib', required=True); p.add_argument('--sheet')
    p = sp.add_parser('tag'); p.add_argument('json'); p.add_argument('--lib', required=True)
    p = sp.add_parser('search'); p.add_argument('query'); p.add_argument('--lib', required=True); p.add_argument('--kind'); p.add_argument('--top', type=int, default=8); p.add_argument('--sheet')
    p = sp.add_parser('list'); p.add_argument('--lib', required=True); p.add_argument('--untagged', action='store_true'); p.add_argument('--sheet')
    p = sp.add_parser('used'); p.add_argument('ids', nargs='+'); p.add_argument('--lib', required=True)
    a = ap.parse_args()
    {'add': cmd_add, 'tag': cmd_tag, 'search': cmd_search, 'list': cmd_list, 'used': cmd_used}[a.cmd](a)


if __name__ == '__main__':
    main()
