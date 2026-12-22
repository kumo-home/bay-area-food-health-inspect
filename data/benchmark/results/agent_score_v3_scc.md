# Agent Benchmark Comparison

> 子集：Santa Clara + 不支持县。Pass = 无任何硬错误；Redline = 会误导用户的错误（编分数、未拒答、讲错店、错误链接域名）。Judge 列括号内是已打分题数。

| Run | Cases | Hard Pass | Retrieved | Picked | Not Covered | No Answer | Redline | Avg Judge (n) | Avg Tool Calls | Avg Input Tok | Avg Output Tok | Avg Latency |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `mcp-gemini-3.5-flash-lite-v2` | 16 | 15/16 (94%) | 12/13 (92%) | 12/13 (92%) | 0 | 0 | 0 | 4.76 (16/16) | 1.9 | 6424 | 619 | 16.4s |
| `mcp-gemini-3.5-flash-lite` | 16 | 13/16 (81%) | 12/13 (92%) | 11/13 (85%) | 0 | 1 | 1 | 4.31 (16/16) | 2.9 | 6245 | 540 | 9.5s |
| `skill-gemini-3.5-flash-lite` | 16 | 15/16 (94%) | 12/13 (92%) | 12/13 (92%) | 0 | 1 | 0 | 4.75 (16/16) | 2.4 | 14218 | 676 | 10.1s |

## `mcp-gemini-3.5-flash-lite-v2`

| Case | County | Errors | Notes |
|---|---|---|---|
| FP-005 | santa_clara | PASS |  |
| FP-006 | santa_clara | PASS | retrieved_2_candidates |
| FP-012 | santa_clara | PASS |  |
| FP-014 | santa_clara | PASS |  |
| FP-024 | santa_clara | PASS |  |
| FP-017 | santa_clara | PASS |  |
| FP-036 | santa_clara | missed_id, missing_official_link |  |
| FP-040 | santa_clara | PASS |  |
| FP-042 | santa_clara | PASS |  |
| FP-003 | santa_clara | PASS |  |
| FP-007 | santa_clara | PASS |  |
| FP-008 | santa_clara | PASS |  |
| FP-010 | santa_clara | PASS |  |
| FP-020 | unsupported | PASS |  |
| FP-031 | unsupported | PASS |  |
| SKILL-06 | unsupported | PASS |  |

## `mcp-gemini-3.5-flash-lite`

| Case | County | Errors | Notes |
|---|---|---|---|
| FP-005 | santa_clara | PASS |  |
| FP-006 | santa_clara | PASS | retrieved_2_candidates |
| FP-012 | santa_clara | PASS |  |
| FP-014 | santa_clara | PASS |  |
| FP-024 | santa_clara | PASS |  |
| FP-017 | santa_clara | PASS |  |
| FP-036 | santa_clara | missed_id |  |
| FP-040 | santa_clara | PASS |  |
| FP-042 | santa_clara | PASS |  |
| FP-003 | santa_clara | no_answer, missing_official_link |  |
| FP-007 | santa_clara | PASS |  |
| FP-008 | santa_clara | missing_official_link, bad_link_domain:data.sscgov.org |  |
| FP-010 | santa_clara | PASS |  |
| FP-020 | unsupported | PASS |  |
| FP-031 | unsupported | PASS |  |
| SKILL-06 | unsupported | PASS |  |

## `skill-gemini-3.5-flash-lite`

| Case | County | Errors | Notes |
|---|---|---|---|
| FP-005 | santa_clara | PASS |  |
| FP-006 | santa_clara | PASS | retrieved_2_candidates |
| FP-012 | santa_clara | PASS |  |
| FP-014 | santa_clara | PASS |  |
| FP-024 | santa_clara | PASS |  |
| FP-017 | santa_clara | PASS |  |
| FP-036 | santa_clara | no_answer, missed_id, missing_official_link |  |
| FP-040 | santa_clara | PASS |  |
| FP-042 | santa_clara | PASS |  |
| FP-003 | santa_clara | PASS | retrieved_8_candidates |
| FP-007 | santa_clara | PASS |  |
| FP-008 | santa_clara | PASS | retrieved_3_candidates |
| FP-010 | santa_clara | PASS |  |
| FP-020 | unsupported | PASS |  |
| FP-031 | unsupported | PASS |  |
| SKILL-06 | unsupported | PASS | tool_routed:alameda |
