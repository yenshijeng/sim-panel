"""跨卡讀檔阻擋測試（2026-12-11）：python3 -I test/crosscard.py <repo>
存檔碼、沿用最近的角色都不能跨卡：role 不同、mode 不同、沒有 mode 但帶成人數值的舊存檔進全年齡卡，一律拒絕。"""
import sys, threading, http.server, functools
from playwright.sync_api import sync_playwright
repo = sys.argv[1]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8767), functools.partial(Q, directory=repo))
threading.Thread(target=srv.serve_forever, daemon=True).start()
R_ALL, R_ADULT = 'role-all-67289e91', 'role-adult-d26f0731'
OTHER = '這是另一張卡的存檔'
MK = """async ([mode, role, legacy]) => {
  var f = { type: '自訂', core: '測試', name: '測試者', gender: '男', age: '20', who: '', gen: 'ai', look: '', ability: '', scene: '', tone: '', traits: [], prefer: '' };
  var s = SIM.engine.create(f, 'x', mode); s.phase = 'play';
  if (role) s.role = role;
  if (legacy) { delete s.mode; }
  return await SIM.store.exportCodeZ(s);
}"""
errs, results = [], []
def check(name, cond, extra=''):
    results.append(('✅' if cond else '❌') + ' ' + name + (' ｜' + extra if extra and not cond else ''))

def panel(pg, mode, role, conv='conv-1', u=0):
    pg.goto(f'http://127.0.0.1:8767/test/crosscard_host.html?mode={mode}')
    fr = None
    for _ in range(40):
        pg.wait_for_timeout(200)
        fr = next((x for x in pg.frames if 'index.html' in x.url), None)
        if fr and fr.evaluate('!!window.SIM && !!SIM.store'): break
    pg.evaluate(f"sendConv('{conv}', {u}, '{role}')"); pg.wait_for_timeout(800)
    return fr

def try_import(fr, code):
    fr.evaluate("() => document.querySelector('[data-a=\"menu\"]').click()"); fr.wait_for_selector('#mCode')
    fr.evaluate("c => { document.getElementById('mCode').value = c; document.getElementById('mImp').click(); }", code); fr.wait_for_timeout(700)
    return fr.inner_text('#toast')

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1260, 'height': 800})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    # 先在成人版產生存檔碼
    fr = panel(pg, 'adult', R_ADULT)
    code_adult = fr.evaluate(MK, ['adult', R_ADULT, False])
    code_all_same = fr.evaluate(MK, ['all', R_ALL, False])
    code_all_other = fr.evaluate(MK, ['all', 'role-someone-else', False])
    code_legacy_adult = fr.evaluate(MK, ['adult', '', True])
    # 成人版卡：匯入全年齡卡的存檔碼 → 拒絕
    t = try_import(fr, code_all_same); check('成人版卡匯入全年齡存檔碼被拒絕', OTHER in t, t)
    t = try_import(fr, code_adult); check('成人版卡匯入自己的存檔碼可以', '已匯入' in t, t)
    exported = fr.evaluate("() => new Promise(r => { document.querySelector('[data-a=\"menu\"]').click(); setTimeout(() => { document.getElementById('mPic').checked = false; document.getElementById('mExp').click(); setTimeout(() => r(document.getElementById('mCode').value), 600); }, 200); })")
    dec = fr.evaluate("c => SIM.store.importCodeZ(c).then(s => ({ role: s.role, mode: s.mode }))", exported)
    check('匯出的存檔碼帶 role 與 mode', dec == {'role': R_ADULT, 'mode': 'adult'}, str(dec))
    # 全年齡卡
    fr = panel(pg, 'all', R_ALL)
    t = try_import(fr, code_adult); check('全年齡卡匯入成人版存檔碼被拒絕', OTHER in t, t)
    t = try_import(fr, exported); check('全年齡卡匯入成人版卡剛匯出的存檔碼被拒絕', OTHER in t, t)
    t = try_import(fr, code_all_other); check('同模式但不同卡（role 不同）被拒絕', OTHER in t, t)
    t = try_import(fr, code_legacy_adult); check('沒有 mode、帶成人數值的舊存檔碼不能進全年齡卡', OTHER in t, t)
    has_char = fr.evaluate("() => !!document.querySelector('#top') && document.getElementById('top').innerText.indexOf('測試者') >= 0")
    check('被拒絕後面板沒有載入任何角色', not has_char)
    t = try_import(fr, code_all_same); check('全年齡卡匯入自己的存檔碼可以', '已匯入' in t, t)
    # 兩張卡用了同一個對話編號：全年齡卡改存到 conv-1@roleId，成人版那份不能被蓋掉
    mine = fr.evaluate(f"() => SIM.store.get('conv:conv-1@{R_ALL}').then(s => s && {{ adult: s.adult, mode: s.mode, role: s.role }})")
    check('匯入後存檔是全年齡、記著這張卡', mine == {'adult': False, 'mode': 'all', 'role': R_ALL}, str(mine))
    theirs = fr.evaluate("() => SIM.store.get('conv:conv-1').then(s => s && { mode: s.mode, role: s.role })")
    check('成人版卡的存檔沒有被蓋掉', theirs == {'mode': 'adult', 'role': R_ADULT}, str(theirs))
    # 沿用最近的角色：last.all 是另一張卡留下的 → 不提供
    fr.evaluate(f"() => SIM.store.set('last.all', {{ conv: 'conv-1', mode: 'all', role: 'role-someone-else', name: '別卡角色', world: 'W', at: 1 }})")
    fr = panel(pg, 'all', R_ALL, conv='conv-2', u=3)
    fr.wait_for_timeout(500)
    box = fr.inner_text('.m-box') if fr.query_selector('.m-box') else ''
    check('「沿用最近的角色」不列出另一張卡的角色', '這個對話還沒有角色' in box and '別卡角色' not in box, box[:80])
    fr.evaluate(f"() => SIM.store.set('last.all', {{ conv: 'conv-1', mode: 'all', role: '{R_ALL}', name: '測試者', world: 'W', at: 1 }})")
    fr = panel(pg, 'all', R_ALL, conv='conv-3', u=3)
    fr.wait_for_timeout(500)
    box = fr.inner_text('.m-box') if fr.query_selector('.m-box') else ''
    check('「沿用最近的角色」同一張卡仍會列出', '沿用最近的角色：測試者' in box, box[:80])
    b.close()
print('\n'.join(results))
print('pageerror:', errs if errs else '無')
sys.exit(0 if all(r.startswith('✅') for r in results) and not errs else 1)
