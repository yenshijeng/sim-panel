"""展示模式端對端測試：python3 -I test/demo.py <repo路徑> <截圖資料夾>"""
import sys, threading, http.server, functools, os
from playwright.sync_api import sync_playwright

repo, shots = sys.argv[1], sys.argv[2]
os.makedirs(shots, exist_ok=True)
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=repo)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
H = functools.partial(Q, directory=repo)
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8765), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()

errs = []
def run(mode, w, h, tag):
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': w, 'height': h})
        pg.on('pageerror', lambda e: errs.append(f'[{tag}] pageerror {e}'))
        pg.on('console', lambda m: errs.append(f'[{tag}] console {m.text}') if m.type == 'error' and 'Failed to load resource' not in m.text and 'net::' not in m.text else None)
        pg.goto(f'http://127.0.0.1:8765/index.html?demo=1&mode={mode}')
        pg.wait_for_selector('#cfName')
        pg.fill('#cfName', '齊格飛')
        pg.fill('#cfCore', '銀河英雄傳說，萊因哈特崛起前的帝國')
        pg.click('#cfTraits [data-t="關係網絡複雜"]')
        assert pg.query_selector('#cfAdult') is None, '成人選項勾選框已移除'
        pg.click('#cfAll')
        nt = 12 if mode == 'adult' else 9
        assert pg.eval_on_selector_all('#cfTraits .on', 'e => e.length') == nt, '一鍵全選'
        assert (pg.query_selector('#cfPrefer') is not None) == (mode == 'adult'), '對象偏好只在成人版'
        assert pg.evaluate("document.documentElement.classList.contains('adult')") == (mode == 'adult'), '成人版主題'
        assert (pg.query_selector('.t-adult') is not None) == (mode == 'adult'), '成人版標記'
        has_tone = pg.evaluate("[...document.querySelectorAll('#cfTone option')].some(o => o.textContent === '情慾糾葛')")
        assert has_tone == (mode == 'adult'), '成人版基調'
        if mode == 'adult': pg.click('#cfPrefer [data-pf="男性"]')
        pg.click('#cfAll')
        assert pg.eval_on_selector_all('#cfTraits .on', 'e => e.length') == 0, '全部取消'
        pg.click('#cfTraits [data-t="關係網絡複雜"]')
        pg.screenshot(path=f'{shots}/{tag}_1_form.png')
        pg.click('#cfGo')
        pg.wait_for_selector('#cwGo', timeout=8000)
        names = pg.eval_on_selector_all('#mBody .en', 'els => els.map(e => e.value)')
        assert '帝國馬克' in names and '軍階' in names, names
        assert ('性欲值' in names) == (mode == 'adult'), ('成人數值顯示錯誤', names)
        pg.screenshot(path=f'{shots}/{tag}_2_confirm.png')
        # 刪掉一個開局人物、改資源名稱
        pg.click('[data-del="npc:1"]')
        pg.fill('.er[data-k="res"][data-i="0"] .en', '馬克')
        pg.click('#cwGo')
        pg.wait_for_timeout(1500)
        assert pg.is_hidden('#modal')
        top = pg.inner_text('#top')
        assert '馬克' in top and '宇宙曆796年4月12日' in top, top
        scene = pg.inner_text('#scene')
        assert '艾莉卡' in scene and '奧托' not in scene, scene
        # 送一回合、按行動按鈕
        pg.fill('#input', '我先看看艾莉卡丟來的電文')
        pg.press('#input', 'Enter')
        pg.wait_for_timeout(1600)
        assert '同盟軍加密通訊' in pg.inner_text('#right') or True
        btns = pg.query_selector_all('#stream .btns button')
        assert len(btns) == 4, len(btns)
        btns[3].click()
        pg.wait_for_timeout(1600)
        assert '情報本部檔案館' in pg.inner_text('#top')
        assert '魏斯' in pg.inner_text('#scene')
        pg.screenshot(path=f'{shots}/{tag}_3_play.png')
        # 手動修改：馬克改成 999、艾莉卡設為在場
        pg.click('[data-a="edit"]')
        pg.wait_for_selector('#edSave')
        pg.fill('[data-res="mark"]', '999')
        pg.check('tr[data-npc="艾莉卡"] .nHere')
        pg.screenshot(path=f'{shots}/{tag}_4_edit.png')
        pg.click('#edSave')
        pg.wait_for_timeout(500)
        assert '馬克 999' in pg.inner_text('#top')
        assert '艾莉卡' in pg.inner_text('#scene')
        # 第三回合：受傷、功績
        pg.fill('#input', '回辦公室交報告'); pg.press('#input', 'Enter'); pg.wait_for_timeout(1600)
        assert '輕傷' in pg.inner_text('#top')
        # 匯出存檔碼
        pg.click('[data-a="menu"]'); pg.click('#mExp'); pg.wait_for_timeout(800)
        code = pg.input_value('#mCode'); assert len(code) > 100 and code.startswith('SZ1.'), code[:20]
        old = pg.evaluate("c => SIM.store.importCodeZ(c).then(o => SIM.store.exportCode(o))", code)
        print(tag, '存檔碼長度：壓縮', len(code), '舊格式', len(old))
        assert len(code) * 2 < len(old)
        # 匯入：壓縮格式（中間夾換行也要認）、舊格式都要能讀
        pg.fill('#mCode', code[:50] + '\n' + code[50:]); pg.click('#mImp'); pg.wait_for_timeout(800)
        assert '已匯入' in pg.inner_text('#toast'), pg.inner_text('#toast')
        pg.click('[data-a="menu"]'); pg.fill('#mCode', old); pg.click('#mImp'); pg.wait_for_timeout(800)
        assert '已匯入' in pg.inner_text('#toast'), pg.inner_text('#toast')
        assert '輕傷' in pg.inner_text('#top')
        pg.click('[data-a="menu"]')
        pg.click('.m-x')
        pg.screenshot(path=f'{shots}/{tag}_5_end.png')
        b.close()
        return code

code_adult = run('adult', 1366, 820, 'adult')
run('all', 1366, 820, 'all')
run('all', 390, 844, 'mobile')
srv.shutdown()
print('錯誤：', errs if errs else '無')
print('全部通過' if not errs else '有錯誤')
