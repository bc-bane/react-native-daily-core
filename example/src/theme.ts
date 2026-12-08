export const paper = {
  background: '#F3EFE7',
  card: '#FFFCF8',
  inset: '#E7E1D6',
  ink: '#1A1612',
  stone: '#6E675F',
  clay: '#8C7358',
  line: '#E3DBD0',
  danger: '#8E2B22',
  dangerBg: '#F6E4E0',
};

export const stage = {
  bg: '#000000',
  text: '#F7F5F2',
  muted: 'rgba(247,245,242,0.64)',
  faint: 'rgba(247,245,242,0.42)',
  line: 'rgba(255,255,255,0.12)',
  fill: '#F4F1EA',
  ink: '#1A1612',
  accent: '#3DDC97',
  hangup: '#FF453A',
  live: '#FF9F0A',
  sheet: '#121417',
  card: '#1C1F26',
  info: '#64D2FF',
};

const avatars = ['#3C4F66', '#5C4636', '#3E5348', '#543E49', '#3A3F55', '#4A5338'];

export function avatarColor(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 33 + seed.charCodeAt(index)) >>> 0;
  }
  return avatars[hash % avatars.length] ?? avatars[0];
}
