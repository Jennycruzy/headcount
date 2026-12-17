'use strict';
// Issues in the shapes the Jira Cloud REST API v3 returns (field names and nesting follow the published response
// examples for "Search for issues using JQL" and "Get issue"), so the code is tested against Jira's own shapes and not
// against the sample's.

const CATEGORY = {
  new: { self: 'https://example.atlassian.net/rest/api/3/statuscategory/2', id: 2, key: 'new', colorName: 'blue-gray', name: 'To Do' },
  indeterminate: { self: 'https://example.atlassian.net/rest/api/3/statuscategory/4', id: 4, key: 'indeterminate', colorName: 'yellow', name: 'In Progress' },
  done: { self: 'https://example.atlassian.net/rest/api/3/statuscategory/3', id: 3, key: 'done', colorName: 'green', name: 'Done' },
};
const status = (name, cat) => ({ self: `https://example.atlassian.net/rest/api/3/status/${name.length}`, description: '', iconUrl: 'https://example.atlassian.net/', name, id: String(10000 + name.length), statusCategory: CATEGORY[cat] });
const OPEN = status('To Do', 'new');
const DOING = status('In Progress', 'indeterminate');
const DONE = status('Done', 'done');
const WONT = status("Won't Do", 'done');

const resolution = (name) => ({ self: 'https://example.atlassian.net/rest/api/3/resolution/10000', id: '10000', name, description: `${name}.` });
const user = (id, displayName) => ({ self: `https://example.atlassian.net/rest/api/3/user?accountId=${id}`, accountId: id, accountType: 'atlassian', emailAddress: undefined, avatarUrls: { '48x48': 'https://avatar.example/48.png' }, displayName: displayName || `Person ${id}`, active: true, timeZone: 'Europe/Berlin' });
const issueType = (name) => ({ self: 'https://example.atlassian.net/rest/api/3/issuetype/10001', id: String(10000 + name.length), description: '', iconUrl: 'https://example.atlassian.net/', name, subtask: name === 'Subtask', hierarchyLevel: name === 'Epic' ? 1 : name === 'Subtask' ? -1 : 0 });
const votes = (n) => ({ self: 'https://example.atlassian.net/rest/api/3/issue/X/votes', votes: n, hasVoted: false });

const para = (text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
/** A description as Jira Cloud stores it: an ADF document. */
const adf = (...paragraphs) => ({ version: 1, type: 'doc', content: paragraphs.map(para) });
const comment = (id, author, text) => ({ id: String(id), author: user(author), body: adf(text), created: '2026-03-02T10:00:00.000+0000', updated: '2026-03-02T10:00:00.000+0000' });

/**
 * Adds one issue the way a real project holds it. `o`: { type, summary, description (ADF, string or null), status, resolution,
 * reporter (account id), commenters (account ids), votes, created, labels }.
 */
function add(fake, project, o) {
  const extra = {
    status: o.status || OPEN,
    resolution: o.resolution ? resolution(o.resolution) : null,
    reporter: o.reporter ? user(o.reporter) : null,
    comment: { comments: (o.commenters || []).map((c, i) => comment(i + 1, c, 'Same here.')), self: 'x', maxResults: 1048576, total: (o.commenters || []).length, startAt: 0 },
    votes: o.votes === undefined ? votes(0) : o.votes,
    created: o.created || '2026-03-01T09:00:00.000+0000',
  };
  const issue = fake.addIssue(project, { summary: o.summary, description: o.description === undefined ? null : o.description, labels: o.labels || [], issuetype: issueType(o.type) }, extra);
  return issue.key;
}

module.exports = { add, adf, para, user, status, OPEN, DOING, DONE, WONT, CATEGORY, resolution, issueType };
