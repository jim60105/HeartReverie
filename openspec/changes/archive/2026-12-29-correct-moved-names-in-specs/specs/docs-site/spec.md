# Spec Delta

## MODIFIED Requirements

### Requirement: docs/ SHALL be a self-contained docsify site

The `HeartReverie/docs/` directory SHALL contain a runnable docsify site composed of, at minimum, the following files at its root: `index.html`, `.nojekyll`, `README.md`, `_sidebar.md`, `_navbar.md`, and `_coverpage.md`. The site SHALL be openable for local preview by running `npx docsify-cli serve docs` from inside the `HeartReverie/` directory without any prior install step.

#### Scenario: Local preview works out of the box
- **WHEN** a contributor with `npx` available runs `npx docsify-cli serve docs` from `HeartReverie/`
- **THEN** docsify-cli SHALL start a local HTTP server, serve `docs/index.html`, and the homepage (rendered from `docs/README.md`) SHALL load with the sidebar, navbar, and coverpage visible

#### Scenario: .nojekyll is present
- **WHEN** the `HeartReverie/docs/` directory is published to GitHub Pages
- **THEN** the `.nojekyll` file SHALL be present at the published site root, ensuring files whose names start with an underscore (e.g. `_sidebar.md`, `_navbar.md`, `_coverpage.md`) are served as-is

#### Scenario: docs/README.md is the homepage
- **WHEN** a reader opens the site root (either via local preview or GitHub Pages)
- **THEN** docsify SHALL render `docs/README.md` as the homepage, and the homepage SHALL contain a project overview, a "what's in this site" section, and a link to `getting-started/overview.md` as the place to start

### Requirement: `/getting-started/first-deploy` SHALL 提供首次部署 quick-start

`docs/getting-started/first-deploy.md` SHALL 為新增頁面，內容 SHALL 包含一條以編號清單呈現的 quick-start 流程，涵蓋下列里程碑且依序排列：(1) 取得容器映像檔；(2) 執行容器並設定 `PASSPHRASE`；(3) 以密語登入 Reader 首頁；(4) 於 Tools 選單建立第一個系列／故事；(5) 描述故事發展的方向（於 Reader 首頁底部的故事指令輸入框寫下接續發展意圖）；(6) 觸發一次 AI 生成；(7) 可選步驟：載入一個外掛展示擴充性。每個步驟 SHALL 至少包含一段散文說明；步驟 (3)–(5) SHALL 各嵌入至少一張對應截圖（含配方註解）。本頁 SHALL 出現於 `docs/_sidebar.md` 的「入門」分組下且位於 `overview` 與 `configuration` 之間。

#### Scenario: first-deploy 頁面存在並涵蓋七里程碑

- **WHEN** 稽核者開啟 `docs/getting-started/first-deploy.md`
- **THEN** 該檔 SHALL 包含一個編號清單，且其項目依序涵蓋「取得映像檔」「執行容器並設定 PASSPHRASE」「登入 Reader 首頁」「Tools 建立系列／故事」「描述故事發展的方向」「觸發 AI 生成」「載入外掛」七個主題

#### Scenario: first-deploy 已嵌入必要截圖

- **WHEN** 稽核者對 `docs/getting-started/first-deploy.md` 執行 `grep -c 'assets/screenshots/' <file>`
- **THEN** 計數 SHALL ≥ 3

## REMOVED Requirements

### Requirement: HeartReverie/README.md SHALL document how to view the docs
**Reason**: It fixes the heading and the command of the README, which has since changed. People review the wording of the README.
**Migration**: None. The README names `./scripts/serve-docs.sh` and the published site.
