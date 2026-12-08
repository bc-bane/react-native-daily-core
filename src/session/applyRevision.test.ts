import {nextRevision, shouldApplyRevision} from './applyRevision';

describe('revision apply', () => {
  test('unversioned payloads still apply', () => {
    expect(shouldApplyRevision(null, 4)).toBe(true);
  });

  test('only a greater revision applies', () => {
    expect(shouldApplyRevision(5, 4)).toBe(true);
    expect(shouldApplyRevision(4, 4)).toBe(false);
    expect(shouldApplyRevision(3, 4)).toBe(false);
  });

  test('nextRevision keeps the higher value', () => {
    expect(nextRevision(2, 1)).toBe(2);
    expect(nextRevision(1, 4)).toBe(4);
  });
});
