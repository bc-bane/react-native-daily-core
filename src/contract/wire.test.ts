import {
  canonicalNetworkStatus,
  canonicalTranscriptionTimestamp,
  normalizeLeaveReason,
  normalizeParticipantId,
  parseDailyError,
  unwrapWire,
} from './wire';

describe('wire contract', () => {
  test('participant ids are lowercase', () => {
    expect(normalizeParticipantId('A-B')).toBe('a-b');
  });

  test('leave reasons share one set', () => {
    expect(normalizeLeaveReason('leftCall')).toBe('left');
    expect(normalizeLeaveReason('LEFT')).toBe('left');
    expect(normalizeLeaveReason('hidden')).toBe('hidden');
    expect(normalizeLeaveReason('kicked')).toBe('ejected');
    expect(normalizeLeaveReason('other')).toBe('unknown');
  });

  test('events unwrap rev and data, snapshots unwrap the remaining fields', () => {
    expect(unwrapWire({rev: 2, data: {state: 'joined'}})).toEqual({
      rev: 2,
      data: {state: 'joined'},
    });
    expect(unwrapWire({rev: 3, callState: 'left'})).toEqual({
      rev: 3,
      data: {callState: 'left'},
    });
    expect(unwrapWire({callState: 'joined'}).rev).toBeNull();
  });

  test('caption timestamps and connection status use one shape', () => {
    expect(canonicalTranscriptionTimestamp('2020-01-02T03:04:05Z')).toBe('2020-01-02T03:04:05.000Z');
    expect(canonicalTranscriptionTimestamp('not-a-date')).toBe('not-a-date');
    expect(canonicalNetworkStatus('signalling:connected')).toBe('signalling:connected');
    expect(canonicalNetworkStatus('{"connection":"recvTransport","event":"interrupted"}')).toBe(
      'recvTransport:interrupted',
    );
    expect(
      canonicalNetworkStatus('NetworkConnectionStatusUpdate(connection=sendTransport, event=connected)'),
    ).toBe('sendTransport:connected');
  });

  test('parseDailyError reads code and message', () => {
    expect(parseDailyError('{"code":"daily","message":"nope"}')).toEqual({
      code: 'daily',
      message: 'nope',
    });
  });
});
