import json, base64, re, os
D = '/home/claude/demo'; T = '/home/claude/tool'


def scope_css(css, pre='.tl'):
    out = []; i = 0; n = len(css)

    def sel_map(sel):
        sel = sel.strip()
        if not sel: return None
        if sel.startswith(':root[data-theme') or sel == 'html': return None
        if sel in (':root', 'body'): return pre
        if sel == '*': return f'{pre},{pre} *'
        if sel in ('*::before', '*::after'): return f'{pre} {sel}'
        if sel.startswith('header') or sel.startswith('#tabs') or sel.startswith('#status') or sel == 'main': return None
        return f'{pre} {sel}'

    def walk(text):
        res = []; j = 0
        while j < len(text):
            k = text.find('{', j)
            if k < 0: break
            head = text[j:k].strip()
            depth = 1; m = k + 1
            while m < len(text) and depth:
                if text[m] == '{': depth += 1
                elif text[m] == '}': depth -= 1
                m += 1
            body = text[k + 1:m - 1]
            if head.startswith('@media') or head.startswith('@supports'):
                inner = walk(body)
                if inner.strip(): res.append(f'{head}{{{inner}}}')
            elif head.startswith('@'):
                res.append(f'{head}{{{body}}}')
            else:
                sels = [x for x in (sel_map(s) for s in head.split(',')) if x]
                if sels: res.append(','.join(sels) + '{' + body + '}')
            j = m
        return '\n'.join(res)
    return walk(css)


head = open(f'{T}/shell_head.html', encoding='utf-8').read()
tool_css = '\n'.join(re.findall(r'<style>(.*?)</style>', head, re.S))
tool_css = scope_css(tool_css) + '\n.tl{color-scheme:light;background:transparent}.tl .hero{margin-top:0}.tl .edit-head{top:0}'
app_css = open('/home/claude/portal/assets/app.css', encoding='utf-8').read()

cuts = json.load(open(f'{D}/cuts.json', encoding='utf-8'))
files = {}; sample = []
for i, c in enumerate(cuts, 1):
    fn = f'cut{i:02d}.jpg'
    files['f/' + fn] = 'data:image/jpeg;base64,' + base64.b64encode(open(f'{D}/f/{fn}', 'rb').read()).decode()
    sample.append({'img': fn, 'n': c['narration']})
files['v/sample.mp4'] = 'data:video/mp4;base64,' + base64.b64encode(open(f'{D}/sample.mp4', 'rb').read()).decode()
rules = json.load(open(f'{T}/seed.json', encoding='utf-8'))['data']
def js(o): return json.dumps(o, ensure_ascii=False).replace('<', '\\u003c')

appjs = open(f'{D}/app_demo.js', encoding='utf-8').read()
shell = open(f'{D}/demo_shell2.js', encoding='utf-8').read()
bridge = open(f'{D}/tool_bridge.js', encoding='utf-8').read()
tooljs = open(f'{T}/tool.js', encoding='utf-8').read()
tpl = open(f'{T}/tpl.b64').read().strip()

html = f'''<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>お客様ポータル お試し版</title>
<meta name="claude:search" content="病院向け動画制作のお客様ポータルのお試し版。制作側の病院ごとの画面で、病院の資料からAIと絵コンテを作り、そのまま病院に公開できる。病院側の画面では絵コンテの赤入れ、メッセージ、時刻付きの動画コメントを試せる。サンプルデータで動くデモ。">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&display=swap" rel="stylesheet">
<style>
{app_css}
:root{{color-scheme:light}}
#demo{{background:#101418;color:#fff;padding:10px 20px;display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;font-size:14px}}
#demo b{{font-size:15px}}
#switch{{display:flex;gap:6px;flex-wrap:wrap}}
#switch button{{font:inherit;font-weight:bold;padding:8px 16px;border-radius:8px;border:1px solid #4a5260;background:#232a33;color:#fff;cursor:pointer;min-height:40px}}
#switch button.on{{background:#ffd84a;color:#101418;border-color:#ffd84a}}
#demo .note{{color:#b8c0cc;font-size:12.5px;flex-basis:100%}}
.demo-hint{{background:#fff7d6;border:1px solid #f0d77a;border-radius:8px;padding:8px 12px}}
.psub{{grid-column:1}}
.seg{{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}}
.seg button{{font:inherit;color:#1c2330;display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding:10px 14px;border-radius:10px;border:2px solid var(--line);background:#fff;cursor:pointer;min-height:44px}}
.seg button.on{{border-color:var(--blue);box-shadow:0 0 0 3px #dbe6ff}}
.passno{{font-size:1.6em;letter-spacing:.15em;font-family:monospace}}
#hform{{margin:12px 0}} #hform label{{display:block;margin:10px 0;font-weight:bold}} #hform input,#hform select{{display:block;width:100%;margin-top:4px;color:#1c2330;background:#fff}}
.row.spread{{justify-content:space-between;align-items:center}}
.whatcheck{{background:#fff;border:2px solid #f0b400;border-radius:10px;padding:10px 14px;margin-bottom:12px;color:#1c2330}}.whatcheck p{{margin:4px 0}}
.hot{{display:inline-block;background:#fff3bf;color:#7a5b00;border:1px solid #f0c94a;border-radius:6px;padding:2px 8px;font-size:12px;font-weight:bold}}
.cut-body > .hot{{display:block;width:fit-content;margin:0 0 8px;font-size:13px}}
.okline{{background:#f1fbf3;border:1px solid #8ccf9b;border-radius:8px;padding:8px 12px;color:#1c2330}}
.fakebtn.okgo{{border-color:#2b8a3e;color:#2b8a3e}}
.btn.okgo{{background:#2b8a3e;border-color:#2b8a3e}}
.chip.okchip{{background:#e6f6ea;color:#2b8a3e;font-weight:bold}}
.sendbar{{position:fixed;left:0;right:0;bottom:0;z-index:50;background:#fff;border-top:3px solid var(--blue);box-shadow:0 -4px 16px rgba(0,0,0,.08)}}
.sendbar-in{{max-width:1060px;margin:0 auto;padding:10px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;color:#1c2330;font-size:16px}}
.warnx{{color:#c92a2a;font-weight:bold}}
body.client{{padding-bottom:90px}}
.fakebtn.ok{{border-color:var(--blue);color:var(--blue)}}
.finishrow{{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 0 4px}}
.nebox[hidden]{{display:none}}.nebox{{margin-top:6px}}
.linkbtn{{font:inherit;font-size:14px;background:none;border:0;color:var(--blue);text-decoration:underline;cursor:pointer;padding:8px 0;text-align:left}}
.finishbtn{{font-size:17px;padding:12px 22px}}
.donebox[hidden],.ctalk[hidden],.sendbar[hidden]{{display:none !important}}
.donebox.hold{{border-color:#e8590c;background:#fff4e6}}.donebox.hold .donehead{{color:#c2410c}}
.cut.held{{box-shadow:0 0 0 4px #ffc078}}
.holdbtn{{color:#c2410c;background:#fff;border:2px solid #e8590c;font-weight:bold}}
.holdx{{color:#c2410c;font-weight:bold}}
.holdchip{{font:inherit;font-size:14px;font-weight:bold;color:#c2410c;background:#fff4e6;border:2px solid #e8590c;border-radius:99px;padding:3px 10px;margin:0 4px 2px 0;cursor:pointer;text-align:left}}
.editchip{{font:inherit;font-size:14px;font-weight:bold;color:#c92a2a;background:#fff5f5;border:2px solid #c92a2a;border-radius:99px;padding:3px 10px;margin:0 4px 2px 0;cursor:pointer}}
@media (max-width:600px){{.sendbar-in{{padding:6px 10px;font-size:13px;gap:4px 8px}}.sendbar-in .small{{display:none}}.sendbar .btn.big{{padding:8px 12px;font-size:14px;min-height:40px;margin-left:auto}}.holdchip,.editchip{{font-size:12px;padding:2px 8px}}body.client{{padding-bottom:110px}}}}
.holdbanner{{border:2px solid #e8590c;background:#fff4e6;border-radius:10px;padding:10px 14px;margin:0 0 12px;display:flex;flex-direction:column;gap:6px;color:#1c2330}}
.holdbanner[hidden]{{display:none}}
.holdchips{{display:flex;flex-wrap:wrap;gap:6px}}
.cut.flash{{box-shadow:0 0 0 6px #e8590c;transition:box-shadow .3s}}
.btn.holdgo{{background:#e8590c;border-color:#e8590c}}
.donebox{{border:2px solid #2b8a3e;background:#f1fbf3;border-radius:10px;padding:10px 12px;margin-top:8px;display:flex;flex-direction:column;gap:4px;color:#1c2330}}
.donehead{{display:flex;justify-content:space-between;align-items:center;gap:8px;color:#2b8a3e}}
.cut.editing{{box-shadow:0 0 0 4px #ffd84a}}
.scopenote{{background:#fff7d6;border:1px solid #f0d77a;border-radius:8px;padding:8px 12px;color:#1c2330}}
.progs{{display:flex;flex-direction:column;gap:16px}}
.prog{{border:1px solid var(--line);border-radius:12px;padding:14px 16px;background:#fff;display:flex;flex-direction:column;gap:10px}}
.prog-head{{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}}
.chip.final{{background:#e6f6ea;color:#2b8a3e;font-weight:bold}}
.player.small{{max-height:320px;width:100%;background:#000;border-radius:8px}}
.scope{{border:2px solid #1c2330;border-radius:12px;padding:12px 14px;margin:10px 0 16px;background:#fff;display:flex;flex-direction:column;gap:10px;color:#1c2330}}
.scope-head{{display:flex;justify-content:space-between;align-items:center;gap:8px}}
.scope-overall{{border-radius:10px;padding:10px 14px;font-size:17px;font-weight:bold;color:#fff}}
.scope-overall.free{{background:#2b8a3e}}.scope-overall.ask{{background:#e8590c}}.scope-overall.quote{{background:#c92a2a}}
.scope-items{{display:flex;flex-direction:column;gap:6px}}
.scope-item{{display:grid;grid-template-columns:90px 1fr 130px;gap:10px;align-items:center;border:1px solid var(--line);border-radius:8px;padding:6px 10px}}
.sc-what{{display:flex;flex-direction:column}}
.sc-cut{{font-weight:bold;color:var(--blue)}}
select.lv{{font-weight:bold;color:#fff;border:0}}select.lv.free{{background:#2b8a3e}}select.lv.ask{{background:#e8590c}}select.lv.quote{{background:#c92a2a}}
select.lv option{{color:#1c2330;background:#fff}}
@media (max-width:600px){{.scope-item{{grid-template-columns:1fr}}}}
.files{{display:flex;flex-direction:column;gap:6px;margin:8px 0}}
.file{{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#f4f7ff;border:1px solid #d6e0ff;border-radius:10px;padding:8px 10px}}
.fic{{font-size:12px;font-weight:bold;color:#fff;background:#d6336c;border-radius:6px;padding:2px 8px}}
.fname{{font-weight:bold;word-break:break-all;flex:1;min-width:120px;color:#1c2330}}
.attachbtn,.talkbtn{{color:#1c2330;background:#fff}}
.stepintro,.stepend{{background:#fff;border:2px solid var(--blue);border-radius:14px;padding:24px;display:flex;flex-direction:column;gap:12px;align-items:flex-start;color:#1c2330;font-size:17px}}
.btn.huge{{font-size:20px;padding:16px 28px;border-radius:12px;min-height:60px}}
.btn.okgo{{background:#2b8a3e;border-color:#2b8a3e;color:#fff}}
.btn.fixgo{{background:#fff;border:3px solid #c92a2a;color:#c92a2a;font-weight:bold}}
.stephead{{display:flex;flex-direction:column;gap:8px;margin-bottom:10px;font-size:17px;color:#1c2330}}
.sdots{{display:flex;flex-wrap:wrap;gap:6px}}
.sdot{{width:26px;height:26px;border-radius:50%;border:2px solid #c8d0dc;background:#fff;cursor:pointer;padding:0;font-size:12px;color:#687383}}
.sdot.ok{{background:#2b8a3e;border-color:#2b8a3e}}.sdot.fix{{background:#c92a2a;border-color:#c92a2a}}.sdot.hold{{background:#e8590c;border-color:#e8590c}}
.sdot.cur{{box-shadow:0 0 0 3px var(--blue);border-color:var(--blue)}}.sdot.end{{width:auto;padding:0 8px;border-radius:13px}}
.stepcard .fixbtn{{display:none}}
.learnbtn{{background:#fff7d6;border:2px solid #f0b400;color:#7a5b00;font-weight:bold}}
.checkhead{{background:#fff;border:2px solid var(--blue);border-radius:14px;padding:18px 20px;margin-bottom:12px;display:flex;flex-direction:column;gap:8px;color:#1c2330;font-size:16px}}
.oknobox{{background:#fff;border:2px solid #1c2330;border-radius:14px;padding:18px;margin-top:16px;text-align:center;color:#1c2330;font-size:18px}}
.chgnote{{background:#eef3ff;border-left:4px solid var(--blue);border-radius:6px;padding:6px 10px;margin-bottom:8px;color:#1c2330}}
.stepq{{background:#fff;border-left:6px solid var(--blue);border-radius:10px;padding:12px 16px;margin:0 0 10px;display:flex;flex-direction:column;gap:4px;font-size:16px;color:#1c2330;box-shadow:0 1px 3px rgba(0,0,0,.06)}}
.stepq>b{{font-size:20px}}
mark.hotmark{{background:#ffe066;color:inherit;padding:0 2px;border-radius:3px}}
.stepcard .cut-body > .hot{{display:none}}
.stepnav{{display:flex;gap:14px;flex-wrap:wrap;justify-content:center;margin:16px 0 8px}}
.stepnav .btn.huge{{flex:1 1 220px;max-width:360px}}
.tally{{display:flex;gap:10px;flex-wrap:wrap;font-weight:bold;font-size:17px}}.tally span{{padding:6px 14px;border-radius:99px}}
.tok{{background:#e6f6ea;color:#2b8a3e}}.tfix{{background:#fff5f5;color:#c92a2a}}.thold{{background:#fff4e6;color:#c2410c}}
.fixlist{{display:flex;flex-direction:column;gap:6px;width:100%}}
.fixitem{{font:inherit;display:flex;gap:10px;text-align:left;background:#fff5f5;border:1px solid #f1b0b0;border-radius:10px;padding:8px 12px;cursor:pointer;color:#1c2330}}.fixitem.hold{{background:#fff4e6;border-color:#f5c08a}}
.modeline{{margin:0 0 8px}}
.guide.slim{{padding:12px 16px}}
.steps3{{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:6px}}
.steps3>div{{display:flex;gap:8px;align-items:flex-start;background:#fff;border-radius:10px;padding:8px 10px;color:#1c2330;font-size:15px}}
.steps3 b{{flex:0 0 auto;width:24px;height:24px;border-radius:50%;background:var(--blue);color:#fff;display:grid;place-items:center;font-size:14px}}
.more summary{{cursor:pointer;color:var(--blue);font-size:14px;margin-top:4px}}.more ul{{margin:6px 0;padding-left:20px;font-size:14px;color:#1c2330}}
.holdbanner{{flex-direction:row !important;align-items:center;flex-wrap:wrap}}
@media (max-width:600px){{.steps3{{grid-template-columns:1fr}}}}
.label.step{{display:block;font-size:15px;color:#1c2330;margin:10px 0 4px}}
.navirow{{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:4px}}
.ctalk-head{{display:flex;justify-content:space-between;align-items:center;color:var(--blue)}}
.ctalk{{border:2px solid var(--blue);border-radius:12px;padding:10px 12px;margin:8px 0 4px;background:#fff;display:flex;flex-direction:column;gap:8px}}
.cmsg{{font-size:15px;line-height:1.6;color:#1c2330;padding:8px 12px;border-radius:10px;background:#f1f3f7;white-space:pre-wrap}}
.cmsg.assistant{{background:#eef3ff}}
.copts{{display:flex;flex-direction:column;gap:6px}}
.copt{{font:inherit;text-align:left;color:#1c2330;background:#fff;border:2px solid var(--blue);border-radius:10px;padding:10px 12px;cursor:pointer;min-height:44px}}
.copt b{{display:inline-block;width:1.6em;color:var(--blue)}}
.cprop{{border:2px solid #2b8a3e;background:#f1fbf3;border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:6px;color:#1c2330}}
.cin{{flex-wrap:nowrap}}.cin input{{flex:1;min-width:0;color:#1c2330;background:#fff}}
.hbar select{{color:#1c2330;background:#fff}}
.hbar{{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin:18px 0 12px}}
.rchips{{display:flex;flex-wrap:wrap;gap:6px;align-items:center}}
.rchip{{font:inherit;font-size:14px;color:#1c2330;font-weight:bold;display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:99px;border:2px solid var(--line);background:#fff;cursor:pointer;min-height:36px}}
.rchip.on{{border-color:var(--rc,#1c2330);background:var(--rc,#1c2330);color:#fff;font-weight:bold}}.rchip.on i{{background:#fff}}
.rchip i{{width:10px;height:10px;border-radius:50%;background:var(--rc)}}
.hcols{{display:flex;gap:16px;align-items:flex-start;overflow-x:auto;padding-bottom:8px}}
.hcol{{flex:0 0 260px;display:flex;flex-direction:column;gap:12px;background:#eef1f6;border-top:6px solid var(--rc);border-radius:12px;padding:10px}}
.hcol-head{{display:flex;justify-content:space-between;align-items:center;gap:8px}}
.htile{{min-height:150px;display:flex;flex-direction:column;gap:8px;background:#fff;border:2px solid var(--line);border-radius:12px;padding:14px 16px;text-decoration:none;color:var(--ink);overflow:hidden}}
.htile:hover{{border-color:var(--rc)}}
.htile.todo{{box-shadow:0 0 0 4px #ffd84a}}
.hsel{{white-space:nowrap;display:inline-flex !important;align-items:center;gap:8px;font-weight:bold;margin:0 !important}}.hsel select{{color:#1c2330;background:#fff;min-width:160px}}
.hrep{{align-self:flex-start;display:inline-flex;align-items:center;font-size:14px;font-weight:bold;color:#fff;background:var(--rc,#687383);padding:4px 12px;border-radius:99px;line-height:1.4}}.hrep i{{display:none}}
.hrep.big{{font-size:16px;padding:6px 16px}}
.hname{{font-size:1.3em;font-weight:bold;line-height:1.35}}
.hboards{{display:flex;flex-direction:column;gap:2px;font-size:13.5px;color:#4a5260;flex:1;min-height:0;overflow:hidden}}
.hboards span::before{{content:'▸ ';color:#aab}}.hboards span.muted::before{{content:''}}
.htile .pchips{{margin-top:auto}}
@media (max-width:600px){{.hcols{{flex-direction:column;align-items:stretch}}.hcol{{flex-basis:auto}}.htile{{min-height:0}}}}
</style>
<style>
{tool_css}
</style></head><body class="client">
<div id="demo"><b>お試し版</b><div id="switch"><button data-side="hospital" class="on">病院の方の画面</button><button data-side="staff">御社（営業・制作）の画面</button><button id="reset">最初からやり直す</button></div>
<span class="note">サンプルのデータで動いています。御社の画面で病院を開くと「✎ 絵コンテを作る」タブがあり、本物のAI（あなたのClaude）で資料から絵コンテを作って、病院に公開できます。データと画像はこのブラウザの中だけに保存されます。メール送信と動画のアップロードは本番のサーバー版で使えます。</span></div>
<header class="bar" id="bar"></header>
<main id="app"></main>
<script>
const SAMPLE_CUTS = {js(sample)};
const FILES = {js(files)};
const TEMPLATE_B64 = "{tpl}";
const DEMO_RULES = {js(rules)};
</script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"></script>
<script>if (window.pdfjsLib) {{ try {{ pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"; }} catch (e) {{}} }}</script>
<script>
{bridge}
</script>
<script>
{tooljs}
</script>
<script>
function PORTAL_APP() {{
{appjs}
}}
{shell}
</script>
</body></html>'''
open(f'{D}/index2.html', 'w', encoding='utf-8').write(html)
t = html.replace('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', '/vendor/jszip.min.js').replace('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', '/vendor/pdf.min.js').replace('<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"></script>', '<script src="/vendor/pdf.worker.min.js"></script>')
t = t.replace('<script>\nconst SAMPLE_CUTS', '<script src="/demo_mock_claude.js"></script>\n<script>\nconst SAMPLE_CUTS', 1)
open(f'{D}/test2.html', 'w', encoding='utf-8').write(t)
print(os.path.getsize(f'{D}/index2.html'))
