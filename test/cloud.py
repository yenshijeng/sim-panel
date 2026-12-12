"""雲端存檔 P1 測試（2026-12-11）：python3 -I test/cloud.py <repo>
用假的 lt-save Worker（攔截 https://lt-save.chicofy.workers.dev）模擬兩台裝置與兩張卡：
開啟雲端存檔、上傳、另一台輸入同步碼後載入、衝突詢問、換裝置提示、清單與刪除、不能跨卡讀檔。"""
import sys, json, threading, http.server, functools, urllib.parse
from playwright.sync_api import sync_playwright
repo = sys.argv[1]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8768), functools.partial(Q, directory=repo))
threading.Thread(target=srv.serve_forever, daemon=True).start()
R_ALL, R_ADULT = 'role-all-67289e91', 'role-adult-d26f0731'
OTHER = '這是另一張卡的存檔'
API = 'https://lt-save.chicofy.workers.dev'

# ---- 假 Worker：行為照 lt-save_worker_v0.1.js ----
DB, LOG = {}, []
def worker(route):
    rq = route.request
    u = urllib.parse.urlparse(rq.url); q = dict(urllib.parse.parse_qsl(u.query))
    code = (rq.headers.get('x-sync-code') or '').upper()
    LOG.append({'method': rq.method, 'path': u.path, 'q': q, 'code': code, 'url': rq.url})
    hdr = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Code', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS'}
    def out(o, st=200): route.fulfill(status=st, headers=hdr, content_type='application/json', body=json.dumps(o))
    if rq.method == 'OPTIONS': return route.fulfill(status=204, headers=hdr, body='')
    if u.path == '/v1/ping': return out({'ok': True, 'ver': '0.1'})
    if len(code) != 16: return out({'error': 'bad_code'}, 400)
    if u.path == '/v1/save' and rq.method == 'GET':
        r = DB.get((code, q['game'], q['role'], q['key']))
        return out({k: r[k] for k in ('mode', 'ver', 'updated', 'label', 'uSeen', 'data')}) if r else out({'error': 'not_found'}, 404)
    if u.path == '/v1/save' and rq.method == 'POST':
        b = json.loads(rq.post_data); k = (code, b['game'], b['role'], b['key']); cur = DB.get(k)
        if cur:
            if cur['ver'] != b['base']: return out({'error': 'conflict', 'remote': {'ver': cur['ver'], 'updated': cur['updated'], 'label': cur['label']}}, 409)
            ver = cur['ver'] + 1
        else:
            if b['base'] != 0: return out({'error': 'conflict', 'remote': None}, 409)
            ver = 1
        DB[k] = {'mode': b['mode'], 'ver': ver, 'updated': 1765400000000 + len(LOG), 'label': b['label'], 'uSeen': b['uSeen'], 'data': b['data'], 'size': len(b['data'])}
        return out({'ver': ver, 'updated': DB[k]['updated']})
    if u.path == '/v1/list':
        items = [{'key': k[3], 'ver': v['ver'], 'updated': v['updated'], 'size': v['size'], 'label': v['label']} for k, v in DB.items() if k[0] == code and k[1] == q['game'] and k[2] == q['role']]
        return out({'items': items})
    if u.path == '/v1/save' and rq.method == 'DELETE':
        DB.pop((code, q['game'], q['role'], q['key']), None); return out({'ok': True})
    out({'error': 'not_found'}, 404)

MK = """async ([mode, role, name]) => {
  var f = { type: '自訂', core: '測試', name: name, gender: '男', age: '20', who: '', gen: 'ai', look: '', ability: '', scene: '', tone: '', traits: [], prefer: '' };
  var s = SIM.engine.create(f, 'x', mode); s.phase = 'play'; s.role = role;
  return await SIM.store.exportCodeZ(s);
}"""
errs, results, dialogs = [], [], []
def check(name, cond, extra=''):
    results.append(('✅' if cond else '❌') + ' ' + name + (' ｜' + str(extra)[:160] if extra and not cond else ''))

def device(b):
    ctx = b.new_context(viewport={'width': 1260, 'height': 800})
    ctx.route(API + '/**', worker)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
    return pg

def panel(pg, mode, role, conv, u):
    pg.goto(f'http://127.0.0.1:8768/test/crosscard_host.html?mode={mode}')
    fr = None
    for _ in range(40):
        pg.wait_for_timeout(200)
        fr = next((x for x in pg.frames if 'index.html' in x.url), None)
        if fr and fr.evaluate('!!window.SIM && !!SIM.store && !!window.LTCloud'): break
    fr.evaluate("() => SIM.store.set('cloud.auto', 0)")   # P1 測試只測手動；自動上傳另見 cloud_auto.py
    if not fr.evaluate("() => window.__noauto"):
        pg.reload()
        for _ in range(40):
            pg.wait_for_timeout(200)
            fr = next((x for x in pg.frames if 'index.html' in x.url), None)
            if fr and fr.evaluate('!!window.SIM && !!SIM.store && !!window.LTCloud'): break
    pg.evaluate(f"sendConv('{conv}', {u}, '{role}')"); pg.wait_for_timeout(900)
    return fr

def menu(fr):
    fr.evaluate("() => document.querySelector('[data-a=\"menu\"]').click()"); fr.wait_for_selector('#mCloud h4')
def click(fr, sel, wait=900):
    fr.evaluate("s => document.querySelector(s).click()", sel); fr.wait_for_timeout(wait)
def toast(fr): return fr.inner_text('#toast')
def name(fr): return fr.evaluate("() => SIM.store.get('conv:c1').then(s => (s && s.player && s.player.name) || '')")

with sync_playwright() as p:
    b = p.chromium.launch()
    # ===== 裝置一：全年齡卡，對話 c1 =====
    A = device(b)
    fr = panel(A, 'all', R_ALL, 'c1', 0)
    code = fr.evaluate(MK, ['all', R_ALL, '甲裝置角色'])
    menu(fr); fr.evaluate("c => { document.getElementById('mCode').value = c; document.getElementById('mImp').click(); }", code); fr.wait_for_timeout(700)
    menu(fr)
    check('沒有同步碼時顯示「開啟雲端存檔」', fr.query_selector('#cOn') is not None)
    click(fr, '#cOn', 500)
    sync = fr.evaluate("() => document.getElementById('cCode').innerText")
    check('開啟後顯示 4-4-4-4 同步碼', len(sync) == 19 and sync.count('-') == 3, sync)
    stored = fr.evaluate("() => SIM.store.get('cloud.code')")
    check('同步碼存在面板儲存', stored == sync.replace('-', ''), stored)
    click(fr, '#cUp')
    t = toast(fr); check('上傳成功', '已上傳到雲端' in t and '甲裝置角色' in t, t)
    rec = DB.get((stored, 'sim', R_ALL, 'conv:c1'))
    check('雲端紀錄：卡片、模式、版本 1', rec and rec['mode'] == 'all' and rec['ver'] == 1, rec and {k: rec[k] for k in ('mode', 'ver', 'label')})
    post = [x for x in LOG if x['method'] == 'POST'][-1]
    check('同步碼只放在 header，沒有出現在網址', stored not in post['url'] and post['code'] == stored, post['url'])
    click(fr, '#cUp')
    check('再上傳一次，版本 2（不跳衝突）', DB[(stored, 'sim', R_ALL, 'conv:c1')]['ver'] == 2 and not dialogs, dialogs)

    # ===== 裝置二：沒有同步碼，打開同一個對話 =====
    B = device(b)
    fr2 = panel(B, 'all', R_ALL, 'c1', 4)
    box = fr2.inner_text('.m-box')
    check('新裝置沒有存檔：提示「輸入同步碼」', '這個對話還沒有角色' in box and '輸入同步碼' in box, box[:120])
    click(fr2, '#nsCode', 300); fr2.wait_for_selector('#cIn')
    fr2.evaluate("c => { document.getElementById('cIn').value = c.toLowerCase(); document.getElementById('cSet').click(); }", sync); fr2.wait_for_timeout(900)
    t = toast(fr2); check('輸入同步碼（小寫也可以）後顯示雲端份數', '1 份存檔' in t, t)
    click(fr2, '#cDown')
    t = toast(fr2); check('從雲端載入這個對話', '已從雲端載入' in t and '甲裝置角色' in name(fr2), t)
    # 裝置二改動後上傳 → 版本 3
    fr2.evaluate("() => { document.querySelector('[data-a=\"menu\"]').click(); }"); fr2.wait_for_selector('#cUp')
    click(fr2, '#cUp')
    check('裝置二上傳，版本 3', DB[(stored, 'sim', R_ALL, 'conv:c1')]['ver'] == 3, DB[(stored, 'sim', R_ALL, 'conv:c1')]['ver'])

    # ===== 回到裝置一：本機記的是版本 2 → 上傳要先問 =====
    menu(fr); click(fr, '#cUp')
    check('裝置一上傳時跳出「雲端比較新」詢問', any('比較新' in d for d in dialogs), dialogs)
    check('同意覆蓋後版本 4', DB[(stored, 'sim', R_ALL, 'conv:c1')]['ver'] == 4)

    # ===== 裝置三：已有同步碼、打開同一個對話 → 直接提示從雲端載入 =====
    C = device(b)
    fr3 = panel(C, 'all', R_ALL, 'zz', 0)
    fr3.evaluate("c => SIM.store.set('cloud.code', c)", stored)
    fr3 = panel(C, 'all', R_ALL, 'c1', 2)
    fr3.wait_for_timeout(600)
    box = fr3.inner_text('.m-box')
    check('有同步碼的新裝置：直接提示「從雲端載入」', '從雲端載入：' in box and '甲裝置角色' in box, box[:160])
    click(fr3, '#nsCl')
    check('按下後載入成功', '甲裝置角色' in name(fr3), toast(fr3))

    # ===== 不能跨卡：成人版卡用同一組同步碼 =====
    D = device(b)
    fr4 = panel(D, 'adult', R_ADULT, 'zz', 0)
    fr4.evaluate("c => SIM.store.set('cloud.code', c)", stored)
    fr4 = panel(D, 'adult', R_ADULT, 'c1', 2)
    box = fr4.inner_text('.m-box')
    check('成人版卡看不到全年齡卡在雲端的同一個對話', '從雲端載入' not in box and '甲裝置角色' not in box, box[:160])
    menu(fr4); click(fr4, '#cList')
    lst = fr4.inner_text('#cListBox')
    check('成人版卡的雲端清單是空的', '還沒有存檔' in lst, lst)
    click(fr4, '#cDown')
    check('成人版卡「從雲端載入這個對話」讀不到', '雲端沒有這個對話的存檔' in toast(fr4), toast(fr4))
    gets = [x for x in LOG if x['method'] == 'GET' and x['path'] != '/v1/ping' and x['code'] == stored]
    check('每個請求都帶這張卡的 role', all(x['q'].get('role') in (R_ALL, R_ADULT) for x in gets))
    # 就算雲端被塞了另一張卡的存檔（防呆），面板也不套用
    DB[(stored, 'sim', R_ADULT, 'conv:c1')] = dict(DB[(stored, 'sim', R_ALL, 'conv:c1')], mode='adult')
    click(fr4, '#cDown')
    check('雲端紀錄裡其實是全年齡卡的存檔 → 拒絕', OTHER in toast(fr4) and '甲裝置角色' not in name(fr4), toast(fr4))
    del DB[(stored, 'sim', R_ADULT, 'conv:c1')]

    # ===== 清單與刪除（裝置一）=====
    menu(fr); click(fr, '#cList')
    lst = fr.inner_text('#cListBox')
    check('清單列出這個對話', '甲裝置角色' in lst and '這個對話' in lst, lst)
    click(fr, '[data-cd="0"]')
    check('刪除後雲端沒有這份', (stored, 'sim', R_ALL, 'conv:c1') not in DB)
    check('刪除後本機版本號歸零', fr.evaluate(f"() => SIM.store.get('cloud.ver.{R_ALL}.conv:c1')") in (None, 0))
    click(fr, '#cUp')
    check('刪除後再上傳＝新存檔版本 1', DB[(stored, 'sim', R_ALL, 'conv:c1')]['ver'] == 1)
    # 移除同步碼
    menu(fr); click(fr, '#cOff', 500)
    check('移除同步碼後回到「開啟雲端存檔」', fr.query_selector('#cOn') is not None and fr.evaluate("() => SIM.store.get('cloud.code')") is None)
    check('移除同步碼不會刪雲端存檔', (stored, 'sim', R_ALL, 'conv:c1') in DB)
    b.close()
print('\n'.join(results))
print('pageerror:', errs if errs else '無')
sys.exit(0 if all(r.startswith('✅') for r in results) and not errs else 1)
