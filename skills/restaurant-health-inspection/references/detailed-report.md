# Detailed report from the official PDF (Santa Clara, Contra Costa, Pierce)

Use only when the user asks for details: "详细", "完整报告", "具体扣了什么", "报告原文",
"每条扣几分", or a follow-up about one inspection. Otherwise the default narrative
(answer-style.md) from `lookup` is enough — PDFs are long (the 2026-06-10 Koi Palace report is 9 pages).

## Steps

1. `python3 scripts/health_lookup.py report scc:<id> [--date YYYY-MM-DD]` (or `cc:<id>`, `pierce:<id>`;
   a date can have two reports, both are downloaded)
   (default: latest inspection). Pick the date from the `lookup` history the user is asking
   about — usually the worst or the latest yellow/red one, plus its follow-up if they want the story.
2. Read the returned `pdf_path` with your file-reading tool (it reads PDFs; read all pages).
   PDFs are cached under `~/.cache/restaurant-health-inspection/reports/`.
3. If `pdf_path` is null, say the report couldn't be downloaded and give `report_url`.
4. Contra Costa PDFs: placard color for that visit, each violation as "NN. title … Major/Minor"
   with the inspector's Observations text, general observations, a temperature / sanitizer
   table. They also print the specialist's name, email and phone: don't repeat those.
5. Pierce PDFs: the header has TOTAL, RED and REPEAT RED points. The checklist prints every item, marked or
   not, so take the violations from "Observations and Corrective Actions", which has the inspector's notes
   and temperatures. Don't repeat names, emails or phone numbers.
6. Other counties: `report` answers `not_supported`. SF: if browser tools are available, open
   `portal_search_url`, click the inspection → "View Original Inspection PDF" and read it;
   otherwise give the link. Alameda: reports are offline; give the phone number.

## What the Santa Clara PDF contains

- Page 1: header (facility FA… id, program PR… id, owner, inspector, inspection type, time in/out),
  **placard color and score** box, and the checklist (K01–K58) with IN / OUT Major / OUT Minor /
  COS / N/O / N/A / PBI marks.
- "Comments and Observations":
  - **Major Violations** and **Minor Violations**, each as
    `Kxx - <points> Points - <title>; <code sections>`, then
    *Inspector Observations* (what was seen, with temperatures, counts, locations),
    `*MULTIPLE REPEAT VIOLATION*` / `*REPEAT VIOLATION*` markers, `[CA]` corrective action
    (legal requirement — usually skip), `[COS]` corrected on site, and a **"Follow-up By <date>"** box.
  - Performance-Based Inspection questions, **Measured Observations** table (item, location,
    temperature/ppm, comments), **Overall Comments**, and the correction deadline.

## Detailed answer format

```
**<Name>，<date> <inspection type>：<placard>，<score> 分**（检查员 <name>，<time>）
一句话总结：几项严重、几项轻微，哪些是重复违规，是否当场改正，复查期限。

严重违规（每项 −8）
1. <title in plain language>（重复违规）：<observations, concrete, with °F>。<当场改正 or 未改正>
2. …

轻微违规
- <title>（−2/−3）：<observation>
- …

现场测量：<only out-of-range items, e.g. 熟鸭 50–53°F（应 ≤41°F）；洗碗机消毒水温不足>；其余正常。
检查员总评：<Overall Comments / inspection comment, paraphrased>
后续：<follow-up deadline from the PDF>; <what the next inspection in `lookup` found>
官方报告：<report_url>
```

- Points: check the deductions add up to 100 − score; if not, say the numbers as printed.
- Translate observations faithfully; don't add judgments the inspector didn't make.
- Skip the `[CA]` legal text unless the user asks what the rule is.
- Repeat markers matter: say "重复违规" whenever the PDF marks it.
