# CLI 腳本

`HeartReverie/scripts/` 收錄開發、CI 與本地預覽用的腳本。本頁列出每個腳本用途，便於查找。

| 腳本 | 類型 | 用途 |
|------|------|------|
| `serve.sh` | shell | 以 Bun 啟動後端服務於 `localhost:8080`，可用參數或環境變數 `PORT` 指定其他連接埠。預設載入主專案同一層的 `HeartReverie_Plugins`；要改用其他目錄時，請在執行前以絕對路徑設定環境變數 `PLUGIN_DIR`、`PLAYGROUND_DIR` 或 `READER_DIR`。這四個變數寫在 `.env` 裡不會影響此腳本 |
| `serve-docs.sh` | shell | 以 docsify-cli 啟動文件預覽於 `localhost:3001`，自動 watch 變更 |
| `podman-build-run.sh` | shell | 重建核心映像檔與外掛映像檔，並啟動 `heartreverie` 容器，整合測試流程依此啟動。需要 Linux 主機、Podman、Bun、主專案的 `.env`，以及放在主專案同一層的 `HeartReverie_Plugins`。容器不採用 `.env` 中的 `PORT`、`PLAYGROUND_DIR`、`READER_DIR` 與 `PLUGIN_DIR`。`THEME_DIR`、`PROMPT_FILE`、`LOG_FILE` 或 `LLM_LOG_FILE` 若是主機的絕對路徑，腳本會改用容器的預設路徑並顯示提示。相對路徑會原樣傳入容器；要讀寫主機上的檔案時，請使用 `playground/` 之下的路徑，例如 `playground/_prompts/night.md`。Podman 不會移除引號，請勿替路徑加上引號。若要改變主機上的連接埠，請在執行前設定環境變數 `PORT` |
| `sync-playground.sh` | shell | 在本機的 `playground/` 與 Kubernetes Pod 之間同步故事資料 |
| `coverage.ts` | Bun | 合併後端與前端的 lcov 報告、輸出行覆蓋率摘要，並檢查是否高於門檻 |
| `check-vento-helpers.ts` | Bun | 校驗 `VENTO_HELPERS` 常數與後端註冊的 filter 一致，以及前後端的 `TEMPLATE_FILTERS` 清單相同 |
| `introspect-hooks.ts` | Bun | 載入所有外掛，以 JSON 輸出後端 hook 的註冊狀況與 manifest 宣告，詳見 [Hook Inspector](../plugin-dev/hook-inspector.md) |
| `vue-tsc.ts` | Bun | 在 Bun 上執行 `vue-tsc`，檢查前端的型別。若由 Bun 直接執行 `vue-tsc`，它不會檢查任何 `.vue` 檔案，卻仍回報成功 |

`.sh` 腳本可直接以 `./scripts/<name>.sh` 執行。`.ts` 腳本由 `package.json` 的指令呼叫，請先執行 `bun install`，再使用下列指令：

| 指令 | 執行的腳本 |
|------|------------|
| `bun run test:coverage` | 執行前後端測試，再以 `coverage.ts` 合併報告、輸出摘要並檢查門檻 |
| `bun run check:vento-helpers` | `check-vento-helpers.ts` |
| `bun run introspect:hooks` | `introspect-hooks.ts` |
| `bun run build:reader` | 先以 `vue-tsc.ts` 檢查型別，再以 Vite 建置前端 |
