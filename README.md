# sim-panel

LunaTalk「自訂世界模擬器」三欄全接管面板。從 xiuxian-panel（滄瀾修仙模擬器）分支，改成**外殼＋通用引擎＋世界包**：世界的資源、屬性、物品分類、勢力、人物數值都由 AI 開局時生成（world/v1），面板負責記帳與顯示。

- `index.html`：面板本體（GitHub Pages）。直接開網址會進入**展示模式**（銀英傳範例），加 `?mode=adult` 看 R18 版。
- `loader/loader.js`：版面規則用的載入器原始碼。改完執行 `node tools/build-rules.js`，產生：
  - `loader/rules_all.json`：全年齡主卡的版面規則
  - `loader/rules_adult.json`：R18 姊妹卡的版面規則
- 開場白必須含「你的世界，由你決定」。`[[SIM_PANEL]]` 是版面規則的 mountTrigger，不用寫進開場白。
- 規格見 LunaTalk 專案 `通用模擬器面板/`。

## 測試
```
node test/engine.test.js                     # 引擎單元測試
python3 -I test/demo.py <repo> <截圖資料夾>   # 展示模式端對端（Playwright）
python3 -I test/host.py <repo>               # 載入器＋假聊天頁整合測試
python3 -I test/crosscard.py <repo>          # 存檔不能跨卡讀取（存檔碼、沿用最近的角色）
python3 -I test/cloud.py <repo>              # 雲端存檔（假 Worker：兩台裝置、兩張卡、衝突、清單）
python3 -I test/cloud_auto.py <repo>         # 雲端存檔自動上傳、衝突選擇、同步碼備份、換對話補送
```

## 雲端存檔
- `js/lt-cloud.js`：雲端存檔用戶端（共用模組正本），後端是 Cloudflare Worker `lt-save`。規格見 LunaTalk 專案 `共用模組/雲端存檔_規格_v0.1.md`。
- 同步碼存在面板儲存 `sim:cloud.code`，載入器另存一份在 LunaTalk 頁面 `sim.cloud.code`（面板儲存被封鎖時用）；自動上傳開關 `sim:cloud.auto`；雲端紀錄依卡片 roleId 分開，不能跨卡讀檔。
