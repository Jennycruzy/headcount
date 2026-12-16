'use strict';
// Writing and removing the link from a request to its idea. No link is written without an approval.

class ApprovalRequired extends Error {
  constructor() { super('A link is only written after a person approves it.'); this.code = 'APPROVAL_REQUIRED'; }
}

/** An approval names who approved and how: { by, at, via }. */
function assertApproval(approval) {
  if (!approval || !approval.by || !approval.at || !approval.via) throw new ApprovalRequired();
}

/**
 * Links `requestKey` to `ideaKey` so the request reads "duplicates idea" and the idea reads "is duplicated by request".
 * The first write on a site is read back; if this site reads the link the other way round, it is flipped once and read back
 * again. With an `orientation` object ({ known, flipped }) shared by the writes of one job, later writes use what the first
 * one learned and skip the read-back. `recheck: false` also skips the look for a link that is already there (a first
 * attempt, where none can exist).
 * @returns {{ id: string|null, type: string }}
 */
async function writeLink({ jira, requestKey, ideaKey, approval, typeName, orientation = null, recheck = true }) {
  assertApproval(approval);
  const type = typeName || (await jira.duplicateLinkType()).name;
  const find = async () => (await jira.linksOf(requestKey)).filter((l) => l.type === type && l.key === ideaKey);
  if (recheck) {
    const already = (await find()).find((l) => l.direction === 'outward');
    if (already) return { id: already.id, type };
  }
  if (orientation && orientation.known) {
    if (orientation.flipped) await jira.addLink(type, requestKey, ideaKey); else await jira.addLink(type, ideaKey, requestKey);
    return { id: null, type };
  }
  await jira.addLink(type, ideaKey, requestKey);
  let found = await find();
  let good = found.find((l) => l.direction === 'outward');
  let flipped = false;
  if (!good && found.length) {
    for (const l of found) await jira.removeLink(l.id);
    await jira.addLink(type, requestKey, ideaKey);
    found = await find();
    good = found.find((l) => l.direction === 'outward');
    flipped = true;
  }
  if (!good) throw new Error(`The link from ${requestKey} to ${ideaKey} was not saved.`);
  if (orientation) { orientation.known = true; orientation.flipped = flipped; }
  return { id: good.id, type };
}

/** Removes the link between a request and an idea (undo). Returns how many links were removed. */
async function removeLinks({ jira, requestKey, ideaKey }) {
  const found = (await jira.linksOf(requestKey)).filter((l) => l.key === ideaKey && /duplicate|evidence/i.test(l.type || ''));
  for (const l of found) await jira.removeLink(l.id);
  return found.length;
}

module.exports = { writeLink, removeLinks, assertApproval, ApprovalRequired };
