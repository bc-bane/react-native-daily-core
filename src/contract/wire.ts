export function normalizeParticipantId(id: string): string {
  return id.toLowerCase();
}

export function normalizeLeaveReason(raw: string): string {
  const compact = raw.toLowerCase().replace(/[_-]/g, '');
  if (compact === 'left' || compact === 'leftcall') {
    return 'left';
  }
  if (compact === 'hidden') {
    return 'hidden';
  }
  if (compact === 'ejected' || compact === 'kicked') {
    return 'ejected';
  }
  return 'unknown';
}

export function wireError(code: string, message: string): string {
  return JSON.stringify({code, message});
}

export interface WireEnvelope {
  rev: number | null;
  data: unknown;
}

/** Events are `{rev, data}`. Snapshots are `{rev, ...fields}`. Missing rev stays unversioned. */
export function unwrapWire(payload: unknown): WireEnvelope {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {rev: null, data: payload};
  }
  const record = payload as Record<string, unknown>;
  if (!('rev' in record)) {
    return {rev: null, data: payload};
  }
  const rev = typeof record.rev === 'number' ? record.rev : Number(record.rev);
  if (Number.isNaN(rev)) {
    return {rev: null, data: payload};
  }
  if ('data' in record) {
    return {rev, data: record.data};
  }
  const data: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    if (key !== 'rev') {
      data[key] = record[key];
    }
  }
  return {rev, data};
}

/** ISO-8601 UTC with milliseconds, so iOS and Android caption times match. */
export function canonicalTranscriptionTimestamp(raw: string): string {
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) {
    return raw;
  }
  return new Date(parsed).toISOString();
}

/**
 * `connection:event`, matching the Android enum names (`signalling:connected`).
 * Also accepts a JSON object string and the Kotlin data-class toString.
 */
export function canonicalNetworkStatus(status: string): string {
  const trimmed = status.trim();
  const pair = /^([A-Za-z][A-Za-z0-9]*):([A-Za-z][A-Za-z0-9]*)$/.exec(trimmed);
  if (pair) {
    return `${pair[1]}:${pair[2]}`;
  }
  try {
    const parsed = JSON.parse(trimmed) as {connection?: unknown; event?: unknown};
    if (typeof parsed.connection === 'string' && typeof parsed.event === 'string') {
      return `${parsed.connection}:${parsed.event}`;
    }
  } catch {
    // Fall through to the Kotlin toString form.
  }
  const named =
    /connection\s*[=:]\s*"?([A-Za-z][A-Za-z0-9]*)"?[\s\S]*event\s*[=:]\s*"?([A-Za-z][A-Za-z0-9]*)"?/i.exec(
      trimmed,
    );
  if (named) {
    return `${named[1]}:${named[2]}`;
  }
  return trimmed;
}

export function parseDailyError(raw: string): {code: string; message: string} {
  try {
    const parsed = JSON.parse(raw) as {code?: unknown; message?: unknown};
    if (typeof parsed.code === 'string' && typeof parsed.message === 'string') {
      return {code: parsed.code, message: parsed.message};
    }
  } catch {
    // Plain native strings become an unknown-code error.
  }
  return {code: 'unknown', message: raw};
}
