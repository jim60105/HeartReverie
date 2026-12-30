# Plugin 探索與載入

## 探索流程

伺服器啟動時，`PluginManager.init()` 依序掃描兩個目錄：

1. **內建 plugin**：專案根目錄下的 `plugins/` 目錄
2. **外部 plugin**：環境變數 `PLUGIN_DIR` 指定的目錄（選填，必須為絕對路徑）

當外部 plugin 的名稱與內建 plugin 相同時，外部 plugin 會覆蓋內建版本。系統會在 console 記錄覆蓋資訊。

外部 plugin 若因為 manifest 不合格、提示詞片段無法使用或後端模組載入失敗而被拒絕，系統會改用內建版本。若原因是提示詞片段或後端模組，console 還會出現 `External plugin refused` 警告，列出被拒絕的目錄與改用的目錄。

後端模組載入失敗時，模組已經註冊的 hook 處理函式與事件訂閱都會移除，匯出的動態變數與路由也不會啟用。模組自行建立的計時器與修改過的全域變數則會留下，因此這類工作應放在 `register()` 的最後。

## 驗證規則

探索過程中，系統對每個 plugin 執行以下驗證：

- `plugin.json` 必須為合法的 JSON 格式
- `name` 為必填欄位
- `name` 必須與所在目錄名稱完全一致（防止 plugin 冒名）
- `displayName` 為必填欄位，必須為字串，trim 後不得為空字串
- Plugin 名稱不得包含 `..`、`\0`、`/`、`\` 等路徑穿越字元
- `backendModule` 與 `frontendModule` 若有宣告，必須為字串
- `promptFragments` 若有宣告，必須為物件陣列，物件中的 `file` 與 `variable` 若有宣告，必須為字串
- `parameters` 若有宣告，必須為物件陣列，每個物件都要有字串型別的 `name`
- `hooks` 若有宣告，必須符合 [Hook 宣告的規則](hooks.md)

驗證失敗時，系統會在 log 記錄原因與 plugin 的目錄或檔案，並跳過該 plugin，不影響其餘 plugin 的載入。

## 後端模組初始化

具有 `backendModule` 的 plugin 會在探索完成後進行模組初始化。系統以 `import()` 動態載入模組（使用 `file://` URL），並呼叫其匯出的 `register(context)` 函式。context 物件包含 `hooks`（HookDispatcher 實例）、`logger`（已綁定 plugin 名稱的 Logger 實例）和 `getSettings()`（讀取該 plugin 已合併預設值的設定），讓 plugin 向 HookDispatcher 註冊 hook 處理函式、讀取執行期設定並記錄結構化日誌。系統亦支援 `mod.default` 作為 `register` 匯出的備援（即 `const registerFn = mod.register || mod.default;`）。

模組路徑必須通過路徑包含檢查——解析後的絕對路徑必須位於 plugin 目錄內部，否則跳過載入。

若模組同時匯出 `getDynamicVariables(context)` 函式，系統會在渲染提示詞時呼叫該函式，取得動態模板變數（見「動態變數」章節）。

若模組同時匯出 `registerRoutes(context)` 函式，系統會在 `createApp()` 期間呼叫一次，將 plugin 自訂的 HTTP 路由掛載於 `/api/plugins/:name/*` 之下（見「[Plugin 自訂 API 路由](api-routes.md)」章節）。

## 動態變數

後端模組可匯出 `getDynamicVariables(context)` 函式，在每次渲染提示詞時動態提供模板變數。這適用於需要根據當前故事狀態產生值的情境。

```javascript
// handler.js — 動態變數匯出範例
export async function getDynamicVariables({
  series,
  name,
  storyDir,
  userInput,
  chapterNumber,
  previousContent,
  isFirstRound,
  chapterCount,
}) {
  // 根據故事目錄、目前請求或前一章內容產生鍵值對
  return { my_dynamic_var: await computeSomeValue(storyDir) };
}
```

**`context` 參數包含：**

| 欄位 | 型別 | 說明 |
|------|------|------|
| `series` | `string` | 系列名稱 |
| `name` | `string` | 故事名稱 |
| `storyDir` | `string` | 故事目錄的絕對路徑 |
| `userInput` | `string` | 本次請求的原始使用者訊息；預覽路徑下為空字串。**注意：** 為原文未經清理,外掛若要寫入檔案,請自行過濾敏感內容 |
| `chapterNumber` | `number` | 本次生成將寫入的章節編號（1-based）。規則為「若尾端章節為空則重用,否則 `max(existing) + 1`,皆無則為 `1`」,與實際寫入的檔案一致 |
| `previousContent` | `string` | `chapterNumber` 前一章的原始未清理內容；無前章時為空字串。**注意：** 可能長達數十 KB,不建議直接塞入其他變數,可參考 `context-compaction` 外掛做摘要 |
| `isFirstRound` | `boolean` | 所有既有章節均為空白時為 `true` |
| `chapterCount` | `number` | 磁碟上 `NNN.md` 章節檔案數量（包含尾端空檔案） |

此 context 為純資料物件,不包含函式、檔案控制代碼、API key 或 `AppConfig` 等基礎設施物件;後續欄位新增請透過 `writer-backend` 規格變更提案。

**衝突處理規則：**

- 動態變數不得覆寫核心變數（`previous_context`、`user_input`、`isFirstRound`、`series_name`、`story_name`、`plugin_fragments`），否則記錄警告並忽略
- 多個 plugin 提供相同鍵時，先載入的 plugin 優先（first-loaded wins），記錄警告
- 動態變數的優先順序低於核心變數與典籍變數（spread 在最前方）

**名稱與內容：**

- 變數不能取名為 JavaScript 的保留字、執行環境的全域名稱、`Object.prototype` 的屬性名稱、`it` 或 `echo`，例如 `process`、`constructor`；模板無法引用這類變數。完整規則見[安全機制](security.md)
- 變數的值只應包含資料，也就是字串、數字、布林值，以及由這些值組成的陣列或物件。模板的迴圈不會呼叫函式

若 plugin 透過 `getDynamicVariables()` 提供變數，建議同時在 `plugin.json` 的 `parameters` 陣列中宣告該變數，使 API 端點 `GET /api/plugins/parameters` 能正確列出。

## 後端外掛遷移至 Bun

引擎的後端已從 Deno 改為在 Bun 1.4.4 上執行。Manifest 格式與 hook 的介面沒有變動，但具有 `backendModule` 的外掛需要依本節檢查，才能繼續使用。

### 以 `node:` 模組取代 `Deno`

`Deno` 全域物件已不存在。檔案操作請改用 `node:fs/promises`，路徑請改用 `node:path`，環境變數請改用 `process.env`。下表的 `fs` 代表 `node:fs/promises`：

| 原本的寫法 | 改用 |
|------------|------|
| `Deno.readTextFile(path)` | `fs.readFile(path, "utf8")` |
| `Deno.readTextFileSync(path)` | `node:fs` 的 `readFileSync(path, "utf8")` |
| `Deno.readFile(path)` | `fs.readFile(path)` |
| `Deno.writeTextFile(path, text)`、`Deno.writeFile(path, bytes)` | `fs.writeFile(path, data)`，並把 `{ append: true }` 改為 `{ flag: "a" }` |
| `Deno.open(path, { read: true })` | `fs.open(path, "r")` |
| `Deno.mkdir(path, options)` | `fs.mkdir(path, options)` |
| `Deno.readDir(path)` | `await fs.readdir(path, { withFileTypes: true })` |
| `Deno.stat(path)` | `fs.stat(path)` |
| `Deno.realPath(path)` | `fs.realpath(path)` |
| `Deno.rename(from, to)` | `fs.rename(from, to)` |
| `Deno.remove(path, options)` | `fs.rm(path, options)`，刪除空目錄時用 `fs.rmdir(path)` |
| `err instanceof Deno.errors.NotFound` | `err.code === "ENOENT"` |
| `Deno.env.get(name)` | `process.env[name]` |
| `Deno.cwd()` | `process.cwd()` |
| `Deno.resolveDns(host, "A")` | `node:dns/promises` 的 `resolve4(host)` |

`readdir()` 與 `stat()` 回傳的 `isFile`、`isDirectory` 在 `node:fs` 是方法，必須寫成 `entry.isFile()`。若沿用屬性寫法 `entry.isFile`，得到的是函式本身，條件判斷永遠成立，而且不會出現任何錯誤訊息。`isSymlink` 則改名為 `isSymbolicLink()`。

### 檢查外掛是否相容

伺服器正常啟動並不能證明外掛相容。外掛若在載入模組或執行 `register()` 時使用 `Deno`，會被略過，log 會出現 `Failed to load backend module`，其他外掛仍會載入。以下兩種情況在啟動時不會出現錯誤：

- `Deno.*` 寫在 hook、路由或 `getDynamicVariables()` 裡，要等到該段程式碼執行時才會失敗。
- `Deno.*` 寫在 `try` 區塊裡，且 `catch` 改用預設值時，錯誤會被吞掉，外掛將一直沿用預設值。

請先在外掛目錄搜尋可能需要修改的位置。已改成方法呼叫的 `isFile()` 也會列出，確認無誤即可略過：

```bash
grep -rnE --exclude-dir=node_modules '\b(Deno|isFile|isDirectory|isSymlink)\b' .
```

全部改完後，再逐一觸發外掛的每個 hook 與路由，並檢查 log。

### 安裝外掛使用的套件

引擎不會替外掛下載套件，也不保證提供任何套件。外掛 import 的每個套件，都要列在外掛自己的 `package.json`，並以 `bun install` 安裝。各種 import 寫法的解析方式如下：

| 寫法 | 解析方式 |
|------|----------|
| `jsr:@std/yaml@^1`、`npm:sharp` | 先從外掛所在位置尋找已安裝的套件，找不到時再找引擎自己的套件。寫法中的版本會被忽略 |
| `@std/yaml`、`sharp`（不含前綴） | 只從外掛所在位置尋找已安裝的套件 |
| `https://…` | 無法載入 |

「從外掛所在位置尋找」是指從外掛檔案的目錄開始，逐層往上尋找 `node_modules/`。多個外掛放在同一個儲存庫時，可以共用上層目錄的一份 `package.json`。

沒有安裝套件的外掛，有時會碰巧用到引擎自己的套件。例如引擎含有 `@std/yaml`，所以 `jsr:@std/yaml` 可以載入；引擎沒有 `@std/path`，所以 `jsr:@std/path` 會失敗。不含前綴的 `@std/yaml` 則會因外掛位置而有不同結果。外掛放在容器的 `/app/external-plugins/` 時可以載入，因為上層的 `/app/node_modules/` 是引擎的套件；放在引擎目錄以外時則會失敗。引擎的套件可能隨版本增減，請讓外掛安裝自己的套件。

JSR 的套件（例如 `@std/yaml`）要透過 npm 相容的 registry 安裝，因此執行 `bun install` 的目錄還需要一份 `.npmrc`，內容見下方範例。含有原生二進位檔的套件（例如 `sharp`）會依作業系統與處理器架構安裝不同的檔案，要給容器使用時，請在相同平台上安裝，或將外掛目錄掛載至 `docker.io/oven/bun:1.4.4-debian` 容器，在其中執行 `bun install`。

### 完整範例

以下外掛在每次回應寫入後呼叫 webhook。它從外掛目錄的 `webhook.yaml` 讀取網址，該檔案不存在時改用環境變數 `CHAPTER_WEBHOOK_URL`。請在 `PLUGIN_DIR` 之下建立 `chapter-webhook/` 目錄，並加入四個檔案：

**plugin.json**

```json
{
  "name": "chapter-webhook",
  "displayName": "章節 Webhook",
  "version": "1.0.0",
  "description": "章節寫入後呼叫 webhook",
  "type": "hook-only",
  "backendModule": "./handler.js",
  "hooks": [
    { "stage": "post-response", "reads": ["series", "name", "chapterNumber"] }
  ]
}
```

**package.json**

```json
{
  "private": true,
  "type": "module",
  "dependencies": {
    "@std/yaml": "npm:@jsr/std__yaml@1.0.12"
  }
}
```

**.npmrc**

```ini
@jsr:registry=https://npm.jsr.io
```

**handler.js**

```javascript
import fs from "node:fs/promises";
import { join } from "node:path";
import { parse } from "@std/yaml";

async function readWebhookUrl() {
  try {
    const text = await fs.readFile(join(import.meta.dirname, "webhook.yaml"), "utf8");
    return parse(text)?.url;
  } catch (err) {
    // 檔案不存在時改用環境變數，其他錯誤照常拋出
    if (err.code === "ENOENT") return process.env.CHAPTER_WEBHOOK_URL;
    throw err;
  }
}

export async function register({ hooks, logger }) {
  const url = await readWebhookUrl();
  if (!url) logger.warn("未設定 webhook 網址");

  hooks.register("post-response", async ({ series, name, chapterNumber }) => {
    if (!url) return;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ series, name, chapterNumber }),
      signal: AbortSignal.timeout(10_000),
    });
    logger.info("已呼叫 webhook", { status: res.status });
  }, 100);
}
```

`webhook.yaml` 的內容只有一行，例如 `url: https://example.com/hook`。

接著在 `chapter-webhook/` 目錄執行 `bun install`，再重新啟動伺服器。啟動 log 的 `Plugins loaded` 會列出 `chapter-webhook`。

### 呼叫回應較慢的服務

Bun 的 `fetch` 若連續約六分鐘沒有收到任何資料，會以 `TimeoutError` 中止請求，Deno 沒有這項限制。引擎呼叫模型時，已用 `timeout: false` 停用這項限制，但外掛自己發出的請求不受引擎的設定影響。若服務可能需要更久才開始回應（例如圖片生成），請關閉這項限制，並自行設定時間上限：

```javascript
const res = await fetch(url, {
  timeout: false,                              // 關閉 Bun 內建的限制
  signal: AbortSignal.timeout(15 * 60 * 1000), // 自訂上限：15 分鐘
});
```

只設定較長的 `AbortSignal.timeout()` 並不足夠，因為 Bun 內建的限制仍會先中止請求。`timeout` 是 Bun 專屬的選項。

### 路由取得的連線資訊

外掛路由的 `c.env.remoteAddr` 現在只有 `hostname`，原本的連接埠、傳輸協定與 `c.env.completed` 都已移除。
