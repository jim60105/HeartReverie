# Tasks

## 1. 改寫貢獻者頁面

- [ ] 1.1 只改寫 `docs/contributing/ci-cross-repo-trigger.md` 的正文。依 `design.md` 的 Decisions 說明 `merge` 與 `plugins` 的依賴方向、摘要釘選、匿名來源、Deno 檢查順序、Quay 發布與機密資料。刪除舊表格、酬載與下游接收設定。保留原頁標題和路徑；不修改 `docs/_sidebar.md`、Docsify 設定、`CHANGELOG.md`、工作流程或任何其他實作檔案。

## 2. 驗收改寫結果

- [ ] 2.1 改寫後在核心儲存庫根目錄執行以下命令。搜尋必須沒有輸出且回傳 `1`；找到項目或發生錯誤時均不通過。單檔格式檢查必須回傳 `0`。根目錄的 `deno task fmt:check` 排除 Markdown，因此以此單檔命令取代。

  ```sh
  if git grep -nE 'FORGEJO_|dispatch-forgejo-plugins|workflow_dispatch' docs/contributing/ci-cross-repo-trigger.md; then
    exit 1
  else
    test "$?" -eq 1 || exit 1
  fi
  deno fmt --no-config --check --line-width 100 --indent-width 2 --prose-wrap preserve docs/contributing/ci-cross-repo-trigger.md
  ```

- [ ] 2.2 依 `design.md` 的「人工措辭與內容審查」核對文件。檢視實作差異，確認唯一變更的實作檔案為 `docs/contributing/ci-cross-repo-trigger.md`。
