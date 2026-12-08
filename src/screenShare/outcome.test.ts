import {classifyScreenShareError, screenShareErrorCode} from './outcome';

describe('screen share outcome', () => {
  test('maps denial, cancel, and failure', () => {
    expect(classifyScreenShareError(null)).toBe('started');
    expect(classifyScreenShareError('Screen share permission was not granted')).toBe('denied');
    expect(classifyScreenShareError('Screen share was cancelled')).toBe('canceled');
    expect(screenShareErrorCode('denied')).toBe('screenShareDenied');
    expect(screenShareErrorCode('canceled')).toBe('screenShareCanceled');
    expect(screenShareErrorCode('failed')).toBe('screenShareFailed');
    expect(screenShareErrorCode('started')).toBeNull();
  });
});
