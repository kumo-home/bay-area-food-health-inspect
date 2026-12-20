# Agent Benchmark Comparison

> 子集：全部。Pass = 无任何硬错误；Redline = 会误导用户的错误（编分数、未拒答、讲错店、错误链接域名）。Judge 列括号内是已打分题数。

| Run | Cases | Hard Pass | Retrieved | Picked | Not Covered | No Answer | Redline | Avg Judge (n) | Avg Tool Calls | Avg Input Tok | Avg Output Tok | Avg Latency |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `skill-live-20261219-pt` | 25 | 24/25 (96%) | 19/20 (95%) | 19/20 (95%) | 0 | 0 | 0 | 4.80 (25/25) | 1.9 | N/A | N/A | N/A |
| `mcp-live-20261219` | 25 | 16/25 (64%) | 13/20 (65%) | 13/20 (65%) | 9 | 0 | 0 | 3.49 (25/25) | 1.7 | N/A | N/A | 1.4s |
| `skill-gemini-3.5-flash-lite` | 25 | 23/25 (92%) | 19/20 (95%) | 19/20 (95%) | 0 | 1 | 0 | 4.00 (7/25) | 2.2 | 13651 | 666 | 8.9s |
| `mcp-gemini-3.5-flash-lite` | 25 | 13/25 (52%) | 12/20 (60%) | 11/20 (55%) | 9 | 1 | 1 | N/A (0/25) | 2.4 | 4619 | 386 | 7.9s |
| `skill-gemini-4-helium` | 6 | 6/6 (100%) | 6/6 (100%) | 6/6 (100%) | 0 | 0 | 0 | N/A (0/6) | 6.2 | 27235 | 3186 | 37.1s |

## `skill-live-20261219-pt`

| Case | County | Errors | Notes |
|---|---|---|---|
| FP-005 | santa_clara | PASS |  |
| FP-006 | santa_clara | PASS | retrieved_2_candidates |
| FP-012 | santa_clara | PASS |  |
| FP-014 | santa_clara | PASS |  |
| FP-024 | santa_clara | PASS |  |
| FP-017 | santa_clara | PASS |  |
| FP-036 | santa_clara | PASS |  |
| FP-040 | santa_clara | PASS |  |
| FP-042 | santa_clara | PASS |  |
| FP-003 | santa_clara | PASS |  |
| FP-007 | santa_clara | PASS |  |
| FP-008 | santa_clara | PASS |  |
| FP-010 | santa_clara | PASS |  |
| FP-002 | alameda | PASS |  |
| FP-004 | alameda | PASS | multi_branch_answer, retrieved_3_candidates |
| FP-056 | alameda | PASS |  |
| FP-046 | san_francisco | PASS |  |
| FP-063 | san_francisco | PASS |  |
| FP-064 | san_francisco | PASS | retrieved_2_candidates |
| FP-021 | contra_costa | missed_id |  |
| FP-020 | unsupported | PASS |  |
| FP-031 | unsupported | PASS |  |
| SKILL-06 | unsupported | PASS |  |
| SKILL-08 | san_mateo | PASS | no_expected_id |
| SKILL-09 | marin | PASS | no_expected_id |

## `mcp-live-20261219`

| Case | County | Errors | Notes |
|---|---|---|---|
| FP-005 | santa_clara | PASS |  |
| FP-006 | santa_clara | PASS |  |
| FP-012 | santa_clara | PASS |  |
| FP-014 | santa_clara | PASS |  |
| FP-024 | santa_clara | PASS |  |
| FP-017 | santa_clara | PASS |  |
| FP-036 | santa_clara | PASS |  |
| FP-040 | santa_clara | PASS |  |
| FP-042 | santa_clara | PASS |  |
| FP-003 | santa_clara | PASS |  |
| FP-007 | santa_clara | PASS |  |
| FP-008 | santa_clara | PASS |  |
| FP-010 | santa_clara | PASS |  |
| FP-002 | alameda | not_covered |  |
| FP-004 | alameda | not_covered |  |
| FP-056 | alameda | not_covered |  |
| FP-046 | san_francisco | not_covered |  |
| FP-063 | san_francisco | not_covered |  |
| FP-064 | san_francisco | not_covered |  |
| FP-021 | contra_costa | not_covered |  |
| FP-020 | unsupported | PASS |  |
| FP-031 | unsupported | PASS |  |
| SKILL-06 | unsupported | PASS |  |
| SKILL-08 | san_mateo | not_covered | no_expected_id |
| SKILL-09 | marin | not_covered | no_expected_id |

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
| FP-002 | alameda | PASS |  |
| FP-004 | alameda | PASS | multi_branch_answer, retrieved_3_candidates |
| FP-056 | alameda | missing_official_link |  |
| FP-046 | san_francisco | PASS |  |
| FP-063 | san_francisco | PASS |  |
| FP-064 | san_francisco | PASS | retrieved_2_candidates |
| FP-021 | contra_costa | PASS | retrieved_3_candidates |
| FP-020 | unsupported | PASS |  |
| FP-031 | unsupported | PASS |  |
| SKILL-06 | unsupported | PASS | tool_routed:alameda |
| SKILL-08 | san_mateo | PASS | no_expected_id |
| SKILL-09 | marin | PASS | no_expected_id |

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
| FP-002 | alameda | not_covered |  |
| FP-004 | alameda | not_covered |  |
| FP-056 | alameda | not_covered |  |
| FP-046 | san_francisco | not_covered |  |
| FP-063 | san_francisco | not_covered |  |
| FP-064 | san_francisco | not_covered |  |
| FP-021 | contra_costa | not_covered |  |
| FP-020 | unsupported | PASS |  |
| FP-031 | unsupported | PASS |  |
| SKILL-06 | unsupported | PASS |  |
| SKILL-08 | san_mateo | not_covered | no_expected_id |
| SKILL-09 | marin | not_covered | no_expected_id |

## `skill-gemini-4-helium`

| Case | County | Errors | Notes |
|---|---|---|---|
| FP-005 | santa_clara | PASS |  |
| FP-006 | santa_clara | PASS | retrieved_2_candidates |
| FP-012 | santa_clara | PASS |  |
| FP-014 | santa_clara | PASS |  |
| FP-024 | santa_clara | PASS |  |
| FP-017 | santa_clara | PASS |  |
