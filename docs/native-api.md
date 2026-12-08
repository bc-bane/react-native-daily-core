# Native API

Pinned SDKs: Daily iOS 0.42.0 and `co.daily:client` 0.42.0. The JavaScript methods are the intersection of those CallClient surfaces, plus the React hooks and the system-call integration in this repository.

Guides for the methods that do ship: [Concepts](concepts.md) and [Reference](reference.md). [System calls](system-calls.md) is not part of the upstream iOS, Android, or Flutter CallClient.

## Shipped

- Lifecycle: `join`, `leave`, `release`, `callState`, `callConfigFor`, `setUserName`, `setProxyUrl`, `setIceConfig`
- Participants: `participants`, `participantCounts`, `activeSpeaker`, join / update / leave events
- Inputs and publishing: `inputs`, `publishing`, `setInputsEnabled`, `updateInputs` (including camera `facingMode`), `setIsPublishing`, `updatePublishing` (`preferredCodec`, `allowAdaptiveLayers`, `startBitrate`, `adaptiveLayerMaxBitrate` on camera and screen video; `h265` on iOS), `clientSettings.connection.initialReceiveBitrate` on `join`, `setCameraTorch`, `setCameraZoom`, `setAudioDevice`, `availableDevices`
- Custom sources: `CustomVideoSource` and `CustomAudioSource`, registered with `addCustomVideoTrack` and `addCustomAudioTrack`. Frames are I420 and 16-bit PCM. [Media](media.md#custom-tracks) is the guide.
- Subscriptions: `subscriptions`, `subscriptionProfiles`, `setSubscriptionState`, `setSubscriptionProfile`
- Moderation: `updatePermissions`, `updateRemoteParticipants`, `ejectRemoteParticipants`
- Messages: `sendAppMessage`, `appMessage`, `appMessageFromRestApi`
- Screen share: `startScreenShare`, `stopScreenShare`, with the iOS broadcast extension and the Android media-projection service
- Cloud: recording, live streaming, and transcription start and stop, plus their events
- Stats: `networkStats`, `networkConnectionStatusUpdated`, opt-in audio level observers
- Video: `VideoView` with `participantId` and `videoSource` (`camera` or `screenVideo`)
- React: the `useSyncExternalStore` hooks in [React](react.md)
- System call shell: CallKit, PushKit, and Android Core-Telecom, described in [System calls](system-calls.md)

## Not shipped

These are absent from the 0.42.0 iOS and Android `CallClient`. Where Daily offers a REST API for the same job, call it from your server.

- Dial-in, dial-out, DTMF, SIP transfer, SIP refer
- Waiting room and knocking
- Remote media player
- Pre-call websocket, network, and peer-to-peer tests
- CPU load stats
- Meeting session summary, state, and data
- `setUserData` during a call
- `geo()`
- Updating an in-progress transcription
- `updateSubscriptions` / `updateSubscriptionProfiles` as bulk editors. Switch a participant with `setSubscriptionState` or `setSubscriptionProfile`. Profile definitions are whatever the SDK already reported.
- `updateLiveStream` layout changes. Stop and start the stream to change destinations.
- Adding or removing a raw RTMP URL on a stream that is already running. Add and remove take preconfigured endpoint names. RTMP URLs belong on `startLiveStream`.

`updatePublishing` covers codec, Adaptive Bitrate, start bitrate, and the adaptive cap. The encodings ladder and `maxQuality` stay on the SDK default. That includes the iOS `adaptiveHEVC` encodings mode, which publishes H.265 together with an H.264 fallback. `preferredCodec: 'h265'` is the single-encoding path. [Media](media.md#what-the-camera-sends) explains which of the wrapped fields to set.

`addCustomVideoTrack` and `addCustomAudioTrack` are the native source methods. The Nitro object is that source: video frames are I420 planes, and iOS converts them to the NV12 buffer the encoder takes; Android passes the planes to `CustomVideoSourceYUV420`. Audio is 16-bit PCM. This package still never creates a JavaScript `MediaStreamTrack`.

Daily Prebuilt, `daily-js` iframes, and `Daily.createCallObject` are a different product. [MIGRATION.md](../MIGRATION.md) maps that API onto this one.
