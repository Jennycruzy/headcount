# Measured results

Produced by `npm run evidence` from the matcher code in `src/matcher/`, the same code the Forge app runs.

## First pick and top 3

| Set | Requests with an idea | First pick | Top 3 | Keyword search first pick | Keyword top 3 | Vectors only first pick |
|---|---|---|---|---|---|---|
| Hard set, 300 ideas | 60 | 60% | 76.7% | 31.7% | 45% | 56.7% |
| Requests filed in 2026, 300 ideas | 30 | 83.3% | 93.3% | 70% | 76.7% | 83.3% |
| 1,500 ideas | 60 | 63.3% | 73.3% | 26.7% | 43.3% | 60% |
| Apache Spark, 1,500 issues | 60 | 48.3% | 58.3% | 40% | 41.7% | 43.3% |

Keyword search is BM25 over idea titles only, the search a person has today.

## How often each confidence word is right

A request counts as right when the first pick is the true idea, or, for a request with no idea in the list, when the matcher says "no match".

| Set | Very likely | Likely | Check | No match |
|---|---|---|---|---|
| Hard set, 300 ideas | 12 of 12 (100%) | 5 of 5 (100%) | 19 of 35 (54.3%) | 0 of 8 (0%) |
| Requests filed in 2026, 300 ideas | 6 of 6 (100%) | 13 of 13 (100%) | 6 of 9 (66.7%) | 0 of 2 (0%) |
| 1,500 ideas | 14 of 14 (100%) | 4 of 5 (80%) | 17 of 42 (40.5%) | 13 of 29 (44.8%) |
| Apache Spark, 1,500 issues | 4 of 4 (100%) | 9 of 9 (100%) | 10 of 37 (27%) | 20 of 40 (50%) |

## Requests with no idea in the list

| Set | Requests with no idea | Refused ("no match") | Requests with an idea refused by mistake |
|---|---|---|---|
| 1,500 ideas | 30 | 13 | 16 |
| Apache Spark, 1,500 issues | 30 | 20 | 20 |

## Each word on the tuning half and the checking half

All four sets together. Right means the first pick is the true idea, or "no match" for a request with no idea.

| Half | Very likely | Likely | Check | No match |
|---|---|---|---|---|
| Tuning half | 15 of 15 (100%) | 19 of 20 (95%) | 26 of 63 (41.3%) | 16 of 41 (39%) |
| Checking half | 21 of 21 (100%) | 12 of 12 (100%) | 26 of 60 (43.3%) | 17 of 38 (44.7%) |

## What the "no match" rule costs

Requests with no idea that the matcher refuses, against right first picks it refuses by mistake. All four sets together; the line was chosen on the tuning half only. The checking half is the other half of the requests, kept away from every choice.

| Rule | Tuning half: refused with no idea | Tuning half: right picks refused | Checking half: refused with no idea | Checking half: right picks refused |
|---|---|---|---|---|
| Refuse when the top score is under 0.70 | 4 of 27 (14.8%) | 4 of 64 (6.3%) | 4 of 33 (12.1%) | 4 of 64 (6.3%) |
| Refuse when the top score is under 0.75 | 14 of 27 (51.9%) | 12 of 64 (18.8%) | 15 of 33 (45.5%) | 10 of 64 (15.6%) |
| First idea must lead the next four by 0.028 | 8 of 27 (29.6%) | 3 of 64 (4.7%) | 11 of 33 (33.3%) | 2 of 64 (3.1%) |
| Chosen: top score at least 0.6, lead of at least 0.036 | 16 of 27 (59.3%) | 4 of 64 (6.3%) | 17 of 33 (51.5%) | 5 of 64 (7.8%) |
| First idea must lead the next four by 0.044 | 19 of 27 (70.4%) | 9 of 64 (14.1%) | 21 of 33 (63.6%) | 6 of 64 (9.4%) |
| First idea must lead the next four by 0.052 | 20 of 27 (74.1%) | 11 of 64 (17.2%) | 23 of 33 (69.7%) | 9 of 64 (14.1%) |

## Tuning half and checking half

The keyword weight and the confidence lines were chosen on the tuning half only (requests whose first sha256 byte of "<set>/<request id>" is below 128). The checking half was never used for tuning. Chosen values: keyword weight 0.3. "No match" when the top score is under 0.6 or the first idea stands out from the next four by less than 0.036. "Very likely" needs a gap of at least 0.055 and a top score of at least 0.88. "Likely" needs a gap of at least 0.075, a top score of at least 0.76, and the keyword score alone must also put the same idea first.

| Set | Tuning half first pick / top 3 | Checking half first pick / top 3 |
|---|---|---|
| Hard set, 300 ideas | 50% / 68.8% (32) | 71.4% / 85.7% (28) |
| Requests filed in 2026, 300 ideas | 88.2% / 100% (17) | 76.9% / 84.6% (13) |
| 1,500 ideas | 54.5% / 60.6% (33) | 74.1% / 88.9% (27) |
| Apache Spark, 1,500 issues | 50% / 56.7% (30) | 46.7% / 60% (30) |

## Inputs

| Set | Tracker | Answers sha256 | Texts checked against their sha256 |
|---|---|---|---|
| Hard set, 300 ideas | jira.atlassian.com | `ff2473c68d8a6f95` | 58 of 60 |
| Requests filed in 2026, 300 ideas | jira.atlassian.com | `678600ef24d18319` | 30 of 30 |
| 1,500 ideas | jira.atlassian.com | `da1a33f0bf754c4e` | 1511 of 1583 |
| Apache Spark, 1,500 issues | issues.apache.org | `f7916123720b3fff` | 89 of 90 |

Model file sha256 `6c9c6101a956d62d`, matcher settings sha256 `f24f926c74c64953`. Full inputs and every prediction are in `results.json`.
