# Architecture

## Shape

Everything runs on Atlassian: Forge functions, Forge key-value storage, the Forge queue, and Jira and Confluence themselves. The manifest has no outside network access and no web trigger.

| Module | What it is | Entry |
|---|---|---|
| `jira:projectPage` | The Demand Map, Morning queue, Repeat ideas, Self-test, How we know, Settings | `index.handler` (resolver) |
| `jira:issueContext` | The number and the evidence on an idea's own page | `index.handler`, `index.peopleStatus` |
| `jira:adminPage` | Site-wide status: graph, weekly pages, JQL help | `index.handler` |
| `macro` | Top demand table for Confluence, read from the counts on the Jira issues (app storage belongs to one installation, so Confluence cannot see what the Jira one stored) | `index.handler` |
| `jira:entityProperty` | Makes `people` in the `headcount` property searchable as `headcountPeople` | none |
| `jira:customField` | Read-only People asking number | `index.peopleAsking` |
| `action` x 8 | `which-idea`, `who-is-asking`, `demand-shift`, `find-repeat-ideas`, `approve-match`, `merge-ideas`, `recover-demand`, `draft-idea` | `index.whichIdea` and the rest |
| `rovo:agent` | "Headcount": calls the actions and quotes their results | |
| `rovo:mcp` | `which-idea`, `who-is-asking`, `demand-shift`, read only | |
| `graph:connector` | One conversation per idea, one message per counted request | `index.onConnectionChange` |
| `trigger` | On a Jira comment, writes an approved match to the graph | `index.onComment` |
| `scheduledTrigger` | Weekly page | `index.weekly` |
| `scheduledTrigger` | Weekly report of stored account ids to Atlassian; ids of closed accounts are erased and counts stay the same | `index.reportPersonalData` |
| `consumer` | The queue job runner: sample load, Recover, index, queue, self-test | `index.consumer` |

Every function is exported from the one file `src/index.js`. The matcher model is bundled once; a second handler file that imported it would bundle it twice and pass the deploy size limit.

## Code layout

- `src/matcher/` is the matcher: tokenizer, BM25, the bge-small-en-v1.5 embedder (8-bit, run with onnxruntime-web inside the function), and the confidence rules.
- `src/engine/` is everything else, with its dependencies passed in so it runs the same in Forge and in tests: `counting.js` (the rules), `recover.js`, `morning.js` (the queue and approvals), `merge.js`, `selftest.js`, `evidence.js`, `demand.js` (the read-only answers shared by the agent, MCP and weekly page), `graph.js`, `weekly.js`, `field.js`, `jira.js` (REST calls with retry), `store.js`, `fromjira.js` (the answers given in Confluence), `engine.js` (wires them into resolvers and actions).
- `static/headcount-ui/` is the Custom UI (React). The Map is a three.js renderer.

The screens, the Rovo actions and the MCP tools call the same engine functions. There is no second code path.

The agent can also be opened in Confluence, whose installation has storage of its own. There it answers from the counts on the Jira issues and from the ideas' own links (`src/engine/fromjira.js`), and an action that would change something says to do it in Jira.

## Data flow

1. **Index.** Idea titles, descriptions and linked requests are embedded in a queue job and stored.
2. **Recover.** A queue job reads every issue of the project, walks each closed request along its links to an open idea (each issue visited once, so loops end), and counts people. It stores one record per idea and writes the summary onto the idea as the `headcount` property.
3. **Match.** A request's text is embedded and scored against every idea two ways, keywords and meaning, then blended. The result is the top three ideas and a confidence word.
4. **Approve.** A person says yes in the queue, or in chat to the agent. Only then is a link written to Jira, as that person, and the idea's count updated. The note needed to undo is saved before the count changes. Undo removes the link and restores the stored counts.
5. **Publish.** Recover and approvals send the counts to the Teamwork Graph. A Rovo action may run where it cannot reach the graph, so it leaves a plain comment on the request; the comment trigger reads that text and writes the same objects.

## Where counts live

| Where | What | Why |
|---|---|---|
| Entity property `headcount` on each idea | `people`, votes on closed requests, the split by source, last update | Read by JQL (`headcountPeople`), the People asking field, and other apps |
| Entity property `headcount-source` on sample issues | The public key, votes and hashed people the issue stands for | App-created issues have the app as reporter, so the sample's people are counted from this |
| Forge storage | `idea_count` (the record with the people list), `match` (queue cards), `undo`, `recover_run`, `idea_vec` and `link_vec` (vectors), `job`, `settings`, `weekly_page`, `selftest_run` | The working state the screens read |
| Teamwork Graph | A conversation per idea and a message per counted request, tied to the Jira issues | Other Atlassian tools can read who asked for what. People are counted in the text, never listed |

A person counts once per idea. Votes are a separate number and never add people, because a vote does not say who voted.

## Matcher

Keyword score (BM25 over the idea title, description and the titles of its linked requests) plus a meaning score (cosine over embeddings; the idea's score is the best of its title, title with description, and any linked request). The blend weight was chosen on a tuning half of the test requests and checked on the other half. The confidence word needs both a gap to the second idea and a minimum top score. `evidence/RESULTS.md` holds every measured table.

## Limits

- The model is English. Other languages are kept and counted, but matches in them are weaker.
- Two accounts that belong to one human count as two people; Jira does not say they are the same.
- A Forge resolver has 25 seconds, so indexing, Recover, the queue and the self-test run as queue jobs of up to 300 seconds, with progress kept in storage.
- Epic children (the `parent` field) are not counted as requests; links are.
- The Teamwork Graph can be written to from the app; its query API for external messages is not open to new apps, so Headcount does not read the graph back.
- Searching by demand needs one Recover first, because the property is written then.
