# 環境變數與 PLUGIN_DIR

本頁面向自架站管理員，整理跑 [HeartReverie 浮心夜夢][project] 容器時最常調整的環境變數。完整字典請見[參考 → 設定字典][reference]。

## 必填變數

| 變數 | 說明 |
|------|------|
| `PASSPHRASE` | 前端驗證用通關密語 |

`LLM_API_KEY` 是選填：雲端 provider（如 OpenRouter）需要金鑰；接無金鑰的本機/私有 provider（Ollama、vLLM、LM Studio）時省略即可，請求將不帶 `Authorization` header。

## 路徑變數

| 變數 | 預設值 | 說明 |
|------|--------|------|
| `PLAYGROUND_DIR` | `./playground` | 故事資料根目錄；容器內掛載點 `/app/playground` |
| `PLUGIN_DIR` | — | 外部外掛目錄絕對路徑 |
| `THEME_DIR` | `./themes/` | 主題檔案目錄 |
| `READER_DIR` | `./reader-dist` | 前端靜態檔案根目錄（容器映像檔已內建） |
| `PROMPT_FILE` | `playground/_prompts/system.md` | 自訂系統模板路徑 |

### 容器的系統模板

`scripts/podman-build-run.sh` 以 `.env` 最後一次設定的 `PROMPT_FILE` 為準。若主機的絕對路徑不在 `/app/` 或 `/dev/` 下，腳本會改用 `/app/playground/_prompts/system.md`，並設定 `HEARTREVERIE_PROMPT_REMAPPED=1`。其餘情況設為 `0`。這項標記只會反映在 `GET /api/prompt-status` 的回應，不會變更權限。

若回應的 `promptRemapped` 為 `true`，請把模板放在已掛載的目錄，再將 `PROMPT_FILE` 改成相對路徑，例如 `playground/_prompts/night.md`。接著重新執行 `scripts/podman-build-run.sh`，讓腳本讀取新設定並重新建立容器。若替換後的路徑已有自訂檔案，伺服器會讀取該檔案。檔案不存在時才改用內建模板。

### PLUGIN_DIR 使用方式

把外部外掛儲存庫（如 [HeartReverie_Plugins][hrp]）掛載至容器，再以 `PLUGIN_DIR` 指向掛載點。引擎不會替外掛下載套件，所以掛載前要先在外掛目錄安裝套件。以下指令透過 Bun 的映像檔安裝，主機上不需要有 Bun。

若先前已建立名為 `heartreverie` 的容器，請先確認該容器有掛載主機上的 `playground/`，故事資料才會留在主機上，再以 `podman rm -f heartreverie` 移除容器，然後執行：

```bash
git clone https://gitgud.io/jim60105/HeartReverie_Plugins.git

podman run --rm \
  -v ./HeartReverie_Plugins:/plugins:z -w /plugins \
  docker.io/oven/bun:1.4.4-debian \
  bun install --frozen-lockfile --production

mkdir -p playground
podman run -d --name heartreverie \
  -p 8080:8080 \
  --userns=keep-id:uid=1000,gid=1000 \
  --env-file .env \
  -e PLUGIN_DIR=/app/external-plugins \
  -v ./playground:/app/playground:z \
  -v ./HeartReverie_Plugins:/app/external-plugins:z \
  -v ./HeartReverie_Plugins/system.md:/app/system.md:z \
  ghcr.io/jim60105/heartreverie:latest
```

`--userns=keep-id:uid=1000,gid=1000` 會把主機上的目前使用者對應到容器內執行服務的 UID 1000。以非 root 使用者執行 Podman 時，容器需要這項參數才能寫入掛載的 `playground/`。以 root 執行 Podman 或使用 Docker 時，請改用 `--user "$(id -u):0"`。

掛載 `system.md` 是為了以外掛儲存庫的提示詞模板取代預設模板，其中引用了外部外掛提供的模板變數。

更新外掛儲存庫後，請重新執行安裝套件的指令，再重新啟動容器。未安裝套件時，`cost-tracker` 會載入失敗，`sd-webui-image-gen` 則無法轉換圖片格式。

在 `linux/amd64` 主機上，也可以改用 `quay.io/jim60105/heartreverie_plugins:latest`。這份映像檔以核心映像檔為基礎，已內含 HeartReverie_Plugins 的外掛與套件。提示詞模板也已替換，並設定好 `PLUGIN_DIR`，因此不需要掛載外掛目錄與 `system.md`。

外掛探索與載入順序、安全約束請見[外掛開發者 → 外部外掛][external-plugins]。

## 唯讀模式

設定 `HEARTREVERIE_READER_ONLY=1` 後，伺服器只提供閱讀、匯出與檢查，拒絕修改內容與生成。詳細範圍請見[設定字典 → 唯讀模式][reader-only]。

## 日誌

| 變數 | 預設值 | 說明 |
|------|--------|------|
| `LOG_LEVEL` | `info` | debug／info／warn／error |
| `LOG_FILE` | `playground/_logs/audit.jsonl` | 稽核日誌（空字串停用檔案日誌） |
| `LLM_LOG_FILE` | `playground/_logs/llm.jsonl` | LLM 互動日誌 |

[project]: https://github.com/jim60105/HeartReverie
[reference]: ../reference/configuration.md
[hrp]: https://gitgud.io/jim60105/HeartReverie_Plugins
[reader-only]: ../reference/configuration.md?id=唯讀模式
[external-plugins]: ../plugin-dev/external-plugins.md
