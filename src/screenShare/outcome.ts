export type ScreenShareOutcome = 'started' | 'denied' | 'canceled' | 'failed';

export function classifyScreenShareError(error: string | null): ScreenShareOutcome {
  if (error == null || error.length === 0) {
    return 'started';
  }
  const compact = error.toLowerCase();
  if (compact.includes('permission was not granted') || compact.includes('not granted')) {
    return 'denied';
  }
  if (
    compact.includes('cancelled') ||
    compact.includes('canceled') ||
    compact.includes('dismissed')
  ) {
    return 'canceled';
  }
  return 'failed';
}

export function screenShareErrorCode(outcome: ScreenShareOutcome): string | null {
  if (outcome === 'started') {
    return null;
  }
  if (outcome === 'denied') {
    return 'screenShareDenied';
  }
  if (outcome === 'canceled') {
    return 'screenShareCanceled';
  }
  return 'screenShareFailed';
}
