# Headcount

**Know how many people really asked for each idea in your Jira backlog, including the ones on requests you already closed.**

> *"PLEASE. I'M BEGGING YOU ATLASSIAN."* Someone wrote that in March 2022, on Atlassian's own public tracker. In June 2026 someone else asks for one Jira release that several projects can share: *"This would save me so much time having to create and maintain the versions for 5 teams!"* People have asked for it since 2003. The older request was closed as a repeat, and everyone on it stopped being counted. On the idea that is still open, 148 people filed or commented. With the closed requests counted, it is 261.

**That is one press of Recover in Headcount: 148 to 261 people, from #17 to #9 on the list, into the top 10.** It is for the product manager who has to say what gets built next, and who closes repeats every week.

**How it counts.** A person is someone who filed or commented, on the idea or on any request closed into it, and each person counts once. Votes are shown beside the number and never added to it, because Jira does not say who voted. The count says who took part, not who agreed, so every number opens the people and their requests for you to read.

**What is new.** Sorting by votes misses the people on closed requests. Jira Product Discovery keeps the feedback your team adds to an idea. Headcount starts from the requests you already closed and finds the people on them. Nobody has to type anything in.

![After Recover, a panel on the Demand Map: 148 to 261 people, from #17 to #9, and the closed request from 2003 that still holds 921 votes](docs/img/recover-result.png)

**[Install Headcount on your Jira site](https://developer.atlassian.com/console/install/88794f4c-36de-4ef1-866b-cafb8afab54c?signature=AYABeGb7O6CD2CD9tS0IjbMbGacAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBJzke4ebCMwiaqY2dnT3boAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJFzOQpJ9qS116Ks2QIBEIA738xx7KirbMtVflt0ujrTJVOFUINEL%2BXolatc8GupxH4S%2FNO15w%2BJrta8U3BkHat1JrGVNWEaNveMCu8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEWwuqi6vQRtCuQqAqqtOZzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMjOZ4rxJfPfV7U0owAgEQgDsrzl8WHLn3cGHAMtW0wPQqnIypOAbjtwDL1glWvQH4VrUXTQ%2BjI%2FaxCZtLM462%2BdEbMgwsdlG1pv4TNAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASqMCXEG7Pg%2FDfThEb0IM04AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwxl9xp23yMX5XzQ4cCARCAO4dQ3qREKF7TVTTZmmNVoBjON35Ds1J5KrLECNVJolV30TPt4pZI0Y7IEbCgV7QWvYfm%2BU%2FblFOsEslCAgAAAAAMAAAQAAAAAAAAAAAAAAAAAC3bY7%2FxsVUr1ZqMBMxn0Cz%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKgGxc5RVT7WxwOk5sofFMwecF2lMHbawHKhIcUVj244%2BtOKlbRuA6yEvNIjpw9bbLLG3JcLGkkzpsU9yegkQQjTTI%3D&product=jira&product=confluence)**

Category: Apps for Software Teams · Runs on Atlassian, with no outside network access · [Judges' guide](JUDGES.md) · [Architecture](ARCHITECTURE.md)

## Judges: start here

| Try this | What you see | Time |
|---|---|---|
| **Load the sample and press Recover** ([steps 3 to 5](JUDGES.md#the-demand-map)) | 605 closed requests settle on 302 real ideas, 2,191 more people are found, and one idea enters the top 10. | 3 min |
| **Press See who asked** | The people behind the number, each with a link to the public issue they came from. | 1 min |
| **Match a request in the Morning queue** ([steps 7 and 8](JUDGES.md#the-morning-queue)) | A new request arrives with its idea proposed. Press `A` to count it, Undo to take it back. | 1 min |
| **Run the self-test** ([step 9](JUDGES.md#other-screens)) | Headcount scores itself on 100 past requests, next to keyword search, and lists every miss. | 1 min |
| **Ask the Rovo agent** ([steps 16 to 18](JUDGES.md#rovo)) | "Which idea is this customer asking for?" It answers with the people count and waits for your yes before it changes Jira. | 2 min |

The sample is real public data from jira.atlassian.com, so you can check any row against its source.

## Check the story yourself

These are public pages. No account needed.

| What | Where |
|---|---|
| The open idea, "Ability to pick Version from another Project" | [JRACLOUD-66760](https://jira.atlassian.com/browse/JRACLOUD-66760) |
| The older request, filed in 2003 and closed as a repeat, with 921 votes on it | [JRACLOUD-2698](https://jira.atlassian.com/browse/JRACLOUD-2698) |
| A second example: 12 people on the idea, 17 more on four closed requests | [JRACLOUD-87269](https://jira.atlassian.com/browse/JRACLOUD-87269) |

## What you do with it

1. **Recover.** Headcount follows every closed request to the idea it was closed into, even through another closed request, and counts the people on it.
2. **See what changed.** The list re-sorts, and a panel names the idea that moved, how many people were found and where they were.
3. **Tell the team.** One button writes "Demand this week" as a Confluence page.
4. **Keep it true.** Each new request arrives in the Morning queue with its idea proposed. You approve, pick another, or start a new idea. Every link can be undone.

![Recover: closed requests settle on their ideas and the ranked list re-sorts](docs/img/recover.gif)

| | |
|---|---|
| ![The evidence drawer listing the people and their requests](docs/img/evidence.png) **Who asked.** The people behind a count, each with a link to its source. | ![The Morning queue with a proposed idea](docs/img/queue.png) **Morning queue.** One card per new request, with the proposed idea. |
| ![The self-test result next to keyword search](docs/img/self-test.png) **Self-test.** Replays past requests as they would have happened. | ![Merging two repeat ideas, with what will move](docs/img/merge.png) **Repeat ideas.** Shows what will move before anything changes. |

**In real Jira and Confluence:**

![The Headcount page in Jira after Recover, with the Headcount agent open in Rovo beside it. Both say 261 people](docs/img/live-jira.png)

Press **Ask Rovo** on the page and the agent gives the same number, with the four requests behind it.

![A Confluence page with the Top demand table, and the Headcount agent beside it answering the same question](docs/img/live-confluence.png)

| | |
|---|---|
| ![The Headcount section on the idea's own Jira page: 261 people, four closed requests](docs/img/live-issue.png) **On the idea.** The count and the requests behind it, on its own Jira page. | ![A Jira list of ideas sorted by the People asking column](docs/img/live-list.png) **In any list.** A People asking column, so a backlog can be sorted by it. |

It also works on **your own backlog**: press Use my backlog, check which issue types are ideas and which are requests, and press Recover. The counts are written to Jira, so `headcountPeople > 10 ORDER BY headcountPeople DESC` sorts any backlog by the people asking, and a **People asking** column shows the number in a list.

The same counts are in a Rovo agent, a read-only MCP server, the Teamwork Graph, a Top demand table for Confluence and a Jira admin page.

## Measured, not guessed

The count itself is not a guess: Recover follows links your team already made. The matcher only proposes an idea for a new request, and a person approves it.

On all 605 closed requests of the sample, when Headcount said "very likely" it was right 134 of 140 times. Replaying 100 past requests, the right idea was in its top 3 for 85, against 66 for keyword search. It also finds the right idea first more often than keyword search in every test below.

The matcher runs inside the Forge app with no outside service. It was measured on real requests from public trackers, against a plain keyword search over idea titles. The numbers below are written by `npm run evidence` from `evidence/results.json`.

<details>
<summary><b>Four harder tests on public trackers</b>, up to 1,500 ideas and down to 48% first pick on Apache Spark</summary>

<!-- numbers:start -->
| Test | Ideas | Requests with an idea | First pick | Top 3 | Keyword search first pick | Right when it says "very likely" |
|---|---|---|---|---|---|---|
| Hard set, 300 ideas | 300 | 60 | 60% | 76.7% | 31.7% | 100% (12 of 12) |
| Requests filed in 2026, 300 ideas | 300 | 30 | 83.3% | 93.3% | 70% | 100% (6 of 6) |
| 1,500 ideas | 1,500 | 60 | 63.3% | 73.3% | 26.7% | 100% (14 of 14) |
| Apache Spark, 1,500 issues | 1,500 | 60 | 48.3% | 58.3% | 40% | 100% (4 of 4) |
<!-- numbers:end -->

Two numbers per test, side by side: the first-pick column is the hard number, the "very likely" column is how often the matcher is right when it is most sure (counted over all requests of the test, including those with no idea in the list). Both come from the same run. The full tables, with the requests that had no idea in the list and the split between the requests used for tuning and the ones kept for checking, are in [evidence/RESULTS.md](evidence/RESULTS.md).

</details>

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
| [Counts](src/engine/counting.js) | Jira issue links, the chains of closed requests, and entity properties on each idea | The people behind an idea, counted from requests that were closed and forgotten, written back onto the idea itself. |
| [Matcher](src/matcher/) | The model runs inside the Forge function; no request text leaves your site | A proposed idea for each new request. When it says "very likely" it was right 134 of 140 times. |
| [Rovo agent](src/engine/demand.js) | Eight Forge actions: `which-idea`, `who-is-asking`, `demand-shift`, `find-repeat-ideas`, `merge-ideas`, `approve-match`, `recover-demand`, `draft-idea` | Ask in chat; the agent quotes the actions' results, and the four that change Jira need your yes. |
| [MCP server](manifest.yml) | `rovo:mcp` over `which-idea`, `who-is-asking` and `demand-shift` | A developer pastes a customer request in an IDE and gets the idea and its people, without opening Jira. |
| [Teamwork Graph](src/engine/graph.js) | A graph connector: one conversation per idea, one message per counted request, tied to the Jira issues | Other Atlassian tools can read who asked for what. When the connector is not connected the count is kept and the app says where an admin connects it. |
| [Weekly page](src/engine/weekly.js) | A scheduled trigger and the Confluence API | "Demand this week" lands where the team already reads. |
| [Top demand table](src/engine/field.js) | A Confluence macro with its own settings box | A live table of the most wanted ideas on any page. |
| [Search and column](src/engine/field.js) | An indexed entity property and a custom field | `headcountPeople` in JQL and a People asking column in lists. |
| [Section on each idea](src/engine/evidence.js) | An issue context module | Who asked, on the idea's own Jira page. |

## Safe by design

- **You decide.** The matcher only proposes. A request is linked when a person approves it, and the agent asks for your yes before it changes Jira.
- **Links and merges can be undone.** Undo removes the link and the count goes back to what it was. Undoing a merge puts every request and person back.
- **Nothing leaves your site.** The model runs inside the Forge function. The manifest has no outside network access and no web trigger.
- **People, not names.** Headcount stores Atlassian account ids, never names, and erases the ids of closed accounts.

## How it works

```
 closed requests ──► follow each link to its idea ──► count each person once ──► write the count on the idea
 (Jira links)        (through other closed requests)   (filed or commented)       (list, search, page, agent)

 new request ──► keyword score + meaning score ──► proposed idea + confidence word ──► you approve or undo
                 (both inside the Forge function)
```

1. Every idea is scored against a request in two ways: a keyword score (BM25 over the idea title, its description and the titles of requests already linked to it) and a meaning score (the bge-small-en-v1.5 model, 8-bit, running inside the Forge function).
2. The idea's meaning score is the best of three: its title, its title with description, and any request already linked to it.
3. The two scores are added with a keyword weight that was chosen on a tuning half of the test requests. The other half was only used to check the result.
4. The result carries a confidence word. "Very likely" and "likely" each need a wide gap between the first and second idea and a high top score, and "likely" also needs the keyword score alone to put the same idea first. "No match" is said when the top score is low or the first idea barely leads the next four, and the request goes to "new idea".
5. Nothing is linked without a person approving it.

## What we found building it

Checking every screen on a real site, and not only in tests, turned up things worth passing on to anyone who builds on Forge:

- **One app or two.** Installed separately in Jira and in Confluence, an app has two separate stores: our Confluence table was empty while Jira had 302 counted ideas, and AI tools outside Atlassian could not list its tools. Naming Jira as required and Confluence as optional under `app.compatibility` makes it one installation with one store ([`manifest.yml`](manifest.yml)). The table still reads the counts from the Jira issues, so it is right either way ([`fromjira.js`](src/engine/fromjira.js)).
- **Storage keys take few characters.** Forge answers `INVALID_KEY` to a key with `>` or `@` in it. An in-memory store in tests takes anything, so ours now refuses the same keys as Forge ([`store.js`](src/engine/store.js), [test](test/storage-keys.test.mjs)).
- **An agent may ask again when an action fails.** A failed approval was tried twice and made two requests. A second try now finishes the first request.
- **The macro settings box** is told apart by `extension.macro.isConfiguring`. One screen can serve both the table and its settings.
- **An issue panel starts hidden.** Jira shows it only after someone clicks the app's button on that issue, so the section on each idea uses `jira:issueContext`.
- **A calculated field is empty in lists** until each issue has been opened. Recover writes the value, so a list is right from the first look.
- **`rovo.open` does not say whether a chat appeared,** so the card keeps the question with a Copy button.
- **A Rovo action may not reach the Teamwork Graph.** It leaves a plain comment on the request, and a Jira trigger writes the same objects from it ([`graph.js`](src/engine/graph.js)).

## Words we use

| Word | What it means here |
|---|---|
| Idea | Something people want, kept as an open Jira issue. |
| Request | One customer's or teammate's issue that asks for an idea. |
| People asking | Everyone who filed or commented on the idea or its requests, each counted once. |
| Votes | Jira's own vote count, always shown apart from people. |
| Recover | Follow the closed requests to their ideas and count the people on them. |
| Very likely, likely, check, no match | How sure Headcount is about the idea it proposes. |

## What was built during the hackathon

All of it: the app, the matching code, the counting rules, the screens, the agent and the tests. From others we use Atlassian's Forge packages, the public [bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5) model run with onnxruntime-web, React and three.js. The sample is public data from jira.atlassian.com.

## Run it

```
npm install
npm run fetch-model     # downloads the model and checks its sha256
npm test                # the whole suite, no Atlassian account needed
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

## License

[MIT](LICENSE)
