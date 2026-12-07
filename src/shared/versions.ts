export const VERSION = /^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}(?:-[0-9A-Za-z.-]{1,60})?$/;
const ADVISORY = '[A-Z]{2,10}-[A-Za-z0-9-]{4,40}';
const BARE = '[0-9]{1,4}\\.[0-9]{1,4}\\.[0-9]{1,4}(?:-[0-9A-Za-z.-]{1,60})?';
export const MAX_ADVISORY_IDS = 10;
// "15.5.27 → 15.5.29 · GHSA-…, GHSA-… +3": the arrow part is missing when some advisory has no fixed release yet.
const EVIDENCE = new RegExp(`^${BARE}(?: → ${BARE})? · ${ADVISORY}(?:, ${ADVISORY}){0,${MAX_ADVISORY_IDS - 1}}(?: \\+[0-9]{1,3})?$`);

export function isVersionEvidence(evidence: string): boolean {
  return EVIDENCE.test(evidence);
}

function identifiers(part: string): (number | string)[] {
  return part.split('.').map(id => (/^[0-9]+$/.test(id) ? Number(id) : id));
}

/** Semver order: numeric core first, then a prerelease sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const [coreA, ...preA] = a.split('-');
  const [coreB, ...preB] = b.split('-');
  const numsA = coreA.split('.').map(Number);
  const numsB = coreB.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (numsA[i] || 0) - (numsB[i] || 0);
    if (diff !== 0) return Math.sign(diff);
  }
  if (preA.length === 0 || preB.length === 0) return preB.length - preA.length === 0 ? 0 : preA.length === 0 ? 1 : -1;
  const idsA = identifiers(preA.join('-'));
  const idsB = identifiers(preB.join('-'));
  for (let i = 0; i < Math.max(idsA.length, idsB.length); i++) {
    const x = idsA[i];
    const y = idsB[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return Math.sign(x - y);
    if (typeof x === 'number') return -1;
    if (typeof y === 'number') return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}
