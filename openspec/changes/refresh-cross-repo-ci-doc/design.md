# Design

## Context

以 `.github/workflows/docker-publish-latest.yaml` 的 `jobs.merge` 與 `jobs.plugins` 為準。`merge` 會發布核心多架構映像檔、輸出 `manifest_digest` 並完成來源證明。`plugins` 在同一次執行中透過 `needs: merge` 等待上述工作成功。核心版本發布流程另見 `.github/workflows/release.yaml`。

## Goals / Non-Goals

保留 `docs/contributing/ci-cross-repo-trigger.md`、原頁首標題及 Docsify「貢獻者」側欄項目。只改寫該頁正文。不修改側欄、Docsify 設定、`CHANGELOG.md`、工作流程、測試或任何外掛儲存庫內容。

## Decisions

1. 在首段指出核心同一次執行的 `plugins` 工作會在 `merge` 成功後檢查並發布外掛。說明 `merge` 不依賴 `plugins`；外掛失敗會讓此次工作流程顯示失敗，但不會撤銷已完成的核心發布或改變 `merge` 的成功結果。若 `merge` 未成功，`plugins` 不會執行。
2. 說明 `plugins` 驗證 `manifest_digest`，並將 `BASE_IMAGE` 設為 `ghcr.io/jim60105/heartreverie@<digest>`。`<digest>` 來自本次 `needs.merge.outputs.manifest_digest`，不查詢可變動的 `latest` 標籤，也不在摘要無效時改用標籤。外掛來源取自公開的 `https://gitgud.io/jim60105/HeartReverie_Plugins.git` 的 `master` 分支，匿名複製。
3. 依序列出 `deno task test`、`deno task test:coverage`、`deno task coverage:gate`、`deno fmt --check`、`deno lint`。任一步驟失敗便停止，全部通過後才匯出受檢查的提交，並以匯出內容建構映像檔。
4. 說明外掛只推送 `quay.io/<owner>/heartreverie_plugins:latest`，其中 `<owner>` 為核心 GitHub 儲存庫的擁有者。映像檔目標為 `linux/amd64`，建構時啟用來源證明（provenance）及軟體物料清單（SBOM）。專案不發布帶版本號的外掛映像檔。
5. 整段刪除舊的憑證與變數表、派送酬載及下游接收設定，不保留歷史註記。外掛工作只需核心儲存庫的 `QUAY_USERNAME` 和 `QUAY_TOKEN` 機密資料來登入 Quay；外掛來源複製不需憑證。此說明只涵蓋外掛工作，不改述核心工作使用的其他登錄服務憑證。

## Risks / Trade-offs

`.openspec.yaml` 設定 `skip_specs: true`，因為現有規格已描述發布機制，本次未改變可執行行為。局部搜尋只檢查舊識別字是否已移除；其餘技術敘述由人工對照工作流程。`deno task fmt:check` 執行 `deno fmt --check`，但 `deno.json` 的 `fmt.include` 未列入 Markdown，且 `fmt.exclude` 明列 `**/*.md`。因此頁面使用不載入設定的單檔格式檢查，沿用兩格縮排、100 欄與保留段落換行的設定。

## 人工措辭與內容審查

檢查者對照 `jobs.merge`、`jobs.plugins` 與版本發布流程，逐項核對上述敘述。確認讀者能分辨核心發布是否完成與整次工作流程是否成功。核心映像檔可能已推送，隨後才因擷取摘要或產生來源證明失敗而略過 `plugins`。確認同一頁可查到外掛來源、檢查順序、映像檔位置及必要憑證。在 Docsify 的「貢獻者」側欄開啟原頁，確認仍能閱讀頁面。檢查臺灣正體中文用詞、全形標點與中文和英數之間的空格。這項審查不要求固定句子、標記或段落數量。
