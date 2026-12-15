head=open('shell_head.html',encoding='utf-8').read()
js=open('tool.js',encoding='utf-8').read()
b64=open('tpl.b64').read().strip()
def page(libs, extra=''):
    return head+f'''<script>const TEMPLATE_B64 = "{b64}";</script>
{libs}
<script>if (window.pdfjsLib) {{ try {{ pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"; }} catch (e) {{}} }}</script>
{extra}
<script>
{js}
</script>
</body></html>'''
cdn='''<script src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"></script>'''
open('index.html','w',encoding='utf-8').write(page(cdn))
local='''<script src="vendor/jszip.min.js"></script>
<script src="vendor/pdf.min.js"></script>
<script src="vendor/pdf.worker.min.js"></script>'''
open('test.html','w',encoding='utf-8').write(page(local,'<script src="mock.js"></script>'))
