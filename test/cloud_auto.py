"""雲端存檔 P2 測試（2026-12-12）：python3 -I test/cloud_auto.py <repo>
假 Worker（攔截 https://lt-save.chicofy.workers.dev），自動上傳延遲縮成 600ms（window.LT_CLOUD_DELAY）。
測：自動上傳與合併、頂欄雲朵狀態、同步碼備份到 LunaTalk 頁面、換裝置提示、
別的裝置玩過時跳選擇（用雲端／用這台）、自動上傳遇到衝突不覆蓋、換對話先補送、離開頁面立刻送、關閉自動上傳。
12-12 真站實測後補：離開頁面要在同一輪送出 keepalive、重新打開時補傳沒送到的進度、從雲端載入後不回傳。"""
import sys, json, threading, http.server, functools, urllib.parse
from playwright.sync_api import sync_playwright
repo = sys.argv[1]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8770), functools.partial(Q, directory=repo))
threading.Thread(target=srv.serve_forever, daemon=True).start()
R_ALL, R_ADULT = 'role-all-67289e91', 'role-adult-d26f0731'
API = 'https://lt-save.chicofy.workers.dev'
CODE = '7KQ4M2XP9RTD8HVA'

DB, LOG = {}, []
def worker(route):
    rq = route.request
    u = urllib.parse.urlparse(rq.url); q = dict(urllib.parse.parse_qsl(u.query))
    code = (rq.headers.get('x-sync-code') or '').upper()
    hdr = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Code', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS'}
    def out(o, st=200): route.fulfill(status=st, headers=hdr, content_type='application/json', body=json.dumps(o))
    if rq.method == 'OPTIONS': return route.fulfill(status=204, headers=hdr, body='')
    body = json.loads(rq.post_data) if rq.method == 'POST' else {}
    LOG.append({'method': rq.method, 'path': u.path, 'q': q, 'key': q.get('key') or body.get('key'), 'role': q.get('role') or body.get('role'), 'base': body.get('base')})
    if u.path == '/v1/ping': return out({'ok': True, 'ver': '0.1'})
    if len(code) != 16: return out({'error': 'bad_code'}, 400)
    if u.path == '/v1/save' and rq.method == 'GET':
        r = DB.get((code, q['game'], q['role'], q['key']))
        return out({k: r[k] for k in ('mode', 'ver', 'updated', 'label', 'uSeen', 'data')}) if r else out({'error': 'not_found'}, 404)
    if u.path == '/v1/save' and rq.method == 'POST':
        b = body; k = (code, b['game'], b['role'], b['key']); cur = DB.get(k)
        if cur:
            if cur['ver'] != b['base']: return out({'error': 'conflict', 'remote': {'ver': cur['ver'], 'updated': cur['updated'], 'label': cur['label']}}, 409)
            ver = cur['ver'] + 1
        else:
            if b['base'] != 0: return out({'error': 'conflict', 'remote': None}, 409)
            ver = 1
        DB[k] = {'mode': b['mode'], 'ver': ver, 'updated': 1765400000000 + len(LOG) * 1000, 'label': b['label'], 'uSeen': b['uSeen'], 'data': b['data'], 'size': len(b['data'])}
        return out({'ver': ver, 'updated': DB[k]['updated']})
    if u.path == '/v1/list':
        return out({'items': [{'key': k[3], 'ver': v['ver'], 'updated': v['updated'], 'size': v['size'], 'label': v['label']} for k, v in DB.items() if k[0] == code and k[1] == q['game'] and k[2] == q['role']]})
    if u.path == '/v1/save' and rq.method == 'DELETE':
        DB.pop((code, q['game'], q['role'], q['key']), None); return out({'ok': True})
    out({'error': 'not_found'}, 404)

MK = """async ([mode, role, name]) => {
  var f = { type: '自訂', core: '測試', name: name, gender: '男', age: '20', who: '', gen: 'ai', look: '', ability: '', scene: '', tone: '', traits: [], prefer: '' };
  var s = SIM.engine.create(f, 'x', mode); s.phase = 'play'; s.turns = 0; s.role = role;
  return await SIM.store.exportCodeZ(s);
}"""
errs, results = [], []
def check(name, cond, extra=''):
    results.append(('✅' if cond else '❌') + ' ' + name + (' ｜' + str(extra)[:180] if extra and not cond else ''))
def posts(key=None, role=R_ALL): return [x for x in LOG if x['method'] == 'POST' and (key is None or x['key'] == key) and x['role'] == role]
def rec(key, role=R_ALL): return DB.get((CODE, 'sim', role, key))

def device(b):
    ctx = b.new_context(viewport={'width': 1260, 'height': 800})
    ctx.route(API + '/**', worker)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('dialog', lambda d: d.accept())
    return pg
def frame(pg):
    for _ in range(40):
        pg.wait_for_timeout(200)
        fr = next((x for x in pg.frames if 'index.html' in x.url), None)
        if fr and fr.evaluate('!!window.SIM && !!SIM.store && !!window.LTCloud'):
            fr.evaluate('window.LT_CLOUD_DELAY = 600'); return fr
def panel(pg, mode, role, conv, u, cloud=''):
    pg.goto(f'http://127.0.0.1:8770/test/cloud_host.html?mode={mode}')
    fr = frame(pg)
    pg.evaluate(f"sendConv('{conv}', {u}, '{role}', '{cloud}')"); pg.wait_for_timeout(1000)
    return fr
def conv(pg, c, u, role=R_ALL, cloud=''): pg.evaluate(f"sendConv('{c}', {u}, '{role}', '{cloud}')"); pg.wait_for_timeout(1000)
def click(fr, sel, wait=800): fr.evaluate("s => document.querySelector(s).click()", sel); fr.wait_for_timeout(wait)
def tick(fr):   # 讓面板存一次檔（切換自動配圖＝改 S 並呼叫 save）
    fr.evaluate("() => { document.querySelector('[data-a=\"menu\"]').click(); var c = document.getElementById('mArt'); c.checked = !c.checked; c.dispatchEvent(new Event('change')); document.getElementById('modal').hidden = true; }")
def cloudBtn(fr): return fr.evaluate("() => { var b = document.getElementById('tCloud'); return b.hidden ? '' : b.textContent; }")
def name(fr, c='c1'): return fr.evaluate(f"() => SIM.store.get('conv:{c}').then(s => (s && s.player && s.player.name) || '')")
def imp(fr, code):
    fr.evaluate("() => document.querySelector('[data-a=\"menu\"]').click()"); fr.wait_for_selector('#mCode')
    fr.evaluate("c => { document.getElementById('mCode').value = c; document.getElementById('mImp').click(); }", code); fr.wait_for_timeout(600)

with sync_playwright() as p:
    b = p.chromium.launch()
    # ===== 裝置一 =====
    A = device(b)
    fr = panel(A, 'all', R_ALL, 'c1', 3)
    imp(fr, fr.evaluate(MK, ['all', R_ALL, '甲角色']))
    check('沒有同步碼時頂欄不顯示雲朵', cloudBtn(fr) == '')
    check('沒有同步碼時不會上傳', not posts())
    fr.evaluate("() => document.querySelector('[data-a=\"menu\"]').click()"); fr.wait_for_selector('#cOn')
    click(fr, '#cOn', 1200)
    sync = fr.evaluate("() => SIM.store.get('cloud.code')")
    got = A.evaluate('got')
    check('開啟後請載入器把同步碼存到 LunaTalk 頁面', got and got[-1]['code'] == sync, got)
    r1 = DB.get((sync, 'sim', R_ALL, 'conv:c1')); check('開啟後馬上第一次上傳', r1 and r1['ver'] == 1, r1 and r1['ver'])
    check('頂欄雲朵顯示已同步 ☁ ✓', cloudBtn(fr) == '☁ ✓', cloudBtn(fr))
    # 之後的測試統一用固定同步碼
    fr.evaluate(f"() => {{ document.querySelector('[data-a=\"menu\"]').click(); }}"); fr.wait_for_selector('#cOff')
    click(fr, '#cOff', 500)
    check('移除同步碼時也通知載入器清掉', A.evaluate('got')[-1]['code'] == '', A.evaluate('got')[-1])
    DB.clear(); LOG.clear()
    fr.evaluate(f"() => {{ document.getElementById('cIn').value = '{CODE}'; document.getElementById('cSet').click(); }}"); fr.wait_for_timeout(1500)
    n0 = len(posts('conv:c1'))
    check('貼上同步碼後也自動上傳一次（換了同步碼，舊版本號作廢重送）', rec('conv:c1') and rec('conv:c1')['ver'] == 1, n0)
    # 合併：連續存 3 次只上傳 1 次
    for _ in range(3): tick(fr); fr.wait_for_timeout(100)
    check('存檔後先顯示待上傳 ☁ …', cloudBtn(fr) == '☁ …', cloudBtn(fr))
    fr.wait_for_timeout(1500)
    check('連續存 3 次只上傳 1 次', len(posts('conv:c1')) == n0 + 1, len(posts('conv:c1')) - n0)
    check('雲端版本 2、頂欄 ☁ ✓', rec('conv:c1')['ver'] == 2 and cloudBtn(fr) == '☁ ✓', (rec('conv:c1')['ver'], cloudBtn(fr)))
    # 離開頁面：立刻送，不等延遲
    fr.evaluate('window.LT_CLOUD_DELAY = 60000'); tick(fr); fr.wait_for_timeout(200)
    fr.evaluate("() => window.dispatchEvent(new Event('pagehide'))"); fr.wait_for_timeout(1000)
    check('離開頁面時立刻上傳排著的進度', rec('conv:c1')['ver'] == 3, rec('conv:c1')['ver'])
    fr.evaluate('window.LT_CLOUD_DELAY = 600')
    # 換對話：上一個對話排著的進度先補送到原本的位置
    fr.evaluate('window.LT_CLOUD_DELAY = 60000'); tick(fr); fr.wait_for_timeout(200)
    conv(A, 'c2', 3)
    fr.wait_for_timeout(800)
    check('換對話前先把上一個對話補送（鍵與卡片都對）', rec('conv:c1')['ver'] == 4 and posts('conv:c1')[-1]['role'] == R_ALL, rec('conv:c1')['ver'])
    check('新對話沒有角色時不上傳', not posts('conv:c2'))
    fr.evaluate('window.LT_CLOUD_DELAY = 600')
    conv(A, 'c1', 3)
    check('回到 c1：雲端與本機同版，不跳選擇', '雲端有比較新' not in fr.inner_text('#mBody') and cloudBtn(fr) == '☁ ✓', cloudBtn(fr))

    # ===== 裝置二：面板儲存是空的，同步碼由 LunaTalk 頁面帶來 =====
    B = device(b)
    fr2 = panel(B, 'all', R_ALL, 'c1', 5, CODE)
    fr2.wait_for_timeout(600)
    check('頁面帶來的同步碼被面板採用', fr2.evaluate("() => SIM.store.get('cloud.code')") == CODE)
    box = fr2.inner_text('.m-box')
    check('新裝置直接提示「從雲端載入」', '從雲端載入：' in box and '甲角色' in box, box[:120])
    click(fr2, '#nsCl', 1200)
    check('載入成功', name(fr2) == '甲角色')
    v_before = rec('conv:c1')['ver']
    # 裝置二玩一回合：AI 回覆帶 sim 事件 → 面板套用、回合數 +1
    fr2.evaluate("""() => window.postMessage({ lt: 1, t: 'events', id: 'm1', text: '```sim\\n{\"events\":[{\"type\":\"res\",\"key\":\"money\",\"delta\":5}]}\\n```' }, '*')""")
    fr2.wait_for_timeout(1500)
    check('裝置二玩了之後自動上傳（接在雲端版本後面，沒有衝突）', rec('conv:c1')['ver'] >= v_before + 1 and cloudBtn(fr2) == '☁ ✓', (v_before, rec('conv:c1')['ver'], cloudBtn(fr2)))

    # ===== 回到裝置一：別的裝置玩過 → 跳選擇 =====
    conv(A, 'c9', 0); conv(A, 'c1', 6)
    fr.wait_for_timeout(800)
    fr.wait_for_timeout(600)
    box = fr.inner_text('.m-box') if not fr.evaluate("() => document.getElementById('modal').hidden") else ''
    check('打開對話時發現不同 → 跳比較視窗', '雲端和這台的進度不一樣' in box, box[:120])
    hdr = fr.evaluate("() => [...document.querySelectorAll('.cfTbl tr:first-child th')].map(t => t.innerText)")
    check('比較表：雲端標「較新」', len(hdr) == 3 and '較新' in hdr[1] and '較新' not in hdr[2], hdr)
    check('比較表：雲端多玩一回合，標「進度較多」', '進度較多' in hdr[1] and '進度較多' not in hdr[2], hdr)
    rows = fr.evaluate("() => [...document.querySelectorAll('.cfTbl tr')].slice(1).map(r => r.cells[0].innerText)")
    check('比較表列出角色、最後存檔、遊戲內時間、回合、地點、狀態、紀事', rows == ['角色', '最後存檔', '遊戲內時間', '玩過的回合', '地點', '狀態', '紀事'], rows)
    check('預設按鈕是較新的「用雲端的進度」', fr.evaluate("() => document.getElementById('cfCloud').classList.contains('pri') && !document.getElementById('cfMine').classList.contains('pri')"))
    check('頂欄雲朵顯示 ☁ ⚠', cloudBtn(fr) == '☁ ⚠', cloudBtn(fr))
    vb = rec('conv:c1')['ver']
    click(fr, '#cfLater', 300)
    tick(fr); fr.wait_for_timeout(1500)
    check('不決定時暫停自動上傳，不會蓋掉雲端', rec('conv:c1')['ver'] == vb, (vb, rec('conv:c1')['ver']))
    click(fr, '#tCloud', 400)
    fr.wait_for_timeout(600)
    check('按頂欄雲朵再打開選擇', '雲端和這台的進度不一樣' in fr.inner_text('.m-box'))
    click(fr, '#cfCloud', 1500)
    check('選「用雲端的進度」後載入、狀態回到已同步', cloudBtn(fr) in ('☁ ✓', '☁ …', '☁ ↑'), cloudBtn(fr))

    # ===== 自動上傳途中遇到衝突（另一台剛上傳）=====
    fr.wait_for_timeout(1500)
    vb = rec('conv:c1')['ver']
    tick(fr2); fr2.wait_for_timeout(1500)           # 裝置二又上傳
    check('裝置二再上傳一次', rec('conv:c1')['ver'] == vb + 1, (vb, rec('conv:c1')['ver']))
    tick(fr); fr.wait_for_timeout(1500)             # 裝置一自動上傳 → 409
    check('裝置一自動上傳遇到衝突：不覆蓋、頂欄 ☁ ⚠', rec('conv:c1')['ver'] == vb + 1 and cloudBtn(fr) == '☁ ⚠', (rec('conv:c1')['ver'], cloudBtn(fr)))
    click(fr, '#tCloud', 1000)
    hdr = fr.evaluate("() => [...document.querySelectorAll('.cfTbl tr:first-child th')].map(t => t.innerText)")
    check('這台剛存檔：比較表標「這台」較新、預設按鈕換成用這台的', len(hdr) == 3 and '較新' in hdr[2] and '較新' not in hdr[1] and fr.evaluate("() => document.getElementById('cfMine').classList.contains('pri')"), hdr)
    click(fr, '#cfMine', 1500)
    check('選「用這台的進度」後覆蓋雲端', rec('conv:c1')['ver'] == vb + 2 and cloudBtn(fr) == '☁ ✓', (rec('conv:c1')['ver'], cloudBtn(fr)))

    # ===== 關閉自動上傳 =====
    fr.evaluate("() => document.querySelector('[data-a=\"menu\"]').click()"); fr.wait_for_selector('#cAuto')
    fr.evaluate("() => { var c = document.getElementById('cAuto'); c.checked = false; c.dispatchEvent(new Event('change')); document.getElementById('modal').hidden = true; }")
    n = len(posts('conv:c1')); tick(fr); fr.wait_for_timeout(1500)
    check('關閉自動上傳後存檔不會上傳', len(posts('conv:c1')) == n)
    check('關閉狀態記在面板儲存', fr.evaluate("() => SIM.store.get('cloud.auto')") == 0)

    # ===== 不能跨卡：成人版卡用同一組同步碼 =====
    D = device(b)
    fr4 = panel(D, 'adult', R_ADULT, 'c1', 3, CODE)
    box = fr4.inner_text('.m-box')
    check('成人版卡看不到全年齡卡的雲端進度', '從雲端載入' not in box and '甲角色' not in box, box[:100])
    imp(fr4, fr4.evaluate(MK, ['adult', R_ADULT, '乙角色']))
    fr4.wait_for_timeout(1500)
    check('成人版卡自動上傳到自己的位置', rec('conv:c1', R_ADULT) and rec('conv:c1', R_ADULT)['mode'] == 'adult' and all(x['role'] == R_ADULT for x in LOG if x['method'] == 'POST' and x['role'] != R_ALL))
    check('全年齡卡那份沒被動到', name(fr) == '甲角色' and rec('conv:c1')['mode'] == 'all')

    # ===== 真站實測（12-12）發現的三個缺口 =====
    C = device(b)
    fr5 = panel(C, 'all', R_ALL, 'c5', 3, CODE)
    imp(fr5, fr5.evaluate(MK, ['all', R_ALL, '丙角色']))
    fr5.wait_for_timeout(1500)
    check('（c5）匯入後上傳第一版', rec('conv:c5') and rec('conv:c5')['ver'] >= 1, rec('conv:c5'))
    v5 = rec('conv:c5')['ver']
    # 1. 離開頁面：真的關頁時沒有時間壓縮、讀版本號，要在同一輪就把 keepalive 請求送出
    fr5.evaluate('window.LT_CLOUD_DELAY = 60000'); tick(fr5); fr5.wait_for_timeout(800)
    sent = fr5.evaluate("""async () => {
      var L = [], of = window.fetch;
      window.fetch = function (u, i) { if (String(u).indexOf('lt-save') >= 0) L.push(!!(i && i.keepalive)); return of.apply(this, arguments); };
      window.dispatchEvent(new Event('pagehide'));
      for (var k = 0; k < 20; k++) await Promise.resolve();   /* 只給微任務，不給計時器與 IndexedDB 的回呼 */
      window.fetch = of; return L; }""")
    check('離開頁面：同一輪就送出 keepalive 上傳（不等壓縮與讀版本號）', sent == [True], sent)
    fr5.wait_for_timeout(800)
    check('離開頁面送出的進度到了雲端', rec('conv:c5')['ver'] == v5 + 1 and cloudBtn(fr5) == '☁ ✓', (v5, rec('conv:c5')['ver'], cloudBtn(fr5)))
    # 2. 上次離開前沒送到（網路斷、頁面被砍）：重新打開時雲端版本沒變，但這台有較新的進度 → 補傳
    tick(fr5); fr5.wait_for_timeout(800)
    fr5.evaluate("() => { window.fetch = function () { return Promise.reject(new TypeError('offline')); }; window.dispatchEvent(new Event('pagehide')); }")
    fr5.wait_for_timeout(600)
    v5 = rec('conv:c5')['ver']
    fr5 = panel(C, 'all', R_ALL, 'c5', 3, CODE)
    fr5.wait_for_timeout(1500)
    check('重新打開：雲端同版但這台有沒傳上去的進度 → 自動補傳', rec('conv:c5')['ver'] == v5 + 1 and cloudBtn(fr5) == '☁ ✓', (v5, rec('conv:c5')['ver'], cloudBtn(fr5)))
    n = len(posts('conv:c5'))
    fr5 = panel(C, 'all', R_ALL, 'c5', 3, CODE); fr5.wait_for_timeout(1500)
    check('再打開一次：已同步就不重傳', len(posts('conv:c5')) == n and cloudBtn(fr5) == '☁ ✓', (len(posts('conv:c5')) - n, cloudBtn(fr5)))
    # 3. 從雲端載入後不再把同一份傳回去（否則版本號 +1，原本那台下次會誤報衝突）
    fr5.evaluate("() => document.querySelector('[data-a=\"menu\"]').click()"); fr5.wait_for_selector('#cDown')
    n = len(posts('conv:c5')); v5 = rec('conv:c5')['ver']
    click(fr5, '#cDown', 2000)
    check('從雲端載入後不會把同一份再傳回去', len(posts('conv:c5')) == n and rec('conv:c5')['ver'] == v5 and cloudBtn(fr5) == '☁ ✓', (len(posts('conv:c5')) - n, cloudBtn(fr5)))
    b.close()
print('\n'.join(results))
print('pageerror:', errs if errs else '無')
sys.exit(0 if all(r.startswith('✅') for r in results) and not errs else 1)
