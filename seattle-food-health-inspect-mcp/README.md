# Seattle Food Health Inspect MCP

让 Claude、Cursor 等支持 MCP 的 AI 应用查西雅图地区餐厅的官方卫生检查记录。支持华盛顿州的 **King、Snohomish、Pierce、Kitsap** 四个县，在本机运行，不需要 API Key。

查湾区请装[湾区 MCP](../bay-area-food-health-inspect-mcp/README.md)。两个 MCP 互相独立，可以只装一个，也可以都装。

## 能做什么

| 你可以问 | 用到的工具 |
|---|---|
| 西雅图的 Din Tai Fung 卫生检查怎么样？ | `lookup_restaurant` |
| 4615 196th St SW, Lynnwood 有哪些店？ | `search_restaurants` |
| 这家店更早的检查记录呢？ | `get_restaurant_health` |
| King County 最近两周哪些店被关停？ | `list_recent_problem_inspections` |
| Kitsap 的数据更新到什么时候？ | `get_data_coverage` |

所有工具都是只读的，结果附官方来源链接。它只给出 PDF 报告的链接，不下载或解读 PDF。Pierce 的违规只写在 PDF 里，需要逐条讲解时请用 [skill 版](../skills/restaurant-health-inspection/README.md)。

## 各县能查到什么

| 县 | 主要城市 | 能查到 | 查不到 |
|---|---|---|---|
| **King** | Seattle、Bellevue、Redmond、Renton | 扣分、违规标题、关停、县当前评级，2021 年起 | 检查员的现场描述 |
| **Snohomish** | Everett、Lynnwood、Edmonds | 扣分、违规、检查员的现场描述，近三年 | 是否通过或关停 |
| **Pierce** | Tacoma、Lakewood、Puyallup | 最近十次检查的结论、关停、县当前评级，多数检查有 PDF 链接 | 违规细节（在 PDF 里） |
| **Kitsap** | Bremerton、Bainbridge Island | 分数、违规标题、关停、县当前评级，2022 年起 | 检查员的现场描述 |

数据来自哪里、评分规则和官网人工查询入口，见 [skill 的西雅图地区扩展](../skills/restaurant-health-inspection/README.md#西雅图地区扩展)。

## 工作原理

AI 应用在本机启动这个服务并调用工具，服务再去查各县的官方数据，结果会缓存一小时。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg">
  <img alt="MCP 架构图：AI agent 通过本机 MCP 服务调用共享的查询核心，访问四个县的官方数据" src="assets/architecture-light.svg">
</picture>

## 安装并接入 AI 应用

先装好 [uv](https://docs.astral.sh/uv/) 和 Git，不用自己克隆仓库。第一次启动时，`uvx` 会自动从 GitHub 下载这个 MCP 和它需要的 Python，可能要等半分钟。它在本机运行，通过 stdio 通信，所以应用必须能启动本机的 MCP 服务。

**Claude Code**：

```bash
claude mcp add seattle-food-health-inspect -- uvx --from "git+https://github.com/kumo-home/bay-area-food-health-inspect#subdirectory=seattle-food-health-inspect-mcp" seattle-food-health-inspect-mcp
```

**Claude Desktop、Cursor 等**：把 [examples/mcp-config.json](examples/mcp-config.json) 的内容加进应用的 MCP 设置，然后重启应用。应用找不到 `uvx` 时，把 `command` 改成 `command -v uvx` 输出的路径。

两个 MCP 都装时，把两段配置放进同一个 `mcpServers`：

```json
{
  "mcpServers": {
    "bay-area-food-health-inspect": {
      "command": "uvx",
      "args": ["--from", "git+https://github.com/kumo-home/bay-area-food-health-inspect#subdirectory=bay-area-food-health-inspect-mcp", "bay-area-food-health-inspect-mcp"]
    },
    "seattle-food-health-inspect": {
      "command": "uvx",
      "args": ["--from", "git+https://github.com/kumo-home/bay-area-food-health-inspect#subdirectory=seattle-food-health-inspect-mcp", "seattle-food-health-inspect-mcp"]
    }
  }
}
```

### 从源码运行

改代码时用这种方式。需要 Python 3.11+ 和 uv。先克隆仓库，保留完整的目录结构，再在 `seattle-food-health-inspect-mcp/` 目录运行：

```bash
uv sync --locked
uv run --locked pytest -q  # 离线验证
uv run --locked seattle-food-health-inspect lookup "DIN TAI FUNG" --city Seattle  # 联网试查一家店
```

## 工具

工具名称和参数与[湾区 MCP](../bay-area-food-health-inspect-mcp/README.md#工具) 相同，下面只列不同的地方：

- `lookup_restaurant` 和 `search_restaurants` 没有给城市或县时，按店名搜全部四个县。Pierce 的网站打开一家店最多要半分钟左右，写明城市会快很多。
- Bothell、Auburn 等跨县的城市会同时查两个县。
- `list_recent_problem_inspections` 只覆盖 King，列出关停和 RED 扣分满 35 的检查。35 是本工具定的线，不是县里的标准。其他三个县不能按日期列出。
- 问到湾区的城市时返回 `unsupported_county`，并提示改用湾区 MCP。

## 如何解释结果

- **四个县都没有黄牌，分数和扣分也不能跨县比较。**
- `penalty_points`、`red_points` 是扣分，0 最好。King 两项都有，Snohomish 只有总扣分，Pierce 只有最近一次的 `red_points`。
- `score` 只有 Kitsap 有，满分 100。被关停的那次检查也可能有 80 分左右。
- `result` 的 `unsatisfactory` 在 King 表示至少一项 RED 违规，约占例行检查的三成；在 Pierce 表示县里要求复查。Snohomish 不公布结论，一律是 `unknown`；Kitsap 只标出关停。
- `violations=null` 表示查不到，不等于没有违规，Pierce 都是这样。
- `rating` 是县里对这家店当前的评级，不属于某一次检查。
- `program` 是 Snohomish 的部门，比如超市的 Deli、Bakery，各自单独检查。
- 历史关停不代表当前仍关停，查不到记录也不代表没有违规。

`match_level`、`latest`、`source_links` 等通用字段的读法见[湾区 MCP 的说明](../bay-area-food-health-inspect-mcp/README.md#如何解释结果)，各县细节见 [skill 的县说明](../skills/restaurant-health-inspection/references/counties/)。

## 缓存与配置

默认缓存位于 `~/.cache/seattle-food-health-inspect-mcp/cache.sqlite3`，和湾区 MCP 分开。环境变量与[湾区 MCP](../bay-area-food-health-inspect-mcp/README.md#缓存与配置) 相同。

## 开发与测试

```bash
uv run --locked pytest
uv run --locked ruff check . ../mcp-common && uv run --locked ruff format --check . ../mcp-common
uv run --locked python scripts/verify_live.py --sample-size 1  # 联网，每县查一次 Starbucks
```

查询逻辑在 `../skills/restaurant-health-inspection/scripts/bayarea_health/`，两个 MCP 共用的部分在 `../mcp-common/`，这里只有县的范围和给 AI 的说明。
