import {useMemo, useSyncExternalStore} from 'react';
import type {CallClient} from './CallClient';
import type {
  AvailableDevices,
  CallState,
  InputSettings,
  NetworkStats,
  Participant,
  Participants,
  PublishingSettings,
  VideoSendSettings,
  SubscriptionsByParticipant,
} from './types';

function useCallSnapshot<T>(call: CallClient | null, read: (client: CallClient) => T, empty: T): T {
  return useSyncExternalStore(
    onStoreChange => (call ? call.subscribe(onStoreChange) : () => undefined),
    () => (call ? read(call) : empty),
    () => (call ? read(call) : empty),
  );
}

const emptyParticipants: Participants = {local: null, all: {}};
const emptyInputs: InputSettings = {
  camera: {isEnabled: false},
  microphone: {isEnabled: false},
  screenVideo: {isEnabled: false},
};
const emptySendSettings: VideoSendSettings = {
  allowAdaptiveLayers: true,
  preferredCodec: 'vp8',
  startBitrate: 1_000_000,
  adaptiveLayerMaxBitrate: null,
  maxQuality: 'high',
  encodings: null,
};
const emptyPublishing: PublishingSettings = {
  camera: {isPublishing: false, sendSettings: emptySendSettings},
  microphone: {isPublishing: false, sendSettings: {channelConfig: 'mono', bitrate: null}},
  screenVideo: {isPublishing: false, sendSettings: emptySendSettings},
};
const emptyDevices: AvailableDevices = {camera: [], microphone: [], speaker: [], audio: []};

/** Subscribe to call state for React Compiler–friendly function components. */
export function useCallState(call: CallClient | null): CallState {
  return useCallSnapshot(call, client => client.callState(), 'initialized');
}

/** Subscribe to participants for React Compiler–friendly function components. */
export function useParticipants(call: CallClient | null): Participants {
  return useCallSnapshot(call, client => client.participants(), emptyParticipants);
}

/** Remote participant list derived from {@link useParticipants}. */
export function useRemoteParticipants(call: CallClient | null): Participant[] {
  const {all} = useParticipants(call);
  return useMemo(
    () => Object.values(all).filter(person => !person.info.isLocal),
    [all],
  );
}

export function useInputs(call: CallClient | null): InputSettings {
  return useCallSnapshot(call, client => client.inputs(), emptyInputs);
}

export function usePublishing(call: CallClient | null): PublishingSettings {
  return useCallSnapshot(call, client => client.publishing(), emptyPublishing);
}

export function useActiveSpeaker(call: CallClient | null): Participant | null {
  return useCallSnapshot(call, client => client.activeSpeaker(), null);
}

export function useAvailableDevices(call: CallClient | null): AvailableDevices {
  return useCallSnapshot(call, client => client.availableDevices(), emptyDevices);
}

export function useNetworkStats(call: CallClient | null): NetworkStats | null {
  return useCallSnapshot(call, client => client.networkStats(), null);
}

export function useSubscriptions(call: CallClient | null): SubscriptionsByParticipant {
  return useCallSnapshot(call, client => client.subscriptions(), {});
}
