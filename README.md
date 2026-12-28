# Bay Area Food Health Inspect

查湾区六县餐厅的**官方卫生检查记录**：红黄绿牌、违规明细和复查结果。

**西雅图地区已作为扩展加上**，能查 King、Snohomish、Pierce、Kitsap 四个县：[数据来源和用法](skills/restaurant-health-inspection/README.md#西雅图地区扩展) · [西雅图 MCP](seattle-food-health-inspect-mcp/README.md)。

可以[直接去县市官网查店](#人工查询与调研参考)，也可以换上英文店名和城市，在仓库根目录运行：

```bash
python3 skills/restaurant-health-inspection/scripts/health_lookup.py lookup --name "KOI PALACE" --city Milpitas
```

这条命令只需 Python 3.9+ 和网络，不需要第三方包、API Key 或个人时间线。

## 各县数据来源与查询范围

下表是湾区六县，西雅图地区四县见[西雅图地区扩展](skills/restaurant-health-inspection/README.md#西雅图地区扩展)。Skill 两个地区都能查，MCP 按地区分成两个，可以[只装一个或都装](#安装-mcp)。除 Contra Costa 外的五县还能查近期黄牌或关停名单。

✅ 支持 · ❌ 不支持。**评分**指官方百分制评分，不按牌色换算。**详情**指工具直接返回的违规信息，不含 PDF 正文。

| 县 | 数据来源 | 评分 | 详情 | PDF 直链 | 其他支持 | 不支持或限制 |
|---|---|:---:|---|:---:|---|---|
| **Santa Clara** | [县开放数据 Socrata](https://data.sccgov.org/d/2u2d-8jej) | ✅ | ✅ 违规描述、严重违规标记、检查员备注 | ✅ | ✅ 牌色 | ❌ 超过两年的记录；更新可能滞后 |
| **Alameda**（不含 Berkeley 市） | [ArcGIS 检查图层](https://opendata-acgov.hub.arcgis.com/search?q=Restaurant_Inspections) | ❌ | ✅ 违规摘要<br>❌ 完整原文、严重程度 | ❌ | ✅ 牌色 | ❌ 零违规检查；数据滞后 |
| **San Francisco** | [DataSF `tvy3-wexg`](https://data.sf.gov/d/tvy3-wexg) | ❌ | ✅ 违规原文 | ❌ | ✅ 检查结果、门户搜索 | ❌ 2024 年前的记录；2025 年 7 月后记录明显减少 |
| **San Mateo** | [MyEHS 公开接口](https://smcehs.my.site.com/s/inspection-report-search) | ❌ | ✅ 检查员备注、整改日期 | ❌ | ✅ 测温记录、门店页 | ❌ 按历史牌色筛选近期名单（只看最新结果） |
| **Marin** | [Socrata `73zb-z5me`](https://data.marincounty.gov/d/73zb-z5me) | ❌ | ✅ 违规代码、严重违规标记<br>❌ 完整现场记录 | ❌ | ✅ 牌色 | ❌ 2014 年前的记录；常缺现场描述 |
| **Contra Costa** | [县检查查询网页](https://hsdmobile.cchealth.org/ffinspectionsearch/InspectionSearch.aspx?AgencyID=2) | ❌ | ✅ 违规类别和分级<br>❌ 现场描述（见 PDF） | ✅ | ✅ 近五年记录、当前牌色 | ❌ 批量查询、近期名单 |

用 Skill 或命令行时，只给店名、不给城市就只搜湾区六县。查西雅图地区要写明城市或县，或加上 `--region seattle`。

**检查记录只反映当时的情况。查不到记录，不代表没有违规。**

[命令行用法](#命令行用法) · [安装 Skill](#安装-skill) · [安装 MCP](#安装-mcp) · [批量查询](#批量查询) · [开发与评测](#开发与评测)

## 命令行用法

首次使用，先下载代码并离线检查城市归属（macOS / Linux）。已有代码可从仓库根目录运行第三条命令。

```bash
git clone https://github.com/kumo-home/bay-area-food-health-inspect.git
cd bay-area-food-health-inspect
python3 skills/restaurant-health-inspection/scripts/health_lookup.py route --city Milpitas
```

返回 `"status": "ok"` 和 `"county": "santa_clara"` 后，试试开头的查询或以下命令：

```bash
cli=skills/restaurant-health-inspection/scripts/health_lookup.py
python3 "$cli" lookup --address "46875 Warm Springs" --city Fremont  # 不知道店名：地址加城市或县
python3 "$cli" lookup --name "UME TEA"                              # 查连锁店：只给店名，搜六县
python3 "$cli" recent --city "San Jose" --days 14                   # 近期黄牌和关停，范围 1–93 天
python3 "$cli" lookup --name "Din Tai Fung" --city Seattle            # Seattle city
python3 "$cli" lookup --name "Din Tai Fung" --region seattle         # All four Seattle-area counties
python3 "$cli" coverage --county all                                # 各县覆盖范围和已知缺口
```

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

启用 [Claude Skill](skills/restaurant-health-inspection/SKILL.md) 后，可以这样问：

> Milpitas 的 Koi Palace 最近有严重违规吗？后来复查了吗？请附上官方报告。

**Claude Code**：仓库的 `.claude/skills/` 已链接到这个 Skill。想在其他项目里用，或下载时没保留链接，可以安装到个人目录：

```bash
mkdir -p ~/.claude/skills
ln -s "$PWD/skills/restaurant-health-inspection" ~/.claude/skills/restaurant-health-inspection
```

**claude.ai 或 Claude 桌面版**：打包后，在 Settings → Capabilities → Skills 上传生成的 ZIP。

```bash
(cd skills && zip -r ../restaurant-health-inspection.zip restaurant-health-inspection -x '*/__pycache__/*')
```

客户端需允许执行 Python 和访问县政府数据源。下载 Santa Clara 报告还需访问 `stgencep.sccgov.org`。

## 安装 MCP

适用于 Claude Desktop、Claude Code 和 Cursor。需要 Python 3.11+ 和 [uv](https://docs.astral.sh/uv/)。MCP 与 Skill 共用查询代码，请保留完整仓库。

按你生活的地区选一个装，也可以都装：

| MCP | 能查 | 说明 |
|---|---|---|
| `bay-area-food-health-inspect-mcp` | 湾区六县 | [工具参数和缓存设置](bay-area-food-health-inspect-mcp/README.md) |
| `seattle-food-health-inspect-mcp` | King、Snohomish、Pierce、Kitsap | [安装和各县差别](seattle-food-health-inspect-mcp/README.md) |

```bash
uv sync --locked --directory bay-area-food-health-inspect-mcp  # 湾区
uv sync --locked --directory seattle-food-health-inspect-mcp   # 西雅图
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
python3 tools/timeline-restaurants/timeline_restaurants.py Timeline.json --limit 5  # 最多解析 5 个新地点
python3 tools/timeline-restaurants/query_with_skill.py data/timeline_restaurants.csv --limit 5  # 处理前 5 行
```

批量查询会跳过缺少城市的行和 Contra Costa 的门店。**不要提交** `.env`、`Timeline.json` 或 `data/` 下的个人导出与缓存。`data/benchmark/` 不在忽略范围内。

也可以在[本机地图网页](webapp/README.md)上看湾区的近期黄/红牌和去过的餐厅，或西雅图 King County 的门口评级：`python3 webapp/server/server.py`。早期原型在 `tools/health-map/`。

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

> 2026-12-20 核对了公开页面，未提交查店请求、下载个案报告或拨打电话。Contra Costa 仅核对了县官网导航，未访问查询表单。

## 开发与评测

修改[共享查询核心](skills/restaurant-health-inspection/scripts/bayarea_health/)后，运行离线测试和静态检查：

```bash
python3 -m unittest discover -s skills/restaurant-health-inspection/tests
python3 -m unittest discover -s tools/timeline-restaurants/tests
python3 -m unittest discover -s benchmark
uv run --locked --directory bay-area-food-health-inspect-mcp pytest -q
uv run --locked --directory seattle-food-health-inspect-mcp pytest -q
uv run --locked --directory bay-area-food-health-inspect-mcp ruff check . ../mcp-common ../seattle-food-health-inspect-mcp
uv run --locked --directory bay-area-food-health-inspect-mcp ruff format --check . ../mcp-common ../seattle-food-health-inspect-mcp
```

历史结果可[离线复核](benchmark/README.md)，不代表当前版本的准确率。重新跑 Gemini 评测可能计费；它调用配套命令行，不测试 MCP 协议。真实 stdio 验证见 [MCP 测试说明](bay-area-food-health-inspect-mcp/README.md#开发与测试)。

[协作规范](AGENTS.md) · [MIT 许可证](LICENSE) · 使用检查记录时请遵守各数据源条款。
