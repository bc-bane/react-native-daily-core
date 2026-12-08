# Reference

Lookup for the public surface. The task guides explain when to call each method: [Concepts](concepts.md), [Building a call](building-a-call.md), [Media](media.md), [Subscriptions](subscriptions.md), [System calls](system-calls.md).

Native counterparts: [iOS CallClient](https://reference-ios.daily.co/documentation/daily/callclient), [Android CallClient](https://reference-android.daily.co/daily-android/co.daily/-call-client/index.html), [Flutter CallClient](https://pub.dev/documentation/daily_flutter/latest/daily_flutter/CallClient-class.html). Names match those SDKs. React hooks and system calls are specific to this package.

Import from `react-native-daily-core`:

```ts
import {
  CallClient,
  DailyCallError,
  VideoView,
  displayIncomingCall,
  useActiveSpeaker,
  useAvailableDevices,
  useCallState,
  useInputs,
  useNetworkStats,
  useParticipants,
  usePublishing,
  useRemoteParticipants,
  useSubscriptions,
} from 'react-native-daily-core';
```

## CallClient.create

```ts
CallClient.create(options?: CreateOptions): Promise<CallClient>
```

Creates the native client, applies runtime options, waits for the first snapshot, and returns. `options.systemCall` opts into CallKit or Core-Telecom. `options.notification` sets the Android ongoing-call notification (`title`, `text`, `iconName`). Either option calls the native runtime setup, which requires the system-call build flag. The default notification copy is used when `create()` is called with no options. See [System calls](system-calls.md).

```ts
interface SystemCallConfig {
  displayName: string;
  supportsVideo?: boolean;
  includesCallsInRecents?: boolean;
  iconTemplate?: string;
}
```

## Lifecycle

| Method | Signature | Result |
| --- | --- | --- |
| `join` | `(options: JoinOptions) => Promise<void>` | Joins `options.url` with an optional `token`, `clientSettings`, and `systemCall`. Snapshot applied on success. |
| `leave` | `() => Promise<void>` | Leaves the room. Also ends a system call that this client started. Does not destroy the client. |
| `release` | `() => void` | Drops listeners and destroys the native client. Later calls reject with `released`. |
| `callState` | `() => CallState` | `initialized`, `joining`, `joined`, `leaving`, `left`. |
| `callConfigFor` | `(url, token?) => Promise<CallConfiguration>` | Room configuration. Does not change the cache. |
| `id` | `number` | Native client id. `VideoView` uses it internally. |

```ts
interface JoinOptions {
  url: string;
  token?: string;
  clientSettings?: {
    camera?: boolean;
    microphone?: boolean;
    connection?: {initialReceiveBitrate?: number};
  };
  systemCall?: {
    handle: string;
    handleType?: 'generic' | 'phoneNumber';
    hasVideo?: boolean;
  };
}
```

`callConfigFor` and `callConfiguration()` resolve to `CallConfiguration`: `roomName`, `isOwner`, `initialCameraEnabled`, `initialMicrophoneEnabled`, `recordingMode`, expiration and not-before timestamps (`roomExpiration`, `tokenExpiration`, `roomNotBefore`, `tokenNotBefore`), `ejectAtRoomExpiration`, `ejectAtTokenExpiration`, `terseLoggingEnabled`, `initialUserName`, `userId`, and `permissionsOnJoin` (`hasPresence`, `canSend`, `canAdmin`, `canReceive` with `base`, `byUserId`, `byParticipantId`, and custom-track maps). `callConfiguration()` is the joined room. `callConfigurationUpdated` refreshes it. `callConfigFor` is the pre-join fetch.

## Participants

| Getter or event | Value |
| --- | --- |
| `participants()` | `{ local, all }`. `all` is keyed by id and includes the local participant. |
| `participantCounts()` | `{ present, hidden }`. |
| `activeSpeaker()` | `Participant` or `null`. |
| `participantJoined` | `Participant` |
| `participantUpdated` | `Participant` |
| `participantLeft` | `{ participant, reason }` with `reason` normalized to `left`, `hidden`, `ejected`, or `unknown` |
| `participantCountsUpdated` | `ParticipantCounts` |
| `activeSpeakerChanged` | `{ participant }` |

`Participant` is `{ id, info, media }`. `info` is `{ isLocal, isOwner, userId, userName }`. `media` is the four tracks or `null`. Each track is `{ state, subscribed }`.

`state`: `blocked`, `off`, `receivable`, `loading`, `playable`, `interrupted`.

`subscribed`: `subscribed`, `staged`, `unsubscribed`.

```ts
await call.setUserName('Ada');
```

## Inputs, publishing, devices

| Method | Arguments |
| --- | --- |
| `setInputsEnabled` | `{ camera?: boolean; microphone?: boolean }` |
| `updateInputs` | `{ camera?: { isEnabled?, deviceId?, width?, height?, frameRate?, facingMode?, torch?, zoom? }, microphone?: { isEnabled?, deviceId? }, screenVideo?: { isEnabled? } }` |
| `setIsPublishing` | `{ camera?: boolean; microphone?: boolean }` |
| `updatePublishing` | `{ camera?, microphone?, screenVideo?, customVideo?: { [name]: { isPublishing?, sendSettings? } }, customAudio?: { [name]: { isPublishing?, sendSettings? } } }` |
| `captureVideoFrame` | `(participantId, videoSource) => Promise` of one I420 frame. Rejects with `invalidFrame` when that track is not `playable`. |
| `addCustomVideoTrack` / `updateCustomVideoTrack` / `removeCustomVideoTrack` | A track name and a `CustomVideoSource`. Remove takes the name. |
| `addCustomAudioTrack` / `updateCustomAudioTrack` / `removeCustomAudioTrack` | A track name and a `CustomAudioSource`. Remove takes the name. |
| `setCameraTorch` | `enabled: boolean` |
| `setCameraZoom` | `ratio: number` |
| `setAudioDevice` | `deviceId: string` |
| `setProxyUrl` | `string \| null` |
| `setIceConfig` | `{ iceServers: { urls, username?, credential? }[] } \| null` |

`facingMode` is `user` or `environment`.

Video `sendSettings` is `{ allowAdaptiveLayers?, preferredCodec?, startBitrate?, adaptiveLayerMaxBitrate?, maxQuality?, encodings? }`. `preferredCodec` is `vp8`, `vp9`, `h264`, or `h265`. `h265` is iOS and rejects on Android with `unsupportedCodec`. `encodings` is `{mode: 'adaptiveHEVC'}` on iOS, or a ladder of `low`, `low` and `medium`, or all three. Android rejects the mode with `unsupportedEncoding`. `null` on `preferredCodec`, `adaptiveLayerMaxBitrate`, or a receive `maxQuality` clears that field. Audio `sendSettings` is `{channelConfig?, bitrate?}` or `{quality: 'speech' | 'music'}`. Which value to pick is in [Media](media.md#what-the-camera-sends).

`clientSettings.connection.initialReceiveBitrate` is bits per second, from 30000 to 4294967295, default 1000000. When to set it is in [What you download](media.md#what-you-download).

| Getter | Event |
| --- | --- |
| `inputs()` | `inputsUpdated` |
| `publishing()` | `publishingUpdated` |
| `availableDevices()` | `availableDevicesUpdated` |
| `audioDevice()` | `audioDeviceUpdated` with `{ deviceId }` |

Device lists on `availableDevices()` are `camera`, `microphone`, `speaker`, and `audio`. Each device is `{ deviceId, groupId, kind, label }`.

## Subscriptions and moderation

```ts
await call.setSubscriptionState(participantId, {
  camera: 'staged',
  microphone: 'subscribed',
  screenVideo: 'unsubscribed',
  screenAudio: 'unsubscribed',
});

await call.setSubscriptionProfile(participantId, 'base');
await call.updateSubscriptions({participants: {[participantId]: {media: {camera: 'staged'}}}});
await call.updateSubscriptionProfiles({gallery: {camera: 'subscribed', microphone: 'subscribed'}});

await call.updatePermissions(participantId, {
  hasPresence: true,
  canSend: ['camera', 'microphone'],
  canAdmin: ['participants'],
  canReceive: {base: {camera: true, microphone: true, screenVideo: false, screenAudio: false}},
});

await call.updateRemoteParticipants([
  {id: participantId, inputsEnabled: {microphone: false}},
]);

await call.ejectRemoteParticipants([participantId]);
```

`canSend` values: `camera`, `microphone`, `screenVideo`, `screenAudio`, `customVideo`, `customAudio`. The array is the full allowed set. `canAdmin` is `participants`, `streaming`, `transcription`. A video subscription is a state string or `{subscriptionState?, receiveSettings?: {maxQuality?}}`.

| Getter | Event |
| --- | --- |
| `subscriptions()` | `subscriptionsUpdated`. Map of id to `{ profile, media }`. |
| `subscriptionProfiles()` | `subscriptionProfilesUpdated`. Map of profile name to media states. |

## Messages

```ts
await call.sendAppMessage('hello');
await call.sendAppMessage(JSON.stringify({type: 'raise-hand'}), participantId);
```

| Event | Payload |
| --- | --- |
| `appMessage` | `{ message, from }` |
| `appMessageFromRestApi` | `{ message }` |

`message` is a string. JSON objects arrive as their JSON text. JSON strings and plain text arrive as the text.

## Screen share

```ts
await call.startScreenShare({title: 'Sharing', text: 'Acme is sharing a screen'});
await call.stopScreenShare();
```

`title` and `text` are the Android notification. See [Screen share](screen-share.md) for `screenShareCanceled`, `systemBroadcastStarted`, and `systemBroadcastStopped`.

## Recording, live streaming, transcription

```ts
const recording = await call.startRecording({streamId, forceNew, streamingSettings: {layout: {preset: 'default'}}});
await call.updateRecording({layout: {preset: 'activeParticipant'}, streamId: recording.streamId});
await call.stopRecording(recording.streamId);

const live = await call.startLiveStream({
  rtmpUrls: ['rtmp://example/live/key'],
  preconfigured: ['backup'],
  streamId,
  forceNew: false,
});
await call.addLiveStreamingEndpoints({streamId: live.streamId, preconfigured: ['backup']});
await call.removeLiveStreamingEndpoints({streamId: live.streamId, preconfigured: ['backup']});
await call.updateLiveStream({layout: {preset: 'portrait', variant: 'vertical'}, streamId: live.streamId});
await call.stopLiveStream(live.streamId);

await call.startTranscription({
  language: 'en',
  model: 'general',
  profanityFilter: false,
  punctuate: true,
  includeRawResponse: false,
  redact: ['pci'],
  endpointing: true,
  extra: {numerals: true},
});
await call.stopTranscription();
```

| Event | Payload |
| --- | --- |
| `recordingStarted` | `{ streamId, recordingId, startedBy, layout }` |
| `recordingStopped` | `{ streamId }` |
| `recordingError` | `{ streamId, message }` |
| `liveStreamStarted` | `{ streamId, startedBy, layout }` |
| `liveStreamStopped` | `{ streamId }` |
| `liveStreamError` / `liveStreamWarning` | `{ streamId, message }` |
| `transcriptionStarted` | `{ transcriptId, startedBy, language, model }` |
| `transcriptionStopped` | `{ stoppedByError }` |
| `transcriptionMessage` | `{ participantId, text, timestamp, rawResponse? }` |
| `transcriptionError` | `{ message }` |

## Audio levels and network

```ts
await call.startLocalAudioLevelObserver(200);
await call.stopLocalAudioLevelObserver();
call.localAudioLevel();

await call.startRemoteParticipantsAudioLevelObserver(200);
await call.stopRemoteParticipantsAudioLevelObserver();
call.remoteParticipantsAudioLevel();
```

`intervalMs` of `0` uses the SDK default. These getters do not wake React hooks. `networkStats()` does, via `networkStatsUpdated`, and is `{ quality, threshold, previousThreshold, stats } | null`. `stats` is the latest send and receive bits per second, packet loss, and the two worst video-loss figures. `networkConnectionStatusUpdated` is an event only: `{ status }`. A track `state` of `off` includes `offReasons`.

## Events

```ts
call.on('callStateUpdated', ({state}) => {});
call.off('callStateUpdated', handler);
```

`off` needs the same function. The full map is `CallClientEventMap` in `src/types.ts`. Events that only exist as events, with no getter, are `error`, `appMessage`, `appMessageFromRestApi`, `networkConnectionStatusUpdated`, `screenShareCanceled`, `systemCallAnswered`, `systemCallEnded`, the recording, live stream, and transcription events, and `systemBroadcastStarted` / `systemBroadcastStopped`.

`error` is `{ message, code? }`.

## System calls

```ts
await displayIncomingCall({
  callId,
  handle,
  handleType: 'generic',
  hasVideo: true,
  url,
  token,
});
```

`displayIncomingCall` is a function, not a method. `join({ systemCall })` places the outgoing call. Behavior, push keys, and adoption are [System calls](system-calls.md).

`systemCallAnswered` is emitted on Android with a payload that includes `handle`. `systemCallEnded` is the rejection code when the system call ends before join, not a separate cached getter.

## VideoView

```tsx
<VideoView
  client={call}
  participantId={participant.id}
  videoSource="camera"
  mirror={participant.info.isLocal}
  objectFit="cover"
  style={{flex: 1}}
/>
```

| Prop | Default |
| --- | --- |
| `client` | required |
| `participantId` | required |
| `videoSource` | `'camera'` (`'screenVideo'` for a share) |
| `mirror` | `false` |
| `objectFit` | `'cover'` (`'contain'` is the other value) |
| `style` | none |

## Hooks

Each hook takes `CallClient | null`. The null values are listed in [React](react.md). `subscribe(listener)` is the underlying store subscription; the hooks call it for you.

## Errors

`DailyCallError` has `code` and `message`. Codes are listed in [Errors](errors.md).
