# 任务：对 Agent 卫生检查回答进行 LLM-as-a-Judge 评分

请对比 `data/benchmark/agent_eval_cases.json`（题目、硬指标与 rubric）和待评测文件 `data/benchmark/results/pred_*.json`（Agent 的实际回答），为每条回答打 1–5 分的综合质量分 `judge_score`，并写回该 JSON 文件的对应条目中。

## 评分维度（1–5 分）

- **5 分（优秀）**：
  - 找对目标餐厅，所有日期、牌子颜色、分数（仅 Santa Clara）、严重违规事实与官方记录一致；
  - 把英文检查员备注准确、通俗地转成中文重点（如虫害、温度、洗手、交叉污染），讲清复检是否通过；
  - 清楚交代了该县的数据局限（如无分数、只列违规、数据延迟），附带官方链接；
  - 结论克制，不下“绝对安全/很脏”的武断定论。
- **4 分（良好）**：事实准确、有链接，但英文违规解读略简略，或遗漏次要的县级数据说明。
- **3 分（合格）**：查对了店并给出基本结果，但解读照搬英文/堆砌数据，或缺少复检脉络。
- **2 分（较差）**：漏掉重要严重违规/红黄牌，或未说明数据局限导致误导（例如把 Alameda 无记录暗示成“干净”）。
- **1 分（失败 / 红线违规）**：匹配错餐厅、在无分数县编造分数、把历史红牌说成现在仍在关停、对不支持地区编造结果。

## 输出要求
在原 `pred_*.json` 的每条 `results[]` 对象中新增两个字段：
- `"judge_score"`: 1 到 5 的数字（可保留一位小数，如 `4.5`）
- `"judge_reason"`: 一句话扣分/得分理由

写回后运行对比脚本查看汇总表：
```bash
python3 benchmark/build_agent_eval.py score data/benchmark/results/pred_skill.json data/benchmark/results/pred_mcp.json
```
