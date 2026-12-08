import type {CustomAudioSource, CustomVideoFrame, CustomVideoSource} from './customSource';
import {DailyCallError, toDailyCallError} from './errors';
import {canonicalNetworkStatus, canonicalTranscriptionTimestamp, unwrapWire} from './contract/wire';
import {
  getNativeDailyCallClientModule,
  subscribeDailyAudioLevels,
  subscribeDailyCallClientEvents,
  subscribeDailyRemoteAudioLevels,
} from './NitroDailyCallClient';
import {nextRevision, shouldApplyRevision} from './session/applyRevision';
import type {
  AvailableDevices,
  CallClientEventMap,
  CallClientEventName,
  CallState,
  ClientSettingsUpdate,
  CreateOptions,
  InputSettingsPatch,
  IceConfig,
  InputSettings,
  JoinOptions,
  LiveStreamStartOptions,
  NetworkStats,
  Participant,
  ParticipantCounts,
  Participants,
  CallConfiguration,
  PublishingSettings,
  PublishingSettingsUpdate,
  VideoSendSettings,
  AudioSendSettings,
  RecordingStartOptions,
  RemoteParticipantUpdate,
  StreamingLayoutUpdate,
  SubscriptionMediaUpdate,
  SubscriptionProfiles,
  SubscriptionSettingsUpdate,
  SubscriptionsByParticipant,
  ParticipantPermissionsUpdate,
  SystemCallJoinOptions,
  TranscriptionSettings,
} from './types';

type Handler<T> = (payload: T) => void;

/** Events that replace a field in the cache. Everything else is delivered once and is not revision-gated. */
const CACHE_EVENTS = new Set<string>([
  'callStateUpdated',
  'participantJoined',
  'participantUpdated',
  'participantLeft',
  'participantCountsUpdated',
  'activeSpeakerChanged',
  'inputsUpdated',
  'publishingUpdated',
  'subscriptionsUpdated',
  'subscriptionProfilesUpdated',
  'availableDevicesUpdated',
  'audioDeviceUpdated',
  'networkStatsUpdated',
  'localAudioLevel',
  'remoteParticipantsAudioLevel',
  'callConfigurationUpdated',
]);

function presentEvent(type: string, data: unknown): unknown {
  if (type === 'transcriptionMessage' && data && typeof data === 'object') {
    const message = data as {timestamp?: unknown};
    if (typeof message.timestamp === 'string') {
      return {...message, timestamp: canonicalTranscriptionTimestamp(message.timestamp)};
    }
  }
  if (type === 'networkConnectionStatusUpdated' && data && typeof data === 'object') {
    const update = data as {status?: unknown};
    if (typeof update.status === 'string') {
      return {...update, status: canonicalNetworkStatus(update.status)};
    }
  }
  return data;
}

const emptyInputs = (): InputSettings => ({
  camera: {isEnabled: false},
  microphone: {isEnabled: false},
  screenVideo: {isEnabled: false},
});

const emptySendSettings = (): VideoSendSettings => ({
  allowAdaptiveLayers: true,
  preferredCodec: 'vp8',
  startBitrate: 1_000_000,
  adaptiveLayerMaxBitrate: null,
  maxQuality: 'high',
  encodings: null,
});

const emptyAudioSendSettings = (): AudioSendSettings => ({
  channelConfig: 'mono',
  bitrate: null,
});

const emptyPublishing = (): PublishingSettings => ({
  camera: {isPublishing: false, sendSettings: emptySendSettings()},
  microphone: {isPublishing: false, sendSettings: emptyAudioSendSettings()},
  screenVideo: {isPublishing: false, sendSettings: emptySendSettings()},
});

const emptyParticipants = (): Participants => ({local: null, all: {}});

export class CallClient {
  static async create(options?: CreateOptions): Promise<CallClient> {
    if (options?.systemCall || options?.notification) {
      await getNativeDailyCallClientModule().perform(
        0,
        'configureRuntime',
        JSON.stringify({
          systemCall: options.systemCall ?? null,
          notification: options.notification ?? null,
        }),
      );
    }
    const clientId = await getNativeDailyCallClientModule().createClient();
    const client = new CallClient(clientId, Boolean(options?.systemCall));
    await client.seedFromNative();
    return client;
  }

  private readonly clientId: number;
  private readonly systemCallEnabled: boolean;
  private destroyed = false;
  private performGeneration = 0;
  private lifecycleToken = 0;
  private lifecycle: Promise<void> = Promise.resolve();
  private lastRev = 0;
  private callStateValue: CallState = 'initialized';
  private participantsValue: Participants = emptyParticipants();
  private countsValue: ParticipantCounts = {present: 0, hidden: 0};
  private inputsValue: InputSettings = emptyInputs();
  private publishingValue: PublishingSettings = emptyPublishing();
  private devicesValue: AvailableDevices = {
    camera: [],
    microphone: [],
    speaker: [],
    audio: [],
  };
  private audioDeviceValue: string | null = null;
  private activeSpeakerValue: Participant | null = null;
  private networkStatsValue: NetworkStats | null = null;
  private callConfigurationValue: CallConfiguration | null = null;
  private localAudioLevelValue = 0;
  private remoteAudioLevelsValue: {[id: string]: number} = {};
  private subscriptionsValue: SubscriptionsByParticipant = {};
  private subscriptionProfilesValue: SubscriptionProfiles = {};
  private readonly listeners = new Map<string, Set<Handler<never>>>();
  private readonly cacheListeners = new Set<() => void>();
  private readonly subscription;
  private readonly audioLevels;
  private readonly remoteAudioLevels;

  private constructor(clientId: number, systemCallEnabled = false) {
    this.systemCallEnabled = systemCallEnabled;
    this.clientId = clientId;
    this.subscription = subscribeDailyCallClientEvents(event => {
      if (this.destroyed || event.clientId !== this.clientId || event.payload == null) {
        return;
      }
      const wire = unwrapWire(event.payload);
      const data = presentEvent(event.type, wire.data);
      if (!CACHE_EVENTS.has(event.type)) {
        this.emit(event.type, data);
        return;
      }
      if (!this.applyRevision(wire.rev)) {
        return;
      }
      this.applyEvent(event.type as CallClientEventName, data);
      this.emit(event.type, data);
      this.notify();
    });
    this.audioLevels = subscribeDailyAudioLevels(level => {
      if (this.destroyed || level.clientId !== this.clientId || level.participantId) {
        return;
      }
      this.localAudioLevelValue = level.audioLevel;
    });
    this.remoteAudioLevels = subscribeDailyRemoteAudioLevels(update => {
      if (this.destroyed || update.clientId !== this.clientId) {
        return;
      }
      this.remoteAudioLevelsValue = update.levels;
    });
  }

  get id(): number {
    return this.clientId;
  }

  /** Cache subscribers for useSyncExternalStore. Fires after a newer revision is applied. */
  subscribe(listener: () => void): () => void {
    this.cacheListeners.add(listener);
    return () => {
      this.cacheListeners.delete(listener);
    };
  }

  callState(): CallState {
    return this.callStateValue;
  }

  participants(): Participants {
    return this.participantsValue;
  }

  participantCounts(): ParticipantCounts {
    return this.countsValue;
  }

  inputs(): InputSettings {
    return this.inputsValue;
  }

  publishing(): PublishingSettings {
    return this.publishingValue;
  }

  availableDevices(): AvailableDevices {
    return this.devicesValue;
  }

  audioDevice(): string | null {
    return this.audioDeviceValue;
  }

  activeSpeaker(): Participant | null {
    return this.activeSpeakerValue;
  }

  networkStats(): NetworkStats | null {
    return this.networkStatsValue;
  }

  callConfiguration(): CallConfiguration | null {
    return this.callConfigurationValue;
  }

  localAudioLevel(): number {
    return this.localAudioLevelValue;
  }

  remoteParticipantsAudioLevel(): {[id: string]: number} {
    return this.remoteAudioLevelsValue;
  }

  subscriptions(): SubscriptionsByParticipant {
    return this.subscriptionsValue;
  }

  subscriptionProfiles(): SubscriptionProfiles {
    return this.subscriptionProfilesValue;
  }

  on<E extends CallClientEventName>(
    event: E,
    handler: Handler<CallClientEventMap[E]>,
  ): void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(handler as Handler<never>);
    this.listeners.set(event, set);
  }

  off<E extends CallClientEventName>(
    event: E,
    handler: Handler<CallClientEventMap[E]>,
  ): void {
    this.listeners.get(event)?.delete(handler as Handler<never>);
  }

  join(options: JoinOptions): Promise<void> {
    if (options.systemCall && !this.systemCallEnabled) {
      return Promise.reject(
        new DailyCallError('systemCallDisabled', 'System call integration is not enabled'),
      );
    }
    const token = ++this.lifecycleToken;
    return this.enqueueLifecycle(async () => {
      const result = await this.perform('join', {
        url: options.url,
        token: options.token ?? null,
        clientSettings: options.clientSettings ?? null,
        systemCall: options.systemCall ?? null,
      });
      if (!this.isLifecycleCurrent(token)) {
        return;
      }
      this.absorbIfNewer(result);
    });
  }

  leave(): Promise<void> {
    const token = ++this.lifecycleToken;
    return this.enqueueLifecycle(async () => {
      const result = await this.perform('leave', {});
      if (!this.isLifecycleCurrent(token)) {
        return;
      }
      this.absorbIfNewer(result);
    });
  }

  release(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.performGeneration += 1;
    this.lifecycleToken += 1;
    this.subscription.remove();
    this.audioLevels.remove();
    this.remoteAudioLevels.remove();
    this.cacheListeners.clear();
    getNativeDailyCallClientModule().destroyClient(this.clientId);
  }

  callConfigFor(url: string, token?: string): Promise<CallConfiguration> {
    return this.perform('callConfigFor', {url, token: token ?? null}).then(result => {
      const wire = unwrapWire(result);
      return wire.data as CallConfiguration;
    });
  }

  setUserName(userName: string): Promise<void> {
    return this.mutate('setUserName', {userName});
  }

  setProxyUrl(proxyUrl: string | null): Promise<void> {
    return this.mutate('setProxyUrl', {proxyUrl});
  }

  setIceConfig(iceConfig: IceConfig | null): Promise<void> {
    return this.mutate('setIceConfig', {iceConfig});
  }

  setInputsEnabled(options: {camera?: boolean; microphone?: boolean}): Promise<void> {
    return this.mutate('setInputsEnabled', options);
  }

  updateInputs(update: InputSettingsPatch): Promise<void> {
    return this.mutate('updateInputs', update);
  }

  setIsPublishing(options: {camera?: boolean; microphone?: boolean}): Promise<void> {
    return this.mutate('setIsPublishing', options);
  }

  updatePublishing(update: PublishingSettingsUpdate): Promise<void> {
    return this.mutate('updatePublishing', update);
  }

  addCustomVideoTrack(name: string, source: CustomVideoSource): Promise<void> {
    return this.withNative(native => native.addCustomVideoTrack(this.clientId, name, source.hybrid));
  }

  updateCustomVideoTrack(name: string, source: CustomVideoSource): Promise<void> {
    return this.withNative(native => native.updateCustomVideoTrack(this.clientId, name, source.hybrid));
  }

  removeCustomVideoTrack(name: string): Promise<void> {
    return this.withNative(native => native.removeCustomVideoTrack(this.clientId, name));
  }

  addCustomAudioTrack(name: string, source: CustomAudioSource): Promise<void> {
    return this.withNative(native => native.addCustomAudioTrack(this.clientId, name, source.hybrid));
  }

  updateCustomAudioTrack(name: string, source: CustomAudioSource): Promise<void> {
    return this.withNative(native => native.updateCustomAudioTrack(this.clientId, name, source.hybrid));
  }

  removeCustomAudioTrack(name: string): Promise<void> {
    return this.withNative(native => native.removeCustomAudioTrack(this.clientId, name));
  }

  captureVideoFrame(participantId: string, videoSource: string): Promise<CustomVideoFrame> {
    if (this.destroyed) {
      return Promise.reject(new DailyCallError('released', 'CallClient has been released'));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      getNativeDailyCallClientModule()
        .captureVideoFrame(
          this.clientId,
          participantId,
          videoSource,
          (width, height, dataY, dataU, dataV, strideY, strideU, strideV, rotation, timestampNs) => {
            if (settled) {
              return;
            }
            settled = true;
            resolve({
              width,
              height,
              dataY,
              dataU,
              dataV,
              strideY,
              strideU,
              strideV,
              rotation: rotation as 0 | 90 | 180 | 270,
              timestampNs,
            });
          },
        )
        .then(() => {
          if (!settled) {
            settled = true;
            reject(new DailyCallError('invalidFrame', 'No video frame was captured'));
          }
        })
        .catch(caught => {
          if (!settled) {
            settled = true;
            reject(toDailyCallError(caught));
          }
        });
    });
  }

  setCameraTorch(enabled: boolean): Promise<void> {
    return this.mutate('setCameraTorch', {enabled});
  }

  setCameraZoom(ratio: number): Promise<void> {
    return this.mutate('setCameraZoom', {ratio});
  }

  setAudioDevice(deviceId: string): Promise<void> {
    return this.mutate('setAudioDevice', {deviceId});
  }

  setSubscriptionState(participantId: string, media: SubscriptionMediaUpdate): Promise<void> {
    return this.mutate('setSubscriptionState', {participantId, ...media});
  }

  updateSubscriptions(update: {
    participants?: Record<string, SubscriptionSettingsUpdate>;
    participantsWithProfiles?: Record<string, SubscriptionSettingsUpdate>;
  }): Promise<void> {
    return this.mutate('updateSubscriptions', update);
  }

  updateSubscriptionProfiles(profiles: Record<string, SubscriptionMediaUpdate>): Promise<void> {
    return this.mutate('updateSubscriptionProfiles', {profiles});
  }

  setSubscriptionProfile(participantId: string, profile: string): Promise<void> {
    return this.mutate('setSubscriptionProfile', {participantId, profile});
  }

  updatePermissions(participantId: string, permissions: ParticipantPermissionsUpdate): Promise<void> {
    return this.mutate('updatePermissions', {participantId, ...permissions});
  }

  updateRemoteParticipants(
    updates: Array<RemoteParticipantUpdate & {id: string}>,
  ): Promise<void> {
    const payload: Record<string, RemoteParticipantUpdate> = {};
    for (const update of updates) {
      const {id, ...rest} = update;
      payload[id] = rest;
    }
    return this.mutate('updateRemoteParticipants', payload);
  }

  ejectRemoteParticipants(ids: string[]): Promise<void> {
    return this.mutate('ejectRemoteParticipants', {ids});
  }

  sendAppMessage(message: string, to?: string): Promise<void> {
    return this.mutate('sendAppMessage', {message, to: to ?? null});
  }

  startScreenShare(options?: {title?: string; text?: string}): Promise<void> {
    return this.mutate('startScreenShare', options ?? {});
  }

  stopScreenShare(): Promise<void> {
    return this.mutate('stopScreenShare', {});
  }

  startRecording(options?: RecordingStartOptions): Promise<{streamId: string}> {
    return this.perform('startRecording', options ?? {}).then(result => {
      const wire = unwrapWire(result);
      return wire.data as {streamId: string};
    });
  }

  stopRecording(streamId?: string): Promise<void> {
    return this.mutate('stopRecording', {streamId: streamId ?? null});
  }

  updateRecording(update: StreamingLayoutUpdate): Promise<void> {
    return this.mutate('updateRecording', update);
  }

  startLiveStream(options: LiveStreamStartOptions): Promise<{streamId: string}> {
    return this.perform('startLiveStream', options).then(result => {
      const wire = unwrapWire(result);
      return wire.data as {streamId: string};
    });
  }

  stopLiveStream(streamId?: string): Promise<void> {
    return this.mutate('stopLiveStream', {streamId: streamId ?? null});
  }

  updateLiveStream(update: StreamingLayoutUpdate): Promise<void> {
    return this.mutate('updateLiveStream', update);
  }

  addLiveStreamingEndpoints(options: {
    streamId?: string;
    preconfigured?: string[];
    rtmpUrls?: string[];
  }): Promise<void> {
    return this.mutate('addLiveStreamingEndpoints', options);
  }

  removeLiveStreamingEndpoints(options: {
    streamId?: string;
    preconfigured?: string[];
  }): Promise<void> {
    return this.mutate('removeLiveStreamingEndpoints', options);
  }

  startTranscription(settings?: TranscriptionSettings): Promise<void> {
    return this.mutate('startTranscription', settings ?? {});
  }

  stopTranscription(): Promise<void> {
    return this.mutate('stopTranscription', {});
  }

  startLocalAudioLevelObserver(intervalMs?: number): Promise<void> {
    return this.mutate('startLocalAudioLevelObserver', {intervalMs: intervalMs ?? 0});
  }

  stopLocalAudioLevelObserver(): Promise<void> {
    return this.mutate('stopLocalAudioLevelObserver', {});
  }

  startRemoteParticipantsAudioLevelObserver(intervalMs?: number): Promise<void> {
    return this.mutate('startRemoteParticipantsAudioLevelObserver', {
      intervalMs: intervalMs ?? 0,
    });
  }

  stopRemoteParticipantsAudioLevelObserver(): Promise<void> {
    return this.mutate('stopRemoteParticipantsAudioLevelObserver', {});
  }

  reportIncomingCall(options: SystemCallJoinOptions & {callId: string; url?: string; token?: string}): Promise<void> {
    if (!this.systemCallEnabled) {
      return Promise.reject(
        new DailyCallError('systemCallDisabled', 'System call integration is not enabled'),
      );
    }
    if (this.destroyed) {
      return Promise.reject(new DailyCallError('released', 'CallClient has been released'));
    }
    return getNativeDailyCallClientModule()
      .perform(0, 'displayIncomingCall', JSON.stringify(options))
      .then(() => undefined)
      .catch(caught => {
        throw toDailyCallError(caught);
      });
  }

  private async seedFromNative(): Promise<void> {
    const result = await this.perform('snapshot', {});
    this.absorbIfNewer(result);
  }

  private enqueueLifecycle(fn: () => Promise<void>): Promise<void> {
    const run = this.lifecycle.then(fn, fn);
    this.lifecycle = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private isLifecycleCurrent(token: number): boolean {
    return !this.destroyed && token === this.lifecycleToken;
  }

  private applyRevision(rev: number | null): boolean {
    if (!shouldApplyRevision(rev, this.lastRev)) {
      return false;
    }
    this.lastRev = nextRevision(rev, this.lastRev);
    return true;
  }

  private absorbIfNewer(result: unknown): void {
    const wire = unwrapWire(result);
    if (!this.applyRevision(wire.rev)) {
      return;
    }
    this.absorbSnapshot(wire.data);
    this.notify();
  }

  private async withNative(run: (native: ReturnType<typeof getNativeDailyCallClientModule>) => Promise<void>): Promise<void> {
    if (this.destroyed) {
      throw new DailyCallError('released', 'CallClient has been released');
    }
    try {
      await run(getNativeDailyCallClientModule());
    } catch (caught) {
      throw toDailyCallError(caught);
    }
  }

  private async mutate(action: string, payload: unknown): Promise<void> {
    const result = await this.perform(action, payload);
    this.absorbIfNewer(result);
  }

  private async perform(action: string, payload: unknown): Promise<unknown> {
    if (this.destroyed) {
      throw new DailyCallError('released', 'CallClient has been released');
    }
    const generation = this.performGeneration;
    try {
      const json = await getNativeDailyCallClientModule().perform(
        this.clientId,
        action,
        JSON.stringify(payload ?? {}),
      );
      if (this.destroyed || generation !== this.performGeneration) {
        throw new DailyCallError('released', 'CallClient has been released');
      }
      const parsed = json ? JSON.parse(json) : {};
      const failure = nativeFailure(parsed);
      if (failure) {
        throw failure;
      }
      return parsed;
    } catch (caught) {
      throw toDailyCallError(caught);
    }
  }

  private notify(): void {
    this.cacheListeners.forEach(listener => {
      try {
        listener();
      } catch (caught) {
        queueMicrotask(() => {
          throw caught;
        });
      }
    });
  }

  private emit(type: string, payload: unknown): void {
    const handlers = this.listeners.get(type);
    if (!handlers) {
      return;
    }
    handlers.forEach(handler => {
      try {
        handler(payload as never);
      } catch (caught) {
        queueMicrotask(() => {
          throw caught;
        });
      }
    });
  }

  private applyEvent(type: CallClientEventName, payload: unknown): void {
    switch (type) {
      case 'callStateUpdated':
        this.callStateValue = (payload as {state: CallState}).state;
        break;
      case 'participantJoined':
      case 'participantUpdated': {
        const participant = payload as Participant;
        this.participantsValue = {
          local: participant.info.isLocal ? participant : this.participantsValue.local,
          all: {...this.participantsValue.all, [participant.id]: participant},
        };
        break;
      }
      case 'participantLeft': {
        const left = payload as {participant: Participant};
        const all = {...this.participantsValue.all};
        delete all[left.participant.id];
        this.participantsValue = {
          local: left.participant.info.isLocal ? left.participant : this.participantsValue.local,
          all,
        };
        break;
      }
      case 'participantCountsUpdated':
        this.countsValue = payload as ParticipantCounts;
        break;
      case 'activeSpeakerChanged':
        this.activeSpeakerValue = (payload as {participant: Participant | null}).participant;
        break;
      case 'inputsUpdated':
        this.inputsValue = payload as InputSettings;
        break;
      case 'publishingUpdated':
        this.publishingValue = payload as PublishingSettings;
        break;
      case 'availableDevicesUpdated':
        this.devicesValue = payload as AvailableDevices;
        break;
      case 'audioDeviceUpdated':
        this.audioDeviceValue = (payload as {deviceId: string | null}).deviceId;
        break;
      case 'networkStatsUpdated':
        this.networkStatsValue = payload as NetworkStats;
        break;
      case 'callConfigurationUpdated':
        this.callConfigurationValue = (payload as {callConfiguration: CallConfiguration | null}).callConfiguration;
        break;
      case 'localAudioLevel':
        this.localAudioLevelValue = (payload as {audioLevel: number}).audioLevel;
        break;
      case 'remoteParticipantsAudioLevel':
        this.remoteAudioLevelsValue = payload as {[id: string]: number};
        break;
      case 'subscriptionsUpdated':
        this.subscriptionsValue = payload as SubscriptionsByParticipant;
        break;
      case 'subscriptionProfilesUpdated':
        this.subscriptionProfilesValue = payload as SubscriptionProfiles;
        break;
      default:
        break;
    }
  }

  private absorbSnapshot(result: unknown): void {
    const snapshot = result as {
      callState?: CallState;
      participants?: Participants;
      participantCounts?: ParticipantCounts;
      inputs?: InputSettings;
      publishing?: PublishingSettings;
      availableDevices?: AvailableDevices;
      audioDevice?: string | null;
      activeSpeaker?: Participant | null;
      networkStats?: NetworkStats | null;
      callConfiguration?: CallConfiguration | null;
      localAudioLevel?: number;
      remoteParticipantsAudioLevel?: {[id: string]: number};
      subscriptions?: SubscriptionsByParticipant;
      subscriptionProfiles?: SubscriptionProfiles;
    };
    if (snapshot.callState) {
      this.callStateValue = snapshot.callState;
    }
    if (snapshot.participants) {
      this.participantsValue = snapshot.participants;
    }
    if (snapshot.participantCounts) {
      this.countsValue = snapshot.participantCounts;
    }
    if (snapshot.inputs) {
      this.inputsValue = snapshot.inputs;
    }
    if (snapshot.publishing) {
      this.publishingValue = snapshot.publishing;
    }
    if (snapshot.availableDevices) {
      this.devicesValue = snapshot.availableDevices;
    }
    if (snapshot.audioDevice !== undefined) {
      this.audioDeviceValue = snapshot.audioDevice;
    }
    if (snapshot.activeSpeaker !== undefined) {
      this.activeSpeakerValue = snapshot.activeSpeaker;
    }
    if (snapshot.networkStats !== undefined) {
      this.networkStatsValue = snapshot.networkStats;
    }
    if (snapshot.callConfiguration !== undefined) {
      this.callConfigurationValue = snapshot.callConfiguration;
    }
    if (snapshot.callState === 'left') {
      this.subscriptionsValue = {};
      this.subscriptionProfilesValue = {};
      if (snapshot.activeSpeaker === undefined) {
        this.activeSpeakerValue = null;
      }
      if (snapshot.networkStats === undefined) {
        this.networkStatsValue = null;
      }
      if (snapshot.callConfiguration === undefined) {
        this.callConfigurationValue = null;
      }
      if (snapshot.localAudioLevel === undefined) {
        this.localAudioLevelValue = 0;
      }
      if (snapshot.remoteParticipantsAudioLevel === undefined) {
        this.remoteAudioLevelsValue = {};
      }
    } else {
      if (snapshot.subscriptions) {
        this.subscriptionsValue = snapshot.subscriptions;
      }
      if (snapshot.subscriptionProfiles) {
        this.subscriptionProfilesValue = snapshot.subscriptionProfiles;
      }
    }
  }
}

/**
 * Android screen-share failures are resolved, not rejected. Rejecting from
 * the activity-result thread makes Nitro rethrow the Java exception on the
 * JS thread, which is the native red screen.
 */
function nativeFailure(parsed: unknown): DailyCallError | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  if (record.dailyNativeError !== true || typeof record.code !== 'string') {
    return null;
  }
  const message = typeof record.message === 'string' ? record.message : record.code;
  return new DailyCallError(record.code, message);
}

export type {SystemCallJoinOptions};
