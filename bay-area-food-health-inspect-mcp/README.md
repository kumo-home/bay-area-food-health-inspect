# Bay Area Food Health Inspect MCP

让 Claude、Cursor 等支持 MCP 的 AI 应用查湾区餐厅的官方卫生检查记录。支持 **Santa Clara、Alameda（不含 Berkeley 市）、San Francisco、San Mateo、Marin、Contra Costa** 六个县，在本机运行，不需要 API Key。

查西雅图地区请装[西雅图 MCP](../seattle-food-health-inspect-mcp/README.md)。两个 MCP 互相独立，可以只装一个，也可以都装。

## 能做什么

接入后直接提问，AI 会自己选用下面的[工具](#工具)：

| 你可以问 | 用到的工具 |
|---|---|
| Milpitas 的 Koi Palace 最近几次卫生检查怎么样？ | `lookup_restaurant` |
| 46875 Warm Springs Blvd, Fremont 有哪些店？ | `search_restaurants` |
| 这家店更早的检查记录呢？ | `get_restaurant_health` |
| San Jose 最近两周哪些店被黄牌或关停？ | `list_recent_problem_inspections` |
| Alameda 的数据更新到什么时候？ | `get_data_coverage` |

所有工具都是只读的，结果附官方来源链接。它只给出 PDF 报告的链接，不下载或解读 PDF。需要逐条讲解报告时，请用 [skill 版](../skills/restaurant-health-inspection/README.md)。

## 工作原理

AI 应用在本机启动这个服务并调用工具，服务再去查各县的官方数据，结果会缓存一小时。

### 架构图

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg">
  <img alt="MCP 架构图：AI agent 通过本机 MCP 服务调用共享的查询核心，访问六个县的官方数据" src="assets/architecture-light.svg">
</picture>

### 工作流图

以默认工具 `lookup_restaurant` 为例。其他工具的过程相同，只是调用的查询函数不同。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/workflow-dark.svg">
  <img alt="MCP 工作流图：检查参数，确定县，查缓存或官网，返回结构化结果" src="assets/workflow-light.svg">
</picture>

查询逻辑和 skill 共用同一份核心代码 `bayarea_health`，位于 `../skills/restaurant-health-inspection/scripts/bayarea_health/`。和西雅图 MCP 相同的部分（参数检查、输出格式、缓存设置、命令行）在 `../mcp-common/`。本项目不依赖上级目录的 Timeline、Places 缓存、`.env` 或 Google API Key。

## 安装并接入 AI 应用

先装好 [uv](https://docs.astral.sh/uv/)，不用克隆仓库。第一次启动时，`uvx` 会自动下载这个 MCP 和它需要的 Python。

这个 MCP 在本机运行，通过 stdio 通信，所以应用必须能启动本机的 MCP 服务。只能连接远程 MCP 的平台（比如 ChatGPT）目前还不能直接接入。

**Claude Code**：

```bash
claude mcp add bay-area-food-health-inspect -- uvx bay-area-food-health-inspect-mcp
```

**Claude Desktop、Cursor 等**：把下面的配置加进应用的 MCP 设置，然后重启应用。其他能启动本机 MCP 的应用一般也用这份配置，但还没有逐个实测。应用找不到 `uvx` 时，把 `command` 改成 `command -v uvx` 输出的路径。同样的内容也在 [examples/mcp-config.json](examples/mcp-config.json)。

```json
{
  "mcpServers": {
    "bay-area-food-health-inspect": {
      "command": "uvx",
      "args": ["bay-area-food-health-inspect-mcp"]
    }
  }
}
```

接入后可以这样试：“查一下 Fremont 的 Gourmet House 最近几次卫生检查，说明严重违规和后续复查，并给出官方来源。”

服务由应用自动启动。手动运行启动命令时，它会一直等待输入，不显示提示，这是正常的。

## 工具

| 工具 | 参数 | 返回 |
|---|---|---|
| `lookup_restaurant` | `name` / `address`（至少一个），可选 `city` / `county` / `max_facilities` / `history_limit` | **默认入口**：每县默认最多 5 家，每家最近 5 次检查和 `source_links`（两项均可调至 20）。地址可以是带城市的完整地址；没有城市和县时搜六县。`match_level` 说明认店有多可靠 |
| `search_restaurants` | `query` / `address`（至少一个），可选 `city` / `jurisdiction` / `limit` | 候选门店（不含历史），最像的在前，`match` 写明店名、地址、单元、城市哪项对得上。与 `lookup_restaurant` 一样，无店名时需地址加城市或具体县 |
| `get_restaurant_health` | `restaurant_id`，可选 `history_limit` | 按日期倒序的检查、牌照结果、分数（仅 Santa Clara）、违规明细、`source_links` |
| `get_data_coverage` | 可选 `jurisdiction` | 每个县的 feed 日期、检查日期范围、门户链接、数据能力说明 |
| `list_recent_problem_inspections` | 可选 `county` / `city` / `days` / `include_passes` | 一段时间内各县的黄牌/红牌/关停检查（Contra Costa 不支持按日期列出） |

全部工具声明为只读，输入有类型校验，输出是结构化 JSON。输出字段与 skill 的 `health_lookup.py` 一致（`candidates`、`official_id`、`county`、`date`、`report_url`…），各县特有字段原样透传。

> 0.1 → 0.2 的变化：`search_restaurants` 返回 `candidates`（原 `restaurants`），门店字段改为 `official_id` / `county`（原 `official_business_id` / `jurisdiction`），检查日期为 `date`（原 `inspection_date`），未支持地区状态为 `unsupported_county`（原 `unsupported_jurisdiction`）。

> 0.2 → 0.3 的变化：内部拆出和西雅图 MCP 共用的代码，工具和查询范围不变。问到西雅图地区时，会提示改用西雅图 MCP。

## 如何解释结果

- `pass` = 绿牌，`conditional_pass` = 黄牌，`closure` = 红牌/关停，`unknown` 保留原代码。这些都是**该次检查**的结果。
- 只有 Santa Clara 公布分数；其他县 `score` 为 `null`，不能编造分数。不生成跨县“卫生总分”。
- 检查日期精度为天。同一天多次检查无法确定先后。
- `violations=null` / `critical_violation_count=null` 表示数据不可用或不完整；空数组仅表示 feed 里没有对应行。
- `not_found`、`no_inspections`、`unsupported_county`、`unknown_city`、`source_unavailable` 分别表示未匹配、时间窗内无检查、不在支持范围（附 `where_to_look`）、城市不在路由表（不会去猜县）、来源故障。
- `match_level`：`confirmed` 店名和地址都对上；`named` 店名对上，没给地址；`address` 只给了地址；`candidates` 有对不上的地方，只列候选、不取历史，确认后再用 `get_restaurant_health` 查。
- `latest` 分别给出最近一次检查、最近有牌色、最近有分数的日期。同一天结果不同时 `result` 为 `null`，见 `same_day_results`。
- `violations_complete=false` 表示违规没列全。
- 多个 `facilities` 表示多个门店/许可证（分店、商场里的多个柜台）：按地址挑，或分别说明。
- `source_links` 给出可用的官方来源，不一定每次检查都有单独链接。Santa Clara 和 Contra Costa 可返回逐次 PDF，San Mateo 和 Marin 是门店页或门店数据，SF 是门户搜索，Alameda 是门户页。MCP 不下载或解析 PDF。
- 历史关停不代表当前仍关停，历史绿牌也不保证当前状况。
- 各县细节和坑见 skill 的 `references/counties/<县>.md`。

## 缓存与配置

默认 SQLite 缓存位于 `~/.cache/bay-area-food-health-inspect-mcp/cache.sqlite3`（缓存所有县）。相同请求在一小时内复用缓存；到期后访问官方来源。来源失败时最多使用七天内的缓存，并标记 `cache_status=stale`。损坏的缓存条目会被忽略并重新联网。

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `FOOD_HEALTH_INSPECT_CACHE_PATH` | 见上文 | 缓存路径 |
| `FOOD_HEALTH_INSPECT_CACHE_TTL_SECONDS` | `3600` | 有效期；`0` 表示每次尝试联网 |
| `FOOD_HEALTH_INSPECT_MAX_STALE_SECONDS` | `604800` | 允许降级使用的缓存最大年龄 |
| `FOOD_HEALTH_INSPECT_TIMEOUT_SECONDS` | `15` | 每次 HTTP 请求超时 |

`.env.example` 仅作为模板；程序不自动加载 `.env`。

## 开发与测试

### 从源码运行

改代码时用这种方式。需要 Python 3.11+ 和 uv。先克隆仓库，并保留完整仓库的目录结构。本文命令均在 `bay-area-food-health-inspect-mcp/` 目录运行。首次安装、目录改名或版本升级后先同步，避免旧环境找不到新包：

```bash
uv sync --locked
uv run --locked bay-area-food-health-inspect --help
uv run --locked pytest -q tests/test_mcp.py
```

最后一条离线验证工具列表、结构化输出和真实 stdio 子进程。以下为可选联网示例，直接调用配套 CLI，不经过 MCP 协议：

```bash
uv run --locked bay-area-food-health-inspect --cache-path .cache/cache.sqlite3 coverage
uv run --locked bay-area-food-health-inspect --cache-path .cache/cache.sqlite3 lookup "DIN TAI FUNG" --city "Santa Clara"
uv run --locked bay-area-food-health-inspect --cache-path .cache/cache.sqlite3 search --city Fremont --address "46875 Warm Springs Blvd"
uv run --locked bay-area-food-health-inspect --cache-path .cache/cache.sqlite3 health scc:PR0300002 --history-limit 5
```

MCP 和 CLI 用 `truststore` 按操作系统的证书库验证 HTTPS，避免 uv 自带的 Python 在 macOS 上验证部分县网站时报 `CERTIFICATE_VERIFY_FAILED`。

`uv sync` 以可编辑方式安装：共享核心和 `mcp-common` 通过 `dev-mode-dirs` 直接从原目录加载，改了不需要重装。打 wheel（`uv build`）时 `hatch_build.py` 会把两者复制进包里，所以 wheel 可以单独分发。上面的 ID 仅示范格式。

要让 AI 应用用你改过的源码，把启动命令换成 `uv run --locked --directory /absolute/path/to/bay-area-food-health-inspect-mcp bay-area-food-health-inspect-mcp`。

### 测试

```bash
uv run --locked pytest                     # MCP：服务层、缓存、真实 stdio 传输（离线）
uv run --locked ruff check . ../mcp-common && uv run --locked ruff format --check . ../mcp-common
python3 -m unittest discover -s ../skills/restaurant-health-inspection/tests
```

改了 `bayarea_health` 要跑 skill 和两个 MCP 的测试，改了 `mcp-common` 要跑两个 MCP 的测试。README 里的图由 [docs/diagrams/build.py](../docs/diagrams/build.py) 生成，要改图就改这个脚本再运行。默认测试全部离线，使用合成数据。

联网验证（只读访问六个县的官方公开数据，每县查一次 Starbucks）：

```bash
uv run --locked python scripts/verify_live.py --sample-size 1
```

结果写入本地忽略的 `.cache/live-verification.json`。

### 发布新版本

1. 改 `pyproject.toml` 里的 `version`，运行 `uv lock`，提交并推送到 `main`。
2. 打标签并推送，标签里的版本号要和 `pyproject.toml` 一致：`git tag bay-area-v0.3.0 && git push origin bay-area-v0.3.0`。西雅图 MCP 的标签以 `seattle-v` 开头。

[publish.yml](../.github/workflows/publish.yml) 会测试、打包、发布到 PyPI，再生成 GitHub Release。发布过的版本号不能再用。
