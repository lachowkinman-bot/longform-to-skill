# longform-to-skill

把一篇長文（書、文章、論文、故事、SOP、課程講稿、報告合集）編譯成
**可複用的 Agent Skill**——不是摘要，是「路由器 + 階段行動手冊 + 反饋閉環」。

- 零第三方依賴：只用 Node.js 內建模組，開頭就是 `node:`，不需要任何套件安裝步驟。
- 跨平台：Windows / macOS / Linux 皆可，解壓即用。
- 內建三道確定性閘門（lint / ground-check / license-scan）與 A/B 雙盲實測引擎，
  每一次交付都能留下可稽核的證據。
- 自帶進化引擎：`scripts/retrospect.mjs` 把實戰失誤沉澱成回歸題，
  讓下一本書不再犯同樣的錯。

## 輸出作品展示（Showcase）

[`showcase/`](showcase/) 收錄以本流水線 v1.4.7 端到端實測產出的 **45 個可複用 Agent Skill（首批 5 + 下一波 5 + 微信長文 5 + X 長文 batch3 5 + X 長文 batch4 5 + X 長文 batch5 5 + X 長文 batch6 5 + X 長文 batch7 5 + X 長文 batch8 5）**（蒸餾自 X 長文與微信公眾號長文；全部通過 `lint` / `ground-check` / `license-scan` 三閘門與 A/B 雙盲實測，附 `NOTICE.md` 署名與機器可讀 `CATALOG.json`）。它們同時提供可複用工作流樣本，並驗證：**把使用者資料（書籍 / 文章 / 論文 / SOP / 課程講稿 / 報告合集等，EPUB/DOCX/ODT/PDF/HTML/Markdown/TXT，單檔或目錄批次）交給本流水線，會編譯成可重複使用的工作流技能，而不是摘要。**

- 作品目錄、用法與蒸餾步驟：[`showcase/README.md`](showcase/README.md)
- 輸入類型支援、三道閘門、A/B 與 6 類輸入冒煙驗證：[`showcase/VERIFICATION.md`](showcase/VERIFICATION.md)
- 機器可讀目錄（來源/路由/閘門/A-B/許可）：[`showcase/CATALOG.json`](showcase/CATALOG.json)

> 各作品來源文章版權歸原作者所有；showcase 僅收錄重寫後的結構/規則/行動邏輯（grounding 斷言出處不隨技能分發）；每個作品包內 `NOTICE.md` 保留上游 Apache-2.0 NOTICE 全文與來源文章署名。

## 安裝

```bash
git clone https://github.com/lachowkinman-bot/longform-to-skill.git
cd longform-to-skill
node scripts/lint-skill.mjs .        # 自我檢查
node scripts/run-benchmark.mjs        # 跑內建基準
```

把整個目錄放進你的 Agent 技能目錄即可使用。技能本體由 `SKILL.md` 描述，
細節在 `references/`。

## 使用

```bash
# 0. 預處理（0 Token 階段：抽取、路由、精華包、骨架）
node scripts/extract-text.mjs <原文路徑> --out-dir _extracted

# 1. 低 Token 蒸餾：只讀 distill-pack.md 與 manifest.json，填 TODO 區塊
node scripts/pipeline.mjs prepare <原文路徑> --out <目標技能名>
node scripts/pipeline.mjs verify <目標技能名>

# 2. A/B 雙盲實測（with_skill vs baseline，隔離執行）
node scripts/eval-skill.mjs init <目標技能目錄> --spec <spec.json>
node scripts/eval-skill.mjs grade <目標技能目錄>
node scripts/eval-skill.mjs aggregate <目標技能目錄>

# 3. 復盤沉澱與提案
node scripts/retrospect.mjs record <目標技能目錄> --manifest <manifest.json>
node scripts/retrospect.mjs propose
```

## 倉庫內容說明

| 路徑 | 內容 |
|---|---|
| `SKILL.md` | 技能本體：狀態機調度器、輸出契約、失敗處理 |
| `scripts/` | 零依賴腳本：抽取、流水線、閘門、評測、復盤、基準 |
| `references/` | 判據與協議文檔：蒸餾策略、路由判據、授權政策、進化協議、A/B 評測協議 |
| `assets/` | 產物骨架模板與 `zero-dep-search.mjs` 檢索器 |
| `evolution/` | 進化記憶區：`CHANGELOG.md`（變更史）與 `regression-fixtures.json`（回歸題庫） |
| `showcase/` | 輸出作品展示：以 v1.4.7 流水線端到端產出的 45 個可複用 Agent Skill（首批 5 + 下一波 5 + 微信長文 5 + X 長文 batch3 5 + X 長文 batch4 5 + X 長文 batch5 5 + X 長文 batch6 5 + X 長文 batch7 5 + X 長文 batch8 5） + 目錄與驗證記錄 |

**`assets/corpus/` 是第三方公版文本，不在 Apache-2.0 的授權範圍內。**
這三份語料（荀子、紅樓夢、《孫子兵法》英譯）只用於內建的「大海撈針」檢索基準，
來源與各法域的權利狀態記於 `NOTICE` 的「第三方內容」一節。若你的用途不需要內建基準，
可以整個刪除 `assets/corpus/`，技能本體照常運作。

若要改用自己的語料跑基準：

```bash
node scripts/run-benchmark.mjs --corpus-dir <你的公版語料目錄>
```

## 版本歷史

本倉庫以 tag 標記每一個版本（`v1.1.0` … `v1.4.7`），每個 tag 對應一個提交。
逐版的變更摘要見 `evolution/CHANGELOG.md`，重建方法見 `docs/RECONSTRUCTION.md`。

## 授權與署名

本作品採 **Apache License 2.0**（見 `LICENSE`）。

**非作者本人商用必須註明作者出處。** 依 Apache-2.0 第 4 條 (c)(d) 項，
衍生作品須保留原作的版權與署名聲明並攜帶本倉庫的 `NOTICE`。
具體要求與建議標註格式見 `NOTICE`。

- 作者：lachowkinman-bot（WenMoo）
- 倉庫：https://github.com/lachowkinman-bot/longform-to-skill
