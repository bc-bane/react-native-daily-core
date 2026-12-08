export type SystemCallPhase =
  | 'idle'
  | 'reporting'
  | 'ringing'
  | 'connecting'
  | 'active'
  | 'held'
  | 'ended';

export interface PublishingSnapshot {
  camera: boolean;
  microphone: boolean;
}

export interface SystemCallState {
  phase: SystemCallPhase;
  callId: string | null;
  /** PushKit completion must wait until a call has been reported. */
  reportedToSystem: boolean;
  pushFinished: boolean;
  audioActivated: boolean;
  dailyJoinStarted: boolean;
  muted: boolean;
  publishing: PublishingSnapshot;
  heldPublishing: PublishingSnapshot | null;
  setupInProgress: boolean;
  endReason: string | null;
}

export type SystemCallAction =
  | {type: 'reportPush'; callId: string; valid: boolean}
  | {type: 'beginOutgoing'; callId: string}
  | {type: 'secondAddCall'}
  | {type: 'answer'}
  | {type: 'audioActivated'}
  | {type: 'audioDeactivated'; ended: boolean}
  | {type: 'joinSucceeded'}
  | {type: 'joinFailed'}
  | {type: 'localHangup'}
  | {type: 'remoteEnded'}
  | {type: 'declined'}
  | {type: 'missed'}
  | {type: 'mute'; muted: boolean}
  | {type: 'setInactive'}
  | {type: 'setActive'}
  | {type: 'providerReset'};

export type SystemCallEffect =
  | {kind: 'reportIncoming'; callId: string; thenEndFailed: boolean}
  | {kind: 'finishPush'}
  | {kind: 'rejectAddCall'}
  | {kind: 'configureAudio'}
  | {kind: 'startDailyJoin'}
  | {kind: 'reportConnected'}
  | {kind: 'endSystem'; reason: string}
  | {kind: 'requestSystemEnd'; reason: string}
  | {kind: 'pausePublishing'}
  | {kind: 'restorePublishing'; publishing: PublishingSnapshot}
  | {kind: 'setMuted'; muted: boolean}
  | {kind: 'leaveDaily'}
  | {kind: 'resetProvider'};

export function initialSystemCallState(): SystemCallState {
  return {
    phase: 'idle',
    callId: null,
    reportedToSystem: false,
    pushFinished: false,
    audioActivated: false,
    dailyJoinStarted: false,
    muted: false,
    publishing: {camera: false, microphone: true},
    heldPublishing: null,
    setupInProgress: false,
    endReason: null,
  };
}

function end(
  state: SystemCallState,
  reason: string,
): {state: SystemCallState; effects: SystemCallEffect[]} {
  return {
    state: {
      ...state,
      phase: 'ended',
      setupInProgress: false,
      audioActivated: false,
      endReason: reason,
      pushFinished: state.reportedToSystem ? true : state.pushFinished,
    },
    effects: [
      {kind: 'endSystem', reason},
      {kind: 'leaveDaily'},
      ...(state.reportedToSystem && !state.pushFinished
        ? [{kind: 'finishPush' as const}]
        : []),
    ],
  };
}

export function reduceSystemCall(
  state: SystemCallState,
  action: SystemCallAction,
): {state: SystemCallState; effects: SystemCallEffect[]} {
  switch (action.type) {
    case 'secondAddCall':
      return {state, effects: [{kind: 'rejectAddCall'}]};
    case 'reportPush': {
      if (state.setupInProgress || state.phase === 'active' || state.phase === 'connecting') {
        return {state, effects: [{kind: 'rejectAddCall'}]};
      }
      if (!action.valid) {
        return {
          state: {
            ...state,
            phase: 'ended',
            callId: action.callId,
            setupInProgress: false,
            reportedToSystem: true,
            pushFinished: true,
            endReason: 'failed',
          },
          effects: [
            {kind: 'reportIncoming', callId: action.callId, thenEndFailed: true},
            {kind: 'finishPush'},
            {kind: 'endSystem', reason: 'failed'},
          ],
        };
      }
      return {
        state: {
          ...state,
          phase: 'ringing',
          callId: action.callId,
          setupInProgress: true,
          reportedToSystem: true,
          pushFinished: true,
        },
        effects: [
          {kind: 'reportIncoming', callId: action.callId, thenEndFailed: false},
          {kind: 'finishPush'},
        ],
      };
    }
    case 'beginOutgoing': {
      if (state.setupInProgress) {
        return {state, effects: [{kind: 'rejectAddCall'}]};
      }
      return {
        state: {
          ...state,
          phase: 'connecting',
          callId: action.callId,
          setupInProgress: true,
          reportedToSystem: true,
        },
        effects: [{kind: 'configureAudio'}],
      };
    }
    case 'answer':
      return {
        state: {...state, phase: 'connecting', setupInProgress: false},
        effects: [{kind: 'configureAudio'}],
      };
    case 'audioActivated': {
      const startJoin = !state.dailyJoinStarted;
      return {
        state: {
          ...state,
          phase: state.phase === 'held' ? 'active' : state.phase === 'ended' ? 'ended' : 'connecting',
          audioActivated: true,
          dailyJoinStarted: true,
          setupInProgress: false,
        },
        effects: startJoin ? [{kind: 'startDailyJoin'}] : [{kind: 'restorePublishing', publishing: state.heldPublishing ?? state.publishing}],
      };
    }
    case 'audioDeactivated':
      if (action.ended || state.phase === 'ended') {
        return {
          state: {...state, audioActivated: false},
          effects: [],
        };
      }
      return {
        state: {
          ...state,
          phase: 'held',
          audioActivated: false,
          heldPublishing: state.publishing,
        },
        effects: [{kind: 'pausePublishing'}],
      };
    case 'joinSucceeded':
      return {
        state: {...state, phase: 'active', setupInProgress: false},
        effects: [{kind: 'reportConnected'}],
      };
    case 'joinFailed':
      return end({...state, dailyJoinStarted: true}, 'failed');
    case 'localHangup':
      return {
        state: {...state, phase: 'ended', endReason: 'local', setupInProgress: false},
        effects: [
          {kind: 'requestSystemEnd', reason: 'local'},
          {kind: 'leaveDaily'},
        ],
      };
    case 'remoteEnded':
      return end(state, 'remoteEnded');
    case 'declined':
      return end(state, 'declined');
    case 'missed':
      return end(state, 'unanswered');
    case 'mute':
      if (state.muted === action.muted) {
        return {state, effects: []};
      }
      return {
        state: {...state, muted: action.muted},
        effects: [{kind: 'setMuted', muted: action.muted}],
      };
    case 'setInactive':
      return {
        state: {
          ...state,
          phase: 'held',
          heldPublishing: state.publishing,
        },
        effects: [{kind: 'pausePublishing'}],
      };
    case 'setActive':
      return {
        state: {
          ...state,
          phase: 'active',
          heldPublishing: null,
        },
        effects: [
          {
            kind: 'restorePublishing',
            publishing: state.heldPublishing ?? state.publishing,
          },
        ],
      };
    case 'providerReset':
      return {
        state: initialSystemCallState(),
        effects: [{kind: 'leaveDaily'}, {kind: 'resetProvider'}],
      };
    default:
      return {state, effects: []};
  }
}

export function iosEndReason(reason: string): string {
  switch (reason) {
    case 'local':
      return 'local';
    case 'remoteEnded':
      return 'remoteEnded';
    case 'declined':
      return 'declined';
    case 'unanswered':
      return 'unanswered';
    default:
      return 'failed';
  }
}

export function androidDisconnectCause(reason: string): string {
  switch (reason) {
    case 'local':
      return 'LOCAL';
    case 'remoteEnded':
      return 'REMOTE';
    case 'declined':
      return 'REJECTED';
    case 'unanswered':
      return 'MISSED';
    default:
      return 'ERROR';
  }
}
