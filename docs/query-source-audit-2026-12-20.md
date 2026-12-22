# 半岛查询与 San Francisco 分数数据审查

审查日期：2026-12-20。范围：共用核心的 San Mateo、San Francisco adapters，官方数据字段、公开门户和少量公开餐厅样本。此次仅新增审查文档，查询实现未修改。未读取私人 Timeline 或调用 Google Places。

## 结论

- San Mateo 当前使用 MyEHS 公开页面的访客查询接口，主数据源选择合理。优先改善地址匹配、店名失败后的回退顺序和批量请求的部分失败处理。
- SF 可接入官方旧表的历史百分制分数；当前公开检查表与 2020–2023 表都没有数值分数字段。历史分数应与当前检查结果分别展示。
- SF 当前结果更值得补充的是门户原始报告里的逐项严重程度、检查员观察和整改信息。门户查询可在正常浏览器使用；本次直接 HTTP 请求返回 403，浏览器打开了 PDF 链接，但导出工具超时，未重新读取 PDF 内容。

## 1. San Mateo：保持 MyEHS 为当前数据源

已检查官方 Socrata 目录及旧数据集 `pjzf-pe8z`。其实际检查日期范围为 **2013-01-02 至 2022-01-24**，不能替代 MyEHS 查询近期情况。目录中部分派生视图的更新时间较新，不能将视图元数据更新时间当成最新检查日期。

来源：[MyEHS 查询](https://smcehs.my.site.com/s/inspection-report-search)、[旧开放数据](https://datahub.smcgov.org/dataset/Restaurant-Health-Inspections/pjzf-pe8z)、[县卫生局 Food Safety](https://smchealth.org/division/divisions/environmental-health-services/permits-business-services/food-program/food-safety/)。

现有 `health` 的请求数量已比较合理：一次获取门店与历史，一次批量读取违规和测量值。实测 KAJIKEN 查询正常，两次 HTTP 请求返回两次检查的违规及温度读数。

### 已实测的问题

| 问题 | 复现 | 结果与原因 |
|---|---|---|
| 丢掉单字母街名，混入不同地址 | `search(None, "San Mateo", "112 S B St", 10)` | 返回 KAJIKEN、旧 TOWADA 许可证，以及地址为 **112 De Anza Blvd** 的 RAINBOW PIZZA。`address_tokens` 把地址简化为 `["112"]`。 |
| 有完整地址时仍可能漏查 | `search("Cafe Florian", "Foster City", "1221 Chess Dr", 10)` | 6 次请求后 `not_found`；`search(None, "Foster City", "1221 Chess Dr", 10)` 只需 1 次请求，返回现行 CROWNE PLAZA 酒店许可证及已终止的 TOKYO VILLAGE 许可证。`_attempts` 在给定店名时始终保留至少一个名称词，从未转为纯地址查询。酒店登记名是候选，不应直接断言每一家内部餐厅都属于同一个检查范围。 |
| 一个子请求失败导致全部详情丢失 | 用合成 fixture 让一条 `getFieldReadingRecordList` action 失败，其他 action 成功 | 所有检查的 `violations` 和 `measurements` 均变成 `null`。`_call` 遇到任一失败即抛异常，整个 batch 被丢弃。顶层会正确返回 `partial`，但已成功取得的其他详情无法使用。 |

对应代码：

- `skills/restaurant-health-inspection/scripts/bayarea_health/common.py`：`address_tokens`。
- `skills/restaurant-health-inspection/scripts/bayarea_health/adapters/san_mateo.py`：`_attempts`、`search`、`_call` 和 `health`。

### 建议的查询顺序

1. 输入有完整地址时，按门牌、街名、方向和可用单元号核对；保留单字母街名。容忍 St/ST、Ave/AV 等写法差异，但不能只凭门牌号认定同址。
2. 先用地址和城市召回候选，再以店名排序和消歧。酒店、运营公司名称不同时标明需要确认。
3. 城市可能是邮政城市时，保留地址约束再尝试县内查询。
4. 只有名称时继续使用当前名称词回退，并把结果作为候选。
5. 确认后保存用户输入名称/地址到公开许可证 ID 的关联；后续按 ID 查询，并定期复核名称与地址。许可证终止后不自动把旧记录归给新经营者。
6. 批量读详情时按 action 保留成功结果，只对失败项重试；缓存也可按 visit ID / action 拆分，避免改变历史条数后重复读取全部详情。

此外，`fwuid="x"` 的当前调用实测可用，但属于网页内部协议。后续可以从公开页面初始化实际 framework context，并在版本变化时重新初始化一次；不能将其视为有稳定版本承诺的开放 API。

## 2. SF：历史分数可取，当前表无数值分数

此次直接读取三张官方表的 schema，并查询旧分数表的实际日期范围：

| 数据集 | 数值分数 | 说明 |
|---|---|---|
| `tvy3-wexg`，2024–Present | 无 | 26 个字段中没有 score；`facility_rating_status` 是 Pass / Conditional Pass / Closure。 |
| `5tti-66ds`，2020–2023 | 无 | 14 个字段中没有 score；包含 `facility_status`、检查类型和违规。 |
| `pyih-qa8i`，2016–2019 | 有 | `inspection_score`。过滤非空分数后，日期为 **2016-10-04 至 2019-10-03**。全表最后检查日期为 2019-11-28，最后有分数的日期更早。 |

来源：[当前表](https://data.sf.gov/d/tvy3-wexg)、[2020–2023 表](https://data.sf.gov/d/5tti-66ds)、[历史分数表](https://data.sf.gov/d/pyih-qa8i)。旧表官方说明写的是截至 2021 已停止使用 LIVES；现有代码笼统写“2024 起停止评分”不够准确，建议改为“当前公开检查数据不提供数值分数”，单独说明历史来源。

实测分数样本（仅用于证明旧表字段可取，不代表当前经营或卫生状况）：

- Banh Mi & Roll，2609 San Bruno Ave：2019-10-03，91。
- Geneva Steak House，5130 Mission St：2019-10-03，92。
- Hi Tea，2591 San Bruno Ave：2019-10-03，80。

旧表是一项检查对应若干违规行，接入时须按 `inspection_id` 去重，不把重复行算成多次检查。新旧表 ID 语义不同，不能直接假定 `business_id` 等于当前 `permit_number`；匹配应校验名称、完整地址、单元号及经营时间，保留匹配依据。

建议以可选的 `historical_scores` 返回旧分数，每条保留 `inspection_date`、`score`、`scoring_system`、来源和匹配状态；默认的近期检查 `score` 仍保持空值。不能把历史分数填到当前结果，也不能直接从当前违规数量反推“官方分数”。

## 3. SF 门户可补充报告，但需要单独适配

本次通过正常浏览器以地址 **3199 Clement St** 搜索，定位到 PAGAN RESTAURANT LLC：

- 官方 permit UUID：`570C0133-E186-4FCA-AD4B-5C1AF95428E7`。
- 2026-12-16 检查 UUID：`CC62B28F-D034-4119-901B-1D80310DB347`。
- [检查详情](https://inspections.myhealthdepartment.com/san-francisco/search/inspection/?inspectionID=CC62B28F-D034-4119-901B-1D80310DB347)显示 Routine、Conditional Pass，以及 View Original Inspection PDF 链接；详情页没有数值分数。
- [原始报告入口](https://inspections.myhealthdepartment.com/san-francisco/print/?task=getPrintable&path=san-francisco&pKey=CC62B28F-D034-4119-901B-1D80310DB347,CC62B28F-D034-4119-901B-1D80310DB347)。本次 HTTP 返回 403；浏览器打开了该链接，PDF 导出工具超时，未重新核验内容。仓库的 2026-12-18 参考记录已描述该样本包含 MAJ/MIN、整改和观察，无数值分数；这属于已有核验记录。

这说明可以通过公开门户建立“地址 → permit UUID → inspection UUID → PDF”的映射，缺少 UUID 不是永久无法定位原始报告的理由。但此次尚未证明有不受 403 影响的稳定服务器端批量获取方式，适合先做按需浏览器补查和 ID 缓存。

DataSF 月记录数也有明显变化：2025-06 为 1,031，2025-07 为 190。这个变化不能单独证明全市实际检查频率下降或精确的缺失比例；应在结果陈旧或无记录时触发门户核对。

## 建议实施优先级

1. 修复共用地址归一化，覆盖单字母街名、方向和重复门牌；同时验证其他县。
2. 为 San Mateo 增加地址优先召回、姓名失败后的纯地址回退和可复核的许可证关联。
3. 将 MyEHS 的 batch 改为逐 action 容错，保留已取得的违规与读数。
4. SF 默认继续查询当前官方状态；按需增加门户报告补查。
5. 历史百分制分数作为独立、可选能力，并明确年份与新旧身份匹配依据。

修改查询逻辑时只改共用 `bayarea_health` 核心，并按 AGENTS.md 同时运行 skill 的 unittest 和 MCP 的 pytest。此次验证包含官方只读查询和单子请求失败的离线复现，没有修改查询代码。
