# API 端點

[HeartReverie 浮心夜夢][project] 後端提供下列 REST API。除非另有說明，所有端點皆受 passphrase 認證 middleware 保護（`X-Passphrase` header 或 WebSocket 認證）。

在[唯讀模式][reader-only]下，會修改資料或觸發生成的請求一律回應 403（`type` 為 `reader-only`），外掛設定的端點則回應 404。

## 故事與章節

故事有尚未完成的重送紀錄時，伺服器會先嘗試復原，再處理寫入。若無法安全復原，或寫入路徑含有符號連結等不安全項目，HTTP 會回應 409（`Story recovery required`）。請先檢查備份與故事檔案，排除衝突後再重試。若同一篇故事仍有其他寫入作業，請等作業結束後再重試。

這項檢查適用於故事初始化、章節編輯、刪除末章、回溯、建立分支、故事設定、故事專屬典籍與模板的寫入，以及傳送訊息、重送、續寫和外掛提示詞請求。WebSocket 會以原請求的 `id` 或 `correlationId` 回傳 `chat:error` 或 `plugin-action:error`。全域與系列典籍不受故事鎖影響。

建立分支時，伺服器只會嘗試復原來源故事。新分支必須使用尚未存在的故事名稱，該名稱也不能有待復原的重送紀錄。

| Method | Path | 說明 |
|--------|------|------|
| GET | `/api/stories` | 列出所有系列 |
| GET | `/api/stories/:series` | 列出系列下故事 |
| GET | `/api/stories/:series/:story/chapters` | 列出故事章節 |
| GET | `/api/stories/:series/:story/chapters/:n` | 讀取單一章節 |
| PUT | `/api/stories/:series/:story/chapters/:n` | 寫入章節 |
| POST | `/api/stories/:series/:story/chat` | 串流發起 LLM 回合 |
| POST | `/api/stories/:series/:story/chat/resend` | 重送訊息並取代最後一章。若故事沒有章節，則視為首次發送。 |

### 重送結果

重送成功時，HTTP 200 回傳 `chapter`、`content` 與 `usage`。WebSocket 會回傳一次 `chat:done`，附上原請求的 `id` 與 `usage`。若服務未提供完整用量，`usage` 為 `null`。兩種回應都可能包含 `incompleteReason`，表示伺服器已用收到的正文取代原稿。

| `incompleteReason` | 原因 |
|---|---|
| `content_filter` | AI 服務因內容過濾而停止生成。 |
| `interrupted` | 上游串流結束或讀取失敗，伺服器未收到結束訊號。 |
| `provider_incomplete` | AI 服務回報其他未完成狀態，或未說明原因。 |

正常結束或達到輸出上限時，回應不含此欄位。單章查詢、`chapters?include=content` 的各章資料和 `chapters:content` 都沿用同一欄位。即使正文相同，收到新資料時也要更新狀態。若省略此欄位，請清除舊標記。

若沒有正文或服務明確回報錯誤，伺服器會還原舊稿。用戶端在結束訊號前取消或斷線時，伺服器也會還原舊稿。結束訊號抵達後，取消不會撤銷已收到的回應。

## Story Image Serving

供外掛（例如 `sd-webui-image-gen`）將生成的圖片從故事目錄下的 `_images/` 子目錄提供出來。

| 端點 | 說明 |
|------|------|
| `GET /api/stories/:series/:story/images/:filename` | 提供 `PLAYGROUND_DIR/<series>/<story>/_images/<filename>` 的二進位圖片。`filename` 須符合 `^[\w\-\.]+$`，排除含 `..` 的請求。Content-Type 依副檔名推導（`.avif` / `.webp` / `.png` / `.jpg` / `.jpeg` / `.gif` / `.svg`），附 `Cache-Control: public, immutable` |
| `GET /api/stories/:series/:story/image-metadata?chapter=<N>` | 回傳 `{ images: [...] }`，從 `_images/_metadata.json` 讀取；可選 `chapter` 過濾單章。檔案不存在時回 `{ images: [] }` |

`/api/*` 的 body limit 為 10 MB，以容納 sd-webui 等服務回傳的 base64 圖片。

## 模板

| Method | Path | 說明 |
|--------|------|------|
| GET | `/api/prompt-status` | 取得伺服器模式與系統模板來源 |
| GET | `/api/template` | 取得目前 `system.md` |
| POST | `/api/stories/:series/:name/preview-prompt` | 以故事內容預覽提示詞 |
| PUT | `/api/template` | 寫入 `system.md`（atomic + `.bak`） |
| POST | `/api/templates/lint` | Lint 模板來源 |
| POST | `/api/templates/preview` | 預覽渲染後 messages |
| GET | `/api/templates/variables` | 列出可用變數 catalog |

`GET /api/prompt-status` 需要通關密語，驗證失敗回傳 401。成功時回應含 `Cache-Control: no-store`，以下為回應範例。

```json
{ "readerOnly": true, "restrictedSyntax": true, "source": "default", "promptRemapped": true }
```

`readerOnly` 表示唯讀模式。`restrictedSyntax` 固定為 `true`，代表自訂模板須遵守 Vento 語法限制。`promptRemapped` 表示容器啟動腳本已替換路徑，與檔案來源無關。`source` 為 `custom`（自訂）、`default`（找不到自訂檔案，改用內建模板）或 `unavailable`（無法讀取或內容空白）。查詢不會執行模板，也不會回傳檔案路徑或內容。

故事預覽成功時，`X-HeartReverie-Prompt-Source` 標頭會指出該次預覽使用的來源。傳入 `template` 字串時為 `override`（草稿），否則為 `custom` 或 `default`。讀取失敗回傳 500，空白或語法受限的模板回傳 422。續寫一律使用伺服器上的模板。

## 典籍 Lore

所有端點皆需通過認證（`X-Passphrase` header 或 WebSocket 認證）。概念與資料結構請見[作者 → 典籍系統][lore-codex]。

| Method | Path | 說明 |
|--------|------|------|
| GET | `/api/lore/tags` | 列出所有標籤 |
| GET | `/api/lore/global` | 列出全域篇章 |
| GET | `/api/lore/series/:series` | 列出系列篇章 |
| GET | `/api/lore/story/:series/:story` | 列出故事篇章 |
| GET | `/api/lore/global/:path{.+}` | 讀取單一全域篇章 |
| GET | `/api/lore/series/:series/:path{.+}` | 讀取單一系列篇章 |
| GET | `/api/lore/story/:series/:story/:path{.+}` | 讀取單一故事篇章 |
| PUT | `/api/lore/global/:path{.+}` | 建立或更新全域篇章 |
| PUT | `/api/lore/series/:series/:path{.+}` | 建立或更新系列篇章 |
| PUT | `/api/lore/story/:series/:story/:path{.+}` | 建立或更新故事篇章 |
| DELETE | `/api/lore/global/:path{.+}` | 刪除全域篇章 |
| DELETE | `/api/lore/series/:series/:path{.+}` | 刪除系列篇章 |
| DELETE | `/api/lore/story/:series/:story/:path{.+}` | 刪除故事篇章 |

列表端點支援 `?tag=` 參數以有效標籤過濾。

### 回應格式

列表項目：

```json
[
  {
    "filename": "hero.md",
    "directory": "characters",
    "tags": ["protagonist", "characters", "hero"],
    "priority": 100,
    "enabled": true,
    "scope": "global"
  }
]
```

單一篇章：

```json
{
  "frontmatter": { "tags": ["protagonist"], "priority": 100, "enabled": true },
  "content": "Markdown 內容"
}
```

PUT 請求主體格式與單一篇章回應格式相同。建立新篇章回傳 `201`，更新現有篇章回傳 `200`，刪除回傳 `204`。`:path{.+}` 參數必須以 `.md` 結尾。

## 外掛

| Method | Path | 說明 |
|--------|------|------|
| GET | `/api/plugins` | 列出所有已載入外掛 metadata |
| GET | `/api/plugins/action-buttons` | 列出當前可見的動作按鈕 |
| GET | `/api/plugins/parameters` | 列出可用模板參數 |
| GET | `/api/plugins/:name/settings-schema` | 取得 JSON Schema |
| GET | `/api/plugins/:name/settings` | 取得已合併預設值的設定 |
| PUT | `/api/plugins/:name/settings` | 驗證並儲存新設定 |
| POST | `/api/plugins/:name/settings/set-aside` | 將無法讀取的設定檔改名，改用預設值 |
| POST | `/api/plugins/:pluginName/run-prompt` | 由動作按鈕觸發 LLM 回合 |
| ANY | `/api/plugins/:name/*` | 外掛自訂路由命名空間 |

## 主題

| Method | Path | 說明 |
|--------|------|------|
| GET | `/api/themes` | 列出 `THEME_DIR` 內所有主題（不需驗證） |
| GET | `/api/themes/:id` | 取得單一主題 TOML 內容（不需驗證） |

## 認證與健康檢查

| Method | Path | 說明 |
|--------|------|------|
| POST | `/api/auth` | 通關密語驗證 |
| GET | `/api/health` | 健康檢查（不需驗證） |

[project]: https://github.com/jim60105/HeartReverie
[lore-codex]: ../author/lore-codex.md
[reader-only]: ./configuration.md?id=唯讀模式
