# NOTICE / 署名与来源

## 本技能产物
- 技能：`mexico-46h-workweek-hr-playbook`（由微信公众号文章蒸馏）
- 来源文章：《墨西哥每周工时降到 46 小时：怎么保住交付，又不让工人收入掉太多》（微信公众号文章，剪藏未记录作者，剪藏于 2026-12-24；版权归原作者所有，保留所有权利）
- 原文链接：https://mp.weixin.qq.com/s?__biz=MzcwNjM3NzgwOQ==&mid=2247484000&idx=1&sn=e5a1f0de6fd2ea109543ef6c406a26a7&chksm=f587c690a8a4f17d94bb03330a74ecf5c212dc2f1bc56f6cf6fd638ee3e081c9d5a975d79d6b&scene=126&sessionid=1798079374
- 许可状态：`reference_only`。本技能仅以重写后的结构、规则与行动逻辑呈现，不含原文大段措辞；具体断言出处登记在**包外** grounding 文件（不随技能分发），由 ground-check 对照原文行区间复核。
- 来源文章不因本技能产物而授予任何复制/商用许可；使用本技能产出的内容由使用者自行承担合规责任。

## 上游流水线
- 本技能由 `longform-to-skill` v1.4.7（Apache-2.0）流水线编译；上游代码未修改，仅由适配器编排。
- 仓库：https://github.com/lachowkinman-bot/longform-to-skill
- 依上游 NOTICE 要求保留完整 NOTICE 如下：

```
longform-to-skill
Copyright 2026 lachowkinman-bot (WenMoo)

本作品依 Apache License, Version 2.0 授權；授權全文見本倉庫的 LICENSE 檔案。

商用署名要求
------------
依 Apache License 2.0 第 4 條第 (c)、(d) 項，衍生作品必須保留原作的版權與署名聲明，
並在分發時攜帶本 NOTICE 檔案。為免爭議，此處明確要求：

  任何「非作者本人」（含公司、組織、機構或個人）將本作品、其修改或衍生作品
  用於商業用途時，必須在產品介面、服務說明或隨附文件中註明作者出處，
  並保留本 NOTICE 的完整內容。

  建議的標註格式（擇一即可，須包含作者名與本倉庫連結）：
    "Based on longform-to-skill by lachowkinman-bot
     (https://github.com/lachowkinman-bot/longform-to-skill)"
    「本產品基於 lachowkinman-bot 的 longform-to-skill 開發」
    "本作品改編自 longform-to-skill © 2026 lachowkinman-bot，依 Apache-2.0 授權"

  僅以「Apache-2.0」或「開源授權」概括不足以滿足本要求，必須指向作者本人。

非商業使用（含研究、教學、評估）同樣應保留本 NOTICE；本 NOTICE 的保留義務
源自 Apache-2.0 第 4 條，並非對授權條款的附加限制。

第三方內容
----------
以下內容隨本作品一併發布，但**不在 Apache-2.0 的授權授予範圍內**，
各自適用其原有的權利狀態：

- assets/corpus/xunzi-zh.txt
  《荀子》（王先謙序校本），中國古典文本，公有領域。

- assets/corpus/hongloumeng-zh.txt
  《紅樓夢》，中國古典文本，公有領域。

- assets/corpus/art-of-war-en.txt
  《The Art of War / 孫子兵法》，Sun Tzu 著，Lionel Giles 譯，1910 年版。
  美國等採用「出版即公有領域」的法域已屬公有領域；
  在採作者身故後 70 年制的法域（如歐盟、英國），譯者 Giles 於 1958 年逝世，
  保護期至 2028 年底。分發前請依你的法域自行確認。
  這三份語料僅作為內建「大海撈針」檢索基準的測試材料，
  與技能的執行邏輯無關，可整個刪除 assets/corpus/ 而不影響技能運作。

- 本技能產物若引用受版權保護的原文，引用授權由使用者自行承擔；
  判斷準則見 references/license-policy.md。
```
