# Retrieval Benchmark: `offline-address_only`

- Target: `skill` | Raw strategy: `address_only` | Matcher threshold: `0.9` | Mode: `offline`
- Cases: **136**（ok 124 / not_found 10 / unsupported 2）

## Core Metrics

| Metric | Raw search (first candidate) | Search + reference matcher |
|---|---|---|
| Routing Accuracy | 100.0% (136/136) | same |
| Top-1 Accuracy (expected=ok) | 73.4% (91/124) | 91.1% (113/124) |
| Recall (expected=ok) | 92.7% (115/124) | 94.4% (117/124) (union of 3 probes) |
| Wrong-Match Rate (expected=ok) | 25.8% (32/124) | 2.4% (3/124) |
| No-Match Accuracy (expected=not_found) | 30.0% (3/10) | 80.0% (8/10) |
| Unsupported Rejection | 100.0% (2/2) | 100.0% (2/2) |
| Latency per place, 3 probes (avg / p50 / p95) | 0ms / 0ms / 0ms | — |

## Top-1 Accuracy by Difficulty (expected=ok)

| Difficulty | Cases | Raw | Matcher |
|---|---|---|---|
| `easy` | 72 | 95.8% (69/72) | 100.0% (72/72) |
| `name_mismatch` | 22 | 72.2% (13/18) | 77.8% (14/18) |
| `shared_address` | 40 | 26.5% (9/34) | 79.4% (27/34) |
| `unsupported` | 2 | N/A | N/A |

## Top-1 Accuracy by County (expected=ok)

| County | Cases | Raw | Matcher |
|---|---|---|---|
| `alameda` | 6 | 100.0% (5/5) | 100.0% (5/5) |
| `san_francisco` | 10 | 75.0% (6/8) | 87.5% (7/8) |
| `santa_clara` | 118 | 72.1% (80/111) | 91.0% (101/111) |
| `unsupported` | 2 | N/A | N/A |

## Matcher Error Cases (13)

| Case | Name | Expected | Matcher answer | Outcome | Best candidate (score) |
|---|---|---|---|---|---|
| FP-003 | Mrs. Fields Valley Fair | `scc:PR0303419` | `—` | `miss` | ALAMO DRAFTHOUSE CINEMA - BAR (0.333) |
| FP-025 | Sharetea | `scc:PR0447316` | `scc:PR0418184` | `wrong_match` | SHARETEA (1.0) |
| FP-034 | Floodcraft Taproom | `NONE` | `scc:PR0424699` | `false_positive` | WHOLE FOODS MARKET - GROCERY (0.9) |
| FP-043 | Starbucks Coffee Company | `scc:PR0379517` | `—` | `abstained_but_in_candidates` | TARGET STORE #T-2088 (0.558) |
| FP-061 | Popeyes Louisiana Kitchen | `scc:PR0374043` | `scc:PR0429855` | `wrong_match` | POPEYES LOUISIANA KITCHEN (1.0) |
| FP-072 | Safeway | `NONE` | `ala:FA0314729` | `false_positive` | AFC SUSHI @ SAFEWAY #309 (0.9) |
| FP-082 | Läderach | `scc:PR0303415` | `—` | `miss` | ALAMO DRAFTHOUSE CINEMA - BAR (0.664) |
| FP-094 | Safeway | `scc:PR0302006` | `scc:PR0414890` | `wrong_match_but_in_candidates` | AFC SUSHI @ SAFEWAY #2815 (1.15) |
| FP-095 | ROYCE' Chocolate at Westfield Valley Fair | `scc:PR0439708` | `—` | `miss` | COCO FRESH TEA & JUICE (0.637) |
| FP-105 | DH Noodles & Grill 敦煌兰州牛肉拉面 | `scc:PR0419473` | `—` | `miss` | 85°C BAKERY CAFE (0.361) |
| FP-112 | Onigilly Japanese Kitchen - Valley Fair | `scc:PR0448377` | `—` | `miss` | AUNTIE ANNE'S PRETZELS (0.65) |
| FP-113 | Sheng Kee Bakery #6 - Milpitas | `scc:PR0330548` | `—` | `abstained_but_in_candidates` | SHENG KEE OF CALIFORNIA, INC (0.856) |
| FP-136 | Starbucks Coffee Company | `sf:70181` | `—` | `abstained_but_in_candidates` | TARGET STORE T-2766 (0.558) |

## Raw Outcome Distribution

| Outcome | Count |
|---|---|
| `top1_hit` | 91 |
| `wrong_match_but_in_candidates` | 24 |
| `wrong_match` | 8 |
| `false_positive` | 7 |
| `true_negative` | 3 |
| `unsup_ok` | 2 |
| `miss` | 1 |
