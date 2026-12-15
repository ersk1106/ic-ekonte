#!/usr/bin/env python3
"""本番版の画面の部品を、引き継ぎのソース（../handoff）から作る。

  python3 portal/build_assets.py

作るもの（portal/assets/）：
  app.css      … 古いPHP版の見た目 ＋ お試し版で足した見た目 ＋ 絵コンテ作成ツールの見た目（.tl の中だけに効くように）
  tool.js      … 絵コンテ作成ツール本体（画像の場所 /_blob/ を本番のサーバーに向け直しただけ）
  template.js  … 御社の絵コンテテンプレート（空にしたもの）
app.js（病院の画面）は、お試し版の app_demo.js を本番用に直したもので、assets/app.js を直接編集する。
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent
H = ROOT.parent / 'handoff'
A = ROOT / 'assets'


def scope_css(css, pre='.tl'):
    """お試し版の build_demo2.py と同じ：ツールのCSSを .tl の中だけに効くようにする"""
    def sel_map(sel):
        sel = sel.strip()
        if not sel:
            return None
        if sel.startswith(':root[data-theme') or sel == 'html':
            return None
        if sel in (':root', 'body'):
            return pre
        if sel == '*':
            return f'{pre},{pre} *'
        if sel in ('*::before', '*::after'):
            return f'{pre} {sel}'
        if sel.startswith('header') or sel.startswith('#tabs') or sel.startswith('#status') or sel == 'main':
            return None
        return f'{pre} {sel}'

    def walk(text):
        res = []
        j = 0
        while j < len(text):
            k = text.find('{', j)
            if k < 0:
                break
            head = text[j:k].strip()
            depth = 1
            m = k + 1
            while m < len(text) and depth:
                if text[m] == '{':
                    depth += 1
                elif text[m] == '}':
                    depth -= 1
                m += 1
            body = text[k + 1:m - 1]
            if head.startswith('@media') or head.startswith('@supports'):
                inner = walk(body)
                if inner.strip():
                    res.append(f'{head}{{{inner}}}')
            elif head.startswith('@'):
                res.append(f'{head}{{{body}}}')
            else:
                sels = [x for x in (sel_map(s) for s in head.split(',')) if x]
                if sels:
                    res.append(','.join(sels) + '{' + body + '}')
            j = m
        return '\n'.join(res)
    return walk(css)


def main():
    A.mkdir(exist_ok=True)
    # 見た目
    base = (H / 'demo' / 'app.css').read_text(encoding='utf-8')
    build = (H / 'demo' / 'build_demo2.py').read_text(encoding='utf-8')
    m = re.search(r':root\{\{color-scheme:light\}\}\n(.*?)\n</style>', build, re.S)
    extra = m.group(1).replace('{{', '{').replace('}}', '}')
    extra = '\n'.join(l for l in extra.splitlines() if not l.startswith('#demo') and not l.startswith('#switch') and '.demo-hint' not in l)
    head = (H / 'tool' / 'shell_head.html').read_text(encoding='utf-8')
    tool_css = '\n'.join(re.findall(r'<style>(.*?)</style>', head, re.S))
    tool_css = scope_css(tool_css) + '\n.tl{color-scheme:light;background:transparent}.tl .hero{margin-top:0}.tl .edit-head{top:0}'
    own = (ROOT / 'assets_src' / 'portal.css').read_text(encoding='utf-8')
    (A / 'app.css').write_text('/* build_assets.py で作ったファイル。直すときは handoff/ か assets_src/portal.css を直して作り直す */\n'
                               + base + '\n:root{color-scheme:light}\n' + extra + '\n' + tool_css + '\n' + own + '\n', encoding='utf-8')
    # 絵コンテ作成ツール
    tool = (H / 'tool' / 'tool.js').read_text(encoding='utf-8')
    n = tool.count("'/_blob/'")
    tool = tool.replace("'/_blob/'", 'window.TOOL_BLOB_URL')
    (A / 'tool.js').write_text('// build_assets.py で作ったファイル（元：handoff/tool/tool.js。画像の場所だけ本番用に変えた）\n' + tool, encoding='utf-8')
    tpl = (H / 'tool' / 'tpl.b64').read_text().strip()
    (A / 'template.js').write_text(f'const TEMPLATE_B64 = "{tpl}";\n', encoding='utf-8')
    print(f'app.css / tool.js（/_blob/ を {n} か所置き換え）/ template.js を作りました')


if __name__ == '__main__':
    main()
