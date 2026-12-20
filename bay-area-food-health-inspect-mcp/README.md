# Restaurant Health MCP

查询湾区餐厅的官方卫生检查记录。支持 **Santa Clara、Alameda（不含 Berkeley 市）、San Francisco、San Mateo、Marin、Contra Costa** 六个县，提供本地 stdio MCP 和命令行入口。

查询逻辑和 Claude skill 共用同一份核心代码 `bayarea_health`（位于 `../skills/restaurant-health-inspection/scripts/bayarea_health/`）：各县适配器、缓存、CalCode 对照和统一查询 API 只维护一份，skill 的 `health_lookup.py` 和本 MCP 都只是外壳。本项目不依赖上级目录的 Timeline、Places 缓存、`.env` 或 Google API Key。

## 安装与命令行验证

需要 Python 3.11+ 和 [uv](https://docs.astral.sh/uv/)。请保留完整仓库的目录结构。本文命令均在 `bay-area-food-health-inspect-mcp/` 目录运行。首次安装、目录改名或版本升级后先同步，避免旧环境找不到新包：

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

`uv sync` 以可编辑方式安装：共享核心通过 `dev-mode-dirs` 直接从 skill 目录加载，改核心代码不需要重装。打 wheel（`uv build`）时 `hatch_build.py` 会把核心复制进包里，所以 wheel 可以单独分发。上面的 ID 仅示范格式。

## 连接 MCP 客户端

服务端启动命令（由 MCP 客户端调用，手动执行会等待标准输入，不会出现交互提示）：

```bash
uv run --locked bay-area-food-health-inspect-mcp
```

客户端配置示例见 [examples/mcp-config.json](examples/mcp-config.json)。将其中两处绝对路径替换成你本地的项目路径。`uv` 不在客户端的 PATH 中时，也需要使用其绝对路径。

```json
{
  "mcpServers": {
    "bay-area-food-health-inspect": {
      "command": "uv",
      "args": ["run", "--locked", "--directory", "/absolute/path/to/bay-area-food-health-inspect-mcp", "bay-area-food-health-inspect-mcp"],
      "env": {
        "FOOD_HEALTH_INSPECT_CACHE_PATH": "/absolute/path/to/bay-area-food-health-inspect-mcp/.cache/cache.sqlite3"
      }
    }
  }
}
```

## 工具

| 工具 | 参数 | 返回 |
|---|---|---|
| `lookup_restaurant` | `name` / `address`（至少一个），可选 `city` / `county` / `max_facilities` / `history_limit` | **默认入口**：每县默认最多 5 家，每家最近 5 次检查和 `source_links`（两项均可调至 20）。没有城市和县时按店名搜六县 |
| `search_restaurants` | `query` / `address`（至少一个），可选 `city` / `jurisdiction` / `limit` | 候选门店（不含历史）。与 `lookup_restaurant` 一样，无店名时需地址加城市或具体县 |
| `get_restaurant_health` | `restaurant_id`，可选 `history_limit` | 按日期倒序的检查、牌照结果、分数（仅 Santa Clara）、违规明细、`source_links` |
| `get_data_coverage` | 可选 `jurisdiction` | 每个县的 feed 日期、检查日期范围、门户链接、数据能力说明 |
| `list_recent_problem_inspections` | 可选 `county` / `city` / `days` / `include_passes` | 一段时间内各县的黄牌/红牌/关停检查（Contra Costa 不支持按日期列出） |

全部工具声明为只读，输入有类型校验，输出是结构化 JSON。输出字段与 skill 的 `health_lookup.py` 一致（`candidates`、`official_id`、`county`、`date`、`report_url`…），各县特有字段原样透传。

> 0.1 → 0.2 的变化：`search_restaurants` 返回 `candidates`（原 `restaurants`），门店字段改为 `official_id` / `county`（原 `official_business_id` / `jurisdiction`），检查日期为 `date`（原 `inspection_date`），未支持地区状态为 `unsupported_county`（原 `unsupported_jurisdiction`）。

推荐提问：“查一下 Fremont 的 Gourmet House 最近几次卫生检查，说明严重违规和后续复查，并给出官方来源。”

## 如何解释结果

- `pass` = 绿牌，`conditional_pass` = 黄牌，`closure` = 红牌/关停，`unknown` 保留原代码。这些都是**该次检查**的结果。
- 只有 Santa Clara 公布分数；其他县 `score` 为 `null`，不能编造分数。不生成跨县“卫生总分”。
- 检查日期精度为天。同一天多次检查无法确定先后。
- `violations=null` / `critical_violation_count=null` 表示数据不可用或不完整；空数组仅表示 feed 里没有对应行。
- `not_found`、`no_inspections`、`unsupported_county`、`unknown_city`、`source_unavailable` 分别表示未匹配、时间窗内无检查、不在支持范围（附 `where_to_look`）、城市不在路由表（不会去猜县）、来源故障。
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

```bash
uv run --locked pytest                     # MCP：服务层、缓存、真实 stdio 传输（离线）
uv run --locked ruff check . && uv run --locked ruff format --check .
python3 -m unittest discover -s ../skills/restaurant-health-inspection/tests
```

改了 `bayarea_health` 要两边测试都跑。默认测试全部离线，使用合成数据。

联网验证（只读访问六个县的官方公开数据，每县查一次 Starbucks）：

```bash
uv run --locked python scripts/verify_live.py --sample-size 1
```

结果写入本地忽略的 `.cache/live-verification.json`。
