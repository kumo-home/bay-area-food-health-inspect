# Retrieval Benchmark: `relabel-check`

- Target: `skill` | Raw strategy: `cascade` | Matcher threshold: `0.9` | Mode: `offline`
- Cases: **136**（ok 129 / not_found 5 / unsupported 2）

## Core Metrics

| Metric | Raw search (first candidate) | Search + reference matcher |
|---|---|---|
| Routing Accuracy | 100.0% (136/136) | same |
| Top-1 Accuracy (expected=ok) | 81.4% (105/129) | 88.4% (114/129) |
| Recall (expected=ok) | 93.0% (120/129) | 93.8% (121/129) (union of 3 probes) |
| Wrong-Match Rate (expected=ok) | 18.6% (24/129) | 2.3% (3/129) |
| No-Match Accuracy (expected=not_found) | 40.0% (2/5) | 80.0% (4/5) |
| Unsupported Rejection | 100.0% (2/2) | 100.0% (2/2) |
| Latency per place, 3 probes (avg / p50 / p95) | 0ms / 0ms / 0ms | — |

## Top-1 Accuracy by Difficulty (expected=ok)

| Difficulty | Cases | Raw | Matcher |
|---|---|---|---|
| `easy` | 72 | 98.6% (71/72) | 100.0% (72/72) |
| `name_mismatch` | 24 | 71.4% (15/21) | 66.7% (14/21) |
| `shared_address` | 38 | 52.8% (19/36) | 77.8% (28/36) |
| `unsupported` | 2 | N/A | N/A |

## Top-1 Accuracy by County (expected=ok)

| County | Cases | Raw | Matcher |
|---|---|---|---|
| `alameda` | 6 | 100.0% (5/5) | 100.0% (5/5) |
| `san_francisco` | 10 | 88.9% (8/9) | 77.8% (7/9) |
| `santa_clara` | 118 | 80.0% (92/115) | 88.7% (102/115) |
| `unsupported` | 2 | N/A | N/A |

## Matcher Error Cases (16)

| Case | Name | Expected | Matcher answer | Outcome | Best candidate (score) |
|---|---|---|---|---|---|
| FP-003 | Mrs. Fields Valley Fair | `scc:PR0303419` | `—` | `miss` | ALAMO DRAFTHOUSE CINEMA - BAR (0.333) |
| FP-025 | Sharetea | `scc:PR0447316` | `scc:PR0418184` | `wrong_match` | SHARETEA (1.0) |
| FP-028 | Lotus Lake | `scc:PR0300176|scc:PR0303850` | `—` | `abstained_but_in_candidates` | SAFEWAY #767 BAKERY (0.57) |
| FP-043 | Starbucks Coffee Company | `scc:PR0379516|scc:PR0379517` | `—` | `abstained_but_in_candidates` | TARGET STORE #T-2088 (0.558) |
| FP-061 | Popeyes Louisiana Kitchen | `scc:PR0374043` | `scc:PR0429855` | `wrong_match` | POPEYES LOUISIANA KITCHEN (1.0) |
| FP-067 | 越南河粉 | `scc:PR0422570|scc:PR0432910` | `—` | `abstained_but_in_candidates` | MOC DELIGHTS (0.25) |
| FP-072 | Safeway | `NONE` | `ala:FA0314729` | `false_positive` | AFC SUSHI @ SAFEWAY #309 (0.9) |
| FP-080 | Matcha Toko | `scc:PR0446186` | `—` | `miss` | CAPITAL ONE WESTFIELD VALLEY FAIR - CAPITAL ONE CAFE (0.65) |
| FP-082 | Läderach | `scc:PR0303415` | `—` | `miss` | ALAMO DRAFTHOUSE CINEMA - BAR (0.664) |
| FP-092 | SoHoMei | `sf:101838` | `—` | `abstained_but_in_candidates` | PHOSURE (0.679) |
| FP-094 | Safeway | `scc:PR0302006` | `scc:PR0414890` | `wrong_match_but_in_candidates` | AFC SUSHI @ SAFEWAY #2815 (1.15) |
| FP-095 | ROYCE' Chocolate at Westfield Valley Fair | `scc:PR0439708` | `—` | `miss` | COCO FRESH TEA & JUICE (0.637) |
| FP-105 | DH Noodles & Grill 敦煌兰州牛肉拉面 | `scc:PR0419473` | `—` | `miss` | 85°C BAKERY CAFE (0.361) |
| FP-112 | Onigilly Japanese Kitchen - Valley Fair | `scc:PR0448377` | `—` | `miss` | AUNTIE ANNE'S PRETZELS (0.65) |
| FP-113 | Sheng Kee Bakery #6 - Milpitas | `scc:PR0330548` | `—` | `abstained_but_in_candidates` | SHENG KEE OF CALIFORNIA, INC (0.856) |
| FP-136 | Starbucks Coffee Company | `sf:70181` | `—` | `abstained_but_in_candidates` | TARGET STORE T-2766 (0.558) |

## Raw Outcome Distribution

| Outcome | Count |
|---|---|
| `top1_hit` | 105 |
| `wrong_match_but_in_candidates` | 15 |
| `wrong_match` | 9 |
| `false_positive` | 3 |
| `unsup_ok` | 2 |
| `true_negative` | 2 |
