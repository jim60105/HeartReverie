# 設定字典

[HeartReverie 浮心夜夢][project] 透過環境變數設定。必填的只有 `PASSPHRASE`，其餘變數皆有合理預設值。設定的最常見做法是把變數寫進 `.env`，再以 `--env-file .env`、Helm value 或容器編排工具傳入。

## 必填

| 變數 | 說明 |
|------|------|
| `PASSPHRASE` | 前端驗證用通關密語 |

## LLM 連線

| 變數 | 預設值 | 說明 |
|------|--------|------|
| `LLM_API_KEY` | — | LLM 提供者 API 金鑰；選填——接無金鑰的本機/私有 provider（Ollama、vLLM、LM Studio）時可省略，請求將不帶 `Authorization` header |
| `LLM_MODEL` | `deepseek/deepseek-v4-pro` | LLM 模型 |
| `LLM_API_BASE_URL` | `https://openrouter.ai/api/v1` | 上游 API 基底 URL（OpenAI SDK 風格，不含 `/chat/completions` 或 `/responses`；引擎會自行接上 transport 路徑） |
| `LLM_API_MODE` | `auto` | 傳輸協定：`auto` / `responses` / `chat-completions`。`auto` 先試 Responses，遇到 404/405/501 回退 Chat Completions（以 base URL + model 為單位快取）；`continue-last-chapter` 固定走 Chat Completions |
| `LLM_TEMPERATURE` | `0.7` | 取樣溫度 |
| `LLM_FREQUENCY_PENALTY` | `0` | 頻率懲罰 |
| `LLM_PRESENCE_PENALTY` | `1.5` | 存在懲罰 |
| `LLM_TOP_K` | `20` | Top-K 取樣 |
| `LLM_TOP_P` | `0.8` | Top-P（nucleus）取樣 |
| `LLM_REPETITION_PENALTY` | `1` | 重複懲罰 |
| `LLM_MIN_P` | `0` | Min-P 取樣 |
| `LLM_TOP_A` | `1` | Top-A 取樣 |
| `LLM_MAX_COMPLETION_TOKENS` | 未設定 | 每次回應的 token 上限；留空表示不設應用層上限 |
| `LLM_REASONING_ENABLED` | `true` | 是否在請求中附帶 `reasoning` 區塊 |
| `LLM_REASONING_EFFORT` | `medium` | `reasoning.effort` 等級（`none` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max`） |
| `LLM_REASONING_OMIT` | `false` | 設為 `true` 時完全省略 `reasoning` 區塊 |

`LLM_API_URL` 已移除；啟動時若仍設定（非空），伺服器會記錄錯誤並以非零狀態結束。`LLM_API_BASE_URL` 必須是絕對的 http(s) URL，且不得包含 query string、fragment 或端點路徑。

## 伺服器

| 變數 | 預設值 | 說明 |
|------|--------|------|
| `PORT` | `8080` | 監聽埠號 |
| `HEARTREVERIE_READER_ONLY` | — | 設為 `1` 時伺服器進入唯讀模式：拒絕修改故事、設定、模板與典籍，也不執行生成與外掛動作；閱讀、匯出、提示詞預覽與模板檢查仍可使用 |
| `PLUGIN_DIR` | — | 外部外掛目錄（絕對路徑） |
| `PLAYGROUND_DIR` | `./playground` | 故事資料根目錄 |
| `READER_DIR` | `./reader-dist` | 前端靜態檔案根目錄 |
| `THEME_DIR` | `./themes/` | 主題檔案目錄 |
| `LOG_LEVEL` | `info` | 日誌等級：debug、info、warn、error |
| `LOG_FILE` | `playground/_logs/audit.jsonl` | 稽核日誌 JSON Lines 檔案路徑（空字串停用檔案日誌） |
| `LLM_LOG_FILE` | `playground/_logs/llm.jsonl` | LLM 互動日誌檔案路徑 |
| `PROMPT_FILE` | `playground/_prompts/system.md` | 自訂提示詞模板檔案路徑 |

### 唯讀模式

`HEARTREVERIE_READER_ONLY=1` 適合只提供閱讀的部署。伺服器只接受 `GET` 與 `HEAD` 請求、提示詞預覽，以及模板的檢查與預覽，其他請求一律回應 403，外掛註冊的路由也一樣。WebSocket 只接受訂閱與中止。外掛設定的端點回應 404。讀者仍須輸入通關密語，操作遭拒時頁面會顯示原因。

外掛仍會載入。唯讀模式不限制外掛的 `GET` 路由、啟動時執行的程式碼，以及預覽提示詞或模板時執行的程式碼，請只安裝信任的外掛。內建的閱讀進度外掛在這個模式下無法把進度儲存到伺服器；若伺服器上留有先前儲存的進度，重新開啟故事時仍會回到那個位置。

伺服器仍會寫入日誌檔案，啟動時也會在 `PLAYGROUND_DIR` 建立外掛使用的目錄。

## 主題系統

HeartReverie 支援透過 TOML 檔案自訂主題。主題檔案放在 `THEME_DIR` 指定的目錄下（預設 `./themes/`），內建三套主題分別是浮心夜夢（default）、晴書紙本（light）、月硯墨靜（dark）。

下列三張截圖以同一場景（SFW 故事第 1 章開頭）展示三種內建主題的視覺差異，可在「設定 → 主題」即時切換。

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
  - set_theme: default
  - wait_for: 'main'
capture: viewport
output: docs/assets/screenshots/theme-default.png
captured_at: 2026-05-28
app_commit: 4534325
-->
![浮心夜夢主題的章節閱讀視覺](../assets/screenshots/theme-default.png)

<!-- screenshot-recipe
schema: v1
url: http://localhost:8080/悠奈悠花姊妹大冒險/放學後/
viewport: 1440x900
theme: light
preconditions:
  - 容器已啟動於 localhost:8080
  - 已通過 PASSPHRASE 登入
  - 章節 1 已建立
steps:
  - set_theme: light
  - wait_for: 'main'
capture: viewport
output: docs/assets/screenshots/theme-light.png
captured_at: 2026-05-28
app_commit: 4534325
-->
![晴書紙本主題的章節閱讀視覺](../assets/screenshots/theme-light.png)

<!-- screenshot-recipe
schema: v1
url: http://localhost:8080/悠奈悠花姊妹大冒險/放學後/
viewport: 1440x900
theme: dark
preconditions:
  - 容器已啟動於 localhost:8080
  - 已通過 PASSPHRASE 登入
  - 章節 1 已建立
steps:
  - set_theme: dark
  - wait_for: 'main'
capture: viewport
output: docs/assets/screenshots/theme-dark.png
captured_at: 2026-05-28
app_commit: 4534325
-->
![月硯墨靜主題的章節閱讀視覺](../assets/screenshots/theme-dark.png)

新增主題時，建立一個 `.toml` 檔案，格式如下：

```toml
id = "my-theme"          # 必須與檔名相同（去除 .toml）
label = "我的主題"        # 下拉選單顯示名稱
colorScheme = "dark"     # "light" 或 "dark"
backgroundImage = ""     # 同源路徑或 data: URL，空字串表示無背景圖

[palette]
panel-bg = "#1a1e24"
text-main = "rgba(220, 220, 215, 1)"
 # ... 完整屬性請參考 themes/default.toml
```

重啟服務後新主題即可在「設定 → 主題」中選用。

[project]: https://github.com/jim60105/HeartReverie
