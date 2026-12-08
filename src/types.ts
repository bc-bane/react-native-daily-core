export type CallState =
  | 'initialized'
  | 'joining'
  | 'joined'
  | 'leaving'
  | 'left';

export type MediaStateName =
  | 'blocked'
  | 'off'
  | 'receivable'
  | 'loading'
  | 'playable'
  | 'interrupted';

export type TrackSubscriptionState = 'subscribed' | 'staged' | 'unsubscribed';

/** `camera`, `screenVideo`, or the name passed to `addCustomVideoTrack`. */
export type VideoSource = 'camera' | 'screenVideo' | (string & {});

export interface ParticipantMediaInfo {
  state: MediaStateName;
  subscribed: TrackSubscriptionState;
}

export interface ParticipantInfo {
  isLocal: boolean;
  isOwner: boolean;
  userId: string | null;
  userName: string | null;
}

export interface ParticipantMedia {
  camera: ParticipantMediaInfo;
  microphone: ParticipantMediaInfo;
  screenVideo: ParticipantMediaInfo;
  screenAudio: ParticipantMediaInfo;
  customVideo?: Record<string, ParticipantMediaInfo>;
  customAudio?: Record<string, ParticipantMediaInfo>;
}

export interface Participant {
  id: string;
  info: ParticipantInfo;
  media: ParticipantMedia | null;
}

export interface Participants {
  local: Participant | null;
  all: {[id: string]: Participant};
}

export interface ParticipantCounts {
  present: number;
  hidden: number;
}

export interface MediaEnabledState {
  isEnabled: boolean;
}

export interface InputSettings {
  camera: MediaEnabledState;
  microphone: MediaEnabledState;
  screenVideo: MediaEnabledState;
  customVideo?: Record<string, MediaEnabledState>;
  customAudio?: Record<string, MediaEnabledState>;
}

export type VideoCodec = 'vp8' | 'vp9' | 'h264' | 'h265';

export interface VideoSendSettings {
  allowAdaptiveLayers: boolean;
  preferredCodec: VideoCodec;
  startBitrate: number;
  adaptiveLayerMaxBitrate: number | null;
}

export interface VideoSendSettingsUpdate {
  allowAdaptiveLayers?: boolean;
  /** `null` clears a codec chosen earlier. */
  preferredCodec?: VideoCodec | null;
  startBitrate?: number;
  /** `null` removes a cap set earlier. A cap never goes below 200000. */
  adaptiveLayerMaxBitrate?: number | null;
}

export interface VideoPublishingState {
  isPublishing: boolean;
  sendSettings: VideoSendSettings;
}

export interface MicrophonePublishingState {
  isPublishing: boolean;
}

export interface PublishingSettings {
  camera: VideoPublishingState;
  microphone: MicrophonePublishingState;
  screenVideo: VideoPublishingState;
  customVideo?: Record<string, VideoPublishingState>;
  customAudio?: Record<string, MicrophonePublishingState>;
}

export interface VideoPublishingUpdate {
  isPublishing?: boolean;
  sendSettings?: VideoSendSettingsUpdate;
}

export interface PublishingSettingsUpdate {
  camera?: VideoPublishingUpdate;
  microphone?: {isPublishing?: boolean};
  screenVideo?: VideoPublishingUpdate;
  customVideo?: Record<string, VideoPublishingUpdate>;
  customAudio?: Record<string, {isPublishing?: boolean}>;
}

export interface ConnectionSettings {
  initialReceiveBitrate?: number;
}

export interface MediaDeviceInfo {
  deviceId: string;
  groupId: string;
  kind: string;
  label: string;
}

export interface AvailableDevices {
  camera: MediaDeviceInfo[];
  microphone: MediaDeviceInfo[];
  speaker: MediaDeviceInfo[];
  audio: MediaDeviceInfo[];
}

export interface NetworkStats {
  quality: number;
  threshold: string;
  previousThreshold: string | null;
}

export interface ClientSettingsUpdate {
  camera?: boolean;
  microphone?: boolean;
  connection?: ConnectionSettings;
}

export type CameraFacingMode = 'user' | 'environment';

export interface InputSettingsPatch {
  camera?: {
    isEnabled?: boolean;
    facingMode?: CameraFacingMode;
  };
  microphone?: {
    isEnabled?: boolean;
  };
  screenVideo?: {
    isEnabled?: boolean;
  };
}

export interface SystemCallConfig {
  displayName: string;
  supportsVideo?: boolean;
  includesCallsInRecents?: boolean;
  /** Template image name in the app asset catalog. CallKit masks it. */
  iconTemplate?: string;
}

export interface SystemCallJoinOptions {
  handle: string;
  handleType?: 'generic' | 'phoneNumber';
  hasVideo?: boolean;
}

export interface NotificationConfig {
  title?: string;
  text?: string;
  iconName?: string;
}

export interface CreateOptions {
  systemCall?: SystemCallConfig;
  notification?: NotificationConfig;
}

export interface IncomingCallOptions extends SystemCallJoinOptions {
  callId: string;
  url?: string;
  token?: string;
  displayName?: string;
}

export interface JoinOptions {
  url: string;
  token?: string;
  clientSettings?: ClientSettingsUpdate;
  systemCall?: SystemCallJoinOptions;
}

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface IceConfig {
  iceServers: IceServer[];
}

export interface TranscriptionSettings {
  language?: string;
  model?: string;
  profanityFilter?: boolean;
  punctuate?: boolean;
  includeRawResponse?: boolean;
}

export interface LiveStreamStartOptions {
  rtmpUrls?: string[];
  preconfigured?: string[];
  streamId?: string;
  forceNew?: boolean;
}

export interface RecordingStartOptions {
  streamId?: string;
  forceNew?: boolean;
}

export interface SubscriptionMediaState {
  camera?: TrackSubscriptionState;
  microphone?: TrackSubscriptionState;
  screenVideo?: TrackSubscriptionState;
  screenAudio?: TrackSubscriptionState;
}

export interface SubscriptionSummary {
  profile: string | null;
  media: SubscriptionMediaState;
}

export interface SubscriptionsByParticipant {
  [participantId: string]: SubscriptionSummary;
}

export interface SubscriptionProfiles {
  [profile: string]: SubscriptionMediaState;
}

export interface CallConfiguration {
  roomName: string;
  isOwner: boolean;
  initialCameraEnabled: boolean;
  initialMicrophoneEnabled: boolean;
  recordingMode: string;
  ejectAtRoomExpiration: boolean;
  ejectAtTokenExpiration: boolean;
  terseLoggingEnabled: boolean;
  initialUserName: string | null;
  userId: string | null;
  roomExpiration: number | null;
  tokenExpiration: number | null;
  roomNotBefore: number | null;
  tokenNotBefore: number | null;
  permissionsOnJoin: {
    hasPresence: boolean;
    canSend: string[];
    canAdmin: string[];
    canReceive: {
      base: {
        camera: boolean;
        microphone: boolean;
        screenVideo: boolean;
        screenAudio: boolean;
      };
    };
  };
}

export interface RemoteParticipantUpdate {
  permissions?: {
    hasPresence?: boolean;
    canSend?: Array<
      'camera' | 'microphone' | 'screenVideo' | 'screenAudio' | 'customVideo' | 'customAudio'
    >;
  };
  inputsEnabled?: {
    camera?: boolean;
    microphone?: boolean;
  };
}

export type CallClientEventName =
  | 'callStateUpdated'
  | 'participantJoined'
  | 'participantUpdated'
  | 'participantLeft'
  | 'participantCountsUpdated'
  | 'activeSpeakerChanged'
  | 'inputsUpdated'
  | 'publishingUpdated'
  | 'subscriptionsUpdated'
  | 'subscriptionProfilesUpdated'
  | 'availableDevicesUpdated'
  | 'appMessage'
  | 'appMessageFromRestApi'
  | 'error'
  | 'audioDeviceUpdated'
  | 'networkStatsUpdated'
  | 'networkConnectionStatusUpdated'
  | 'screenShareCanceled'
  | 'systemCallAnswered'
  | 'systemCallEnded'
  | 'localAudioLevel'
  | 'remoteParticipantsAudioLevel'
  | 'recordingStarted'
  | 'recordingStopped'
  | 'recordingError'
  | 'liveStreamStarted'
  | 'liveStreamStopped'
  | 'liveStreamError'
  | 'liveStreamWarning'
  | 'transcriptionStarted'
  | 'transcriptionStopped'
  | 'transcriptionMessage'
  | 'transcriptionError'
  | 'systemBroadcastStarted'
  | 'systemBroadcastStopped';

export interface CallClientEventMap {
  callStateUpdated: {state: CallState};
  participantJoined: Participant;
  participantUpdated: Participant;
  participantLeft: {participant: Participant; reason: string};
  participantCountsUpdated: ParticipantCounts;
  activeSpeakerChanged: {participant: Participant | null};
  inputsUpdated: InputSettings;
  publishingUpdated: PublishingSettings;
  subscriptionsUpdated: SubscriptionsByParticipant;
  subscriptionProfilesUpdated: SubscriptionProfiles;
  availableDevicesUpdated: AvailableDevices;
  audioDeviceUpdated: {deviceId: string | null};
  appMessage: {message: string; from: string};
  appMessageFromRestApi: {message: string};
  error: {message: string; code?: string};
  networkStatsUpdated: NetworkStats;
  networkConnectionStatusUpdated: {status: string};
  screenShareCanceled: Record<string, never>;
  systemCallAnswered: {callId: string};
  systemCallEnded: {callId: string; reason: string};
  localAudioLevel: {audioLevel: number};
  remoteParticipantsAudioLevel: {[participantId: string]: number};
  recordingStarted: {streamId: string};
  recordingStopped: {streamId: string};
  recordingError: {streamId: string; message: string};
  liveStreamStarted: {streamId: string};
  liveStreamStopped: {streamId: string};
  liveStreamError: {streamId: string; message: string};
  liveStreamWarning: {streamId: string; message: string};
  transcriptionStarted: Record<string, unknown>;
  transcriptionStopped: {stoppedByError: boolean};
  transcriptionMessage: {participantId: string; text: string; timestamp: string};
  transcriptionError: {message: string};
  systemBroadcastStarted: Record<string, never>;
  systemBroadcastStopped: Record<string, never>;
}
