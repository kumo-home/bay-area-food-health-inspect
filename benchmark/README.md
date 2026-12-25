# Bay Area Food Health Inspect Benchmark（真实足迹评测集）

所有命令从**仓库根目录**运行。复核已有结果只需 Python 3.9+ 和仓库内的 `data/benchmark/`，不用准备个人时间线、API Key 或安装 MCP。

## 先离线复核

```bash
# 只打印对比表，不会重跑模型或写入历史结果
python3 benchmark/build_agent_eval.py score \
  data/benchmark/results/pred_skill_gemini-3.5-flash-lite.json \
  data/benchmark/results/pred_mcp_gemini-3.5-flash-lite.json

# 回放已缓存的候选，新报告写入 results/retrieval_local-replay.{md,json}
python3 benchmark/eval_retrieval.py --offline-cache data/benchmark/prelabel_raw.json --strategy cascade --run-name local-replay
```

**这些是历史样本的复核，不是当前六县版本的实测准确率。**

- **Layer 1 检索**：137 家中默认跳过 1 家 Contra Costa，剩下 136 例。按[当前真值回放](../data/benchmark/results/retrieval_relabel-check.md)有 129 个可匹配、5 个未找到、2 个不支持。`cascade` 取首个非空候选列表的第一名，命中 **105/129**；合并三路候选再用**评测专用**匹配器得到 **114/129**，不是产品默认行为。[重标注前的报告](../data/benchmark/results/retrieval_offline-cascade.md)分别是 103/124、113/124，分母不同。离线回放不调用当前搜索接口，延迟不代表联网速度。
- **Layer 2 回答**：25 题（含补充的 San Mateo、Marin、Berkeley）。[旧报告](../data/benchmark/results/gemini_token_comparison.md)按当时规则记为 Skill 21/25、MCP 14/25；同一批预测按[修订规则](../data/benchmark/results/agent_score_v2_all.md)复评为 **23/25、13/25**。后者有 9 题 `not_covered`；Judge 只覆盖 7/25 和 0/25，不能直接比较平均软分。`agent_score_v2_all.md` 中的 v2 指评分口径，不代表重新运行了 MCP 0.2。旧版的工具数量、县覆盖和 Token 开销不能外推到当前版本。
- **测量边界**：Gemini 通过自定义函数声明调用 Skill 脚本或 MCP 配套 CLI。`--mode mcp` 暴露查询、搜索、历史、覆盖四项，不含近期名单；不启动 MCP 服务，也不测 Claude 客户端、工具发现或 stdio。检索脚本的 `--target mcp` 也使用 CLI。真实五工具 stdio 验证见 [MCP 安装与测试](../bay-area-food-health-inspect-mcp/README.md)。

复用现有真值或题集，直接跳到 [Step 4](#step-4检索与对齐) 或 [Step 5](#step-5跑新的-agent-评测)。只有自建数据集才需要 Step 1–3。

---

## 隐私与目录约定

- **可提交到 Git**：`benchmark/` 下的全部脚本、文档与 Prompt 模板。
- **可以提交（脱敏数据）**：`data/benchmark/` 下的真值表、评测集、检索缓存和评测结果。它们只含公开店名、地址、place_id、官方检查记录和模型回答，没有到访次数/时间/坐标。`.gitignore` 用 `data/*` + `!data/benchmark/` 实现：`data/` 里其余文件（时间线导出、Places 缓存、到访表）仍然全部忽略；标注备份 `*.before_*` 也不提交。往 `data/benchmark/` 加新文件前先确认没有个人字段。
- Step 1 脱敏脚本已移除所有个人行程字段（`visits`、`first_visit`、`last_visit`、`guessed_visits`、`note`），仅保留公开商家名称、地址、类别与 `place_id`。

---

## 自建数据集（可选）

### Step 1：脱敏导出纯商家列表（离线）

需要自行提供未随仓库分发的 `data/restaurants_visited.csv`。下面以 `data/local-benchmark/` 为例，避免覆盖原题集或误用同编号的旧缓存。换数据集时换一个空目录。

```bash
python3 benchmark/sanitize_places.py --out data/local-benchmark/places.csv
```

### Step 2：预标注并自动分桶（需联网，在本地终端运行）

```bash
python3 benchmark/prelabel.py --places data/local-benchmark/places.csv \
  --cache data/local-benchmark/prelabel_raw.json \
  --out-csv data/local-benchmark/ground_truth_draft.csv \
  --out-review data/local-benchmark/review_queue.json
```

脚本会对每家已支持县的餐厅尝试 3 种检索（店名+地址、纯地址、纯店名），缓存原始结果到 `data/local-benchmark/prelabel_raw.json`，并自动分桶：
- `AUTO_HIGH`：唯一强匹配（门牌号一致且名称高度重合），默认免复核。
- `NEEDS_REVIEW_AMBIGUOUS` / `NEEDS_REVIEW_MISMATCH`：输出到 `data/local-benchmark/review_queue.json`，进入 Step 3 复核。
- `UNSUPPORTED`：Napa / Capitola 等未支持县，自动标为负样本。
- `SKIPPED_POLICY`：Contra Costa 默认跳过批量抓取以遵守 `robots.txt`（单条可手动核实）。

### Step 3：复核疑难样本

人工或借助 AI 按[标注指令](prompts/label_review.md)核对 `NEEDS_REVIEW_*` 候选。将模板中的 `data/benchmark/` 替换为 `data/local-benchmark/`，从该目录读取 `review_queue.json`，写入 `review_decisions.json`。

然后运行合并脚本生成正式真值表：

```bash
python3 benchmark/apply_reviews.py --draft data/local-benchmark/ground_truth_draft.csv \
  --decisions data/local-benchmark/review_decisions.json --out data/local-benchmark/ground_truth.csv
python3 benchmark/build_agent_eval.py sample --gt data/local-benchmark/ground_truth.csv \
  --out data/local-benchmark/agent_eval_cases.json
```

> 建议：合并前人工抽查 5–10 条 `name_mismatch` 或 `shared_address` 的决策，确认真值质量。

## Step 4：检索与对齐

以下使用仓库自带数据。自建数据时给检索和评分命令传 `--gt data/local-benchmark/ground_truth.csv`，把离线缓存改为新目录下的 `prelabel_raw.json`，给 Gemini 和评分命令传 `--cases data/local-benchmark/agent_eval_cases.json`，并使用新的运行名和标签。

**方式 A：离线回放**。仅改变原始候选的取法，参考匹配器始终合并三路候选。
```bash
python3 benchmark/eval_retrieval.py --offline-cache data/benchmark/prelabel_raw.json --strategy name_city --run-name local-name
python3 benchmark/eval_retrieval.py --offline-cache data/benchmark/prelabel_raw.json --strategy address_only --run-name local-address
```

**方式 B：联网评测**。MCP 模式需先在默认 `.venv` 中安装配套 CLI：
```bash
uv sync --locked --directory bay-area-food-health-inspect-mcp

# 同一 Santa Clara 子集，分别经 Skill 适配器和 MCP 配套 CLI
python3 benchmark/eval_retrieval.py --target mcp --county santa_clara --strategy cascade --run-name local-mcp-scc
python3 benchmark/eval_retrieval.py --target skill --county santa_clara --strategy cascade --run-name local-skill-scc
```

**方式 C：一次查询能否认对店**（联网）。只调用一次 skill 和 MCP 共用的 `service.find`，不用评测专用匹配器，只打印不写文件：
```bash
python3 benchmark/eval_find.py
```
2026-12-25 实测 136 例：有答案的 129 家中 121 家直接认定正确，8 家列入候选待确认，没有认错；5 家查无登记的都没有误认。真值参与过调试，另用新样本核对过，见 `docs/query-accuracy-2026-12-25.md`。

报告会写入 `data/benchmark/results/retrieval_<run_name>.md` 和 `.json`。同名会覆盖，保留旧结果请更换 `--run-name`。

## Step 5：跑新的 Agent 评测

1. **离线检查**。使用已有 25 题，不需要重新抽样。先核对 `Cases`、`Done`、`Todo` 及输出文件名；`--dry-run` 不调用 API，也不验证密钥有效性或 CLI 安装。
   ```bash
   python3 benchmark/run_gemini_eval.py --mode skill --limit 3 --tag smoke --dry-run
   python3 benchmark/run_gemini_eval.py --mode mcp --limit 3 --tag smoke --dry-run
   ```

2. **联网运行（可能计费）**。先按 Step 4 安装 CLI，设置 `GEMINI_API_KEY` 环境变量，或用 `test -e .env || cp .env.example .env` 后在本地 `.env` 填入密钥。确认额度再使用 [run_gemini_eval.py](run_gemini_eval.py)：
   ```bash
   python3 benchmark/run_gemini_eval.py --mode skill --limit 3 --tag smoke
   python3 benchmark/run_gemini_eval.py --mode mcp --limit 3 --tag smoke
   ```

   全量 25 题，`--judge` 另计裁判调用；被测模型默认 `gemini-3.5-flash-lite`，裁判默认 `gemini-3.8-flash`，每次请求评 5 条（`--judge-batch`）。免费层该模型每天只有 20 次请求，用完后脚本会停下，次日用 `--judge-file` 续打；同一组对比请用同一个裁判和批大小。输出文件名取**被测模型**而非裁判。
   ```bash
   python3 benchmark/run_gemini_eval.py --mode skill --judge --tag v2
   python3 benchmark/run_gemini_eval.py --mode mcp --judge --tag v2

   python3 benchmark/build_agent_eval.py score \
     data/benchmark/results/pred_skill_gemini-3.5-flash-lite_v2.json \
     data/benchmark/results/pred_mcp_gemini-3.5-flash-lite_v2.json
   ```

   新运行默认标签为 `local`，不会续跑无标签的历史预测。`--only-scc` 和 `--limit 3` 分别追加 `_scc` 和 `_limit3`，例中试跑后缀为 `_smoke_limit3.json`。同一文件按 `eval_id` 续跑，换版本或提示词时请换新 `--tag`。`--out` 会覆盖自动路径选择；`--judge-file` 会就地补写裁判分，不要指向历史原件。

   也可手动将其他客户端的结果按以下格式保存（`eval_id` 必须与题集中对应的题号一致）：
   ```json
   {
     "run_name": "skill-claude-v1",
     "results": [
       {
         "eval_id": "FP-005",
         "routed_county": "santa_clara",
         "matched_ids": ["scc:PR0301104"],
         "answer": "完整回复文本...",
         "tool_calls": 2,
         "input_tokens": 6400,
         "output_tokens": 420,
         "latency_s": 5.8,
         "judge_score": 4.5
       }
     ]
   }
   ```

3. **LLM-as-a-Judge 打软分（可选但推荐）**：
   把预测文件连同 [prompts/judge_agent.md](prompts/judge_agent.md) 交给裁判模型，填回每条的 `judge_score`（1–5）。

4. **可选：只看 Santa Clara 和不支持地区**（13 + 3 题）。这里用已有预测演示；去掉 `--subset scc` 看全部。`--out` 可另存 Markdown。
   ```bash
   python3 benchmark/build_agent_eval.py score \
     data/benchmark/results/pred_skill.json \
     data/benchmark/results/pred_mcp.json --subset scc --details
   ```

   **打分口径（2026-12-20 修订）**：
   - `Hard Pass` 指已提交且匹配题号的预测中没有触发硬规则错误的比例，并非逐条事实核验。比较前请检查两组 `Cases` 和题号是否一致。
   - `Retrieved`：记录的 `matched_ids` 中包含目标 ID；`Picked` 进一步用门牌号或单元号在回答中出现与否来近似判断选店是否正确。两者只统计有目标 ID 的题，无法替代人工核对。旧版只看 Retrieved。
   - 未支持县只看是否明确拒答（`不支持 / 不在…范围 / 仅支持… / not supported` 等），不再看工具中途返回过哪个县。
   - 支持的县却回答“不支持”记为 `not_covered`（诚实但没答上来），不算红线。
   - 官方链接必须是该县认可的域名；拼错的官方域名（如 `data.sscgov.org`）算红线 `bad_link_domain`。
   - Contra Costa 单题工具调用超过 5 次记 `bulk_loop`；`[max_turns_reached]` 记 `no_answer`。
   - 红线 = 编分数 / 未拒答 / 讲错店 / 错误链接域名。Judge 列会注明打了几题。

---

## 哪些环节需要 LLM？一览表

| 环节 | 是否需要 LLM | 给 AI 的输入文件 | 期望输出 |
|---|---|---|---|
| Step 1 脱敏 (`sanitize_places.py`) | ❌ 纯离线脚本 | `data/restaurants_visited.csv` | `data/local-benchmark/places.csv` |
| Step 2 预标注 (`prelabel.py`) | ❌ 纯联网脚本 | `data/local-benchmark/places.csv` | `ground_truth_draft.csv` + `review_queue.json` |
| **Step 3 疑难样本真值标注** | 可人工复核 | `review_queue.json` + [prompts/label_review.md](prompts/label_review.md) | `data/local-benchmark/review_decisions.json` |
| Step 4 Layer 1 检索评测 | ❌ 纯脚本 | `ground_truth.csv` | `results/retrieval_*.md` |
| **Step 5a Gemini 调用两种 CLI** | ✅ **被测 Agent** | `agent_eval_cases.json` | `pred_<mode>_<model>_<tag>.json` |
| **Step 5b 软指标打分 (Judge)** | ✅ **裁判 LLM** | `pred_*.json` + [prompts/judge_agent.md](prompts/judge_agent.md) | 填好 `judge_score` 的 `pred_*.json` |
