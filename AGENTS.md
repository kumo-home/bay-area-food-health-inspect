# AGENTS.md — 项目协作说明

本文件面向协同开发此仓库的 AI Agents 与开发者，说明项目结构、密钥与隐私红线、以及当前进度。

## 1. 安全与隐私红线（必读）

- **禁止提交敏感文件**：`.env`（含 `GOOGLE_MAPS_API_KEY`）、`Timeline.json`（个人位置历史）、`data/`（导出与缓存的个人地点数据）均已在 `.gitignore` 中忽略。唯一例外是 `data/benchmark/`：脱敏后的 benchmark 数据（公开店名/地址/官方记录，无到访时间和坐标），需要提交；往里加文件前确认不含个人字段。任何提交前请检查 `git status` / `git diff`。
- **禁止硬编码密钥**：代码中只能通过环境变量（`os.environ.get("GOOGLE_MAPS_API_KEY")`）或读取 `.env` 获取密钥；需要新增配置项时，同步更新 `.env.example` 模板。
- **不要直接全文读取 `Timeline.json`**：该文件约 9.2 MB（15,720 条记录），直接读入会严重占用上下文。如需探索结构，请用 `python3` / `jq` 做统计或抽样。
- **保护 API 免费额度**：`scripts/resolve_places.py` 调用 Places API (New) 的 `Place Details Pro` 档位（每月免费 5,000 次）。改动字段掩码 `FIELDS` 前请确认不要无意引入 Enterprise 档字段（如 `rating`、`userRatingCount`、`regularOpeningHours`、`nationalPhoneNumber` 等，免费额度仅 1,000 次/月）。调用前先用 `--dry-run` 或 `--limit` 验证，并保留 `data/places_cache.json` 缓存逻辑。

## 2. 目录结构与文件说明

- `docs/research.md`：湾区各县（Santa Clara、Alameda/Fremont、San Francisco、San Mateo、Contra Costa）卫生检查数据源、API 及评分规则调研。
- `skills/restaurant-health-inspection/`：卫生检查 Claude skill。通用 `SKILL.md` + `references/counties/<县>.md` + `scripts/bayarea_health/adapters/<县>.py`；加县时三处一起加，并跑 `python3 -m unittest discover -s tests`。skill 目录里不得放任何个人数据。
- `skills/restaurant-health-inspection/scripts/bayarea_health/`：**skill 和 MCP 共用的查询核心**（各县 adapters、缓存/HTTP、CalCode 对照、`service.py` 统一查询 API），纯标准库。认店走 `service.find`（规则在 `match.py`），`service.search` 是给 `webapp/` 用的单次字面查询。skill 的 `health_lookup.py` 和 `bay-area-food-health-inspect-mcp` 都只是它的外壳，查询逻辑只改这里。
- `bay-area-food-health-inspect-mcp/`：MCP 服务器，打包时把 `bayarea_health` 一起装进去（见其 `pyproject.toml`），改完核心要同时跑 skill 和 MCP 两边的测试。
- `tools/timeline-restaurants/`：和 skill/MCP 代码无关的外围工具。`timeline_restaurants.py` 支持 iPhone / Android / 旧版 Takeout 三种时间线格式 → 餐厅 CSV；`query_with_skill.py`、`query_with_mcp.py` 是两种批量查询示例（Contra Costa 一律跳过）。输出默认写 `data/`。
- `webapp/`：完整的地图网页项目，取代 `tools/health-map/`。`src/` 是 React 前端，改完要在 `webapp/` 里跑 `npm run build`（`dist/` 不进 git）；`server/` 是只用标准库的本机服务。时间线和收藏列表只在浏览器里解析（`src/lib/timeline.ts`、`src/lib/saved.ts`），不得上传；规则要和 `timeline_restaurants.py` 一致，两边共用样例 `tests/visit_cases.json`。去过哪家店由用户从附近的店里选（`src/lib/match.ts`），全在浏览器里算，不需要 Google；Google 查店名只是可选项，不点就不能发请求。店名匹配在 `server/matching.py`，同一地址只有别的名字时只列候选，不能自动认定。
- 地图的网址在子路径 `/sf-bay-area/`，`/` 是 `webapp/landing/` 的提示页。改路径要同时改 `webapp/vite.config.ts`、`webapp/server/server.py` 的 `BASE` 和 `vercel.json`。
- `tools/health-map/`：只在本机运行的卫生检查地图网页（近期黄/红牌、去过的餐厅）。查询走 `bayarea_health`，时间线解析走 `tools/timeline-restaurants/`。`estimate.py` 给没有官方分数的县算估算分，显示时必须带 ≈ 并和官方分数分开。
- `scripts/extract_visits.py`：离线筛选 `Timeline.json` 中的湾区饭点停留，输出 `data/candidates.csv`。
- `scripts/resolve_places.py`：读取 `.env` 中的 `GOOGLE_MAPS_API_KEY`，调用 Places API (New) 解析 `place_id` 并筛选餐饮类，结果缓存至 `data/places_cache.json`，输出 `data/restaurants.csv` 与 `data/places_resolved.csv`。
- `.env` / `.env.example`：本地环境变量与模板。

## 3. 当前进度与下一步

- [x] 完成湾区卫生数据源调研（`docs/research.md`）
- [x] 完成 `Timeline.json` 离线粗筛（`data/candidates.csv`，共 160 个候选地点）
- [x] 完成 `resolve_places.py` 编写与 `--dry-run` 测试（尚未实际联网跑全量）
- [ ] 在本地有外网的终端跑通 `python3 scripts/resolve_places.py`，生成 `data/restaurants.csv`
- [ ] 接入 Santa Clara（Socrata `data.sccgov.org`）与 Alameda/Fremont（ArcGIS `data.acgov.org`）卫生检查数据，按店名 + 地址/坐标与常去餐厅匹配并展示
