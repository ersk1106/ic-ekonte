"""育てたスキルを、保存し直せる .skill ファイルにまとめる。

使い方：
  python3 package_skill.py <作業用にコピーしたスキルのフォルダ> <出力.skill> --note "過去の絵コンテ12本と人物イラスト80点を取り込み"
- references/CHANGELOG.md に版番号・日付・メモを追記してからまとめる
- __pycache__ や一時ファイルは含めない
- 大きすぎる場合は警告する（素材画像を減らすか縮小する）
"""
import argparse, datetime, os, re, zipfile

SKIP_DIRS = {'__pycache__', '.git'}
SKIP_EXT = ('.pyc', '.part', '.tmp')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('folder'); ap.add_argument('out'); ap.add_argument('--note', default='')
    a = ap.parse_args()
    folder = a.folder.rstrip('/')
    log = os.path.join(folder, 'references', 'CHANGELOG.md')
    ver = 1
    if os.path.exists(log):
        vs = [int(v) for v in re.findall(r'^## 第(\d+)版', open(log, encoding='utf-8').read(), re.M)]
        ver = max(vs, default=0) + 1
    new = not os.path.exists(log)
    with open(log, 'a', encoding='utf-8') as fh:
        if new: fh.write('# 更新履歴\n')
        fh.write(f'\n## 第{ver}版（{datetime.date.today().isoformat()}）\n- {a.note or "更新"}\n')
    total = 0
    name = os.path.basename(folder)
    with zipfile.ZipFile(a.out, 'w', zipfile.ZIP_DEFLATED) as z:
        for root, dirs, files in os.walk(folder):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
            for fn in files:
                if fn.endswith(SKIP_EXT): continue
                p = os.path.join(root, fn)
                total += os.path.getsize(p)
                z.write(p, os.path.join(name, os.path.relpath(p, folder)))
    mb = os.path.getsize(a.out) / 1024 / 1024
    print(f'第{ver}版 → {a.out}（{mb:.1f}MB、元の合計 {total / 1024 / 1024:.1f}MB）')
    if mb > 25:
        print('⚠ 25MBを超えています。保存できない場合は、素材画像を減らすか長辺を小さくしてください。')


if __name__ == '__main__':
    main()
