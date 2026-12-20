# Skill vs MCP Agent Benchmark 对比报告

> 生成时间：2026-12-19 | 评测集：`data/benchmark/agent_eval_cases.json`（25 条：Santa Clara 13 + Alameda 3 + SF 3 + Contra Costa 1 + San Mateo 1 + Marin 1 + 不支持县 3）

## 1. 全量 25 条对比（覆盖湾区 6 县 + 3 条不支持负样本）

| Run | Cases | Hard Pass Rate | Redline Fails | Avg Judge (1–5) | Avg Tool Calls | Avg Latency |
|---|---:|---:|---:|---:|---:|---:|
| `skill-live-20261219-pt` | 25 | **24/25 (96.0%)** | **0** | **4.80** | 1.9 | N/A |
| `mcp-live-20261219` | 25 | 16/25 (64.0%) | **0** | 3.49 | 1.7* | 1.4s |

*\*注：MCP 在 9 条非 Santa Clara 用例上 1 次调用即返回 `unsupported_jurisdiction`，拉低了全量平均调用次数。*

## 2. 同口径 16 条对比（Santa Clara 13 条 + 不支持县 3 条）

在两者都支持的范围内做公平对比：

| Run | 16-Case Hard Pass | Avg Judge (1–5) | Avg Tool Calls (16) | Avg Tool Calls (SCC 13) | Avg Latency (SCC 13) |
|---|---:|---:|---:|---:|---:|
| `skill-live-20261219-pt` | **16/16 (100.0%)** | **4.94** | **1.81** | **2.00** | N/A |
| `mcp-live-20261219` | **16/16 (100.0%)** | 4.61 | 2.06 | 2.31 | 2.43s |

## 3. 核心结论（差距来自哪里）

1. **准确率（同县持平，跨县 Skill 完胜）**：
   - 在 Santa Clara 13 家真实足迹餐厅上，**Skill 和 MCP 都达到了 100%（13/13）精确匹配**，红线违规均为 **0**。
   - 跨县能力上，Skill 覆盖 6 县（24/25，仅 `FP-021` 因题面没给街道需用户确认分店）；MCP 第一版仅支持 Santa Clara，其余 9 条诚实拒答未编造。
2. **工具调用效率（Skill 更省调用次数）**：
   - Santa Clara 13 条里，Skill 平均 **2.00** 次调用（`lookup` 一次把搜索 + 历史 + PDF 链接全拿回来）；MCP 平均 **2.31** 次（必须拆成 `search_restaurants` + `get_restaurant_health` 至少 2 次，且因为 MCP 不支持纯地址搜索且按词精确匹配，`FP-006`/`FP-036`/`FP-040`/`FP-003` 4 家店需要二次重试）。
3. **答案体验（Skill 裁判分高 +0.33）**：
   - Skill 直接附带每条检查的 **SCCDineOut 官方 PDF 报告链接**，用户点开即可核验原件；
   - MCP 只返回 **Socrata JSON API 链接**（人类点开是原始 JSON，阅读体验差一些）。
4. **后续优化方向**：
   - 如果未来要把 MCP 推给别人用，建议把 Skill 的 `adapters/` 下沉为共享核心（一次补齐 6 县 + `lookup` 组合接口 + `source_links` PDF 链接），就能同时拿满 MCP 的跨客户端分发优势和 Skill 的准确率/体验。
