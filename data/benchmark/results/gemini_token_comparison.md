# Gemini API 实测报告：Skill vs MCP（准确率 + 真实 Token 消耗）

> 测试模型：`gemini-3.5-flash-lite` | 测试时间：2026-12-19 | 数据文件：`pred_skill_gemini-3.5-flash-lite.json` & `pred_mcp_gemini-3.5-flash-lite.json`

## 1. 全量 25 题对比（6 县 + 3 条不支持县）

| 方案 | Hard Pass | 红线违规 | 平均 Input Tok | 总 Input Tok (Cache) | 平均 Output Tok | 平均工具调用 | 平均轮次 | 平均工具返回 | 平均耗时 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Skill** | **21/25 (84.0%)** | 1 | 13,651 | 341,275 (18,746) | 666 | **2.24** | **3.20** | 13,080 字符 | 8.9s |
| **MCP** | 14/25 (56.0%) | **0** | **4,619** | 115,484 (4,789) | **386** | 2.36 | 3.28 | **6,259 字符** | **7.9s** |

## 2. Santa Clara 13 题同口径对比（两边都支持的县）

| 方案 | Hard Pass | 红线违规 | 平均 Input Tok | 总 Input Tok | 平均 Output Tok | 平均工具调用 | 平均轮次 | 平均工具返回 | 平均耗时 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Skill** | **12/13 (92.3%)** | **0** | 14,901 | 193,719 | 774 | **2.38** | **3.31** | 14,915 字符 | 10.9s |
| **MCP** | 11/13 (84.6%) | **0** | **7,089** | 92,157 | **636** | 3.15 | 4.00 | **10,721 字符** | **8.9s** |

- **Skill 失败用例（SCC）**：`FP-036`（`Dindigul Thalappakatti` vs 官方拼写 `THALAPAKATTI`，少一个 `p`，小模型循环满 8 轮未猜中）。
- **MCP 失败用例（SCC）**：`FP-036`（同上）、`FP-003`（Google 门牌少一位 `855 → 2855` 且 MCP 无纯地址搜，小模型循环满 8 轮）。

## 3. 核心洞察：Token 到底花在哪了？

1. **同县单题冷启动下，Skill 的 Input Token 是 MCP 的 2.1 倍（14,901 vs 7,089）**，即便 Skill 的工具调用次数更少（2.38 vs 3.15）：
   - **原因 A（System Prompt 固定税）**：`SKILL.md` 本身较长，每轮对话（平均 3.31 轮）都要重复带入 Context；而 MCP 的 3 个 Tool Schema 非常短。
   - **原因 B（Tool Output 更胖）**：Skill 的 `lookup` 默认拉取 `history=10` 次检查全量 JSON（平均 14,915 字符），MCP 默认 `history_limit=5`（平均 10,721 字符），差了近 40%。
2. **Skill 赢在覆盖面与更少的工具轮次，MCP 赢在极低的单次 Token 开销**：
   - 全量 25 题总 Token 消耗：Skill 约 **35.8 万 tokens**，MCP 约 **12.5 万 tokens**（均在免费层内完成，折算付费价也不到 \$0.05）。
3. **直接可落地的优化方向**：
   - **给 Skill 省 Token**：把 `lookup` 默认 `--history` 从 `10` 降到 `5`、精简 `SKILL.md` 篇幅，预计能把 Skill 的 Input Token 直接砍掉 30–40%。
   - **给 MCP 提准确率**：把 Skill 的 6 县 `adapters/` + 一跳 `lookup_restaurant` + 服务端模糊/地址兜底合进 MCP——既保留 MCP **低至 ~5,000–7,000 的 Input Token 优势**，又能把 MCP 的调用轮次从 3.15 降到 ~1.2、准确率拉升到 95%+。
