# 外掛 Settings 開發指南

本頁說明外掛開發者如何透過 manifest 的 `settingsSchema` 宣告可調設定，並由系統自動提供 API 與 UI。讀者面向的呈現方式請見[作者 → 外掛設定][author-settings]。

> 提示：撰寫 manifest 時可使用 [`heartreverie-create-plugin`][skill] Agent Skill 自動產生樣板。

## 宣告 `settingsSchema`

`settingsSchema` 為 JSON Schema 子集（HeartReverie 自有方言；hand-rolled validator）。它必須是物件型 schema（`type: "object"`、帶 `properties`）且**必須宣告 `x-schema-version: 1`**。Plugin 載入時 PluginManager 會驗證頂層結構與 `x-*` 擴充欄位的硬性規則；不符規格者會被拒絕並記錄錯誤。

```json
{
  "name": "sd-webui-image-gen",
  "displayName": "SD WebUI 配圖",
  "version": "1.0.0",
  "description": "Generate scene images via Automatic1111 / Stable Diffusion WebUI",
  "type": "full-stack",
  "backendModule": "./handler.ts",
  "settingsSchema": {
    "type": "object",
    "x-schema-version": 1,
    "properties": {
      "endpoint": {
        "type": "string",
        "title": "WebUI Endpoint",
        "format": "url",
        "default": "http://localhost:7860"
      },
      "apiKey": {
        "type": "string",
        "title": "API Key",
        "writeOnly": true
      },
      "model": {
        "type": "string",
        "title": "Checkpoint",
        "x-options-url": "/api/plugins/sd-webui-image-gen/proxy/sd-models"
      },
      "samplers": {
        "type": "array",
        "title": "Allowed Samplers",
        "items": {
          "type": "string",
          "x-options-url": "/api/plugins/sd-webui-image-gen/proxy/samplers"
        }
      },
      "savePath": {
        "type": "string",
        "title": "Save Directory",
        "format": "path",
        "x-path-roots": ["playground/_plugins/sd-webui-image-gen/"]
      },
      "enabled": { "type": "boolean", "default": true }
    }
  }
}
```

宣告 `settingsSchema` 後，系統自動：

- 暴露 `GET /api/plugins/:name/settings-schema`，回傳 JSON Schema 給前端渲染表單。
- 暴露 `GET /api/plugins/:name/settings`，回傳合併預設值後的目前設定。
- 暴露 `PUT /api/plugins/:name/settings`，以內建 validator 驗證後寫入 `playground/_plugins/<name>/config.json`。
- 在閱讀器內「設定 → LLM 設定」左側選單列出該外掛的設定分頁（路由 `/settings/plugins/:name`）。

### 支援的關鍵字

| 類別 | 關鍵字 |
|------|------|
| Type | `string`、`number`、`integer`、`boolean`、`array`、`object`、`null` |
| Numeric | `minimum`、`maximum`、`exclusiveMinimum`、`exclusiveMaximum`、`multipleOf` |
| String | `minLength`、`maxLength`、`pattern`（ECMAScript regex）、`format` |
| Array | `items`、`minItems`、`maxItems`、`uniqueItems` |
| Object | `properties`、`required`、`additionalProperties`（僅 boolean） |
| Composition | `enum`、`const` |
| Annotation | `title`、`description`（純文字）、`default`、`writeOnly` |

`format` 白名單僅含 `path`、`color`、`url`、`email`、`uuid`。其他值不會觸發驗證錯誤（silent ignore）。**機密欄位應使用 `writeOnly: true`，不要透過 `format` 表達**。

### `x-*` 擴充欄位

| 關鍵字 | 用途 |
|------|------|
| `x-schema-version: 1` | **必填**。Schema 方言版本；未來主版本升級時的硬性圍籬 |
| `x-show-when` | 條件可見性。形式 `{ field, equals \| notEquals \| in }`；`field` 必須是同層 sibling property，且該 property 不能同時出現在 `required` 中 |
| `x-options-url` | `select` / `multi-select` / `combobox` widget 從這個 URL 抓取選項。回應 shape：`{ options: [{ value, label }] }`。適用欄位見[動態選項][dynamic-options] |
| `x-actions` | 頂層陣列。在表單上方顯示動作按鈕，見[動作按鈕][actions] |
| `x-path-roots` | 限縮 `format: "path"` 欄位的允許根目錄。**只能縮小**硬編碼集合（`playground/lore/`、`playground/chapters/`、`playground/_plugins/<pluginName>/`），不能擴張。空交集會在載入時被拒絕 |
| `x-previous-names` | 欄位重新命名遷移；`GET` 時以記憶體內方式把舊鍵值搬到新名稱，後續成功 `PUT` 才落盤 |
| `x-legacy: true` | 頂層旗標。允許 `config.json` 內保留 schema 未描述的舊鍵，落盤時會被搬到頂層 `x-legacy: {...}` 命名空間。`x-legacy` 命名空間永不外洩給前端 |

#### 動態選項

`x-options-url` 在兩種欄位上有作用：

- `type: "string"` 的欄位，且未宣告 `format: "path"`、`format: "color"` 或 `writeOnly: true`。
- `type: "array"` 的欄位，此時要寫在 `items` 裡面，而且 `items.type` 必須是 `"string"`。多選清單儲存的值一律是字串，`items.type` 是其他型別時無法通過驗證。寫在陣列本身會被忽略，欄位顯示為自由輸入的標籤。

字串與陣列以外的欄位沿用自己的輸入元件，不會抓取選項。`number` 與 `integer` 欄位連 `enum` 也不會顯示成選單，需要選單時請改用 `type: "string"`，再由外掛轉換成數字。

多選清單若有 `items.x-options-url` 且未宣告 `items.enum`，使用者可在「自訂選項」輸入字串。清單仍以 `string[]` 儲存，載入失敗時也能新增。宣告 `items.enum` 後無法自由輸入，閱讀器也會排除不在 `items.enum` 內的遠端建議。更新選項時，選單與多選清單會保留未列出的選取值，直到使用者改選或取消勾選。

閱讀器成功載入設定後，若已儲存的設定與表單草稿的頂層 `enabled` 都不為 `false`，就會在欄位出現時自動查詢選項。沒有啟用開關的外掛也適用。恢復這項條件時，每個顯示中的動態欄位會各查詢一次。自動查詢不帶 `X-HeartReverie-Options-Intent`。

請勿將 `enabled` 標記為 `writeOnly`。若伺服器將啟用狀態遮蔽為 `null`，閱讀器無法確認外掛是否已啟用，因此只提供手動查詢。

使用者按下欄位的「取得選項」時，即使外掛已停用，閱讀器也會單獨查詢該欄位。以下是 `x-options-url` 為 `/api/plugins/demo/proxy/models` 時的手動請求範例。

```http
GET /api/plugins/demo/proxy/models HTTP/1.1
X-Passphrase: pp
X-HeartReverie-Options-Intent: manual
```

兩種請求都須通過通關密語驗證，且不會送出表單草稿。閱讀器只允許同源的 HTTP 或 HTTPS 網址，不跟隨重新導向。端點應回傳 `{"options":[{"value":"found","label":"Found"}]}` 格式的 JSON。若查詢失敗，欄位會顯示錯誤並改用 `enum` 選項。

外掛實作選項代理端點時，請依已儲存且套用預設值後的頂層 `enabled` 判斷。若值為 `false` 且請求沒有 `X-HeartReverie-Options-Intent` 或值不等於 `manual`，所有選項代理端點都必須直接回傳 HTTP 200 與 `{"options":[]}`，即使有快取或要求重新整理也不得查詢上游。值為 `manual` 時，外掛可使用已儲存的連線設定查詢。此標頭只表示使用者主動要求查詢，仍須遵守驗證與唯讀模式限制。查詢不得啟用外掛或儲存設定。測試連線仍由原本的動作端點處理。

#### 動作按鈕

`x-actions` 讓設定頁顯示按鈕，按下後由閱讀器呼叫外掛的路由，適合用來測試連線。它與 `properties` 同層：

```json
"settingsSchema": {
  "type": "object",
  "x-schema-version": 1,
  "x-actions": [
    {
      "id": "test-connection",
      "label": "測試連線",
      "url": "/api/plugins/sd-webui-image-gen/test-connection",
      "bodyFields": ["endpoint", "apiKey"],
      "reloadOptionsOnSuccess": true
    }
  ],
  "properties": {}
}
```

| 欄位 | 說明 |
|------|------|
| `id` | **必填**。同一份 schema 內不可重複 |
| `label` | **必填**。按鈕文字 |
| `url` | **必填**。請求的路徑 |
| `method` | HTTP 方法，預設為 `POST`。閱讀器一律附上請求內容，因此不能使用 `GET` 與 `HEAD` |
| `bodyFields` | 要送出的頂層設定欄位。閱讀器從表單讀取尚未儲存的值，組成 JSON 物件送出；省略時送出 `{}` |
| `reloadOptionsOnSuccess` | 設為 `true` 時，動作成功後會重新查詢符合自動查詢條件的欄位。停用時仍可執行動作，但不會因此查詢選項 |

`writeOnly` 欄位在使用者重新輸入之前沒有值，`bodyFields` 會送出空字串，路由應改用已儲存的設定。重新抓取選項時，伺服器端讀到的也是已儲存的設定，剛測試過的新網址要等儲存後才會影響選項。

路由回應 `{ "ok": true }` 或 `{ "ok": false, "error": "原因" }`，閱讀器依 `ok` 顯示「✓ 連線成功」或「✗ 原因」，不看 HTTP 狀態碼。回應不是 JSON，或請求沒有送達時，顯示「✗ 網路錯誤，無法執行操作」。

`writeOnly: true` 的欄位：`GET /api/plugins/:name/settings` 與 `GET /api/plugins` 的回應都遮蔽為 `null`；`PUT` 收到 `null` 表示「保留現值」（短路在型別檢查之前），`""` 表示「清空」，其他值正常驗證後寫入。外掛前端的 `getSettings()` 讀取 `GET /api/plugins` 的回應，使用者儲存設定後更新的快照也遮蔽為 `null`，所以不要用它取得這類欄位的值。

## Settings 端點

| 端點 | 說明 |
|------|------|
| `GET /api/plugins/:name/settings-schema` | 回傳完整 JSON Schema（含所有 `x-*` 關鍵字）。未宣告時 404 |
| `GET /api/plugins/:name/settings` | 預設值 + `config.json` 合併。`writeOnly` 欄位遮蔽為 `null`；`x-previous-names` 在記憶體內遷移；若 disk 有違反目前 schema 的舊值，會附帶 `x-legacy-warnings: ValidationError[]` 不阻擋 GET。`config.json` 無法讀取時回 409 |
| `PUT /api/plugins/:name/settings` | 結構化驗證；接收選填的頂層 `_changedPaths: string[]` 欄位做兩階段驗證。`config.json` 無法讀取時回 409，不寫入檔案 |
| `POST /api/plugins/:name/settings/validate` | 純驗證，永不落盤；永遠回 200 + envelope |
| `POST /api/plugins/:name/settings/set-aside` | 將無法讀取的 `config.json` 改名，之後改用預設值。回傳 `{ backup: string \| null }`，檔案可以讀取或不存在時為 `null` |
| `GET /api/plugins/:name/settings/schema-meta` | 回傳 `{ schemaVersion, pathRoots, formats }` |

所有端點皆受 passphrase middleware 保護；唯讀模式（`HEARTREVERIE_READER_ONLY=1`）下全部回 404。

### 無法讀取的 `config.json`

檔案不存在時使用預設值。檔案存在，但內容不是 JSON 物件或無法讀取時，伺服器不會覆蓋它：

- `GET` 與 `PUT` 回 409，`type` 為 `plugin-settings:unreadable`，`detail` 寫明檔案位置，但不包含檔案內容。
- `getSettings()` 回傳預設值並記錄警告，外掛仍可執行；`saveSettings()` 會擲回錯誤。
- `GET /api/plugins` 將該外掛的 `settingsUnreadable` 設為 `true`，閱讀器據此顯示通知。

使用者可以修正檔案，或在設定頁按下「保留舊檔並改用預設值」。後者呼叫 `set-aside`，把檔案改名為同一目錄下的 `config.json.bak-<時間>`。

### 同名外掛共用設定檔

若伺服器拒絕載入外部外掛而沿用同名的內建外掛，`getSettings()` 會從註冊階段起採用內建外掛的預設值。共用檔案中只有 `"enabled": false` 能覆寫預設值。若 `PLUGIN_DIR` 為相對路徑，或伺服器因權限等問題無法列出目錄內容，所有內建外掛都適用這項限制。未指定目錄或指定的絕對路徑不存在時不受影響。

設定 API 沿用內建外掛的 `settingsSchema`。驗證時不會從共用檔案還原密碼或套用舊欄位名稱。`saveSettings()` 會擲回 `PluginSettingsAmbiguousOwnerError`。`PUT /settings` 與 `POST /settings/set-aside` 會回傳 HTTP 409，`type` 為 `plugin-settings:ambiguous-owner`。若檔案無法讀取，`GET /settings` 與 `PUT /settings` 仍優先回傳 `plugin-settings:unreadable`。

請先備份 `config.json`，再依啟動紀錄修正外掛或目錄權限。重新啟動伺服器並確認外部外掛已載入後，即可讀寫原有設定。

### 結構化錯誤封套

除了上述兩種檔案衝突，`PUT` 的成功與失敗回應都含 `{ errors: ValidationError[], warnings: ValidationError[] }`。以下是 `ValidationError` 的範例。

```
{ "path": "items[0].name", "keyword": "pattern", "messageKey": "pattern", "params": { "pattern": "^[a-z]+$" } }
```

`messageKey` 用於前端 i18n 查表；前端找不到時 fallback 為 `keyword` + `params` 的通用訊息。

### 兩階段驗證（`_changedPaths`）

`PUT` body 頂層可加上 `_changedPaths: string[]`（不會被持久化）。Server 永遠額外計算 `incoming ⊝ disk` 的實際 diff。**阻擋範圍** = `actualDiff ∪ _changedPaths`。錯誤的 `path` 落在阻擋範圍之內 → 400 阻擋；之外 → 200 + 列為 `warnings`。

效果：使用者只修了 A 欄位，但 disk 內 B 欄位有舊有違規 → 仍可存檔（B 變 warning）；但若使用者誤把 `_changedPaths` 設成空陣列又動到了 A 的無效值 → server 仍會偵測到實際 diff 並阻擋。`_changedPaths` 是給前端做 UX 用，不是 trust boundary。

`writeOnly: true` + `null` 短路機制讓「未修改密碼」的 round-trip 不需要把明文送回 server。

## 設定頁與 widget registry

閱讀器在 `/settings/plugins/:name` 路由顯示自動產生的表單。`PluginSettingsPage` 透過 `<SchemaField>` 遞迴渲染，每個欄位由 `WidgetRegistry` 依 schema 比對解析出最高優先序的 widget。

Phase 1 內建 widget 集合（priority 高 → 低）：

| Widget | match 條件 |
|------|------|
| `multi-select` | `type: array` 且 `items.enum` 或 `items.x-options-url` |
| `repeater` | `type: array` 且 `items.type: object` |
| `path-picker` | `format: "path"` |
| `range-number` | `type: number\|integer` 且同時有 `minimum` 與 `maximum` |
| `masked-secret` | `writeOnly: true` |
| `combobox` | `type: string` 且 `x-options-url`（無 `enum`） |
| `select` | `enum` 在 `type: string` 上 |
| `color` | `format: "color"` |
| `tags` | `type: array` 且 `items.type: string`（無 `enum`、無 object/array items） |
| `object-fieldset` | `type: object` |
| `checkbox` | `type: boolean` |
| `number` | `type: number\|integer` |
| `text` | fallback |

**Phase 1 不允許外掛註冊自訂欄位元件**，前端 `register(context)` 不提供註冊元件的 API。`select`、`multi-select` 與 `combobox` 的查詢規則見[動態選項][dynamic-options]。

`x-show-when` 在前端評估：條件為 false 時欄位以 `v-if` 從 DOM 移除；模型值仍保留在 form 狀態中，重新顯示時恢復。隱藏欄位的 path 會從 `_changedPaths` 中排除，使其違規不會阻擋存檔。

## 在後端取用設定

外掛後端模組可在 `registerRoutes(context)` 中以 `context.getSettings()` / `context.saveSettings(...)` 讀寫自身設定。一般 `register(context)` 取得的 context 也提供 `getSettings()`，可在 hook handler 執行時讀取最新設定；不要在模組載入時永久快取設定。`getDynamicVariables(context)` 則可使用 `context.getSettings?.()` 讀取自身設定。

`enabled` 是內建的通用慣例：engine 會在 `getPromptVariables()` 與 `getDynamicVariables()` 中中央化跳過 disabled plugin 的提示詞與動態變數，並在 action-button API 過濾按鈕。Plugin 自身仍須在前端 hook 與後端 hook 中讀取設定並自行 no-op。`promptStripTags` 與 `displayStripTags` 不受 `enabled` 影響，這是刻意設計，使 plugin 停用後歷史章節中的標籤仍能被清除。

[dynamic-options]: #動態選項
[actions]: #動作按鈕
[author-settings]: ../author/plugin-settings.md
[skill]: overview.md#agent-skill
