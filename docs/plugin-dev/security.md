# 安全機制

Plugin 系統在多個層面實施安全防護：

## 路徑包含檢查

`backendModule`、`promptFragments`、`frontendModule` 的路徑在解析後必須位於 plugin 目錄內部。任何嘗試透過相對路徑（如 `../../etc/passwd`）存取外部檔案的行為都會被攔截。

## Plugin 名稱驗證

`isValidPluginName()` 函式拒絕包含 `..`、null byte、斜線等特殊字元的名稱。此外，manifest 中的 `name` 欄位必須與目錄名稱一致，防止 plugin 透過偽造名稱來覆蓋其他 plugin。

## 模板注入防護（SSTI Prevention）

使用者可透過前端編輯器自訂提示詞模板，這些模板在伺服器端由 Vento 引擎執行。`validateTemplate()` 函式以白名單方式解析模板中的 Vento 表達式，僅允許以下語法：

- 簡單變數引用（`{{ variable_name }}`）
- `for ... of` 迴圈
- `if` / `else` 條件判斷
- Pipe filter：`empty`、`escape`、`unescape`、`trim`、`trimStart`、`trimEnd`、`toUpperCase`、`toLowerCase`
- 註解（`{{# comment #}}`），`#` 必須緊接在 `{{` 之後
- 去除前後空白的標記（`{{- variable_name -}}`），`-` 必須緊接大括號

函式呼叫、屬性存取（`.`）、`process.env` 等運算式，以及清單以外的 filter，一律被拒絕。模板大小限制為 500KB。

filter 清單的來源是 `writer/lib/vento-helpers.ts` 的 `TEMPLATE_FILTERS`，驗證、模板檢查與編輯器的自動完成都使用它。字串方法必須不接受引數、回傳字串，並且不改變原值，才可加入這份清單。

變數、`for` 的迴圈變數與走訪對象、`if` 的條件，以及 `message` 的角色，都只能使用可以作為模板變數的名稱。使用下列名稱的標籤會被拒絕，錯誤訊息會列出該名稱：

- Vento 的保留名稱，也就是 JavaScript 的保留字與執行環境的全域名稱，例如 `process`、`fetch`
- `Object.prototype` 的屬性名稱，例如 `constructor`、`toString`
- `it`，Vento 以這個變數存放整份模板資料
- `echo`，Vento 把它當成區塊標籤
- 以 `__` 開頭的名稱

`{{ if true }}` 與 `{{ if false }}` 例外，可以用來開啟或關閉一段內容。迴圈中的 `{{ break }}` 與 `{{ continue }}` 是標籤，也可以使用。程式會在執行時向 Vento 與執行環境取得前兩類名稱，因此不需要維護清單。

若迴圈的走訪對象是函式，Vento 原本會呼叫它。本專案的迴圈不會呼叫函式，也不會輸出內容。

## 前端模組靜態服務

`/plugins/:name/:file` 路由僅提供 manifest 中宣告的 `frontendModule` 檔案，不允許存取 plugin 目錄下的任意檔案。
