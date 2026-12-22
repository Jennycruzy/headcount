# Judges' guide

A short path first, then a full walk through Headcount from a fresh site. Every step says what you should see. The sample backlog is 302 real ideas and their closed requests from Atlassian's public tracker, so the numbers below are the same on every site.

## Three minutes

[Install Headcount](https://developer.atlassian.com/console/install/88794f4c-36de-4ef1-866b-cafb8afab54c?signature=AYABeGb7O6CD2CD9tS0IjbMbGacAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBJzke4ebCMwiaqY2dnT3boAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJFzOQpJ9qS116Ks2QIBEIA738xx7KirbMtVflt0ujrTJVOFUINEL%2BXolatc8GupxH4S%2FNO15w%2BJrta8U3BkHat1JrGVNWEaNveMCu8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEWwuqi6vQRtCuQqAqqtOZzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMjOZ4rxJfPfV7U0owAgEQgDsrzl8WHLn3cGHAMtW0wPQqnIypOAbjtwDL1glWvQH4VrUXTQ%2BjI%2FaxCZtLM462%2BdEbMgwsdlG1pv4TNAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASqMCXEG7Pg%2FDfThEb0IM04AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwxl9xp23yMX5XzQ4cCARCAO4dQ3qREKF7TVTTZmmNVoBjON35Ds1J5KrLECNVJolV30TPt4pZI0Y7IEbCgV7QWvYfm%2BU%2FblFOsEslCAgAAAAAMAAAQAAAAAAAAAAAAAAAAAC3bY7%2FxsVUr1ZqMBMxn0Cz%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKgGxc5RVT7WxwOk5sofFMwecF2lMHbawHKhIcUVj244%2BtOKlbRuA6yEvNIjpw9bbLLG3JcLGkkzpsU9yegkQQjTTI%3D&product=jira&product=confluence), then open the **Headcount** tab at the top of a Jira project you own (look under **More** or **Apps** if the tab row is full).

1. Press **Load sample backlog** and wait about a minute and a half.
2. Press **Recover**. A panel says 148 to 261 people, from #17 to #9, into the top 10.
3. Press **See who asked** for the people and the four closed requests, one of them from 2003 with 921 votes.
4. Open the **Morning queue** and press `A`. The request is counted. Press **Undo** and it is taken back.

These four steps need Jira only. The Confluence steps need Confluence on the same site, and the Rovo steps need a site where Rovo is on. The full walk is below.

## Install

1. Open the [install link](https://developer.atlassian.com/console/install/88794f4c-36de-4ef1-866b-cafb8afab54c?signature=AYABeGb7O6CD2CD9tS0IjbMbGacAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBJzke4ebCMwiaqY2dnT3boAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJFzOQpJ9qS116Ks2QIBEIA738xx7KirbMtVflt0ujrTJVOFUINEL%2BXolatc8GupxH4S%2FNO15w%2BJrta8U3BkHat1JrGVNWEaNveMCu8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEWwuqi6vQRtCuQqAqqtOZzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMjOZ4rxJfPfV7U0owAgEQgDsrzl8WHLn3cGHAMtW0wPQqnIypOAbjtwDL1glWvQH4VrUXTQ%2BjI%2FaxCZtLM462%2BdEbMgwsdlG1pv4TNAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASqMCXEG7Pg%2FDfThEb0IM04AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwxl9xp23yMX5XzQ4cCARCAO4dQ3qREKF7TVTTZmmNVoBjON35Ds1J5KrLECNVJolV30TPt4pZI0Y7IEbCgV7QWvYfm%2BU%2FblFOsEslCAgAAAAAMAAAQAAAAAAAAAAAAAAAAAC3bY7%2FxsVUr1ZqMBMxn0Cz%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKgGxc5RVT7WxwOk5sofFMwecF2lMHbawHKhIcUVj244%2BtOKlbRuA6yEvNIjpw9bbLLG3JcLGkkzpsU9yegkQQjTTI%3D&product=jira&product=confluence), press **Get app** and choose a Jira site you can try things in. You need to be an admin of that site.
2. The app goes into **Jira**. If the site has Confluence, tick **Confluence** in the same window, then press **Install**. It is one app with one store of counts. Jira runs the project page, the Headcount section on each idea, the Rovo agent and the MCP server. Confluence is needed for the weekly page and the Top demand macro.
   *Expect:* the install finishes with no permission beyond the ones listed in the README.

## The Demand Map

3. In Jira, open any software project you own, then the **Headcount** tab at the top of the project (or under **More** or **Apps**).
   *Expect:* a first screen with two choices, Load sample backlog and Use my backlog.
4. Press **Load sample backlog**.
   *Expect:* a progress line while issues are created in the project (about a minute and a half), then a Demand Map: a dark map of lamps, one per idea, with a ranked list on the right. The label SAMPLE shows. Nothing is counted from closed requests yet.
5. Press the **Recover** button on the Map.
   *Expect:* closed requests stream in from the left edge and settle on their ideas, and the ranked list re-sorts. When it ends, a panel on the Map shows the idea that entered your top 10: "Ability to pick Version from another Project", 148 to 261 people, from #17 to #9, and the closed request from 2003 that still holds 921 votes. Below the Map: 605 requests added, 2,191 more people, 11,015 votes on closed requests kept apart from people, 47 of those requests closed into a request that was itself closed. A card named What changed in your top 10 shows the idea that entered it, "Ability to pick Version from another Project", 148 to 261 people, from #17 to #9. Below it, the Biggest climbs strip shows, for example, "Color code on the Pie Chart Gadget" moving up from #282 to #130.
   On that card, **Write this week's page** writes the Confluence page (it opens Settings first if no space is chosen), and **Ask Rovo** opens the Headcount agent beside the page and asks it about the idea that entered: it answers 261 people and names the four requests. The question also stays on the card with a Copy button. Both wait until the counts are written to Jira.
   **Count again** on the Map repeats the count whenever the project has changed.
6. Below the Map, beside Biggest climbs, press **See the example**.
   *Expect:* JRACLOUD-87269 with 130 votes shown, 112 more votes on closed requests and 29 distinct people, each person with a link to the public issue they came from.

## The Morning queue

7. Open the **Morning queue** tab.
   *Expect:* 30 cards, each an open request nobody has linked to an idea, with up to three proposed ideas and a word: very likely, likely, check or no match. The queue reads "Matching open requests" for a few seconds the first time.
8. Press `A` on a card.
   *Expect:* the request is linked to the proposed idea, the count goes up, and a line says which idea the public tracker chose for that request, with an Undo button. Some cards disagree with the public answer, and the line says so: on all 605 closed requests of the sample, "very likely" was right 134 of 140 times. Press **Undo**: the link goes away and the count goes back.

## Other screens

9. **Self-test** tab, press **Run the test**.
   *Expect:* 100 past requests replayed in the order they were filed, each matched using only the links that existed before it. Headcount first pick 65% against 52% for keyword search, and every miss one click away. It only reads.
10. **Repeat ideas** tab, press Merge on a pair.
    *Expect:* a confirm screen that lists every request that will move and the people before and after. Nothing changes until you confirm; Undo restores it.
11. **Settings** tab.
    *Expect:* the Confluence space for the weekly page, the JQL `headcountPeople > 10 ORDER BY headcountPeople DESC` with a Copy button, and the Teamwork Graph state.

## Search by demand

12. In Jira, open the issue search, switch to JQL, and paste the query from Settings.
    *Expect:* the sample ideas, most people first. Add the **People asking** field to the list columns to see the number on each row.
13. Open any sample idea as an issue.
    *Expect:* a **Headcount** section in the right column; Jira's newer issue page keeps it under **Apps** there. Open it for the people behind the count and the requests they came through.

## Confluence

14. In Settings, type the key of a Confluence space (for example the space you use for notes) and press **Save**, then **Write this week's page now**.
    *Expect:* a page "Demand this week in <project>, week of <Monday>" in that space, with the ideas that entered the top 10 or climbed the most, the requests approved, repeat ideas found, and how many open requests still wait. Pressing the button again brings the same page up to date.
15. Edit any Confluence page, type `/Top demand` and pick the macro. In the box that opens, enter the Jira project key and press Save.
    *Expect:* a table of the ten ideas with the most people asking, with their request counts. The Headcount agent answers here too, from the same counts.

## Rovo

16. Open Rovo chat, choose the agent **Headcount**, and ask: "In project <KEY>, what moved in demand this week?"
    *Expect:* a short answer built from the last Recover: each idea named with "now asked by N people, up from place X to place Y". Nothing is described as a gain unless it is.
17. Ask: "A customer says: let us pick the colour of each slice in the pie chart gadget. Which idea is this?"
    *Expect:* the best idea with its key, title, how many people ask for it and a confidence word, plus two other ideas. Then the agent offers: "Shall I count this request toward <idea>? Say yes to approve."
18. Reply **yes**.
    *Expect:* Headcount creates the request in the project as you, links it to the idea and counts it, and the agent gives the new issue key and the new people count. Say no, or nothing, and Jira is unchanged.

## Rovo Search and the Teamwork Graph

19. A Jira admin opens Atlassian Administration > Connected apps and presses **Connect** for Headcount. Then press **Send all counts to the Teamwork Graph now** in Settings.
    *Expect:* "Sent N of N items to the Teamwork Graph".
20. In Rovo Search, filter the source to **Headcount demand** and search in plain words, for example "pie chart colours".
    *Expect:* one conversation per counted idea, "Counted demand for <key>: <title>", and under it one message per request, each starting with the request key and title and saying how many people are on it. Search can take a few minutes to index new objects.

## MCP

The same counts for an AI assistant outside Atlassian, any that accepts a custom MCP connector. A site admin turns it on once.

21. Open `admin.atlassian.com`, then **Apps > Sites > your site > Connected apps > Headcount > Details**. At the bottom, under **Expose tools to MCP-compatible apps**, press **Enable tools**. Do this after Confluence is connected.
    In your assistant's settings, add a custom connector (a remote MCP server), name it Headcount and give it this address: `https://mcp.atlassian.com/forge/88794f4c-36de-4ef1-866b-cafb8afab54c`. Connect, sign in to Atlassian and choose your site.
    In a new chat, ask: "Use Headcount: in project <KEY>, how many people ask for <IDEA KEY>?" Use the key of "Ability to pick Version from another Project", the idea that entered the top 10.
    *Expect:* 261 people, 148 on the idea and 113 more through four closed requests, the same as the page in Jira. All three tools, `which-idea`, `who-is-asking` and `demand-shift`, only read.

## Admin page

22. In Jira, open **Settings > Apps > Headcount** (the admin page).
    *Expect:* whether the Teamwork Graph is connected, each project Headcount is set up in with its weekly page, and the JQL help.

## Your own backlog

23. Open Headcount in a project that has your own issues and press **Use my backlog**.
    *Expect:* Headcount shows which issue types it takes as ideas and which as requests, chosen from your project, and lets you change them. A project too small to rank says so in one sentence, for example "Only 3 ideas. Headcount needs at least 10 to rank."

If a step does not give the expected result, the sentence on screen says what to do next. Every message is plain words with a next step.
