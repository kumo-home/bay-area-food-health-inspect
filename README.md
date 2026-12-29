![以金门大桥、旧金山天际线和斯坦福胡佛塔为背景的水彩地图，画有门店图钉、放大镜和带示意评分的检查单](docs/assets/forkcheck-banner.jpg)

# 饭前查 · ForkCheck

查餐厅的公开卫生检查记录。出门前按店名或地址找门店，看上次查出了什么、后来有没有复查，再打开官方报告核对。

[打开饭前查](https://food.cloud-kumo-home.com/) · [湾区地图](https://food.cloud-kumo-home.com/sf-bay-area/) · [西雅图地图](https://food.cloud-kumo-home.com/seattle/)

[![湾区地图页面状态](https://img.shields.io/website?url=https%3A%2F%2Ffood.cloud-kumo-home.com%2Fsf-bay-area%2F&style=flat-square&label=Bay%20Area%20map&up_color=287456&down_color=9f4435)](https://food.cloud-kumo-home.com/sf-bay-area/)
[![西雅图地图页面状态](https://img.shields.io/website?url=https%3A%2F%2Ffood.cloud-kumo-home.com%2Fseattle%2F&style=flat-square&label=Seattle%20map&up_color=287456&down_color=9f4435)](https://food.cloud-kumo-home.com/seattle/)
[![自动检查](https://img.shields.io/github/actions/workflow/status/kumo-home/bay-area-food-health-inspect/ci.yml?branch=main&style=flat-square&label=Checks)](https://github.com/kumo-home/bay-area-food-health-inspect/actions/workflows/ci.yml)
[![Python 测试覆盖率](https://img.shields.io/codecov/c/github/kumo-home/bay-area-food-health-inspect/main?flag=python&style=flat-square&label=Python%20coverage)](https://app.codecov.io/gh/kumo-home/bay-area-food-health-inspect)
[![网页测试覆盖率](https://img.shields.io/codecov/c/github/kumo-home/bay-area-food-health-inspect/main?flag=web&style=flat-square&label=Web%20coverage)](https://app.codecov.io/gh/kumo-home/bay-area-food-health-inspect)
[![main 最近提交](https://img.shields.io/github/last-commit/kumo-home/bay-area-food-health-inspect/main?style=flat-square&label=Last%20commit&color=427667)](https://github.com/kumo-home/bay-area-food-health-inspect/commits/main/)
[![仓库许可证](https://img.shields.io/github/license/kumo-home/bay-area-food-health-inspect?style=flat-square&color=427667)](LICENSE)

## 选一种查法

| 你想做什么 | 从这里开始 | 查询范围 |
|---|---|---|
| 手机上查一家店，或看附近的卫生事件 | [网页地图](https://food.cloud-kumo-home.com/) · [使用与本机运行](webapp/README.md) | 湾区六县、King County |
| 直接问自己的 AI 助手 | [安装 Skill](#安装-skill) | 湾区六县、西雅图地区四县 |
| 把结构化查询接入 Claude、Cursor 等客户端 | [安装本地 MCP](#安装-mcp) | 湾区和西雅图地区各有一个服务 |
| 在终端查店或批量处理 | [命令行用法](#命令行用法) · [批量查询](#批量查询) | 见[各县数据来源与查询范围](#各县数据来源与查询范围) |

地图打开即可使用，无需注册。顶部地图徽章检查页面是否可访问。各县的覆盖期和可用更新时间在地图的「图例与数据」里查看。

> 检查记录描述检查当天的情况。「未见后续通过」表示没有找到后续检查通过的公开记录。遇到资料缺口，可到[官方查询入口](#人工查询与调研参考)核对。

## 命令行用法

只需 Python 3.9+ 和网络。常规查询无需第三方包、API Key 或个人时间线。首次使用先克隆完整仓库，在根目录运行。

```bash
git clone https://github.com/kumo-home/bay-area-food-health-inspect.git
cd bay-area-food-health-inspect
python3 skills/restaurant-health-inspection/scripts/health_lookup.py lookup --name "KOI PALACE" --city Milpitas
```

要离线检查安装路径和城市归属，可运行 `python3 skills/restaurant-health-inspection/scripts/health_lookup.py route --city Milpitas`。它应返回 `"status": "ok"` 和 `"county": "santa_clara"`。

```bash
cli=skills/restaurant-health-inspection/scripts/health_lookup.py
python3 "$cli" lookup --address "46875 Warm Springs" --city Fremont  # Match by address
python3 "$cli" lookup --name "UME TEA"                              # Search six Bay Area counties
python3 "$cli" recent --city "San Jose" --days 14                    # Recent conditional passes and closures
python3 "$cli" lookup --name "Din Tai Fung" --city Seattle           # Search by city
python3 "$cli" lookup --name "Din Tai Fung" --region seattle         # Search four Seattle-area counties
python3 "$cli" coverage --county all                               # Coverage and known gaps
```

近期查询支持 1 至 93 天。湾区除 Contra Costa 外的五县可查近期黄牌或关停，San Mateo 使用门店最新结果。西雅图地区的近期问题查询限 King County。

### 怎么读结果

1. **核对门店**：同一商场可能有多个许可证。先看 `facilities` 里的 `restaurant.address`。若 `has_more_facilities` 为真，加地址缩小范围。
2. **看检查和复查日期**：`inspections` 从新到旧排列。🟢 通过、🟡 有条件通过、🔴 关停，`unknown` 表示结果不明。西雅图地区没有黄牌，读法见[西雅图地区扩展](skills/restaurant-health-inspection/README.md#西雅图地区扩展)。
3. **查原文**：`source_links` 指向单次报告、门店页或县门户。有 PDF 直链时，Skill 可用 `report` [下载报告](skills/restaurant-health-inspection/references/detailed-report.md)，MCP 只提供链接。

- 找不到店（`not_found`）：缩短店名或改用地址。城市无法识别（`unknown_city`）时，核对拼写或指定县。
- 不在覆盖范围（`unsupported_county`）：查看 `where_to_look` 中的提示。Napa、Sonoma、Solano、Santa Cruz 等县暂不支持。
- 结果不全（`partial`）：查看 `warnings`。来源不可用（`source_unavailable`）时，稍后重试或[去官网核对](#人工查询与调研参考)。

| 查询方式 | 每县门店数上限（默认） | 每店检查次数上限（默认） |
|---|---:|---:|
| Skill 命令行 `lookup`，指定城市或县 | 5 家 | 10 次 |
| Skill 命令行 `lookup`，跨县查店名 | 15 家 | 5 次 |
| MCP `lookup_restaurant` 及配套命令行 | 5 家 | 5 次 |

两项上限均可调至 20。Skill 用 `--max-facilities` 和 `--history`，MCP 工具用 `max_facilities` 和 `history_limit`。

## 安装 Skill

`restaurant-health-inspection` 使用开放的 SKILL.md 格式。助手需要能运行 Python 3.9+ 并访问县政府数据源。一个 Skill 覆盖两个地区，省略地区且上下文没有地点时默认查湾区。

> Milpitas 的 Koi Palace 最近查到了什么？后来复查了吗？请附官方报告。

仓库里的 Claude Code 可直接使用已经链接好的 Skill。在其他项目里启用，或在 Claude 桌面版、网页端等客户端安装时，按[各客户端接入步骤](skills/restaurant-health-inspection/README.md#怎么接入)操作。支持其他 Skill 客户端的前提是具备 Python 执行权限和网络访问。

## 安装 MCP

客户端须能通过 stdio 启动本地 MCP。需要 Python 3.11+ 和 [uv](https://docs.astral.sh/uv/)。先克隆完整仓库，再在根目录按地区选一个安装，也可以都装。

| MCP | 能查 | 说明 |
|---|---|---|
| `bay-area-food-health-inspect-mcp` | 湾区六县 | [工具参数和缓存设置](bay-area-food-health-inspect-mcp/README.md) |
| `seattle-food-health-inspect-mcp` | King、Snohomish、Pierce、Kitsap | [安装和各县差别](seattle-food-health-inspect-mcp/README.md) |

```bash
uv sync --locked --directory bay-area-food-health-inspect-mcp  # Bay Area
uv sync --locked --directory seattle-food-health-inspect-mcp   # Seattle area
```

**Claude Code** 可直接添加，只运行你要装的那一条：

```bash
claude mcp add bay-area-food-health-inspect -- uv run --locked --directory "$PWD/bay-area-food-health-inspect-mcp" bay-area-food-health-inspect-mcp
claude mcp add seattle-food-health-inspect -- uv run --locked --directory "$PWD/seattle-food-health-inspect-mcp" seattle-food-health-inspect-mcp
```

**其他客户端**：复制[湾区](bay-area-food-health-inspect-mcp/examples/mcp-config.json)或[西雅图](seattle-food-health-inspect-mcp/examples/mcp-config.json)的配置示例，将两处 `/absolute/path/to` 替换为仓库根目录的绝对路径（运行 `pwd` 查看）。找不到 `uv` 时，将 `command` 改为 `command -v uv` 输出的路径。重启后用 `lookup_restaurant` 查店。

## 批量查询

按[导出指南](tools/timeline-restaurants/README.md)准备 Google Maps 时间线 `Timeline.json`，先离线估算需要解析的地点数：

```bash
python3 tools/timeline-restaurants/timeline_restaurants.py Timeline.json --dry-run
```

**Google Places API (New) 可能计费。** 解析未缓存的地点会向 Google 发送 place ID。确认额度后，设置环境变量 `GOOGLE_MAPS_API_KEY`，或运行 `test -e .env || cp .env.example .env` 后在本地 `.env` 填写密钥。

```bash
python3 tools/timeline-restaurants/timeline_restaurants.py Timeline.json --limit 5  # Resolve up to 5 new places
python3 tools/timeline-restaurants/query_with_skill.py data/timeline_restaurants.csv --limit 5  # Query the first 5 rows
```

批量查询会跳过缺少城市的行和 Contra Costa 的门店。**不要提交** `.env`、`Timeline.json` 或 `data/` 下的个人导出与缓存。`data/benchmark/` 不在忽略范围内。

## 各县数据来源与查询范围

下面是湾区六县的数据范围。西雅图地区四县的来源、评分和官网入口见 [King、Snohomish、Pierce 和 Kitsap](skills/restaurant-health-inspection/README.md#西雅图地区扩展)。西雅图网页地图覆盖 King County。

表里的「评分」是官方百分制评分，「详情」是工具可直接返回的违规信息。通过 PDF 才能查到的内容单独列出。

| 县 | 数据来源 | 评分 | 详情 | PDF 直链 | 其他支持 | 不支持或限制 |
|---|---|:---:|---|:---:|---|---|
| **Santa Clara** | [县开放数据 Socrata](https://data.sccgov.org/d/2u2d-8jej) | ✅ | ✅ 违规描述、严重违规标记、检查员备注 | ✅ | ✅ 牌色 | ❌ 超过两年的记录；更新可能滞后 |
| **Alameda**（不含 Berkeley 市） | [ArcGIS 检查图层](https://opendata-acgov.hub.arcgis.com/search?q=Restaurant_Inspections) | ❌ | ✅ 违规摘要<br>❌ 完整原文、严重程度 | ❌ | ✅ 牌色 | ❌ 零违规检查；数据滞后 |
| **San Francisco** | [DataSF `tvy3-wexg`](https://data.sf.gov/d/tvy3-wexg) | ❌ | ✅ 违规原文 | ❌ | ✅ 检查结果、门户搜索 | ❌ 2024 年前的记录；2025 年 7 月后记录明显减少 |
| **San Mateo** | [MyEHS 公开接口](https://smcehs.my.site.com/s/inspection-report-search) | ❌ | ✅ 检查员备注、整改日期 | ❌ | ✅ 测温记录、门店页 | ❌ 按历史牌色筛选近期名单（只看最新结果） |
| **Marin** | [Socrata `73zb-z5me`](https://data.marincounty.gov/d/73zb-z5me) | ❌ | ✅ 违规代码、严重违规标记<br>❌ 完整现场记录 | ❌ | ✅ 牌色 | ❌ 2014 年前的记录；常缺现场描述 |
| **Contra Costa** | [县检查查询网页](https://hsdmobile.cchealth.org/ffinspectionsearch/InspectionSearch.aspx?AgencyID=2) | ❌ | ✅ 违规类别和分级<br>❌ 现场描述（见 PDF） | ✅ | ✅ 近五年记录、当前牌色 | ❌ 批量查询、近期名单 |

## 人工查询与调研参考

官网能查到的内容可能比工具更全。先搜英文店名，找不到就试门牌号和街名。西雅图地区的入口见[西雅图地区扩展](skills/restaurant-health-inspection/README.md#西雅图地区扩展)。

| 地区 | 人工查询入口 | 核对方法 |
|---|---|---|
| Santa Clara（含 San Jose、Milpitas） | [SCCDineOut](https://eservices.sccgov.org/FacilityInspection/Home/Search) | 按检查日期核对分数和违规明细。绿牌不一定是满分。 |
| Alameda（含 Fremont） | [县环境卫生局公告](https://health.alamedacountyca.gov/program/food-safety-program-inspection-results/) | 系统迁移期间暂停线上查店。核实检查历史请致电 **510-567-6700**。 |
| Berkeley 市（工具不支持） | [市环境卫生部门](https://berkeleyca.gov/doing-business/operating-berkeley/food-service/food-safety-and-inspection-program) | 致电 **510-981-5310** 索取最近一次检查报告。 |
| San Francisco | [市公共卫生局](https://inspections.myhealthdepartment.com/san-francisco) | 找到检查日期，点 **View Original Inspection PDF** 查看现场记录和整改情况。 |
| San Mateo | [MyEHS](https://smcehs.my.site.com/s/inspection-report-search) · [查询帮助](https://smchealth.org/food-inspection-results) | 输入部分店名、街道或城市，打开门店明细页。 |
| Marin | [按店查](https://cdaportal2.marincounty.org/FoodInspectionSearch) · [按日期查](https://inspections.myhealthdepartment.com/marin-county) | 餐车须按店名查。完整报告可向[县环境卫生部门](https://www.marincounty.gov/departments/cda/env-health-svcs/prgm-food)索取（415-473-6907）。 |
| Contra Costa | [门店查询](https://hsdmobile.cchealth.org/ffinspectionsearch/InspectionSearch.aspx?AgencyID=2) · [挂牌说明](https://www.cchealth.org/health-and-safety-information/food-safety-permits/restaurant-inspections) | 门店页只显示当前牌色，历史牌色请查当次报告。 |

### 评分规则与数据口径

- **Santa Clara**：[牌色取决于严重违规和现场整改](https://deh.santaclaracounty.gov/food-and-retail/compliance-retail-food-operations/food-facility-placarding-and-scoring-program)，不能按分数换算。四张表：[门店](https://data.sccgov.org/d/vuw7-jmjk) · [检查](https://data.sccgov.org/d/2u2d-8jej) · [违规](https://data.sccgov.org/d/wkaa-4ccv) · [同步日期](https://data.sccgov.org/d/itys-r3sp)。
- **Alameda**：目录更新日期不等于检查日期。2026 年 12 月核对时，最新检查仍停在 7 月。
- **Marin**：同一次检查可能有多行违规，统计检查次数时按 `inspection_id` 去重。

详见[数据源调研](docs/research.md)和[各县字段说明](skills/restaurant-health-inspection/references/counties/)。第三方 [SafeDine](https://safedine.food/) 可辅助找店，结果以官方记录为准。

> 2026 年 12 月 20 日核对了公开页面，Contra Costa 当时核对的是县官网导航。暂停服务和联系方式以县市官网为准。

## 开发与评测

地图、Skill 和两个 MCP 共用 [Python 查询核心](skills/restaurant-health-inspection/scripts/bayarea_health/)。React + MapLibre 地图在 [webapp/](webapp/README.md)，产品首页在 [forkcheck-home/](forkcheck-home/README.md)，时间线脚本在 [tools/timeline-restaurants/](tools/timeline-restaurants/README.md)。

查询核心改动后，从仓库根目录运行离线测试和静态检查。

```bash
python3 -m unittest discover -s skills/restaurant-health-inspection/tests
python3 -m unittest discover -s tools/timeline-restaurants/tests
python3 -m unittest discover -s benchmark
uv run --locked --directory bay-area-food-health-inspect-mcp pytest -q
uv run --locked --directory seattle-food-health-inspect-mcp pytest -q
uv run --locked --directory bay-area-food-health-inspect-mcp ruff check . ../mcp-common ../seattle-food-health-inspect-mcp
uv run --locked --directory bay-area-food-health-inspect-mcp ruff format --check . ../mcp-common ../seattle-food-health-inspect-mcp
```

地图改动时，按[地图开发说明](webapp/README.md#开发)运行前后端测试，然后在 `webapp/` 执行 `npm run build` 构建两个地区。

历史评测结果及运行条件见[评测文档](benchmark/README.md)。Gemini 评测通过配套命令行运行，重跑可能计费。真实 stdio 验证见 [MCP 测试说明](bay-area-food-health-inspect-mcp/README.md#开发与测试)。

[协作规范](AGENTS.md) · [MIT 许可证](LICENSE) · 使用检查记录时请遵守各数据源条款。
