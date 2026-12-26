# 湾区餐厅卫生检查数据源调研

> 调研时间：2026-12。来源为各县官网、开放数据平台页面及公开报道，正式开发前请以实际 API 返回为准。
> 本文只讲湾区。西雅图地区四县已经加上，数据来源见 [skill 的西雅图地区扩展](../skills/restaurant-health-inspection/README.md#西雅图地区扩展)。
> 想直接查一家店？见 [README 的人工查询与调研参考](../README.md#人工查询与调研参考)，按县列出官网、查询步骤和暂停服务时的联系方式。

## 1. 结论速览

- 加州餐厅卫生检查归**县**管（个别城市自己管，比如 Berkeley），所以没有统一的全湾区接口，要按县分别接入。
- 有官方开放数据的：**Santa Clara**（Socrata）、**Alameda**（ArcGIS，覆盖 Fremont）、**San Francisco** 和 **Marin**（Socrata）。
- 以公开查询网页为主的：**San Mateo**（MyEHS）、**Contra Costa**（按需单查）。
- Yelp 和第三方网站可以看，但拿不到完整明细，也没有可用 API，只能当参考。

## 2. Santa Clara County（南湾主力）

管辖：San Jose、Cupertino、Sunnyvale、Santa Clara、Milpitas、Mountain View、Palo Alto、Campbell、Saratoga、Los Gatos、Los Altos 等。

### 2.1 SCCDineOut 网页版

- [SCCDineOut 官方查询页](https://eservices.sccgov.org/FacilityInspection/Home/Search)（旧短链 `sccdineout.sccgov.org` 本次核对返回 HTTP 500，建议用完整链接）。
- 能看到每次检查的日期、牌子颜色、0–100 分、违规明细、检查员备注，以及关停记录。
- 原来的 iOS/Android App 已于 **2024-06-28** 停用，现在只有网页版。

### 2.2 开放数据（Socrata，data.sccgov.org）

一共四张表，每天更新，只保留**最近两年**的数据：

| 数据集 | ID | 内容 | 关联键 |
|---|---|---|---|
| `SCC_DEH_Food_Data_BUSINESS` | [vuw7-jmjk](https://data.sccgov.org/d/vuw7-jmjk) | 餐厅名称、地址、经纬度 | `business_id` |
| `SCC_DEH_Food_Data_INSPECTIONS` | [2u2d-8jej](https://data.sccgov.org/d/2u2d-8jej) | 检查日期、分数（`SCORE`）、结果（`result`）、检查类型、备注（`inspection_comment`） | `business_id`, `inspection_id`（API 拼作 `inpsection_id`） |
| `SCC_DEH_Food_Data_VIOLATIONS` | [wkaa-4ccv](https://data.sccgov.org/d/wkaa-4ccv) | 违规代码、描述、是否严重（`critical`）、逐条备注（`violation_comment`） | `inspection_id` |
| `SCC_DEH_Food_Data_FEED_INFO` | [itys-r3sp](https://data.sccgov.org/d/itys-r3sp) | 数据同步的元信息 | — |

- 接口：`https://data.sccgov.org/resource/<id>.json`（SODA，支持 `$where`、`$limit` 等参数），也能导出 CSV 或走 OData。
- **注意**：INSPECTIONS 表里没有餐厅名称和地址，必须和 BUSINESS 表、VIOLATIONS 表关联起来用。
- **注意**：数据偶尔会延迟同步。要查某家店的最新结果，最好再到 SCCDineOut 上核对一下。

### 2.3 牌子和评分规则

官方说明：https://deh.santaclaracounty.gov/food-and-retail/compliance-retail-food-operations/food-facility-placarding-and-scoring-program （2014-10-01 起实行）

- 牌子颜色**只看严重违规（major）的数量和有没有当场改好**，跟分数无关：
  - 🟢 **绿牌 Pass**：严重违规不超过 1 项，而且当场改好了
  - 🟡 **黄牌 Conditional Pass**：严重违规有 2 项或以上，都当场改好了；通常 3 个工作日内会复查
  - 🔴 **红牌 Closure**：有紧迫的健康风险、当场改不了，立即关停
- 分数从 100 往下扣：严重违规扣 8 分，中度扣 3 分，轻微扣 2 分。
- 所以同样是绿牌，82 分和 100 分差别很大。展示时要把**牌子、分数、严重违规明细**放在一起。

## 3. 湾区其他县

| 县 / 城市 | 主要中餐聚集地 | 查询入口 | 开放 API | 评分体系 |
|---|---|---|---|---|
| **Alameda County** | **Fremont**、Newark、Union City、Oakland、Pleasanton、Dublin | [县公告](https://health.alamedacountyca.gov/program/food-safety-program-inspection-results/)：系统迁移期间暂停线上查店，电话 510-567-6700 | ✅ [ArcGIS Hub](https://opendata-acgov.hub.arcgis.com/search?q=Restaurant_Inspections) 可按城市筛选，只收录有违规的检查 | 绿/黄/红牌 + 违规明细，**没有百分制** |
| **City of Berkeley** | Berkeley | [市环境卫生部门](https://berkeleyca.gov/doing-business/operating-berkeley/food-service/food-safety-and-inspection-program)，电话 510-981-5310 | ❌ 市政府独立管理，可索取最近的检查报告 | — |
| **San Francisco** | 旧金山 | [市公共卫生局检查门户](https://inspections.myhealthdepartment.com/san-francisco) | ✅ [DataSF 2024 年至今](https://data.sf.gov/d/tvy3-wexg) | 通过 / 有条件通过 / 关停，**没有百分制** |
| **San Mateo County** | Millbrae、San Mateo、Foster City、Daly City、Redwood City、Menlo Park | [MyEHS](https://smcehs.my.site.com/s/inspection-report-search) · [县卫生局帮助](https://smchealth.org/food-inspection-results) | ❌ 近期数据以 MyEHS 门店明细页为准 | 绿/黄/红牌 |
| **Marin County** | San Rafael、Novato、Mill Valley | [县门店查询](https://cdaportal2.marincounty.org/FoodInspectionSearch) | ✅ [2014 年以来的开放数据](https://data.marincounty.gov/d/73zb-z5me) | 绿/黄/红牌，部分记录无牌色 |
| **Contra Costa County** | San Ramon、Walnut Creek、Concord | [县卫生局查询导航与挂牌说明](https://www.cchealth.org/health-and-safety-information/food-safety-permits/restaurant-inspections) | ❌ 近五年，仅按需单查 | 绿/黄/红/白牌 |

## 4. 第三方平台

- **Yelp**：通过 LIVES 标准和 Ecolab 等合作方接入了官方数据，店铺页面上有 Health Score 和检查历史；如果分数落在当地最低的一档，还会挂出 Health Score Alert。适合随手看，拿不到完整明细。
- **SafeDine**（https://safedine.food ）：汇总湾区多个县数据的独立网站。
- 旧资料提到的 `blueroll.app` 当前展示英国餐饮合规软件，不再作为旧金山检查地图推荐。
- 第三方平台只用于发现线索。核对检查结果请回到官方数据或报告。

## 5. 项目选型建议

1. **第一版（MVP）**：Santa Clara（Socrata）+ Alameda（ArcGIS）。这样南湾和 Fremont 都能覆盖，而且全部走官方免费 API，不需要爬虫。
2. **第二版**：加上 San Francisco（Socrata）。
3. **第三版**：San Mateo（Millbrae 一带的中餐），需要单独研究 MyEHS 怎么拿数据。
4. 不同县的评分体系不一样（Alameda 没有分数），数据模型要统一成：牌子颜色 + 可选分数 + 违规列表（标明是否严重）。
