// Walks the closed requests that lead to an idea through "is duplicated by" links.
// Each issue is visited once, so a chain that loops back on itself ends.

export const duplicatedBy = (row) => row.links.filter((l) => l.type === 'Duplicate' && l.direction === 'inward').map((l) => l.key);

/**
 * @param {string} rootKey the open idea
 * @param {Map<string, object>} rows issues already loaded, by key
 * @param {(keys: string[]) => Promise<void>} load fetches the issues named by keys into rows
 * @returns closed requests (resolution Duplicate) with the key they point to and their depth
 */
export async function walkRequests(rootKey, rows, load) {
  const visited = new Set([rootKey]);
  const requests = [];
  let frontier = [{ key: rootKey, depth: 0 }];
  while (frontier.length) {
    const batch = [];
    for (const f of frontier) {
      for (const key of duplicatedBy(rows.get(f.key))) {
        if (visited.has(key)) continue;
        visited.add(key);
        batch.push({ key, depth: f.depth + 1, parent: f.key });
      }
    }
    await load(batch.map((b) => b.key));
    frontier = [];
    for (const b of batch) {
      const row = rows.get(b.key);
      if (!row || row.resolution !== 'Duplicate') continue;
      requests.push({ ...row, parent: b.parent, depth: b.depth });
      frontier.push(b);
    }
  }
  return requests;
}
