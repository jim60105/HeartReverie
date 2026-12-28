# CI 跨儲存庫觸發

同一次工作流程執行中，`plugins` 會在 `merge` 成功後檢查並發布外掛映像檔。`merge` 不依賴 `plugins`，
外掛檢查失敗不會阻擋或回滾已完成的核心發布，只會讓整次工作流程顯示失敗；`merge` 的成功結果不變。
核心映像檔可能已推送，但如果後續讀取摘要或產生來源證明失敗，`plugins` 仍不會執行。

## 核心發布（`merge`）

`build` 工作分別在 `linux/amd64` 與 `linux/arm64` 建構並推送各平台映像檔。`merge` 收集這些摘要，
建立多架構 manifest 清單並推送到 GHCR、DockerHub 與 Quay，接著輸出 `manifest_digest`，
再為三個登錄服務補上來源證明（attestations）。`manifest_digest` 由 `merge` 的 `get_digest` 步驟讀取，
格式必須是 `sha256:` 加上 64 個小寫十六進位字元。

## 外掛檢查與發布（`plugins`）

`plugins` 以 `needs: merge` 等待核心發布完成。第一個步驟驗證 `needs.merge.outputs.manifest_digest`；
摘要格式不符或缺少時，工作立即失敗，不會退回可變動的 `latest` 標籤。驗證通過後，工作複製核心儲存庫，
並以匿名方式複製公開的 `https://gitgud.io/jim60105/HeartReverie_Plugins.git`，只取 `master` 分支。
複製外掛來源不需要任何憑證。

工作安裝 Bun 1.4.4 與 Deno 2.8.0，其中 Deno 只供格式化與 lint 指令使用。接著在外掛目錄依序執行以下指令：

1. `bun install --frozen-lockfile`
2. `bun run test`
3. `bun run test:coverage`
4. `bun run coverage:gate`
5. `bun run fmt:check`
6. `bun run lint`

任一步驟失敗便停止，後續步驟不會執行。全部通過後，工作以 `git archive HEAD` 匯出受檢查的提交，
解開到暫存目錄，並以該目錄作為建構脈絡。檢查期間產生的未追蹤檔案不會納入這份匯出內容。

## 映像檔與憑證

外掛只推送 `quay.io/<owner>/heartreverie_plugins:latest`，其中 `<owner>` 是核心 GitHub 儲存庫的擁有者。
映像檔只建構 `linux/amd64`。建構參數 `BASE_IMAGE` 設為
`ghcr.io/jim60105/heartreverie@<manifest_digest>`，摘要直接取自本次執行的
`needs.merge.outputs.manifest_digest`，不查詢 `latest` 標籤。`VERSION` 為 `latest`，`RELEASE` 為本次執行編號
`github.run_number`。建構時啟用來源證明（provenance）與軟體物料清單（SBOM）。

登入 Quay 使用核心儲存庫既有的 `QUAY_USERNAME` 與 `QUAY_TOKEN` 機密資料，外掛工作不接觸其他登錄服務的
憑證。專案不發布帶版本號的外掛映像檔，`latest` 是唯一標籤。
