# Proposal

## Why

貢獻者文件仍指示讀者設定已停用的跨儲存庫派送。核心儲存庫現已在同一次 GitHub Actions 執行中檢查外掛並發布映像檔。

## What Changes

- 改寫 `docs/contributing/ci-cross-repo-trigger.md`，說明核心發布後的外掛檢查、映像檔發布與失敗影響。
- 刪除舊的憑證與變數表、派送酬載及下游工作流程設定說明。保留頁面路徑與 Docsify 導覽位置。
- 由人工依照 `design.md` 的「人工措辭與內容審查」核對技術敘述與臺灣正體中文用語。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

無。既有的 `ci-latest-publish-webhook-dispatch` 規格已涵蓋外掛發布行為。

## Impact

只修改一個貢獻者頁面。側欄、Docsify 設定、工作流程、測試、規格與 `CHANGELOG.md` 均維持原樣。
