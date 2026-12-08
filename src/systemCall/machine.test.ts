import {
  androidDisconnectCause,
  initialSystemCallState,
  iosEndReason,
  reduceSystemCall,
} from './machine';

describe('system call state machine', () => {
  test('a valid push reports before the completion, and a bad push still reports then fails', () => {
    const valid = reduceSystemCall(initialSystemCallState(), {
      type: 'reportPush',
      callId: 'a',
      valid: true,
    });
    expect(valid.effects.map(effect => effect.kind)).toEqual(['reportIncoming', 'finishPush']);
    expect(valid.state.pushFinished).toBe(true);
    expect(valid.state.reportedToSystem).toBe(true);

    const invalid = reduceSystemCall(initialSystemCallState(), {
      type: 'reportPush',
      callId: 'b',
      valid: false,
    });
    expect(invalid.effects).toEqual([
      {kind: 'reportIncoming', callId: 'b', thenEndFailed: true},
      {kind: 'finishPush'},
      {kind: 'endSystem', reason: 'failed'},
    ]);
  });

  test('Daily join waits for audio activation, and join failure ends failed', () => {
    let state = reduceSystemCall(initialSystemCallState(), {type: 'beginOutgoing', callId: 'a'}).state;
    const before = reduceSystemCall(state, {type: 'audioActivated'});
    expect(before.effects).toEqual([{kind: 'startDailyJoin'}]);
    expect(before.state.dailyJoinStarted).toBe(true);
    const again = reduceSystemCall(before.state, {type: 'audioActivated'});
    expect(again.effects.some(effect => effect.kind === 'startDailyJoin')).toBe(false);

    const failed = reduceSystemCall(before.state, {type: 'joinFailed'});
    expect(failed.state.endReason).toBe('failed');
    expect(failed.effects.some(effect => effect.kind === 'endSystem' && effect.reason === 'failed')).toBe(true);
  });

  test('local hangup requests a system end before leave', () => {
    const result = reduceSystemCall(initialSystemCallState(), {type: 'localHangup'});
    expect(result.effects.map(effect => effect.kind)).toEqual(['requestSystemEnd', 'leaveDaily']);
  });

  test('mute and hold round-trip once', () => {
    const muted = reduceSystemCall(initialSystemCallState(), {type: 'mute', muted: true});
    expect(muted.effects).toEqual([{kind: 'setMuted', muted: true}]);
    expect(reduceSystemCall(muted.state, {type: 'mute', muted: true}).effects).toEqual([]);

    const held = reduceSystemCall(initialSystemCallState(), {type: 'setInactive'});
    expect(held.effects).toEqual([{kind: 'pausePublishing'}]);
    const restored = reduceSystemCall(held.state, {type: 'setActive'});
    expect(restored.effects[0]).toEqual({
      kind: 'restorePublishing',
      publishing: {camera: false, microphone: true},
    });
  });

  test('a second addCall while setup is in progress is rejected', () => {
    const started = reduceSystemCall(initialSystemCallState(), {type: 'beginOutgoing', callId: 'a'});
    expect(reduceSystemCall(started.state, {type: 'secondAddCall'}).effects).toEqual([
      {kind: 'rejectAddCall'},
    ]);
  });

  test('end reasons match the platform enums', () => {
    expect(iosEndReason('remoteEnded')).toBe('remoteEnded');
    expect(iosEndReason('declined')).toBe('declined');
    expect(iosEndReason('unanswered')).toBe('unanswered');
    expect(iosEndReason('failed')).toBe('failed');
    expect(androidDisconnectCause('local')).toBe('LOCAL');
    expect(androidDisconnectCause('remoteEnded')).toBe('REMOTE');
    expect(androidDisconnectCause('declined')).toBe('REJECTED');
    expect(androidDisconnectCause('unanswered')).toBe('MISSED');
    expect(androidDisconnectCause('failed')).toBe('ERROR');
  });
});
