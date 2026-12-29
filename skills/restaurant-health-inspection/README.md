# 饭前查 Skill · 湾区和西雅图

让 AI agent 查湾区和西雅图地区餐厅的官方卫生检查记录，并讲清楚检查员发现了什么、后来有没有整改。装这一个就能查两个地区，不需要 API Key：

- **湾区**：Santa Clara、Alameda（不含 Berkeley 市）、San Francisco、San Mateo、Marin、Contra Costa 六个县
- **西雅图地区**：King、Snohomish、Pierce、Kitsap 四个县

[安装 Skill](#怎么接入) · [湾区覆盖](../../README.md#各县数据来源与查询范围) · [西雅图地区覆盖](#西雅图地区扩展)

## 能做什么

装好后直接提问，AI 会自己判断什么时候用它：

| 你可以问 | AI 会做什么 |
|---|---|
| Milpitas 的 Koi Palace 卫生怎么样？ | 找到门店，总结最近几次检查的牌色、具体问题和复查结果，附官方链接 |
| 西雅图的 Din Tai Fung 卫生怎么样？ | 按城市查对应的县，说明扣分、违规和有没有被关停 |
| 湾区这几家 UME Tea 最近的检查结果差在哪？ | 查各分店公开记录，比较检查日期、违规与复查 |
| 把 6 月那次检查的完整报告讲给我听 | 下载官方 PDF 逐条说明（仅 Santa Clara、Contra Costa 和 Pierce） |
| San Jose 最近两周哪些店被黄牌或关停？ | 列出近期有问题的检查（湾区不含 Contra Costa；西雅图地区只有 King） |
| Nvidia 食堂卫生怎么样？ | 按园区地址找出食堂的许可证，逐栋说明 |

使用时请注意：

- 没说地点时默认查湾区。如果前文明确在聊西雅图，追问会沿用那个地区。指定城市时优先按城市查，查询大西雅图四县用 `lookup --region seattle --name "Din Tai Fung"`。
- 只有 Santa Clara 和 Kitsap 公布百分制分数，两套标准不能比较。King 和 Snohomish 是扣分，0 分最好。其他县只有牌色、结论或违规记录。
- 记录只反映检查当时的情况。查不到记录，不代表没有违规。
- Contra Costa 只能一次查一家店，不做批量查询。

各县能查到什么：湾区见[数据来源与查询范围](../../README.md#各县数据来源与查询范围)，西雅图地区见[下一节](#西雅图地区扩展)。

## 西雅图地区扩展

湾区六县之后，又加上了华盛顿州的四个县。查询命令、输出字段和湾区相同，也不需要 API Key。

### 数据来源与查询范围

✅ 支持 · ❌ 不支持。**详情**指工具直接返回的违规信息，不含 PDF 正文。

| 县 | 数据来源 | 评分 | 详情 | PDF 直链 | 其他支持 | 不支持或限制 |
|---|---|:---:|---|:---:|---|---|
| **King**（含 Seattle、Bellevue） | [Socrata `r878-4sxa`](https://data.kingcounty.gov/d/r878-4sxa) | ❌ 只有扣分，0 分最好 | ✅ 违规标题、RED/BLUE 分级和扣分<br>❌ 现场描述 | ❌ | ✅ 关停记录、县当前评级 | ❌ 2021 年前的记录；没有黄牌 |
| **Snohomish**（含 Everett、Lynnwood） | [县检查查询网页](https://snohomishonline.envisionconnect.com/#/pa1/search) | ❌ 只有扣分，0 分最好 | ✅ 违规标题、严重程度、检查员现场描述 | ❌ | ✅ 近三年记录，超市按部门分开 | ❌ 是否通过或关停（县里不公布）；近期名单 |
| **Pierce**（含 Tacoma、Lakewood） | [县检查查询网页](https://aca-prod.accela.com/TPCHD/GeneralProperty/PropertyLookUp.aspx?isFoodFacility=Y&TabName=APO) | ❌ 只有最近一次的高风险扣分 | ❌ 违规都在 PDF 里 | ✅ | ✅ 每次检查的结论、关停记录、县当前评级 | ❌ 最近十次以前的记录；近期名单；查一家可能要半分钟 |
| **Kitsap**（含 Bremerton、Bainbridge Island） | [县餐厅地图](https://www.kitsappublichealth.org/fle/foodscores) | ✅ 满分 100，但和 Santa Clara 不是同一套标准 | ✅ 违规标题<br>❌ 现场描述、严重程度 | ❌ | ✅ 关停记录、县当前评级、坐标 | ❌ 2024 年前的记录；近期名单 |

各县的字段、评分规则和查店技巧见 [King](references/counties/king.md)、[Snohomish](references/counties/snohomish.md)、[Pierce](references/counties/pierce.md)、[Kitsap](references/counties/kitsap.md)。

### 怎么查

在仓库根目录运行：

```bash
cli=skills/restaurant-health-inspection/scripts/health_lookup.py
python3 "$cli" lookup --name "Din Tai Fung" --city Seattle     # one city
python3 "$cli" lookup --name "Din Tai Fung" --region seattle   # all four counties
python3 "$cli" recent --region seattle --days 14               # recent problems, King only
```

- 要写明城市、县或 `--region seattle`，否则只搜湾区。写明城市会快很多，因为 Pierce 的网站很慢。
- Bothell、Auburn、Pacific、Milton、Enumclaw 跨县，会同时查两个县。
- 用 MCP 时请装[西雅图 MCP](../../seattle-food-health-inspect-mcp/README.md)，湾区 MCP 不查这四个县。

### 怎么读结果

- **没有黄牌，分数和扣分也不能跨县比较。** Kitsap 是满分 100，King 和 Snohomish 是扣分，0 分最好。
- **King**：`unsatisfactory` 表示查出至少一项 RED 违规，约占例行检查的三成。RED 扣分满 90 或总扣分满 120 会被关停。近期名单只列关停和 RED 扣分满 35 的检查，35 是本工具定的线，不是县里的标准。
- **Snohomish**：县里不公布是否通过，`result` 一律是 `unknown`，要看扣分和检查员原文。
- **Pierce**：`unsatisfactory` 表示县里要求复查。网页上只有最近一次的高风险扣分，0 分不代表没有违规，总扣分在 PDF 里。
- **Kitsap**：只标出关停。被关停的那次检查也可能有 80 分左右。
- `rating` 是县里对这家店当前的评级，不是某一次检查的结果。

### 官网人工查询

| 地区 | 人工查询入口 | 核对方法 |
|---|---|---|
| King（含 Seattle、Bellevue） | [县餐厅评级查询](https://kingcounty.gov/en/dept/dph/health-safety/food-safety/search-restaurant-safety-ratings) | 看每次检查的扣分和 RED 违规。窗口的笑脸是近几次的平均，不是最近一次。 |
| Snohomish（含 Everett、Lynnwood） | [检查查询](https://snohomishonline.envisionconnect.com/#/pa1/search) | 点开每次检查看扣分和检查员原文。地址里没有东南西北方向。 |
| Pierce（含 Tacoma） | [食品设施查询](https://aca-prod.accela.com/TPCHD/GeneralProperty/PropertyLookUp.aspx?isFoodFacility=Y&TabName=APO) | 打开门店页，再看每次检查的 PDF。 |
| Kitsap（含 Bremerton） | [餐厅评分地图](https://www.kitsappublichealth.org/fle/foodscores) | 点开门店看历次分数。窗口的牌子是近两年的平均。 |

## 怎么接入

这个 skill 用的是开放的 [SKILL.md 格式](https://agentskills.io)，没有绑定某一家的 AI。运行环境需要能执行 Python 3.9+，并能访问各县的数据网站。不用安装第三方包。

### Claude

**Claude Code，在本仓库里用**：不用安装，`.claude/skills/` 已经链接到这里。

**Claude Code，在其他项目里也用**：在仓库根目录运行，把它链接到个人目录：

```bash
mkdir -p ~/.claude/skills
ln -s "$PWD/skills/restaurant-health-inspection" ~/.claude/skills/restaurant-health-inspection
```

**claude.ai 或 Claude 桌面版**：在仓库根目录打包，然后在 Settings → Capabilities → Skills 上传生成的 ZIP。

```bash
(cd skills && zip -r ../restaurant-health-inspection.zip restaurant-health-inspection -x '*/__pycache__/*')
```

如果提示县网站连不上，多半是运行环境限制了网络访问，请改在自己电脑上的 Claude Code 里用。

### 其他 AI agent

如果你的 agent 支持 SKILL.md，把整个 `restaurant-health-inspection` 文件夹放进它的 skills 目录，具体位置请看它的文档。目前只写了 Claude 的接入步骤，其他平台还没有实测。

### 不用 AI，直接运行脚本

在仓库根目录运行，输出是 JSON。

```bash
python3 skills/restaurant-health-inspection/scripts/health_lookup.py lookup --name "KOI PALACE" --city Milpitas
```

其他命令和结果的读法见[命令行用法](../../README.md#命令行用法)。如果你的 AI 应用支持 MCP，也可以改用 MCP 版。MCP 按地区分成[湾区](../../bay-area-food-health-inspect-mcp/README.md)和[西雅图](../../seattle-food-health-inspect-mcp/README.md)两个，查询代码和 skill 是同一份。

## 工作原理

AI agent 先读 `SKILL.md` 了解步骤，再运行 `scripts/health_lookup.py` 取数据，最后按 `references/` 里的规则解读并写成回答。

### 架构图

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg">
  <img alt="Skill 架构图：AI agent 读说明文档，运行脚本，由共享的查询核心访问各县的官方数据" src="assets/architecture-light.svg">
</picture>

### 工作流图

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/workflow-dark.svg">
  <img alt="Skill 工作流图：找到负责的县，查门店和检查历史，写回答，需要时再取完整报告" src="assets/workflow-light.svg">
</picture>

公司食堂和批量名单也用 `lookup`，改为优先按地址查。批量时跳过 Contra Costa。

## 维护

查询代码在 `scripts/bayarea_health/`，与两个 MCP 共用。图由 [docs/diagrams/build.py](../../docs/diagrams/build.py) 生成，要改图就改这个脚本再运行。加县的步骤见 [SKILL.md](SKILL.md) 最后一节。改完后运行离线测试（在仓库根目录），并同时跑[湾区](../../bay-area-food-health-inspect-mcp/README.md#开发与测试)和[西雅图](../../seattle-food-health-inspect-mcp/README.md#开发与测试) MCP 的测试：

```bash
python3 -m unittest discover -s skills/restaurant-health-inspection/tests
```
