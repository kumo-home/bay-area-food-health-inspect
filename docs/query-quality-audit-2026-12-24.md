# 湾区餐厅卫生查询质量调研 · 2026-12-24

本次用六县公开来源、项目共用查询核心及真实 stdio MCP 返回值核对四件事：找对店、找全检查、解释最新状态、保留原始证据。最值得深入利用的来源是 **旧金山官方报告门户、旧金山商业登记、San Mateo 地址点和 Santa Clara 原始报告**。Marin 的坐标已在当前表中。多数高优先级修复可以直接利用已经取到的数据。

这是调研和实施建议，未修改查询行为。截点为湾区当地 2026-12-24。下文的数量是当次公开快照的计算结果，实时链接会随数据刷新而变。没有使用个人 Timeline、个人地点缓存或 Google Places。未批量访问 Contra Costa。

## 决策摘要

| 优先级 | 要解决的误判 | 直接做法 | 受益入口 |
|---|---|---|---|
| P0 | 最新记录错误、同日结果互相覆盖、不同日期混成一次 | SF 隔离未来记录，保留同日不同报告。Marin 保留完整时间戳。Alameda 保留组内异议 | skill、MCP、网页 |
| P0 | 返回“完整”但缺少明细 | 对账官方数和解析数，分别表达未公开、零条、部分失败。跨县传递部分失败 | skill、MCP |
| P0 | 同门牌不同街、现营与旧证混淆 | 结构化解析方向、短街名和单元。搜索和详情保留许可证状态，候选与确认分开 | 三端，尤其半岛 |
| P1 | 查不到最新复查或看不到检查细节 | SF 门户按需核实，SCC 按检查 ID 直达 PDF，保留报告证据和日期 | 详情与问答 |
| P1 | 名称、门牌、地图点缺失 | SF 商户登记辅助召回，SMC 县地址点辅助定位，Marin 取回源坐标 | 搜索、地图、足迹 |
| P2 | 历史过短、辖区或更新范围不清 | 历史表按年代单列，Alameda 标明截止日，Berkeley 单独路由 | 三端 |

## 1. San Francisco · 门户比开放表多一份复查

**可复核的例子。** THE EPICUREAN TRADER，1909 Union St。开放表的清洗后地址不含 #A，门户有 #A。用名称、地址和同日两种结果交叉核对，高度吻合。两个系统的 ID 不同，这仍是跨来源匹配，不能推广成数字许可证和门户 UUID 的直接换算。

| 日期 | [DataSF 许可证 89133](https://data.sf.gov/resource/tvy3-wexg.json?permit_number=89133) | [官方门户的门店记录](https://inspections.myhealthdepartment.com/san-francisco/search/permit/?permitID=BC127211-F486-4FF2-BF43-F5D04F20C7A5) |
|---|---|---|
| 2026-12-09 | Conditional Pass，违规数 6，类型缺失 | [Routine，Conditional Pass](https://inspections.myhealthdepartment.com/san-francisco/inspection/?inspectionID=B57C8DE0-3B73-4BA4-8FDC-323625D9632E) |
| 2026-12-09 | Pass，违规数为空，类型缺失 | [Routine，Pass](https://inspections.myhealthdepartment.com/san-francisco/inspection/?inspectionID=2EF610E0-2E46-4B5C-8B5F-CBB81613C6DF) |
| 2026-12-17 | 本次在该许可证下未见此行 | [Reinspection，Pass](https://inspections.myhealthdepartment.com/san-francisco/inspection/?inspectionID=98E4C230-4DBD-42CC-A56C-0F63EAE53BCD) |

两份 12 月 9 日的报告有不同的官方 inspection UUID，两份都是例行检查。现有核心和 MCP 却都生成 `89133:2026-12-09` 两次。本次先返回 Pass，顺序不能证明哪一份更晚。只有这个样本能确认门户多一份复查，无法推断全市漏报率，也无法断定差异永久存在。

**当前主表的测量结果。** [tvy3-wexg](https://data.sf.gov/d/tvy3-wexg) 共 23,735 行。排除 2 条未来日期和 18 条缺失许可证的记录后，剩 23,715 行、8,877 个不同许可证。保留编号前导零，最晚有效日期为 2026-12-23。

- 1,594 个“许可证 × 日期”组有多行，149 组含至少两种不同的非空等级。只看每证最新有效日，584 个许可证同日多行，其中 **18 个**有非空等级冲突。不能用载入时间、行 ID 或最差等级推断当天最后一次结论。
- [105295](https://data.sf.gov/resource/tvy3-wexg.json?permit_number=105295) 有 2031-05-16 的 Pass，MCP 详情中实际排第一。另有一条日期为 2026-12-31。现有警告仍允许异常记录参与排序。应先按湾区日期隔离，再取最新、分页和计算覆盖期，保留原记录供核查。
- 13,055 行有官方违规数。对这些行运行现有 `split_violations`，**231 行（1.77%）解析条数少于官方数**。例如 [06745136](https://data.sf.gov/resource/tvy3-wexg.json?permit_number=06745136) 的 2026-12-02 官方 4 条，解析 3 条，MCP 却给出 `violations_complete=true`。差异可能来自源文本、统计口径或切分规则。先保留原文和两种计数，标明不完整，禁止据此估分。无官方数且无明细时保留未知。
- 全表最后一次非空 `inspection_type` 为 2025-06-25。在上述有效样本中，2025-07-01 起 5,537 行的检查类型、检查备注、停业备注均为空，其中 3,438 行有违规代码。另一家门店（3199 Clement St）的[开放表记录](https://data.sf.gov/resource/tvy3-wexg.json?permit_number=52661)和[12 月 16 日门户报告](https://inspections.myhealthdepartment.com/san-francisco/search/inspection/?inspectionID=CC62B28F-D034-4119-901B-1D80310DB347)可用来测试补回 Routine 类型。

**接入顺序。** 保留 DataSF 批量检索。已有 `portal_search_url` 可在查无结果、同日冲突、明细不齐或用户要求最新复查时突出显示。先提供[按地址查门户](https://inspections.myhealthdepartment.com/san-francisco/search?searchStr=1909%20Union%20St)和已核验的报告深链。记录映射依据、核对日期、门户 permit UUID 和 inspection UUID，名称或单元冲突时待确认。即使未连到门户，也应保留每行 `:id` 及内容指纹用于快照追溯，不把 Socrata 行 ID 当永久报告号。历史截断落在同一天时补齐当天或明确提示截断。

正常浏览器可读取三份报告的日期、类型、等级和原件入口。直接 HTTP 访问查询页本次返回 403，未证实存在受支持的公开批量报告 API。先做按需核验，门户无法访问时明确“仅查到开放表”，避免把网页抓取放进必经路径。未批量验证 PDF 字段覆盖率。

**分数和历史。** 当前表 26 列无数值分数。实测 [2020–2023 表](https://data.sf.gov/d/5tti-66ds) 49,562 行的检查日期为 2020-03-09 至 2023-08-03，也无数值分数。[2016–2019 表](https://data.sf.gov/d/pyih-qa8i) 有分数的日期为 2016-10-04 至 2019-10-03。旧表按检查编号合并违规行，核验经营主体后单列历史，不跨年回填当前分数。详见[上次专项审查](query-source-audit-2026-12-20.md)。

### 商户登记能否改善无 Google 匹配

[旧金山商业登记库 g8m3-pdis](https://data.sf.gov/d/g8m3-pdis) 有 DBA、地址、登记起止日、许可类别和位置。用 `location_end_date IS NULL` 并在 `lic_code_descriptions_list` 中查 FOOD 或 RESTAURANT，得到 **5,814 条登记，其中 5,717 条有位置**。只查单值 `lic_code_description` 得到 3,583 条，复数列表能避免遗漏多许可登记。此筛选含非餐厅，未填结束日也不能证明仍营业。

把两边字符串大写后仅保留 A–Z 和 0–9，将登记行与有效检查行中的不同许可证比较。这个简单基线用于测冲突，没有纠正缩写和单元差异，不能直接用于生产。

| 连接条件 | 对应 1 个许可证 | 对应多个 | 没有严格命中 |
|---|---:|---:|---:|
| 登记地址 = 检查清洗地址 | 3,438 | 1,174 | 1,202 |
| 再要求 DBA 一致 | 4,026 | 270 | 1,518 |

建议只把登记库用于扩展店名和位置候选。多证、改名、楼层、共享厨房都需单独核验。上表按登记行计数，单一命中不等于确认，多出的未命中也不等于漏检。构建本地索引时只保留必要的商户公开字段，不传个人到访点。

## 2. San Mateo · 先解决找错店，再补地址点

[县卫生局](https://smchealth.org/division/divisions/environmental-health-services/permits-business-services/food-program/food-safety/)的 [MyEHS](https://smcehs.my.site.com/s/inspection-report-search) 仍适合查当前检查。实测[旧开放表 pjzf-pe8z](https://datahub.smcgov.org/dataset/Restaurant-Health-Inspections/pjzf-pe8z) 有 962,997 行，检查日期只到 2022-01-24，起于 2013-01-02。网页访客接口可用，未找到有版本承诺且覆盖更近日期的公开批量替代 API。

- 在 San Mateo 市搜 `112 S B St`，`common.address_tokens` 仅留下 `112`。候选既有同址的 KAJIKEN USA 和已终止的 TOWADA SUSHI，也有另一条街 112 De Anza Blvd 的 RAINBOW PIZZA。先按门牌、方向、街名、单元核对，保留 B 这样的街名。不同街不得仅因门牌相同而自动匹配。同址不同名只列候选。
- 对 KAJIKEN 的正式 MCP 查询，`history_limit=10` 得到 **4 次检查、52 条测量**。搜索有许可证状态，单独按 ID 取详情时未带回该状态。应统一传递许可证编号、状态、状态来源和观察时间。来自搜索缓存的状态应注明来源和时间，不应假定永久有效。`visitOpenViolations` 的含义未核清，暂不推断仍有几项违规。
- 名称搜索失败后，保留城市和完整地址再做纯地址查询。酒店、商场内部的门店只列候选。MyEHS 详情按每次检查的违规和读数分别保留成功项，仅重试失败项。此前的 [酒店和批量请求复现](query-source-audit-2026-12-20.md) 已给出样例。
- **可补新源**。县 [MAD_Address_Pts 图层](https://gis.smcgov.org/maps/rest/services/Common/SMC_GIS/FeatureServer/0) 实测有 271,459 个地址点，支持 `HOUSE_NUM / DIRECTION / STREET / TYPE / UNIT_NUM / CITY / ZIPCODE / FULL_ADDR` 和 `outSR=4326`。用 `UPPER(FULL_ADDR) LIKE '1221 CHESS%'` 查到一个 Foster City 点。但 `112 S B%` 前缀及门牌、街名、城市组合都未命中上例。可在离线建库时匹配公开商户地址，记录“县地址点”精度。查不到保留空值，点位也不证明是某家店的入口。

## 3. Marin · 修复跨日合并，直接复用官方坐标

[公开表 73zb-z5me](https://data.marincounty.gov/d/73zb-z5me) 本次返回 50,253 行，涵盖 2014-01-02 至 2026-12-23。`row_id` 全部不同，`inspection_id` 只有 19,648 个。按商户加检查号共 19,695 组，其中 **31 组跨多个时间戳**，加上完整检查时间后为 19,726 组。时间不同可能是更正或独立检查，先保留差异，再核对报告。

- [商户 5936、检查 72854](https://data.marincounty.gov/resource/73zb-z5me.json?business_id=5936&inspection_id=72854) 有 2026-04-01 11:15 和 2026-03-19 16:15 两组数据，当前详情合并到 4 月 1 日，共列两项违规。[商户 5653、检查 66337](https://data.marincounty.gov/resource/73zb-z5me.json?business_id=5653&inspection_id=66337) 也跨 2025-06-02 和 2024-12-03。建议按商户、检查号、源时间戳分别保留，回传源行 ID 和异议标记。先分组再截取历史。
- 全表 `is_major_violation` 有 5,348 行为 yes，其余为空。不能把空值解释为轻微违规。`corrected_on_site` 有 4,021 行为 Yes，详情已支持现场改正、期限和检查员备注，沿用即可。
- 按 `inspection_date >= 2025-01-01` 查询，1,172 个商户编号中 **1,142 个**至少有一组 `businessaddress.latitude/longitude`，其中 112 个出现多组不同坐标。现有详情解析该字段，搜索和近期检查的字段列表却未请求它。按商户与检查时点取坐标，避免任取旧点。可先单独批查结果中的商户，防止把坐标加入分组后重复计数。
- [县卫生部门](https://www.marincounty.gov/departments/cda/env-health-svcs/prgm-food)所指向的[生产查询门户](https://cdaportal2.marincounty.org/FoodInspectionSearch)可作个案核对。尚无证据表明它比开放表提供更完整的机器可读历史。

## 4. Santa Clara · 关联可靠，原始报告是最有价值的补充

[商户表](https://data.sccgov.org/d/vuw7-jmjk) 9,729 个商户，[检查表](https://data.sccgov.org/d/2u2d-8jej) 23,051 行，[违规表](https://data.sccgov.org/d/wkaa-4ccv) 64,599 行。[发布信息](https://data.sccgov.org/d/itys-r3sp)的 feed_date 为 20261223，检查窗口为 2024-12-25 至 2026-12-23。实际连接使用检查表拼写 `inpsection_id` 对违规表 `inspection_id`。本次所有违规编号都能关联到检查，所有检查都能关联到商户。25 个商户在此窗口无关联检查，5 个缺纬度。不能把无关联记录当作零违规。

| 类型 | 检查行数 | 有分数 | 有检查备注字段值 |
|---|---:|---:|---:|
| 例行 | 19,869 | 18,557 | 8,759 |
| 复查 | 3,003 | 0 | 2,911 |
| 风险因素 | 179 | 0 | 162 |

例行也有 1,312 行未给分。最近一次检查、最近有评级的检查和最近有数字分数的检查应分别标日期。83 个商户日期组有多条检查，不能只按日合并。

本次直接下载和读取四份公开 PDF。[DAGTNUJPZ](https://stgencep.sccgov.org/sccdineout/INSPECTIONREPORT_DAGTNUJPZ.pdf) 显示 61 分，[DA02J0WZG](https://stgencep.sccgov.org/sccdineout/INSPECTIONREPORT_DA02J0WZG.pdf) 显示 97 分并列出 K21 扣 3 分。[DACIP944Y](https://stgencep.sccgov.org/sccdineout/INSPECTIONREPORT_DACIP944Y.pdf) 有黄牌、K05 严重项扣 8 分和跟进期限，但总分为 N/A。[DAJCZTBX0](https://stgencep.sccgov.org/sccdineout/INSPECTIONREPORT_DAJCZTBX0.pdf) 总分也为 N/A。两份无分样本都未补到分数，不能据此断定全部无分报告都一样。

skill 已有 `report`，MCP 返回原件链接。建议按需补充报告读取能力，先核对商户、编号、日期，再提取逐项扣分、严重性、实测值和整改期限并注明页码。解析失败仍返回结构化数据和原件。避免每次搜索都下载 PDF。

[2021 历史表](https://data.sccgov.org/d/4k9d-9aaq) 的 13,538 行中有 7,548 个不同 `program_identifier`，实测与当前 `business_id` 字符串交集为 0，字段内容常为店名。[移动餐饮许可表](https://data.sccgov.org/d/shq3-zfaz) 同字段的 987 个不同值也无直接交集。历史和流动摊位应分开研究，不能靠字段名把旧证或许可记录拼到新店。

## 5. Alameda、Berkeley、Contra Costa · 明确覆盖范围

**Alameda。** [县卫生局公告](https://health.alamedacountyca.gov/program/food-safety-program-inspection-results/)说明系统切换期间暂停在线查询。[ArcGIS 公开图层](https://services5.arcgis.com/ROBnTHSNjoZ2Wm1P/arcgis/rest/services/Restaurant_Inspections/FeatureServer/0) 的 `editingInfo.dataLastEditDate` 为 2026-12-21 UTC，但 `Activity_Date` 实际范围是 **2024-12-23 至 2026-07-02**。38,708 行都有违规描述，无法用来计算全部检查次数或无违规比例。等级空白 1,333 行，另有 C 24 行、M 18 行，未经官方释义保留原码。

按 `Facility_ID, Activity_Date, Service` 分组，按日期降序取前 2,000 组，有 7 组最低与最高等级码不同。这是有截断的样本。`ala:FA0337966` 在 2026-04-24 的 Service 111 同时有 G、Y。当前 MCP 保守取黄并有警告，仍应显式列出原始等级，区分“当天曾有问题”与“最后一次结果”。截至本次未找到覆盖更晚检查日期的同辖区公开替代表。查询超出覆盖期应回答“可用记录截至 7 月 2 日”，不要答“近 90 天无问题”。县公告提供个案核实电话 510-567-6700，适合作为覆盖期外的人工查询入口。

**Berkeley。** [市环境卫生部门](https://berkeleyca.gov/doing-business/operating-berkeley/food-service/food-safety-and-inspection-program)单独管理。路由到市级报告获取方式，县表无结果不代表该店没有检查。

**Contra Costa。** 保留[县卫生局说明](https://www.cchealth.org/health-and-safety-information/food-safety-permits/restaurant-inspections)和[单店查询门户](https://hsdmobile.cchealth.org/ffinspectionsearch/InspectionSearch.aspx?AgencyID=2)。本次只核对公开说明和项目适配方式，未对门店做实测或批量访问。未确认受支持的开放批量替代接口。

## 6. skill、MCP 和网页要共用哪些判定

[共用 service.py](../skills/restaurant-health-inspection/scripts/bayarea_health/service.py) 是最优先的修改位置。县级规则留在 [adapters](../skills/restaurant-health-inspection/scripts/bayarea_health/adapters/)，[MCP 包装](../bay-area-food-health-inspect-mcp/src/bay_area_food_health_inspect_mcp/service.py)只传参并声明结果结构。网页的[匹配逻辑](../webapp/server/matching.py)应与共享核心使用相同的地址、消歧和冲突样例。网页预计算数据需要重新生成才能体现改进。

### 两个在本地用模拟源复现的问题

1. **跨县一键查询会扔掉地址。** 传入店名和 `112 S B St`，不传城市或县。`search_all` 向六个模拟适配器都传了原地址，`lookup_place → lookup_all` 向六个都传了 `None`。MCP 的 `lookup_restaurant` 走后者。应把地址传到底，显式指定 all 时也不要静默丢弃城市。先筛选候选再取详情。修复前可用 `search_restaurants` 传地址，确认门店后调用 `get_restaurant_health`。
2. **部分成功会被汇总为成功。** 模拟 Marin 仅一个结果且详情为 `partial`，其余县无结果，`lookup_all` 返回县级 partial、顶层 ok。当前代码只把 `source_unavailable` 纳入失败清单。应让跨县部分缺失可见。查询成功与匹配唯一分别表达，多个候选即使都查到历史，也不能默认用户指的是第一家。

另有默认截断差异。skill 的 `lookup` 单县默认最多 5 家、每家 10 次，跨县默认每县 15 家、每家 5 次。MCP 的 `lookup_restaurant` 默认每县 5 家、每家 5 次。测试时显式传入相同参数。输出应让用户看见上限、是否还有门店和是否还有历史，避免把前几条描述成全部。

### 建议补充的输出约定

| 概念 | 建议字段或行为 |
|---|---|
| 门店身份 | `match_status`、候选与匹配理由，许可证状态及取值日期，单元号冲突不能自动合并 |
| 记录来源 | 每条原始报告链接、源行 ID、原始时间、门户 UUID、取回时间、缓存状态。报告、估算和历史分数分列 |
| 最新状态 | 最近检查、最近有牌色、最近有分数分别返回日期，不能把上次分数贴给本次复查 |
| 明细质量 | 区分官方总数、已解析数、原始文本和 `violations_complete`。数量不一致、请求失败和官方未提供要能分辨 |
| 覆盖范围 | 检查起止日、数据发布时间、本地抓取时间分开。覆盖不足、过期缓存、无匹配、辖区不支持分别说明 |
| 地理定位 | 保留坐标来源、精度和对应地址。地址点只定位楼宇，到访点只在浏览器本地匹配 |

### 验证办法与实施顺序

本次通过项目正式 stdio MCP 入口，对五县的 8 个公开商户编号做详情查询，另测一次半岛地址搜索。在同一份临时公开响应缓存上用 skill 命令行回放，两边复现相同关键结果。独立 Python 环境直接访问部分站点时出现过证书信任错误，正式 MCP 启动路径可用。未关闭 TLS 校验。回放用于隔离上游变动，不代表验证了每个客户端在不同环境的网络可用性。

从仓库根目录可抽查这些公开样例。实时结果可能被上游补录或更正。

```sh
python3 skills/restaurant-health-inspection/scripts/health_lookup.py search --city "San Mateo" --address "112 S B St"
python3 skills/restaurant-health-inspection/scripts/health_lookup.py health sf:89133 --history 10
python3 skills/restaurant-health-inspection/scripts/health_lookup.py health sf:06745136 --history 10
python3 skills/restaurant-health-inspection/scripts/health_lookup.py health sf:105295 --history 10
python3 skills/restaurant-health-inspection/scripts/health_lookup.py health marin:5936 --history 10
python3 skills/restaurant-health-inspection/scripts/health_lookup.py health marin:5653 --history 10
python3 skills/restaurant-health-inspection/scripts/health_lookup.py health scc:PR0300096 --history 10
python3 skills/restaurant-health-inspection/scripts/health_lookup.py health ala:FA0337966 --history 10
```

MCP 对照使用 `search_restaurants(city="San Mateo", address="112 S B St")` 和 `get_restaurant_health(restaurant_id=…, history_limit=10)`，第八家取搜索结果中的 KAJIKEN。跨县回归只需模拟源。统计上，SF 按非空许可证和检查自然日分组，用非空评级的不同值个数判断冲突。Marin 用完整时间戳比较。SCC 从违规表按编号聚合后对账。Alameda 仅冲突检测使用前 2,000 组，日期和行数为全图层统计。

1. **先做离线回归。** 上述样本固定为最小公开或合成 fixture，断言跨县地址不丢、同日结果不覆盖、未来日期不参与“最近”、不跨日合并、条数不符不报完整、部分失败不报全部成功。两套入口共用断言。
2. **再做识别和补源。** 用本地候选库回放匹配，分县记录候选召回率、自动确认准确率、错误匹配率和需确认比例。仓库[既有离线基线](../data/benchmark/results/retrieval_relabel-check.md)的 129 个有答案样本，首项正确从 105 提到 114，错配从 24 降至 3。它包含拒绝自动匹配的情况，是旧基线，不能当成本轮新源带来的提升。
3. **最后评估门户增益。** 分层抽取 SF 同日冲突、单条记录、无记录和旧记录门店，逐店核对门户。单独报告身份可确认比例、门户独有复查比例、最新评级变更比例和访问失败率。SCC 抽查有分、无分、复查三类报告，统计新增字段覆盖率与原件一致性。确认收益和访问方式后再决定是否自动接入。
