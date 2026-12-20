# Timeline → 去过的餐厅 → 卫生检查

从 Google Maps 时间线导出文件中筛选餐厅，再任选 **Skill 命令行**或 **MCP stdio 客户端**批量查卫生检查，输出同一种汇总表。本文命令均从**仓库根目录**执行。时间线解析和 Skill 示例只用 Python 标准库；MCP 示例需先[安装 MCP](../../README.md#安装-mcp)。

```
Timeline.json ──timeline_restaurants.py──▶ data/timeline_restaurants.csv
                                              │
                    ┌─────────────────────────┴─────────────────────────┐
          query_with_skill.py                                  query_with_mcp.py
   （调用 skill 的 health_lookup.py）              （作为 MCP 客户端调用 lookup_restaurant）
                    └──────────────▶ data/health_summary_*.md / .csv ◀──┘
```

> ⚠️ 时间线和输出表都是个人位置数据，默认都写在 `data/`（已被 `.gitignore` 忽略）。不要提交。

## 1. 导出时间线

| 来源 | 怎么导出 | 本工具识别为 |
|---|---|---|
| iPhone | Google Maps → 头像 → 设置 → 个人内容 → 导出时间线数据 | `ios`（顶层数组，`placeID` + `geo:lat,lng`） |
| Android（2024 年起时间线存在手机上） | 系统设置 → 位置信息 → 位置信息服务 → 时间线 → 导出时间线数据 | `android`（`semanticSegments`） |
| 旧版 Google Takeout | takeout.google.com 导出“位置记录” | `takeout`（`Semantic Location History/` 目录，自带店名和地址） |

## 2. 筛出餐厅

```bash
# 先看看会查多少个地点（不调用 API）
python3 tools/timeline-restaurants/timeline_restaurants.py Timeline.json --dry-run
```

需要调用 Google Places API (New) 时，执行 `test -e .env || cp .env.example .env`，在本地 `.env` 填写 `GOOGLE_MAPS_API_KEY`，或设置同名环境变量。未缓存的地点会向 Google 发送 place ID，可能计费。确认额度后再试跑：

```bash
python3 tools/timeline-restaurants/timeline_restaurants.py Timeline.json --limit 5
```

`--limit 5` 限制新增 API 请求的地点数，不限制已有缓存参与筛选。全量运行时移除该选项；只用本地缓存则加 `--no-api`。旧版 Takeout 可将 `Timeline.json` 换成 `"Semantic Location History"`；无类型数据时会保留所有有名称的地点，需自行确认是否为餐厅。

规则：
- 去掉 Home / Work 标记的地点和湾区以外的地点（`--region all` 不限地区），停留不到 15 分钟的不算（`--min-minutes`）。
- `--since 2025-01-01` / `--until`：只看某段时间。
- `--exclude-near-work 300`：公司 300 米内的停留也去掉（公司食堂、楼下咖啡店）。
- iPhone / Android 格式只有 placeId，没有店名，所以要用 Google Places API (New) 查店名、地址和类型（`.env` 里的 `GOOGLE_MAPS_API_KEY`）。只用 Pro 档字段，结果缓存在 `data/places_cache.json`（和 `scripts/resolve_places.py` 共用），重复运行不会重复计费。
- 按 Places 的 `primaryType` 判断是不是餐饮（商场、超市虽然带 `food` 类型也不算）。商场里具体是哪家店要靠 GPS 推测，见 `scripts/refine_in_mall.py`。
- `--public`：去掉到访次数、日期和坐标，只留店名、地址这类公开信息。
- `--all-out data/all_places.csv`：把没被判成餐厅的地点也存一份，方便人工检查。

输出 `data/timeline_restaurants.csv` 的主要列：`name, street, city, address, primary_type, visits, first_visit, last_visit, place_id, maps_url`。

## 3a. 用 skill 查

```bash
python3 tools/timeline-restaurants/query_with_skill.py data/timeline_restaurants.csv --limit 5
# -> data/health_summary_skill.md / .csv
```

每家店调用一次 `health_lookup.py lookup --name … --city … --address …`，按门牌号挑出对应的门店，汇总最近一次检查、牌子、分数（仅 Santa Clara）、近几次黄牌/红牌次数和官方链接。

在 Claude Code 里（skill 已链接到 `.claude/skills/`），也可以直接让 Claude 来做，回答会更详细：

> 读 data/timeline_restaurants.csv，按到访次数取前 5 家，用 restaurant-health-inspection skill 逐家查最近的卫生检查，每家写清最近的牌子、严重违规和官方链接。

## 3b. 用 MCP 查

```bash
uv run --locked --project bay-area-food-health-inspect-mcp python tools/timeline-restaurants/query_with_mcp.py data/timeline_restaurants.csv --limit 5
# -> data/health_summary_mcp.md / .csv
```

脚本自己当 MCP 客户端：通过 stdio 启动 `bay_area_food_health_inspect_mcp`，`list_tools` 后对每家店 `call_tool("lookup_restaurant", {name, city, address})`，读 `structured_content`。输出和 skill 版完全同格式，可以直接 `diff`。

在 Claude Desktop 等 MCP 客户端里（配置见 `bay-area-food-health-inspect-mcp/README.md`），可以这样问：

> 这是我常去的几家店：Example Noodle House（San Jose, 1234 Example Ave）……请用 lookup_restaurant 逐家查最近的卫生检查，列出牌子、严重违规和官方链接。

## 注意

- **两种入口都跳过缺少 `city` 的行**，在汇总表标为 `skipped`。请补齐城市再查，以免按店名跨六县查询。`--limit` 按输入行计数，包含跳过的行。
- **Contra Costa 的店会被跳过。** 它的网站要求机器人不要爬取，约定只能一次问一家。表里会给出官方查询页，想看哪家就单独问。
- 名字对不上（官方登记名和招牌不同）或者同名分店门牌号都对不上时，备注会写“需要人工确认”。这时用 skill / MCP 单独查，或者只按地址搜。
- 结果只反映公开数据里的历史检查，不代表现在的状况。

## 测试

```bash
python3 -m unittest discover -s tools/timeline-restaurants/tests
```

全部离线，使用三种格式的合成时间线和合成检查结果，不读取你的真实数据。
