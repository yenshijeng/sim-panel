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
    # 站內換到另一張卡：舊載入器要收掉，並重跑新卡的載入片段；精簡狀態卡不能帶到別張卡
    pg.evaluate("""() => { var d = document.createElement('div'); d.innerHTML = '<span>x</span><img src="data:," style="display:none" onerror="this.onerror=null;window.SIM_MODE=\\'all\\';if(!window.SIMP&&!document.getElementById(\\'sim-ld\\')){window.__rearmed=(window.__rearmed||0)+1}">'; document.body.appendChild(d);
      var s = document.createElement('script'); s.id = 'sim-ld'; document.head.appendChild(s);
      history.replaceState(null, '', location.pathname + '?roleId=other-role'); }""")
    pg.wait_for_timeout(3500)
    assert pg.evaluate('!window.SIMP && !document.getElementById("sim-root") && !document.getElementById("sim-ld")'), '換卡後舊載入器沒收掉'
    assert pg.evaluate('window.__rearmed') == 1, '換卡後沒重跑新卡的載入片段：' + str(pg.evaluate('window.__rearmed'))
    assert pg.evaluate("JSON.parse(localStorage.getItem('sim.brief.v2.adult')).role") == 'test-role'
    # 瀏覽器封鎖第三方儲存：面板 iframe 裡 IndexedDB 與 localStorage 都不能用（玩家截圖「這個對話還沒有角色」）
    pg2 = b.new_page(viewport={'width': 1366, 'height': 820})
    pg2.on('pageerror', lambda e: errs.append(str(e)))
    pg2.add_init_script('window.WORLD_JSON=' + json.dumps(world))
    pg2.add_init_script("""if (window !== window.top) {
      Object.defineProperty(window, 'indexedDB', { get: function () { throw new DOMException('blocked', 'SecurityError'); } });
      Object.defineProperty(window, 'localStorage', { get: function () { throw new DOMException('blocked', 'SecurityError'); } });
    }""")
    pg2.goto('http://127.0.0.1:8766/test/host.html?roleId=test-role')
    pg2.evaluate("() => { localStorage.clear(); window.__simNet = { id: 'conv-B', vue: '' }; }")
    pg2.evaluate("c => { (0,eval)(c) }", code)
    pg2.wait_for_function("() => { var r = document.getElementById('sim-root'); return r && r.className === ''; }", timeout=8000)
    f2 = None
    for _ in range(40):
        pg2.wait_for_timeout(250)
        f2 = next((f for f in pg2.frames if 'index.html' in f.url), None)
        if f2:
            try:
                f2.wait_for_selector('#cfName', timeout=500); break
            except Exception: pass
    assert f2, '面板 iframe 沒載入（封鎖儲存）'
    f2.fill('#cfName', '齊格飛'); f2.fill('#cfCore', '銀河英雄傳說'); f2.click('#cfGo')
    f2.wait_for_selector('#cwGo', timeout=10000); pg2.wait_for_timeout(2500)
    mb = f2.query_selector('.m-box'); assert not (mb and mb.is_visible() and '還沒有角色' in mb.inner_text()), '封鎖儲存：建立世界途中存檔不見'
    f2.click('#cwGo'); pg2.wait_for_timeout(3000)
    assert '帝國馬克 770' in f2.inner_text('#top'), '封鎖儲存：開局後面板沒有角色'
    mb = f2.query_selector('.m-box'); assert not (mb and mb.is_visible()), '封鎖儲存：跳出視窗 ' + (mb.inner_text()[:60] if mb else '')
    assert 'conv-B' in pg2.evaluate("() => localStorage.getItem('sim.bak.v1.adult') || ''"), '沒有備份到 LunaTalk 頁面'
    # 面板重新載入（記憶體清空）：從頁面備份讀回
    f2.evaluate('location.reload()'); pg2.wait_for_timeout(5000)
    f2 = next((f for f in pg2.frames if 'index.html' in f.url), None)
    assert '帝國馬克 770' in f2.inner_text('#top'), '封鎖儲存：重新載入後沒從備份讀回 ' + f2.inner_text('#top')[:80]
    # 平台的「刪除」清空整段對話但對話編號不變：不能讀回舊角色，要重新建立世界
    pg4 = b.new_page(viewport={'width': 1366, 'height': 820})
    pg4.on('pageerror', lambda e: errs.append(str(e)))
    pg4.add_init_script('window.WORLD_JSON=' + json.dumps(world))
    pg4.goto('http://127.0.0.1:8766/test/host.html?roleId=test-role')
    pg4.evaluate("() => { localStorage.clear(); window.__simNet = { id: 'conv-D', vue: '' }; }")
    pg4.evaluate("c => { (0,eval)(c) }", code)
    f4 = None
    for _ in range(40):
        pg4.wait_for_timeout(250)
        f4 = next((f for f in pg4.frames if 'index.html' in f.url), None)
        if f4:
            try:
                f4.wait_for_selector('#cfName', timeout=500); break
            except Exception: pass
    f4.fill('#cfName', '齊格飛'); f4.fill('#cfCore', '銀河英雄傳說'); f4.click('#cfGo')
    f4.wait_for_selector('#cwGo', timeout=10000); f4.click('#cwGo'); pg4.wait_for_timeout(3000)
    assert '帝國馬克 770' in f4.inner_text('#top')
    # 時空列寫 10:00、回覆沒有 time 事件：面板時間跟著時空列校正（原本 09:47）
    assert '10:00' in f4.inner_text('#top'), '面板時間沒跟時空列校正：' + f4.inner_text('#top')[:80]
    # 回溯／重說／改寫（LTRewind）：再玩一回合 → 770-30=740
    f4.fill('#input', '回辦公室交報告'); f4.press('#input', 'Enter'); pg4.wait_for_timeout(3500)
    assert '帝國馬克 740' in f4.inner_text('#top'), f4.inner_text('#top')[:80]
    # 重說／改寫：最後一則 AI 回覆換了內容（-50）→ 先退回 770 再套用 → 720，不是 690
    pg4.evaluate("""() => { var a = [...document.querySelectorAll('#chat .message-item.is-ai')].pop(); a.querySelector('.hc-p').textContent = '艾莉卡改口了。';
      a.querySelector('.sim-ev').textContent = JSON.stringify({ protocol: 'sim/v1', events: [{ type: 'res', key: 'mark', n: -50, why: '午餐' }] }); }""")
    pg4.wait_for_timeout(3500)
    assert '帝國馬克 720' in f4.inner_text('#top'), '重說後數值不對：' + f4.inner_text('#top')[:80]
    # 回溯：刪掉最後一回合（玩家＋AI）→ 退回 770
    pg4.evaluate("() => { var m = [...document.querySelectorAll('#chat .message-item')]; m.slice(-2).forEach(x => x.remove()); }")
    pg4.wait_for_timeout(7000)
    assert '帝國馬克 770' in f4.inner_text('#top'), '回溯後數值沒退回：' + f4.inner_text('#top')[:80]
    # 重新載入面板不誤判
    f4.evaluate('location.reload()'); pg4.wait_for_timeout(8000)
    f4 = next((f for f in pg4.frames if 'index.html' in f.url), None)
    assert '帝國馬克 770' in f4.inner_text('#top'), '重新載入後數值變了：' + f4.inner_text('#top')[:80]
    pg4.evaluate("() => { var m = document.querySelectorAll('#chat .message-item'); for (var i = 1; i < m.length; i++) m[i].remove(); }")
    pg4.wait_for_timeout(3500)
    assert f4.is_visible('#cfName'), '對話被清空後沒有回到建立世界'
    assert '帝國馬克 770' not in f4.inner_text('#top'), '對話被清空後還讀到舊角色'
    f4.evaluate('location.reload()'); pg4.wait_for_timeout(5000)
    f4 = next((f for f in pg4.frames if 'index.html' in f.url), None)
    assert '帝國馬克 770' not in f4.inner_text('#top'), '清空後重新載入又讀回舊角色'
    # 對話編號被給成另一張卡的（手機 KeepAlive）：讀到模式不同的存檔，不能載入
    pg5 = b.new_page(viewport={'width': 1366, 'height': 820})
    pg5.on('pageerror', lambda e: errs.append(str(e)))
    pg5.add_init_script('window.WORLD_JSON=' + json.dumps(world))
    pg5.goto('http://127.0.0.1:8766/test/host.html?roleId=test-role')
    pg5.evaluate("""() => new Promise(res => { localStorage.clear(); window.__simNet = { id: 'conv-X', vue: '' };
      var r = indexedDB.open('lt-store', 1); r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
      r.onsuccess = () => { var tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ ver: 1, mode: 'all', adult: false, phase: 'play', player: { name: '別卡角色' }, pack: { name: '別卡世界' }, uSeen: 0 }, 'sim:conv:conv-X'); tx.oncomplete = () => res(1); }; })""")
    pg5.evaluate("c => { (0,eval)(c) }", code)
    f5 = None
    for _ in range(40):
        pg5.wait_for_timeout(250)
        f5 = next((f for f in pg5.frames if 'index.html' in f.url), None)
        if f5:
            try:
                f5.wait_for_selector('#cfName', timeout=500); break
            except Exception: pass
    assert f5.is_visible('#cfName'), '讀到別張卡的存檔時沒有回到建立世界'
    assert '別卡角色' not in f5.inner_text('body'), '載入了別張卡的存檔'
    # 換模型：頂欄與開局表單都有按鈕，按下打開選模型視窗（宿主端模組在測試頁不存在，會顯示錯誤與「打開平台選單」）
    assert f5.query_selector('#top .ltm-btn'), '頂欄沒有模型按鈕'
    assert f5.is_visible('#cfModel'), '開局表單沒有模型按鈕'
    f5.click('#cfModel'); f5.wait_for_selector('.ltm-ov', timeout=3000)
    f5.click('.ltm-x'); pg5.wait_for_timeout(200)
    f5.fill('#cfName', '齊格飛'); f5.fill('#cfCore', '銀河英雄傳說'); f5.click('#cfGo'); f5.wait_for_selector('#cwGo', timeout=10000)
    kept = pg5.evaluate("""() => new Promise(res => { var r = indexedDB.open('lt-store', 1); r.onsuccess = () => { var q = r.result.transaction('kv').objectStore('kv').get('sim:conv:conv-X'); q.onsuccess = () => res(q.result && q.result.player.name); }; })""")
    assert kept == '別卡角色', '別張卡的存檔被蓋掉了：' + str(kept)
    # 面板頁連不上（網路擋住 github.io）：12 秒後顯示說明，按「回聊天」縮回浮動鈕
    pg3 = b.new_page(viewport={'width': 390, 'height': 800})
    pg3.goto('http://127.0.0.1:8766/test/host.html?roleId=test-role')
    pg3.evaluate("() => { localStorage.clear(); window.__simNet = { id: 'conv-C', vue: '' }; }")
    pg3.evaluate("c => { (0,eval)(c) }", code.replace('http://127.0.0.1:8766/index.html', 'http://127.0.0.1:9/index.html'))
    pg3.wait_for_selector('.sim-fail', state='visible', timeout=20000)
    assert 'github.io' in pg3.inner_text('.sim-fail')
    pg3.click('.sim-fail [data-f="back"]'); pg3.wait_for_timeout(400)
    assert pg3.is_visible('.sim-fab') and not pg3.is_visible('.sim-fail'), '回聊天後沒縮回浮動鈕'
    b.close()
srv.shutdown()
print('錯誤：', errs or '無'); print('全部通過' if not errs else '有錯誤')
