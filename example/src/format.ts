import {DailyCallError} from 'react-native-daily-core';

export function dailyMessage(raw: string): string {
  const text = raw
    .replace(/^Error handling \w+:\s*/, '')
    .replace(/request\(Daily\.RequestError\(message:\s*Optional\("([\s\S]*)"\)\)\)/, '$1');
  if (text.includes('UserMustBeAdmin')) {
    return 'Only an admin can do that in this room.';
  }
  if (text.includes('RecordingNotEnabled')) {
    return 'Recording is not turned on for this room.';
  }
  if (text.includes('TranscriptionNotEnabled')) {
    return 'Transcription is not turned on for this room.';
  }
  const leaf = text.match(/([A-Za-z][A-Za-z0-9]+)\)*$/);
  if (leaf && leaf[1] !== text.trim() && /[A-Z]/.test(leaf[1])) {
    return leaf[1].replace(/([a-z])([A-Z])/g, '$1 $2');
  }
  return text;
}

export function errorText(caught: unknown): string {
  if (caught instanceof DailyCallError) {
    return dailyMessage(caught.message || caught.code);
  }
  return dailyMessage(caught instanceof Error ? caught.message : String(caught));
}

export async function tryCall(
  action: () => Promise<unknown>,
  onError: (message: string) => void,
): Promise<void> {
  try {
    await action();
  } catch (caught) {
    onError(errorText(caught));
  }
}

export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const padded = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${padded}`;
  }
  return `${minutes}:${padded}`;
}

export function formatWhen(epoch: number | null): string | null {
  if (epoch == null || epoch <= 0) {
    return null;
  }
  const ms = epoch < 1_000_000_000_000 ? epoch * 1000 : epoch;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function networkLabel(threshold: string | null | undefined): string {
  if (!threshold) {
    return 'Connecting';
  }
  const word = threshold.replace(/[-_]/g, ' ');
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function networkColor(threshold: string | null | undefined): string {
  if (!threshold) {
    return 'rgba(247,245,242,0.45)';
  }
  const value = threshold.toLowerCase();
  if (value.includes('good') || value.includes('high') || value.includes('excellent')) {
    return '#3DDC97';
  }
  if (
    value.includes('low') ||
    value.includes('poor') ||
    value.includes('bad') ||
    value.includes('very')
  ) {
    return '#FF9F0A';
  }
  return '#64D2FF';
}

export function rate(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) {
    return '—';
  }
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)} Mbps`;
  }
  if (abs >= 1000) {
    return `${Math.round(value / 1000)} kbps`;
  }
  return `${Math.round(value)} bps`;
}

export function loss(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) {
    return '—';
  }
  const percent = value <= 1 ? value * 100 : value;
  return `${percent.toFixed(1)}%`;
}

export function linkProblem(status: string | null): string | null {
  if (!status) {
    return null;
  }
  const value = status.toLowerCase();
  if (
    value.includes('interrupt') ||
    value.includes('reconnect') ||
    value.includes('offline') ||
    value.includes('lost') ||
    value.includes('fail')
  ) {
    return status;
  }
  return null;
}
