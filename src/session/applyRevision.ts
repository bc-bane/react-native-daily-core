/** True when this revision should replace the cache. Unversioned payloads still apply. */
export function shouldApplyRevision(
  rev: number | null,
  lastRev: number,
): boolean {
  if (rev == null) {
    return true;
  }
  return rev > lastRev;
}

export function nextRevision(rev: number | null, lastRev: number): number {
  if (rev == null || rev <= lastRev) {
    return lastRev;
  }
  return rev;
}
