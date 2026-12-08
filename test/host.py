"""載入器整合測試：python3 -I test/host.py <repo>"""
import sys, threading, http.server, functools, json, re
from playwright.sync_api import sync_playwright
repo = sys.argv[1]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8766), functools.partial(Q, directory=repo))
threading.Thread(target=srv.serve_forever, daemon=True).start()
rules = json.load(open(repo + '/loader/rules_adult.json'))
assert 'loader/loader.js' in rules[0]['replace'] and "SIM_MODE='adult'" in rules[0]['replace']
code = "window.SIM_MODE='adult';" + open(repo + '/loader/loader.js', encoding='utf-8').read()
code = code.replace("https://yenshijeng.github.io/sim-panel/?mode='+MODE", "http://127.0.0.1:8766/index.html?mode='+MODE")
assert '127.0.0.1' in code
world = open(repo + '/test/world.json', encoding='utf-8').read()
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1366, 'height': 820})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'net::' not in m.text and 'Failed to load' not in m.text else None)
    pg.add_init_script('window.WORLD_JSON=' + json.dumps(world))
    pg.goto('http://127.0.0.1:8766/test/host.html?roleId=test-role')
    pg.evaluate("() => { localStorage.setItem('sim.embed.ui.v1', 'min'); window.__simNet = { id: 'conv-A', vue: '' }; }")  # 上次縮小過；對話 A
    pg.evaluate("c => { window.WORLD_JSON = window.WORLD_JSON; (0,eval)(c) }", code)
    pg.wait_for_function("() => { var r = document.getElementById('sim-root'); return r && r.className === ''; }", timeout=8000)  # 新對話自動打開
    fr = None
    for _ in range(40):
        pg.wait_for_timeout(250)
        fr = next((f for f in pg.frames if 'index.html' in f.url), None)
        if fr:
            try:
                fr.wait_for_selector('#cfName', timeout=500); break
            except Exception: pass
    assert fr, '面板 iframe 沒載入'
    fr.fill('#cfName', '齊格飛'); fr.fill('#cfCore', '銀河英雄傳說'); fr.click('#cfGo')
    fr.wait_for_selector('#cwGo', timeout=10000)
    sent0 = pg.evaluate('window.SENT')
    assert sent0[0].startswith('【建立世界】') and '[[SIM]]' not in sent0[0], '建立世界階段不附狀態'
    fr.click('#cwGo'); pg.wait_for_timeout(2500)
    sent = pg.evaluate('window.SENT')
    assert sent[1].startswith('【開局】') and '[[SIM]]' in sent[1], sent[1][:200]
    assert '在場' in sent[1]
    top = fr.inner_text('#top')
    assert '帝國馬克 770' in top, top
    assert '艾莉卡' in fr.inner_text('#stream')
    # 玩到一半偵測到的對話 ID 跳成別的（平台背景請求）：畫面沒變，不能載入別的存檔
    pg.evaluate("() => { window.__simNet = { id: 'conv-OLD', vue: '' }; }"); pg.wait_for_timeout(3500)
    assert '帝國馬克 770' in fr.inner_text('#top'), '對話 ID 誤判時面板被換掉了'
    mb = fr.query_selector('.m-box'); assert not (mb and mb.is_visible()), '對話 ID 誤判時跳出視窗：' + (mb.inner_text()[:80] if mb else '')
    # 縮成浮動鈕 → 原生聊天出現精簡狀態卡
    fr.click('[data-a="min"]'); pg.wait_for_timeout(600)
    card = pg.inner_text('.sim-card')
    assert '齊格飛' in card and '帝國馬克 770' in card, card
    pg.screenshot(path='/home/claude/shots/host_card.png')
    pg.click('.sc-x'); pg.wait_for_timeout(300)
    assert pg.is_visible('.sim-tog') and not pg.is_visible('.sim-card')
    b.close()
srv.shutdown()
print('錯誤：', errs or '無'); print('全部通過' if not errs else '有錯誤')
