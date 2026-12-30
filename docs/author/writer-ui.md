# Writer UI

HeartReverie 沒有獨立的「Writer UI」頁面或網址。撰寫、修訂、AI 生成都在同一個故事頁面（路由 `/<series>/<story>/...`）內完成，由章節工具列與頁面底部的故事指令輸入框組合提供。

## 進入故事頁面

在 Reader 首頁的故事選單中選擇任一故事，即可進入該故事的章節閱讀／撰寫畫面。畫面上半為章節主體，下半為「故事指令」輸入框與外掛動作按鈕列。

## 章節工具列：直接修訂章節原文

每個章節主體上方都有工具列，包含三顆主要按鈕：

- **編輯**：把章節主體切換為純文字編輯區，直接修改 Markdown 原始碼。儲存時引擎以 atomic write 寫回 `<series>/<story>/<n>.md`，並保留 `.bak` 備份。
- **倒回至此**：把故事狀態倒回到該章節，後續章節自動歸檔，AI 下一回合的 `previous_context` 只看到該章為止的內容。
- **從此分支**：以該章節為起點建立故事分支。

編輯模式下工具列改顯示「儲存／取消」。內建編輯器為純 `<textarea>`，存檔時走 `PUT /api/stories/:series/:story/chapters/:n`。

<!-- screenshot-recipe
schema: v1
url: http://localhost:8080/悠奈悠花姊妹大冒險/放學後/
viewport: 1440x900
theme: default
preconditions:
  - 容器已啟動於 localhost:8080
  - 已通過 PASSPHRASE 登入
  - 章節 1 已建立
steps:
  - wait_for: 'main'
  - click: 'button:has-text("編輯")'
  - wait_for: 'textarea.chapter-editor'
capture: viewport
output: docs/assets/screenshots/writer-editor.png
captured_at: 2026-05-28
app_commit: 4534325
-->
![章節編輯模式顯示原始 Markdown 與儲存／取消按鈕](../assets/screenshots/writer-editor.png)

## 故事指令輸入框：引導 AI 接續

頁面底部的輸入框（placeholder：「輸入故事指令…」）負責把故事發展意圖傳給 AI。可用按鈕：

- **✨ 發送**：以輸入框內容作為 `user_input`，呼叫 LLM 並把回應串流寫入下一個章節檔。
- **⏭ 續寫**：在最近一個章節的尾端追加生成，不開新章。
- **🔄 重送**：用上一次的 `user_input` 重新生成；常用於不滿意 AI 上一回合的產出。新的章節完成後才會取代最後一章。生成失敗、回應被 LLM 提供者的內容過濾機制截斷，或按下「停止」時，原本的章節會恢復，新生成的部分文字不會保留。
- **⏹ 停止**：中止串流中的請求。

輸入框上方為 `PluginActionBar`，由外掛透過 `actionButtons` manifest 欄位貢獻互動按鈕，詳見[動作按鈕](action-buttons.md)。

<!-- screenshot-recipe
schema: v1
url: http://localhost:8080/悠奈悠花姊妹大冒險/放學後/
viewport: 1440x900
theme: default
preconditions:
  - 容器已啟動於 localhost:8080
  - 已通過 PASSPHRASE 登入
steps:
  - wait_for: 'main'
  - scroll_to: 'textarea[placeholder*="故事指令"]'
capture: viewport
output: docs/assets/screenshots/writer-action-buttons.png
captured_at: 2026-05-28
app_commit: 4534325
notes: 外掛動作按鈕列、故事指令輸入框與發送／續寫／重送按鈕並列
-->
![動作按鈕列、故事指令輸入框與發送按鈕並列](../assets/screenshots/writer-action-buttons.png)

### 重送中斷時如何復原

伺服器會在故事資料根目錄下建立私有目錄 `.hr-resend-v1/`，用來保存原稿、狀態檔、用量紀錄和重送進度。請讓伺服器帳號獨占這個目錄，並將它和故事放在同一個支援硬連結的本機檔案系統。備份或搬移故事時，請先停止伺服器，連同這個隱藏目錄一起備份。複製檔案可能會改變檔案識別碼，建議等所有重送作業結束後再搬移。降版前也要確認沒有待復原或待清理的重送紀錄。

容器重新啟動後，請沿用同一個使用者識別碼（UID）。故事檔案可以由同一群組共用，但私有目錄僅限原帳號存取。若部署環境會變更 UID，請先固定執行帳號。需要更換帳號時，請先由原帳號完成復原，再停機備份。管理員核對目錄內沒有待處理的交易或連結後，才能把私有目錄和 `identity` 檔案的擁有者改為新帳號。目錄權限須保留 `0700`，檔案權限須保留 `0600`。

可寫入的伺服器啟動時會檢查重送進度。若新版尚未生效，伺服器會復原舊稿。若伺服器已確認新版生效，就會保留新版並清除舊檔，不會重複執行外掛。唯讀模式不會更動重送紀錄或故事檔案。

若故事目錄仍有舊版的 `_resend` 或 `_resend.discard`，或伺服器無法核對檔案，該故事會暫停發送、重送與續寫。請查看伺服器錯誤紀錄，停機備份整份資料後，比對原稿與現有章節及其狀態檔。確認要保留的版本後，再將舊版目錄移到故事目錄外。若私有目錄內的紀錄與檔案不符，請保留備份並交由管理員處理，切勿直接刪除紀錄。重新啟動可寫入的伺服器或再次發送指令時，伺服器會重試復原。

## 兩種寫作模式的搭配

最常見的工作流是「下指令 → AI 串流寫入 → 點『編輯』修訂」：

1. 在底部輸入框描述想要的劇情走向（不是寫章節開頭），按發送。
2. AI 把回應串流寫進新章節檔。寫完後該章自動出現在主畫面上方。
3. 若 AI 寫偏，點該章工具列的「編輯」直接改 Markdown 原文；下一回合的 `previous_context` 會自動讀到修訂後版本，AI 順著新方向接續。

如需重整故事走向，配合「倒回至此」或「從此分支」處理整段歷史。

完整生成流程涵蓋章節主體、選項面板與底部互動區，整頁長度遠超過單一視窗：

<!-- screenshot-recipe
schema: v1
url: http://localhost:8080/悠奈悠花姊妹大冒險/放學後/
viewport: 1440x900
theme: default
preconditions:
  - 容器已啟動於 localhost:8080
  - 已通過 PASSPHRASE 登入
steps:
  - wait_for: 'main'
  - scroll_to: 'top'
  - wait: 500
capture: full_page
output: docs/assets/screenshots/writer-generate-flow.png
captured_at: 2026-05-28
app_commit: 4534325
notes: 擷取前先把捲動位置帶回文件最頂端，避免 full_page 從捲動後的位置開始。
-->
![章節內文、選項面板、側欄與底部生成區的全頁序列](../assets/screenshots/writer-generate-flow.png)
