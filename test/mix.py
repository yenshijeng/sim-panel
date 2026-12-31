"""換對話混檔（2026-12-30）：python3 -I test/mix.py <repo> [all|adult]
換對話時聊天畫面先換、面板存檔晚一兩秒才換。這段空檔裡，新畫面的帳目（events）與時空列（hist → stPlace）
不能寫進前一局。普通版與「裏」各跑一次（不給模式就兩種都跑）。
參考 wanggou-panel/test/mix.py。"""
import sys, json, threading, http.server, functools
from playwright.sync_api import sync_playwright
repo = sys.argv[1]
modes = sys.argv[2:] or ['all', 'adult']
U = 'http://127.0.0.1:8772/'
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8772), functools.partial(Q, directory=repo))
threading.Thread(target=srv.serve_forever, daemon=True).start()
LOADER = open(repo + '/loader/loader.js', encoding='utf-8').read().replace(
    "https://yenshijeng.github.io/sim-panel/?mode='+MODE", U + "index.html?mode='+MODE")
assert U in LOADER
WORLD = open(repo + '/test/world.json', encoding='utf-8').read()
errs, bad = [], 0
def ok(c, m):
    global bad
    print('  ' + ('✓' if c else '✗'), m); bad += (not c)

# 只有開場白（帶一行還沒填的時空列）的新對話畫面
W0 = ('<div class="message-item is-ai"><div class="message-bubble"><p class="hc-st">？？？｜？？？</p>'
      '<p class="hc-p">你的世界，由你決定。按右下角開始。</p></div></div>')
W1 = W0.replace('<p class="hc-st">？？？｜？？？</p>', '')   # 沒有時空列的開場白
def user(t): return '<div class="message-item is-user"><div class="message-bubble">' + t + '</div></div>'
def ai(st, p, ev):
    return ('<div class="message-item is-ai"><div class="message-bubble"><p class="hc-st">' + st + '</p><p class="hc-p">' + p +
            '</p><div class="sim-ev" style="display:none">' + json.dumps({'protocol': 'sim/v1', 'events': ev}, ensure_ascii=False) + '</div></div></div>')

with sync_playwright() as p:
    b = p.chromium.launch()
    for mode in modes:
        print('== 模式', mode)
        ctx = b.new_context(viewport={'width': 1366, 'height': 820})
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errs.append(mode + ': ' + str(e)))
        pg.add_init_script('window.WORLD_JSON=' + json.dumps(WORLD))
        pg.goto(U + 'test/host.html?roleId=role-' + mode)
        pg.evaluate("h => { localStorage.clear(); window.__simNet = { id: 'E1', vue: '' }; document.getElementById('chat').innerHTML = h; }", W0)
        pg.evaluate("c => { (0,eval)(c) }", "window.SIM_MODE='" + mode + "';" + LOADER)
        fr = None
        for _ in range(60):
            pg.wait_for_timeout(250)
            fr = next((f for f in pg.frames if f.url.startswith(U + 'index.html')), None)
            if fr:
                try: fr.wait_for_selector('#cfName', timeout=500); break
                except Exception: pass
        assert fr, '面板沒出現'
        def nid(i): pg.evaluate("i => { window.__simNet = { id: i, vue: '' }; }", i)
        def chat(h=None):
            if h is None: return pg.evaluate("document.getElementById('chat').innerHTML")
            pg.evaluate("h => { document.getElementById('chat').innerHTML = h }", h)
        def val(c):
            return fr.evaluate("""c => SIM.store.get('conv:' + c).then(s => s && JSON.stringify([s.player.name, s.place, s.time,
              s.res, s.items.map(i => i.name + ':' + i.n), (s.evd || []).length, s.turns | 0]))""", c)
        def create(name):
            fr.wait_for_selector('#cfName', timeout=8000)
            fr.fill('#cfName', name); fr.fill('#cfCore', '銀河英雄傳說'); fr.click('#cfGo')
            try: fr.wait_for_selector('#cwGo', timeout=10000)
            except Exception:
                print('   建立世界卡住：', fr.evaluate("(m => m && !m.hidden ? m.innerText.slice(0, 200) : '')(document.querySelector('#modal'))"), pg.evaluate('SENT.slice(-2).map(x => x.slice(0, 60))'))
                raise
            fr.click('#cwGo'); pg.wait_for_timeout(2500)
        def card(): return pg.evaluate("(c => c && getComputedStyle(c).display !== 'none' ? c.innerText : '')(document.querySelector('.sim-card'))")

        # 甲局：開局（世界設定走 events 這條路）＋多玩一回合
        create('甲局')
        ok('帝國馬克 770' in fr.inner_text('#top'), '開局：世界設定與開場帳目都收到')
        fr.fill('#input', '我去福利社。'); fr.press('#input', 'Enter'); pg.wait_for_timeout(3000)
        a1 = val('E1'); A = chat(); print('   甲', a1)
        ok('740' in a1, '甲局第二回合也記到')

        # 測試 2-1：從有存檔的對話直接換到只有開場白的新對話 → 甲局的地點、時間不能被開場白的「？？？」蓋掉
        nid('E2'); chat(W0); pg.wait_for_timeout(5000)
        a2 = val('E1'); ok(a2 == a1, '開新對話：甲局的地點時間沒被開場白蓋掉 ' + str(a2))

        # 乙局（真的 AI 每次寫的世界設定都不同；假平台的世界設定也換一句，免得被當成同一則回覆）
        pg.evaluate("() => { WORLD = WORLD.replace('報告兩點前要交', '乙局的開局事件') }")
        create('乙局'); pg.wait_for_timeout(1000)
        b1 = val('E2'); B = chat(); print('   乙', b1)
        ok(b1 and '乙局' in b1 and '770' in b1, '乙局開局：世界設定與開場帳目都收到')

        # 測試 1：甲局最新回覆的帳目還沒登記過，從乙切到甲
        # 回覆同時有 time 事件與寫好結果的時空列（正式站常見）：時間只能加一次
        import json as _j
        t0 = _j.loads(a1)[2]; mn = t0['hh'] * 60 + t0['mm'] + 18; t1 = {'y': t0['y'], 'm': t0['m'], 'd': t0['d'], 'hh': mn // 60, 'mm': mn % 60}
        A2 = A + user('我走去艦橋。') + ai('宇宙曆%d年%d月%d日 %02d:%02d｜艦橋' % (t1['y'], t1['m'], t1['d'], t1['hh'], t1['mm']), '艦橋上，這段是還沒登記過的回覆。',
              [{'type': 'time', 'add': '18分'}, {'type': 'res', 'key': 'mark', 'n': 500, 'why': '獎金'}, {'type': 'item', 'name': '甲局的寶石', 'cat': '雜物'}])
        nid('E1'); chat(A2); pg.wait_for_timeout(6000)
        b2 = val('E2'); ok(b2 == b1, '切回甲局：乙局完全沒變 ' + str(b2))
        a3 = val('E1'); print('   甲', a3)
        ok(a3 and '甲局的寶石:1' in a3 and '艦橋' in a3 and '1240' in a3, '甲局收到自己的帳目與地點')
        ok('1240' in fr.inner_text('#top'), '面板顯示甲局 1240')
        ta = _j.loads(a3)[2] if a3 else {}
        ok(ta.get('hh') == t1['hh'] and ta.get('mm') == t1['mm'], '甲局時間只加一次（%02d:%02d）' % (t1['hh'], t1['mm']) + ' ' + str(ta))
        nid('E2'); chat(B); pg.wait_for_timeout(5000)
        ok(val('E1') == a3 and val('E2') == b1, '再切回乙局，兩局都沒變')
        nid('E1'); chat(A2); pg.wait_for_timeout(5000)
        a4 = val('E1'); ok(a4 == a3, '再回甲局：帳目只收一次 ' + str(a4))

        # 編號一直停在乙局、只有畫面換成甲局（平台給錯編號）
        nid('E2'); chat(B); pg.wait_for_timeout(5000)
        chat(A2 + user('再走一步。') + ai('宇宙曆796年4月12日 12:00｜機庫', '機庫，又一段沒登記的回覆。', [{'type': 'res', 'key': 'mark', 'n': 7}]))
        pg.wait_for_timeout(6000)
        # 已知限制（不在這次修改範圍）：平台一直給錯編號時，面板只能比對第一則玩家訊息，沒有 wanggou 的登記編號比對，擋不住
        print('   （參考，不計分）編號停在乙局、畫面是甲局：乙局' + ('沒被寫入' if val('E2') == b1 else '被寫入了') + ' ' + str(val('E2')))

        # 測試 2-2：從有存檔的對話換到沒有存檔的對話 → 角落狀態卡收掉
        nid('E2'); chat(B); pg.wait_for_timeout(5000)
        fr.click('[data-a="min"]'); pg.wait_for_timeout(1500)
        ok('乙局' in card(), '回聊天後有角落狀態卡')
        b5 = val('E2')
        nid('E3'); chat(W1 + user('別段對話')); pg.wait_for_timeout(5000)
        ok(card() == '', '換到沒有存檔的對話，角落狀態卡收掉 「' + card()[:12].replace(chr(10), ' ') + '」')
        ok(val('E2') == b5, '乙局沒被改')
        nid('E2'); chat(B); pg.wait_for_timeout(5000)
        ok('乙局' in card(), '回到乙局，角落狀態卡又出現')

        # 舊存檔（存檔格式沒改）：原樣搬到另一個對話編號，打開後數字不變
        fr.evaluate("() => SIM.store.get('conv:E2').then(s => { delete s.lastSt; return SIM.store.set('conv:E9', s); })")
        old = val('E9'); nid('E9'); chat(B); pg.wait_for_timeout(5000)
        ok(val('E9') == old and '乙局' in card(), '舊存檔照常讀，數字不變 ' + str(val('E9')))
        ctx.close()
    b.close()
print('錯誤：', errs or '無')
print('失敗', bad)
sys.exit(1 if bad or errs else 0)
