# Measured results

Produced by `npm run evidence` from the matcher code in `src/matcher/`, the same code the Forge app runs.

## First pick and top 3

| Set | Requests with an idea | First pick | Top 3 | Keyword search first pick | Keyword top 3 | Vectors only first pick |
|---|---|---|---|---|---|---|
| Hard set, 300 ideas | 60 | 58.3% | 78.3% | 31.7% | 45% | 56.7% |
| Requests filed in 2026, 300 ideas | 30 | 83.3% | 90% | 70% | 76.7% | 83.3% |
| 1,500 ideas | 60 | 61.7% | 73.3% | 26.7% | 43.3% | 60% |
| Apache Spark, 1,500 issues | 60 | 43.3% | 55% | 40% | 41.7% | 43.3% |

Keyword search is BM25 over idea titles only, the search a person has today.

## How often each confidence word is right

A request counts as right when the first pick is the true idea, or, for a request with no idea in the list, when the matcher says "no match".

| Set | Very likely | Likely | Check | No match |
|---|---|---|---|---|
| Hard set, 300 ideas | 17 of 17 (100%) | 7 of 11 (63.6%) | 10 of 24 (41.7%) | 0 of 8 (0%) |
| Requests filed in 2026, 300 ideas | 17 of 17 (100%) | 6 of 8 (75%) | 2 of 3 (66.7%) | 0 of 2 (0%) |
| 1,500 ideas | 12 of 12 (100%) | 10 of 16 (62.5%) | 15 of 61 (24.6%) | 0 of 1 (0%) |
| Apache Spark, 1,500 issues | 8 of 9 (88.9%) | 8 of 16 (50%) | 10 of 52 (19.2%) | 7 of 13 (53.8%) |

## Requests with no idea in the list

| Set | Requests with no idea | Refused ("no match") | Requests with an idea refused by mistake |
|---|---|---|---|
| 1,500 ideas | 30 | 0 | 1 |
| Apache Spark, 1,500 issues | 30 | 7 | 6 |

## Tuning half and held-out half

The keyword weight and the confidence lines were chosen on the tuning half only (requests whose first sha256 byte of "<set>/<request id>" is below 128). The held-out half was never used for tuning. Chosen values: keyword weight 0.2, no-match floor 0.683, gap for "likely" 0.041, gap for "very likely" 0.099.

| Set | Tuning half first pick / top 3 | Held-out half first pick / top 3 |
|---|---|---|
| Hard set, 300 ideas | 46.9% / 71.9% (32) | 71.4% / 85.7% (28) |
| Requests filed in 2026, 300 ideas | 94.1% / 100% (17) | 69.2% / 76.9% (13) |
| 1,500 ideas | 51.5% / 60.6% (33) | 74.1% / 88.9% (27) |
| Apache Spark, 1,500 issues | 43.3% / 53.3% (30) | 43.3% / 56.7% (30) |

## Inputs

| Set | Tracker | Answers sha256 | Texts checked against their sha256 |
|---|---|---|---|
| Hard set, 300 ideas | jira.atlassian.com | `ff2473c68d8a6f95` | 58 of 60 |
| Requests filed in 2026, 300 ideas | jira.atlassian.com | `678600ef24d18319` | 30 of 30 |
| 1,500 ideas | jira.atlassian.com | `da1a33f0bf754c4e` | 1511 of 1583 |
| Apache Spark, 1,500 issues | issues.apache.org | `f7916123720b3fff` | 89 of 90 |

Model file sha256 `6c9c6101a956d62d`, matcher settings sha256 `7b93d41fe02e73b3`. Full inputs and every prediction are in `results.json`.
