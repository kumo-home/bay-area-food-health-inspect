# 任务：复核 `data/benchmark/review_queue.json` 并输出真值标注

你正在协助构建湾区餐厅卫生检查 Benchmark 的标准真值表（Ground Truth）。

## 输入文件
- `data/benchmark/review_queue.json`：由预标注脚本筛出的歧义（`NEEDS_REVIEW_AMBIGUOUS`）或未命中（`NEEDS_REVIEW_MISMATCH`）餐厅。
- 如需补查某个 `name_mismatch` 样本，可以调用：
  ```bash
  python3 skills/restaurant-health-inspection/scripts/health_lookup.py search --county <county> --city "<city>" --address "<street>"
  ```
  或去掉店名后缀/括号/中文别名后重试。**严禁对 `contra_costa` 做批量循环查询**。

## 判定标准
对队列中的每一条 `case_id`，判断哪个官方候选 `restaurant_id` 是真正的同一家门店：
1. **门牌号优先**：先核对街道门牌号是否一致（注意同一 Plaza/商场可能有多个商户共用门牌号，此时必须结合店名/业态区分，宁可标 `NONE` 也不要张冠李戴）。
2. **注册名差异**：县卫生库常使用英文注册名、母公司名、去掉标点或加分店号（如 `MCDONALD'S RESTAURANT-898`），只要地址吻合且明显指向同一家店即算匹配。
3. **确实不在库里**：如果是已永久停业超过 2 年、非该县食品许可场所（如纯零售/未入库）、或确实查无匹配，填：
   - `expected_official_id`: `"NONE"`
   - `expected_status`: `"not_found"`
4. **`difficulty` 标签**：
   - `easy`：店名和地址都很直白
   - `name_mismatch`：Google 店名与官方注册名差异明显（中英文、缩写、母公司名等）
   - `shared_address`：同一门牌/商场内有多家餐饮商户，容易撞车
   - `unsupported`：不属于已支持县

## 输出格式
将结果写入 `data/benchmark/review_decisions.json`（严格 JSON 数组，不要包含注释或 markdown 代码块）：

```json
[
  {
    "case_id": "FP-012",
    "expected_official_id": "scc:PR0365387",
    "expected_status": "ok",
    "difficulty": "name_mismatch",
    "reviewer_notes": "地址一致，官方注册名为 KOI PALACE CUPERTINO"
  },
  {
    "case_id": "FP-045",
    "expected_official_id": "NONE",
    "expected_status": "not_found",
    "difficulty": "shared_address",
    "reviewer_notes": "该商场地址下有 6 家店，均非目标咖啡店"
  }
]
```

写完后运行以下命令合并并校验格式：
```bash
python3 benchmark/apply_reviews.py
```
