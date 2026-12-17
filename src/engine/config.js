'use strict';
// What counts as an idea, what counts as a request, and which links tie a request to an idea, for one project.
// The defaults are chosen from the issue types the project really has, shown on screen, and can be changed there.
// Nothing here knows the sample's project keys or custom fields.

const DEFAULT_LINK_TYPES = ['Duplicate', 'is evidence for', 'Relates'];
const IDEA_LABEL = 'headcount-idea';
const MIN_IDEAS = 10; // fewer ideas than this cannot be ranked in a way that says anything
const MIN_LINKS = 20; // fewer links than this cannot test the matcher
// Types that read as ideas, in the order they are preferred.
const IDEA_NAMES = ['idea', 'suggestion', 'feature request', 'epic'];

const clean = (list) => [...new Set((Array.isArray(list) ? list : []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 20);
const lower = (list) => list.map((x) => x.toLowerCase());

/**
 * Picks the defaults for a project from its issue types: [{ name, subtask }].
 * Ideas: the first of Idea, Suggestion, Feature request or Epic that exists; a project with none of them has its ideas
 * marked with the label headcount-idea. Requests: every other type that is not a sub-task.
 */
function chooseDefaults(issueTypes) {
  const types = (issueTypes || []).filter((t) => t && t.name);
  const names = types.map((t) => t.name);
  let ideaTypes = [];
  for (const wanted of IDEA_NAMES) {
    const hit = names.find((n) => n.toLowerCase() === wanted);
    if (hit) { ideaTypes = [hit]; break; }
  }
  const requestTypes = types.filter((t) => !t.subtask && !ideaTypes.includes(t.name)).map((t) => t.name);
  return { ideaTypes, requestTypes, linkTypes: [...DEFAULT_LINK_TYPES], ideaLabel: IDEA_LABEL };
}

/** A config as the screens send it: lists of names, cleaned. Missing parts fall back to `base`. */
function normalize(raw, base) {
  const b = base || { ideaTypes: [], requestTypes: [], linkTypes: DEFAULT_LINK_TYPES };
  const pick = (k) => (raw && Array.isArray(raw[k]) ? clean(raw[k]) : clean(b[k]));
  const out = { ideaTypes: pick('ideaTypes'), requestTypes: pick('requestTypes'), linkTypes: pick('linkTypes'), ideaLabel: IDEA_LABEL };
  if (!out.linkTypes.length) out.linkTypes = [...DEFAULT_LINK_TYPES];
  return out;
}

/** The test functions the counting code uses. Without a config the old rules apply (Idea or Suggestion; any other issue is a request). */
function compile(config) {
  if (!config) return null;
  const ideas = new Set(lower(config.ideaTypes || []));
  const requests = new Set(lower(config.requestTypes || []));
  const links = new Set(lower(config.linkTypes || DEFAULT_LINK_TYPES));
  return {
    config,
    isIdeaType: (name) => ideas.has(String(name || '').toLowerCase()),
    // An empty request list means every type that is not an idea.
    isRequestType: (name) => !requests.size || requests.has(String(name || '').toLowerCase()),
    isLinkType: (name) => links.has(String(name || '').toLowerCase()),
  };
}

/** A value quoted for JQL. */
const quoteJql = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** JQL for the issues that are ideas: the configured types, or the label. Quotes in names are escaped. */
function ideaJql(config) {
  const q = quoteJql;
  const parts = [`labels = ${q(IDEA_LABEL)}`];
  const types = (config && config.ideaTypes) || ['Idea', 'Suggestion'];
  if (types.length) parts.push(`issuetype in (${types.map(q).join(', ')})`);
  return parts.length > 1 ? `(${parts.join(' OR ')})` : parts[0];
}

/** The sentence for a project too small to rank, or null. Used by every screen so they agree. */
function smallProject({ ideas, links }, { minIdeas = MIN_IDEAS, minLinks = MIN_LINKS } = {}) {
  const out = { ranking: null, selftest: null };
  if (ideas !== undefined && ideas !== null && ideas < minIdeas) out.ranking = ideas === 0 ? `No ideas yet. Headcount needs at least ${minIdeas} to rank.` : `Only ${ideas} ${ideas === 1 ? 'idea' : 'ideas'}. Headcount needs at least ${minIdeas} to rank.`;
  if (links !== undefined && links !== null && links < minLinks) out.selftest = links === 0 ? `No links yet. Self-test needs at least ${minLinks}.` : `Only ${links} ${links === 1 ? 'link' : 'links'}. Self-test needs at least ${minLinks}.`;
  return out;
}

module.exports = { chooseDefaults, normalize, compile, ideaJql, quoteJql, smallProject, MIN_IDEAS, MIN_LINKS, DEFAULT_LINK_TYPES, IDEA_LABEL };
