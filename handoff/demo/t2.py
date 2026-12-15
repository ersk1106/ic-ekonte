import subprocess, time, os
from playwright.sync_api import sync_playwright
srv = subprocess.Popen(['python3', '-m', 'http.server', '8098', '--bind', '127.0.0.1'], cwd='/home/claude/demo', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
out = '/home/claude/demo/shots2'; os.makedirs(out, exist_ok=True)
try:
  with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1280, 'height': 900})
    errs = []; pg.on('pageerror', lambda e: errs.append('PAGEERR ' + str(e))); pg.on('dialog', lambda d: d.accept())
    # 前の形のデータがあるときの移行
    pg.goto('http://127.0.0.1:8098/test2.html'); pg.wait_for_selector('#gform')
    pg.evaluate("""() => { localStorage.clear(); localStorage.setItem('portal_demo_v2', JSON.stringify({seq:2000,authed:true,projects:[{id:1,title:'入院のご案内',boards:[{id:1,round_no:1,title:'入院のご案内',status:'submitted',cuts:[]}],messages:[{id:5,sender:'client',sender_name:'A',body:'x'}],videos:[]},{id:2,title:'健診センターのご案内',boards:[{id:9,round_no:1,title:'健診センターのご案内',status:'published',cuts:[]}],messages:[],videos:[]}]})); localStorage.setItem('portal_demo_tool_v1', JSON.stringify({'boards/x1':{title:'全身麻酔',hospital:'サンプル総合病院',projectId:2,cuts:[],updatedAt:'2026-12-01'}})); }""")
    pg.reload(); pg.wait_for_selector('#gform')
    pg.click('#switch button[data-side=staff]'); pg.wait_for_selector('.htile')
    print('migrated list:', [x.inner_text().replace('\n', ' | ') for x in pg.query_selector_all('.htile')])
    pg.click('.htile >> nth=0'); pg.wait_for_selector('.tl .hero'); print('tool boards after migrate:', [x.inner_text().replace('\n',' / ') for x in pg.query_selector_all('.tl .board')])
    # 最初から：病院を登録 → 絵コンテを作る
    pg.evaluate('window.__r=1'); pg.click('#reset'); pg.wait_for_function('!window.__r'); pg.wait_for_selector('#gform')
    pg.click('#switch button[data-side=staff]'); pg.wait_for_selector('.htile'); pg.screenshot(path=out + '/0_hospitals.png')
    pg.click('#addH'); pg.fill('#hname', '〇〇記念病院'); pg.select_option('#hrepSel', '__new'); pg.fill('#hrepNew', '営業 花子'); pg.fill('#hmail', 'info@kinen.example.jp'); pg.screenshot(path=out + '/0b_register.png'); pg.click('#hform button.primary')
    pg.wait_for_selector('.tl .hero'); print('opened:', pg.inner_text('.head h1'), '| tab:', pg.inner_text('nav.tabs button.on'))
    pg.screenshot(path=out + '/1_make_list.png')
    pg.click('text=＋ 資料から絵コンテを作る'); pg.wait_for_selector('.tl input[type=file]')
    print('prefill:', pg.input_value('.tl input[list=hosp-list]'), '| readonly:', pg.get_attribute('.tl input[list=hosp-list]', 'readonly') is not None)
    pg.fill('.tl input[placeholder="例：麻酔を受けられる方へ"]', '健診センターのご案内')
    pg.set_input_files('.tl .card input[type=file]', '/home/claude/demo/f/cut03.jpg'); pg.wait_for_timeout(500)
    cuts = [{"kind":"title","picture":"健診センター","telop":"のご案内","narration":"健診センターのご案内です。"},
            {"kind":"normal","tab":"当日","imagePrompt":"受付で看護師Aが笑顔で案内","points":["受付は2階","保険証を持参"],"telop":"受付は2階です","narration":"受付は2階です。"},
            {"kind":"closing","picture":"健診センターの\nご案内","narration":"以上です。"}]
    pg.evaluate("(c) => { window.__nextJson = () => ({art:{style:'やさしいフラット',characters:[]}, cuts:c, notes:[{kind:'資料に記載なし',cuts:'2',text:'受付時間の記載なし',suggestion:'病院に確認'}], newAssets:[]}); }", cuts)
    pg.click('text=相談せずにすぐ絵コンテを作る'); pg.wait_for_selector('.tl .cut canvas', timeout=20000); pg.wait_for_timeout(1200)
    pg.click('.tl button:has-text("病院に公開")'); pg.wait_for_timeout(2500)
    pg.click('nav.tabs >> text=公開した絵コンテ'); pg.wait_for_selector('.cut img'); print('staff board:', pg.inner_text('section.panel h2')[:40])
    pg.click('nav.tabs >> text=病院の設定'); pg.wait_for_timeout(300); pg.screenshot(path=out + '/5_settings.png'); passno = pg.inner_text('.passno'); print('pass:', passno)
    pg.click('a[data-go=slist]'); pg.wait_for_selector('.htile'); print('list now:', [x.inner_text().replace('\n', ' | ') for x in pg.query_selector_all('.htile')])
    for nm, rp in [('みなと中央病院','営業 太郎'),('さくら台クリニック','営業 次郎'),('北山リハビリ病院','営業 花子')]:
        pg.click('#addH'); pg.fill('#hname', nm)
        if rp in pg.eval_on_selector_all('#hrepSel option', 'os => os.map(o => o.value)'): pg.select_option('#hrepSel', rp)
        else: pg.select_option('#hrepSel', '__new'); pg.fill('#hrepNew', rp)
        pg.click('#hform button.primary'); pg.wait_for_selector('.head h1'); pg.click('a[data-go=slist]'); pg.wait_for_selector('.htile')
    print('columns:', [x.inner_text().replace('\n',' / ')[:90] for x in pg.query_selector_all('.hcol')])
    pg.screenshot(path=out + '/6_hospitals_after.png')
    pg.select_option('#hrepF', '営業 花子'); print('filter 花子:', [x.inner_text().split('\n')[0] for x in pg.query_selector_all('.htile')], len(pg.query_selector_all('.hcol')))
    pg.select_option('#hsort', 'name'); print('sorted name:', [x.inner_text().split('\n')[0] for x in pg.query_selector_all('.htile')])
    pg.select_option('#hrepF', ''); pg.set_viewport_size({'width': 390, 'height': 844}); pg.screenshot(path=out + '/6m_mobile.png', full_page=True); pg.set_viewport_size({'width': 1280, 'height': 900})
    # 病院側：その病院の暗証番号で開く
    pg.click('#switch button[data-side=hospital]'); pg.fill('#gpass', passno); pg.click('#gform button'); pg.wait_for_selector('nav.tabs')
    print('hospital sees:', pg.inner_text('.head h1'), '|', pg.inner_text('section.panel h2')[:40])
    pg.screenshot(path=out + '/4_hospital_sees.png')
    # サンプル病院（2つの絵コンテの切り替え）
    pg.click('a[data-go=hlogout]'); pg.fill('#gpass', '123456'); pg.click('#gform button'); pg.wait_for_selector('nav.tabs'); print('sample hosp:', pg.inner_text('section.panel h2')[:40])
    print('errors', errs); b.close()
finally: srv.terminate()
