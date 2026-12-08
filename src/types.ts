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

export type MediaOffReason =
  | 'user'
  | 'remoteMute'
  | 'bandwidth'
  | 'sendPermission'
  | 'receivePermission';

export interface ParticipantMediaInfo {
  state: MediaStateName;
  subscribed: TrackSubscriptionState;
  /** Present when `state` is `off`. */
  offReasons?: MediaOffReason[];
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

export interface CameraTrackSettings {
  deviceId: string | null;
  width: number;
  height: number;
  frameRate: number;
  facingMode: string;
  torch: boolean;
  zoom: number;
}

export interface MicrophoneTrackSettings {
  deviceId: string | null;
}

export interface CameraInputState extends MediaEnabledState {
  settings?: CameraTrackSettings;
}

export interface MicrophoneInputState extends MediaEnabledState {
  settings?: MicrophoneTrackSettings;
}

export interface InputSettings {
  camera: CameraInputState;
  microphone: MicrophoneInputState;
  screenVideo: MediaEnabledState;
  customVideo?: Record<string, MediaEnabledState>;
  customAudio?: Record<string, MediaEnabledState>;
}

export type VideoCodec = 'vp8' | 'vp9' | 'h264' | 'h265';

export type VideoQuality = 'low' | 'medium' | 'high';

export interface VideoEncodingLayer {
  maxBitrate: number;
  maxFramerate: number;
  scaleResolutionDownBy: number;
}

export interface VideoEncodingLadder {
  low: VideoEncodingLayer;
  medium?: VideoEncodingLayer;
  high?: VideoEncodingLayer;
}

/** `mode` is the iOS Adaptive HEVC encodings mode. Android accepts only the ladder. */
export type VideoEncodings = {mode: 'adaptiveHEVC'} | VideoEncodingLadder;

export interface VideoSendSettings {
  allowAdaptiveLayers: boolean;
  preferredCodec: VideoCodec;
  startBitrate: number;
  adaptiveLayerMaxBitrate: number | null;
  maxQuality: VideoQuality;
  encodings: VideoEncodings | null;
}

export interface VideoSendSettingsUpdate {
  allowAdaptiveLayers?: boolean;
  /** `null` clears a codec chosen earlier. */
  preferredCodec?: VideoCodec | null;
  startBitrate?: number;
  /** `null` removes a cap set earlier. A cap never goes below 200000. */
  adaptiveLayerMaxBitrate?: number | null;
  maxQuality?: VideoQuality;
  encodings?: VideoEncodings;
}

export type AudioChannelConfig = 'mono' | 'stereo';

export type AudioSendQuality = 'speech' | 'music';

export interface AudioSendSettings {
  channelConfig: AudioChannelConfig;
  bitrate: number | null;
}

export interface AudioSendSettingsUpdate {
  /** Replaces `channelConfig` and `bitrate`. `speech` is mono. `music` is stereo at 192000. */
  quality?: AudioSendQuality;
  channelConfig?: AudioChannelConfig;
  /** `null` clears a bitrate chosen earlier. */
  bitrate?: number | null;
}

export interface VideoPublishingState {
  isPublishing: boolean;
  sendSettings: VideoSendSettings;
}

export interface MicrophonePublishingState {
  isPublishing: boolean;
  sendSettings?: AudioSendSettings;
}

export interface AudioPublishingUpdate {
  isPublishing?: boolean;
  sendSettings?: AudioSendSettingsUpdate;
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
  microphone?: AudioPublishingUpdate;
  screenVideo?: VideoPublishingUpdate;
  customVideo?: Record<string, VideoPublishingUpdate>;
  customAudio?: Record<string, AudioPublishingUpdate>;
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

export interface NetworkStatsLatest {
  receiveBitsPerSecond: number | null;
  sendBitsPerSecond: number | null;
  timestamp: number | null;
  videoRecvBitsPerSecond: number | null;
  videoSendBitsPerSecond: number | null;
  videoRecvPacketLoss: number | null;
  videoSendPacketLoss: number | null;
  totalRecvPacketLoss: number | null;
  totalSendPacketLoss: number | null;
}

export interface DetailedNetworkStats {
  latest: NetworkStatsLatest;
  worstVideoReceivePacketLoss: number | null;
  worstVideoSendPacketLoss: number | null;
}

export interface NetworkStats {
  quality: number;
  threshold: string;
  previousThreshold: string | null;
  stats?: DetailedNetworkStats;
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
    deviceId?: string | null;
    width?: number;
    height?: number;
    frameRate?: number;
    facingMode?: CameraFacingMode;
    torch?: boolean;
    zoom?: number;
  };
  microphone?: {
    isEnabled?: boolean;
    deviceId?: string | null;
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

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | {[key: string]: JsonValue};

export interface TranscriptionSettings {
  language?: string;
  model?: string;
  profanityFilter?: boolean;
  redact?: string[];
  punctuate?: boolean;
  /** `true` or `false` toggles endpointing. A silence period sets a custom gap, in milliseconds. */
  endpointing?: boolean | {silencePeriodMs: number};
  includeRawResponse?: boolean;
  extra?: {[key: string]: JsonValue};
}

export type StreamingLayout =
  | {preset: 'default'; maxCamStreams?: number}
  | {preset: 'audioOnly'}
  | {preset: 'rawTracksAudioOnly'}
  | {preset: 'activeParticipant'}
  | {preset: 'singleParticipant'; sessionId: string}
  | {preset: 'portrait'; variant: 'vertical' | 'inset'; maxCamStreams?: number}
  | {
      preset: 'custom';
      compositionId: string;
      compositionParams?: {[key: string]: boolean | number | string};
      sessionAssets?: {[key: string]: string};
    };

export interface StreamingVideoSettings {
  width?: number;
  height?: number;
  fps?: number;
  bitrate?: number;
  backgroundColor?: string;
}

export interface StreamingSettings {
  video?: StreamingVideoSettings;
  layout?: StreamingLayout;
}

export interface LiveStreamStartOptions {
  rtmpUrls?: string[];
  preconfigured?: string[];
  streamId?: string;
  forceNew?: boolean;
  streamingSettings?: StreamingSettings;
}

export interface RecordingStartOptions {
  streamId?: string;
  forceNew?: boolean;
  streamingSettings?: StreamingSettings;
}

export interface StreamingLayoutUpdate {
  streamId?: string;
  layout: StreamingLayout;
}

export interface VideoReceiveSettings {
  maxQuality: VideoQuality;
}

export interface SubscriptionMediaState {
  camera?: TrackSubscriptionState;
  microphone?: TrackSubscriptionState;
  screenVideo?: TrackSubscriptionState;
  screenAudio?: TrackSubscriptionState;
  customVideo?: Record<string, TrackSubscriptionState>;
  customAudio?: Record<string, TrackSubscriptionState>;
  receiveSettings?: {
    camera?: VideoReceiveSettings;
    screenVideo?: VideoReceiveSettings;
    customVideo?: Record<string, VideoReceiveSettings>;
  };
}

export type VideoSubscriptionValue =
  | TrackSubscriptionState
  | {
      subscriptionState?: TrackSubscriptionState;
      /** `null` clears a max quality chosen earlier. */
      receiveSettings?: {maxQuality?: VideoQuality | null};
    };

export interface SubscriptionMediaUpdate {
  camera?: VideoSubscriptionValue;
  microphone?: TrackSubscriptionState;
  screenVideo?: VideoSubscriptionValue;
  screenAudio?: TrackSubscriptionState;
  customVideo?: Record<string, VideoSubscriptionValue>;
  customAudio?: Record<string, TrackSubscriptionState>;
}

export interface SubscriptionSettingsUpdate {
  profile?: string | null;
  media?: SubscriptionMediaUpdate;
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
  permissionsOnJoin: ParticipantPermissions;
}

export type CanSendPermission =
  | 'camera'
  | 'microphone'
  | 'screenVideo'
  | 'screenAudio'
  | 'customVideo'
  | 'customAudio';

export type CanAdminPermission = 'participants' | 'streaming' | 'transcription';

export interface CanReceiveMedia {
  camera?: boolean;
  microphone?: boolean;
  screenVideo?: boolean;
  screenAudio?: boolean;
  customVideo?: Record<string, boolean>;
  customAudio?: Record<string, boolean>;
}

export interface CanReceivePermission {
  base: CanReceiveMedia;
  byUserId?: Record<string, CanReceiveMedia>;
  byParticipantId?: Record<string, CanReceiveMedia>;
}

export interface ParticipantPermissions {
  hasPresence: boolean;
  canSend: CanSendPermission[];
  canAdmin: CanAdminPermission[];
  canReceive: CanReceivePermission;
}

export interface ParticipantPermissionsUpdate {
  hasPresence?: boolean;
  canSend?: CanSendPermission[];
  canAdmin?: CanAdminPermission[];
  canReceive?: {
    base?: CanReceiveMedia;
    byUserId?: Record<string, CanReceiveMedia>;
    byParticipantId?: Record<string, CanReceiveMedia>;
  };
}

export interface RemoteParticipantUpdate {
  permissions?: ParticipantPermissionsUpdate;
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
  | 'systemBroadcastStopped'
  | 'callConfigurationUpdated';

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
  recordingStarted: {
    streamId: string;
    recordingId: string | null;
    startedBy: string | null;
    layout: StreamingLayout | null;
  };
  recordingStopped: {streamId: string};
  recordingError: {streamId: string; message: string};
  liveStreamStarted: {
    streamId: string;
    startedBy: string | null;
    layout: StreamingLayout | null;
  };
  liveStreamStopped: {streamId: string};
  liveStreamError: {streamId: string; message: string};
  liveStreamWarning: {streamId: string; message: string};
  transcriptionStarted: {
    transcriptId: string | null;
    startedBy: string | null;
    language: string | null;
    model: string | null;
  };
  transcriptionStopped: {stoppedByError: boolean};
  transcriptionMessage: {
    participantId: string;
    text: string;
    timestamp: string;
    rawResponse?: {[key: string]: JsonValue};
  };
  transcriptionError: {message: string};
  systemBroadcastStarted: Record<string, never>;
  systemBroadcastStopped: Record<string, never>;
  callConfigurationUpdated: {callConfiguration: CallConfiguration | null};
}
