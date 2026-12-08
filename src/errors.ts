import {parseDailyError} from './contract/wire';

export class DailyCallError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DailyCallError';
    this.code = code;
  }
}

export function toDailyCallError(caught: unknown): DailyCallError {
  if (caught instanceof DailyCallError) {
    return caught;
  }
  const message = caught instanceof Error ? caught.message : String(caught);
  const parsed = parseDailyError(message);
  return new DailyCallError(parsed.code, parsed.message);
}
