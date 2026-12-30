# 外掛設定

外掛若在 manifest 中宣告 `settingsSchema`，閱讀器會自動為它產生一個設定頁，並把設定值儲存於 `playground/_plugins/<pluginName>/config.json`，與其他使用者資料一起保留在 `PLAYGROUND_DIR`，可隨 playground 一起備份。

進入「設定 → LLM 設定」即可在左側選單瀏覽所有已註冊外掛的設定頁，並在主區塊調整套用於目前故事的 LLM 連線參數。

<!-- screenshot-recipe
schema: v1
url: http://localhost:8080/settings/llm
viewport: 1440x900
theme: default
preconditions:
  - 容器已啟動於 localhost:8080
  - 已通過 PASSPHRASE 登入
  - 已選取 SFW 故事作為作用中的故事
steps:
  - wait_for: 'nav'
capture: viewport
output: docs/assets/screenshots/plugin-settings-list.png
captured_at: 2026-05-28
app_commit: 4534325
notes: 左側為設定選單列出所有 plugin 設定入口；主區塊呈現以選取故事填入的 LLM 覆寫欄位
-->
![LLM 設定頁左側列出 plugin 設定入口，主區塊呈現以作用中故事填入的 LLM 覆寫欄位](../assets/screenshots/plugin-settings-list.png)

點開單一外掛的設定頁，可依其 `settingsSchema` 渲染對應表單，按下「儲存」後寫入 `config.json`。

<!-- screenshot-recipe
schema: v1
url: http://localhost:8080/settings/plugins/dialogue-colorize
viewport: 1440x900
theme: default
preconditions:
  - 容器已啟動於 localhost:8080
  - 已通過 PASSPHRASE 登入
  - dialogue-colorize plugin 已啟用
steps:
  - wait_for: 'main'
capture: viewport
output: docs/assets/screenshots/plugin-settings-detail.png
captured_at: 2026-05-28
app_commit: 4534325
-->
![對話著色 plugin 的設定欄位表單](../assets/screenshots/plugin-settings-detail.png)

## 設定值的存放位置

每個外掛的設定值寫入：

```
playground/_plugins/<pluginName>/config.json
```

備份 `playground/` 時，這些設定會一併保留；切換 `PLAYGROUND_DIR` 時，對應外掛的設定會跟著切換。

若 `config.json` 損壞而無法讀取，外掛會使用預設值，閱讀器則顯示「外掛設定無法讀取」的通知，檔案內容不會更動。這時有兩種處理方式：

- 自行修正檔案，再重新載入頁面。
- 在該外掛的設定頁按下「保留舊檔並改用預設值」。舊檔會改名為 `config.json.bak-<時間>` 並留在同一個目錄，需要時可以從中取回原本的設定值。

### 同名外掛的設定暫時無法儲存

若外部外掛載入失敗，伺服器會改用同名的內建外掛。兩者共用同一個檔案，因此內建外掛會採用預設值，只保留檔案中明確指定的停用設定（`"enabled": false`）。若伺服器因權限等問題無法列出外部外掛目錄，所有內建外掛都會採用這項保護措施。

此時儲存設定或按下「保留舊檔並改用預設值」都不會更動檔案。若收到 `plugin-settings:ambiguous-owner`，請先備份 `config.json`，再依伺服器啟動紀錄修正外掛或目錄權限。重新啟動伺服器，確認外部外掛已載入，並核對原有設定後再儲存。

## 表單欄位的呈現方式

設定頁的欄位類型（文字、數字、下拉、多選、顏色、路徑選擇等）由外掛在 manifest 中宣告。常見的欄位行為：

- 標記為機密的欄位以遮罩顯示；留空表示維持原值，輸入空白字串表示清空。
- 條件可見性：某些欄位會依其他欄位的當前值出現或隱藏。
- 動態選項：外掛可以提供下拉選單或多選清單的選項。

### 自訂與更新選項

若多選清單旁有「自訂選項」欄位，輸入文字後按「新增」或 Enter 即可加入清單。即使清單還在載入、沒有選項或連線失敗，也能手動新增。閱讀器會去掉頭尾的空白，略過空字串和重複項目。取消勾選後可以重新加入，按「儲存」即可保留目前的選擇。

若外掛已停用，或剛在表單中取消勾選啟用，閱讀器就不會自動查詢選項。重新勾選後，若原本儲存的設定仍為停用，須先儲存才會恢復自動查詢。

要單獨更新某個欄位，請按該欄位的「取得選項」。即使外掛已停用，這項操作仍可用。外掛會使用已儲存的連線設定查詢，閱讀器不會因此啟用外掛或儲存表單。更新清單後，原本選取的值即使不在新清單中也會保留。

外掛自身的開發細節（manifest schema、JSON Schema 子集、API 端點、widget 對照表）請見[外掛開發者 → Settings 開發指南][plugin-dev-settings]。

[plugin-dev-settings]: ../plugin-dev/settings.md
