# Headcount

[![tests](https://github.com/Jennycruzy/headcount/actions/workflows/test.yml/badge.svg)](https://github.com/Jennycruzy/headcount/actions/workflows/test.yml)

Headcount shows how many people asked for each idea in your Jira backlog, including the people who asked in requests that were closed and forgotten.

- **Category:** Apps for Software Teams
- **Runs on Atlassian:** the manifest has no outside network access and no web trigger. The matcher model, the counts and the queue all run in Forge functions and Forge storage on your site, so no request text leaves it. Check it with `forge eligibility`.
- **Bonus surfaces:** a Rovo agent with eight actions, a Rovo MCP server, a Teamwork Graph connector that publishes who asked for what, a weekly Confluence page, a Confluence macro, a Jira admin page, a searchable "People asking" field.
- **Guides:** [JUDGES.md](JUDGES.md) walks through the app step by step with the result to expect at each step. [ARCHITECTURE.md](ARCHITECTURE.md) shows where each count lives.

![JRACLOUD-87269 shows 130 votes. 112 more sit on four closed requests, and 29 distinct people asked.](docs/img/proof.png)

![Recover reordering the ranked list while closed requests settle on their ideas](docs/img/recover.gif)

## The moment

On Atlassian's own public tracker, the idea `JRACLOUD-87269` shows 130 votes. Another 112 votes sit on requests that were closed against it, and 29 distinct people filed or commented on the idea and those requests. Press Recover in the Demand Map and the idea grows to include all of them. Votes and people are kept as separate numbers, because a vote does not say who voted. Every number opens the list of public issues it came from.

The Demand Map is a night map of ideas: each idea is a lamp, sized by the people behind it, and ideas that mean similar things sit together in labelled themes. Closed requests stream in from three source edges at the left and settle on their idea, the ranked list beside the map re-sorts as they arrive, a card names what changed in your top 10, and a Biggest climbs strip shows which ideas moved most. In the sample, "Ability to pick Version from another Project" goes from 148 to 261 people and from #17 to #9, so it enters the top 10. A time slider replays the backlog from 2002 to today. The list is fully usable from the keyboard, and the motion turns off when your system asks for reduced motion.

## What is in the app

- **Demand Map** with a ranked list, a people/votes switch and the time-lapse.
- **Morning queue**: each open request arrives with the idea Headcount proposes. On the sample, 25 of the cards are real requests the public tracker closed into one of the sample ideas, held back from it so you can match them yourself; after you decide, the card says which idea the public tracker chose, and the queue counts how many of your approvals matched. Approve with `A`, pick another with `1`, `2`, `3`, mark it not a match with `N`, or start a new idea. Every link can be undone, and the idea's count goes back to what it was.
- **Evidence** for any idea, in the Map and in the right column of the idea's own Jira page: the people who filed or commented on the idea, the people Recover found in its requests, and the link to each source.
- **Self-test**: replays up to 100 requests in the order they were filed, matches each one with only the links that existed before it, and scores itself next to keyword search, listing every miss. It only reads.
- **Repeat ideas**: pairs of open ideas whose titles read almost the same. Merge shows what will move, you pick the idea to keep, and the requests and people go to it (a person who asked on both counts once). The other idea gets a link to the kept one and is closed only if you tick the box. Undo puts everything back.
- **Rovo agent**: ask "Headcount" in Rovo which idea a request belongs to, who asks for an idea, what moved this week, which ideas ask the same thing, or to merge two of them after you say yes. It answers only from what the app's actions return, and it asks for your yes before it links a request, runs Recover or creates an idea.
- **MCP server**: `which-idea`, `who-is-asking` and `demand-shift`, read only, for an IDE or another agent.
- **Teamwork Graph**: Recover and every approval publish each idea and the requests counted toward it, tied to the Jira issues, so other Atlassian tools can read who asked for what.
- **Weekly page**: "Demand this week" in the Confluence space you pick in Settings, in plain text.
- **Search by demand**: Recover writes each idea's count where Jira can search it. `headcountPeople > 10 ORDER BY headcountPeople DESC` sorts any backlog by the people asking; Settings shows it with a Copy button. A read-only **People asking** field shows the same number: add it as a column in a list, or to the work type's screen to see it on each idea.
- **Top demand macro** for Confluence: a live table of the ideas with the most people asking, for the Jira project you choose in the macro settings.
- **Admin page** in Jira administration: where Headcount is set up, whether the Teamwork Graph is connected, the weekly page of each project and the search help.
- **How we know**: the measured tables below, plus a box where you can try your own request.
- **Your own backlog**: press Use my backlog and Headcount shows which issue types it takes as ideas and which as requests, chosen from your project (Idea, Suggestion or Epic for ideas; every other type except sub-tasks for requests). Change the choice and which link types tie a request to an idea (including "relates to") in the same place and later in Settings. Requests closed as Done, Won't Do or any custom resolution are counted when they link to an idea. A project too small to rank or to test says so in one sentence: "Only 3 ideas. Headcount needs at least 10 to rank." or "No links yet. Self-test needs at least 20."
- **Sample backlog**: load 302 real public ideas with their closed requests into a project you own, and see all of the above on real data.

## Screens

| | |
|---|---|
| ![The Demand Map before Recover](docs/img/map-before.png) **Demand Map.** Each lamp is an idea, sized by the people behind it. | ![The Demand Map after Recover, with the ranked list and the biggest climbs](docs/img/recover-result.png) **After Recover.** The list re-sorts, and the page names the idea that entered your top 10. |
| ![The Morning queue with a proposed idea](docs/img/queue.png) **Morning queue.** One card per unlinked request, with the proposed idea and its confidence word. | ![The evidence drawer listing the people and their requests](docs/img/evidence.png) **Evidence.** The people behind a count, each with a link to its source. |
| ![The self-test result next to keyword search](docs/img/self-test.png) **Self-test.** Replays past requests as they would have happened and lists every miss. | ![Merging two repeat ideas, with what will move](docs/img/merge.png) **Merge.** Shows what moves before anything changes. |
| ![Settings with the weekly page, the JQL for searching by demand and the Teamwork Graph](docs/img/settings.png) **Settings.** The weekly page space, the JQL that sorts a backlog by demand, and the graph. | ![The Top demand macro, a table of the ideas with the most people](docs/img/top-demand-macro.png) **Top demand macro.** A live table for a Confluence page. |

## How well it matches

The matcher runs inside the Forge app with no outside service. It was measured on real requests from public trackers, against a plain keyword search over idea titles. The numbers below are written by `npm run evidence` from `evidence/results.json`.

<!-- numbers:start -->
| Test | Ideas | Requests with an idea | First pick | Top 3 | Keyword search first pick | Right when it says "very likely" |
|---|---|---|---|---|---|---|
| Hard set, 300 ideas | 300 | 60 | 60% | 76.7% | 31.7% | 100% (12 of 12) |
| Requests filed in 2026, 300 ideas | 300 | 30 | 83.3% | 93.3% | 70% | 100% (6 of 6) |
| 1,500 ideas | 1,500 | 60 | 63.3% | 73.3% | 26.7% | 100% (14 of 14) |
| Apache Spark, 1,500 issues | 1,500 | 60 | 48.3% | 58.3% | 40% | 100% (4 of 4) |
<!-- numbers:end -->

Two numbers per test, side by side: the first-pick column is the hard number, the "very likely" column is how often the matcher is right when it is most sure (counted over all requests of the test, including those with no idea in the list). Both come from the same run. The full tables, with the requests that had no idea in the list and the split between the requests used for tuning and the ones kept for checking, are in [evidence/RESULTS.md](evidence/RESULTS.md).

## Self-test on the sample

The self-test runs on the sample's closed requests as it would have happened: the requests are replayed in the order they were filed, and each one is matched using only the links that existed before it was filed. The 100 requests are the first 100 by the sha256 of the public key, a fixed rule that does not look at results. In the harder run the past requests of the right idea are hidden too, so it is known by its title alone. The numbers are written by `npm run selftest-sample` into `evidence/selftest.json`, offline, with the same engine and matcher the app runs.

<!-- selftest:start -->
Replayed in the order the 100 requests were filed (2003-05-16 to 2026-07-22). Each request is matched using only the links that existed before it was filed: earlier requests of the same idea count, later ones and the request itself are hidden. Keyword search gets the same text.

| Search | First pick | Top 3 |
|---|---|---|
| Headcount, as it would have happened | 65% | 85% |
| Keyword search, same text | 52% | 66% |
| Headcount, harder run (the idea's past requests hidden) | 53% | 73% |
| Keyword search, harder run (idea titles only) | 48% | 66% |

Right when each word is shown, as it would have happened: very likely 26 of 26, likely 6 of 8, check 29 of 56, no match 4 of 10. 35 misses, 20 of them with the right idea in the top 3.

The same replay over all 605 closed requests of the sample gives the steadier number: "very likely" was right 134 of 140 times (95.7%), "likely" 84 of 101 (83.2%). First pick 65.5% against 48.9% for keyword search. On the 25 Morning queue cards that have a public answer, "very likely" was right 6 of 7 times. Every wrong "very likely" is listed in `evidence/selftest.json`.
<!-- selftest:end -->

## Why it only works on Atlassian

| Part | What it uses on Atlassian | What it gives you |
|---|---|---|
| Counts | Jira issue links, the chains of closed requests, and entity properties on each idea | The people behind an idea, counted from requests that were closed and forgotten, written back onto the idea itself. |
| Matcher | The model runs inside the Forge function; no request text leaves your site | First pick 65% against 52% for keyword search on the sample, as it would have happened (see the self-test above). |
| Rovo agent | Eight Forge actions: `which-idea`, `who-is-asking`, `demand-shift`, `find-repeat-ideas`, `merge-ideas`, `approve-match`, `recover-demand`, `draft-idea` | Ask in chat; the agent quotes the actions' results, and the four that change Jira need your yes. |
| MCP server | `rovo:mcp` over `which-idea`, `who-is-asking` and `demand-shift` | A developer pastes a customer request in an IDE and gets the idea and its people, without opening Jira. |
| Teamwork Graph | A graph connector: one conversation per idea, one message per counted request, tied to the Jira issues | Other Atlassian tools can read who asked for what. When the connector is not connected the count is kept and the app says where an admin connects it. |
| Weekly page | A scheduled trigger and the Confluence API | "Demand this week" lands where the team already reads. |

## How it works

1. Every idea is scored against a request in two ways: a keyword score (BM25 over the idea title, its description and the titles of requests already linked to it) and a meaning score (the bge-small-en-v1.5 model, 8-bit, running inside the Forge function).
2. The idea's meaning score is the best of three: its title, its title with description, and any request already linked to it.
3. The two scores are added with a keyword weight that was chosen on a tuning half of the test requests. The other half was only used to check the result.
4. The result carries a confidence word. "Very likely" and "likely" each need a wide gap between the first and second idea and a high top score, and "likely" also needs the keyword score alone to put the same idea first. "No match" is said when the top score is low or the first idea barely leads the next four, and the request goes to "new idea".
5. Nothing is linked without a person approving it.

## Run it

```
npm install
npm run fetch-model     # downloads the model and checks its sha256
npm test                # the whole suite
npm run evidence        # re-measures every number above
```

`npm run fetch-model` writes the model files to `src/matcher/generated/`. They are not committed. The Forge bundle imports them, so run it before `forge deploy`.

The interface is in `static/headcount-ui`. Build it with `npm run build:ui` (run `npm install` inside that folder first).

To put the app on a site you own: `forge register`, then `npm run fetch-model`, `npm run build:ui` and `forge deploy`. The app id in `manifest.yml` is filled in by `forge register`. The function needs 1024 MB, which the manifest sets.

### What `npm run evidence` does

The repository holds only keys, titles, answer keys and sha256 hashes of the texts. The texts themselves are public, so the script downloads them from jira.atlassian.com and issues.apache.org (two requests a second at most), checks each one against its hash, and caches it in `.cache/`. It then runs the same matcher code the Forge app runs and rewrites `evidence/results.json`, `evidence/RESULTS.md` and the table above. The result is the same on every run.

## Sample backlog

`app/sample/snapshot.json` holds public facts from jira.atlassian.com: issue key, title, dates, status, vote count, the links between issues, and a salted hash of each public account id so people can be counted without names. It holds no descriptions and no comment text. Every row links to its public source issue. `evidence/sample.sha256` locks the file. `node scripts/build-sample.mjs` rebuilds it from the public site, and `node scripts/build-sample-vectors.mjs` recomputes the stored vectors for the sample titles.

## Permissions and why

| Scope | Why Headcount needs it |
|---|---|
| `read:jira-work` | Read ideas, requests, their votes, comments and links, so people can be counted. |
| `write:jira-work` | Write the count on each idea, create the sample issues, and add or remove a link only when you approve or undo it. |
| `storage:app` | Keep the queue, the undo history, the last self-test and the settings inside the app's own storage. |
| `report:personal-data` | Report the Atlassian account ids it stores once a week, as Atlassian asks, and erase the ids of closed accounts. Names are never stored. |
| `read:object:jira`, `write:object:jira`, `delete:object:jira` | Let the Teamwork Graph connector write, replace and remove the objects it publishes. |
| `read:graph:message:external`, `read:graph:conversation:external`, `read:graph:issue:jira` | Read back the messages and conversations the connector published, and the Jira issues they are tied to. |
| `read:space:confluence`, `write:page:confluence` | Find the space you pick in Settings and write the weekly page there. |

The manifest declares no outside network access and no web trigger. The model runs inside the app, so no request text leaves your site.
