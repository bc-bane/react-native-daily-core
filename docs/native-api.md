# Native API

Pinned SDKs: Daily iOS 0.42.0 and `co.daily:client` 0.42.0. The JavaScript methods are the intersection of those CallClient surfaces, plus the React hooks and the system-call integration in this repository.

Guides for the methods that do ship: [Concepts](concepts.md) and [Reference](reference.md). [System calls](system-calls.md) is not part of the upstream iOS, Android, or Flutter CallClient.

## Shipped

- Lifecycle: `join`, `leave`, `release`, `callState`, `callConfigFor`, `setUserName`, `setProxyUrl`, `setIceConfig`
- Participants: `participants`, `participantCounts`, `activeSpeaker`, join / update / leave events
- Inputs and publishing: `inputs` (camera settings and microphone `deviceId`), `publishing` (`maxQuality`, encodings, audio `channelConfig` and `bitrate`), `setInputsEnabled`, `updateInputs` (`facingMode`, `deviceId`, `width`, `height`, `frameRate`, `torch`, `zoom`), `setIsPublishing`, `updatePublishing` (`preferredCodec`, `allowAdaptiveLayers`, `startBitrate`, `adaptiveLayerMaxBitrate`, `maxQuality`, `encodings`; `h265` and `adaptiveHEVC` on iOS), audio `quality` or `{channelConfig, bitrate}`, `clientSettings.connection.initialReceiveBitrate` on `join`, `setCameraTorch`, `setCameraZoom`, `setAudioDevice`, `availableDevices`
- Custom sources: `CustomVideoSource` and `CustomAudioSource`, registered with `addCustomVideoTrack` and `addCustomAudioTrack`. Frames are I420 and 16-bit PCM. [Media](media.md#custom-tracks) is the guide.
- Subscriptions: `subscriptions` (custom tracks and `receiveSettings.maxQuality`), `subscriptionProfiles`, `setSubscriptionState`, `updateSubscriptions`, `updateSubscriptionProfiles`, `setSubscriptionProfile`
- Moderation: `updatePermissions`, `updateRemoteParticipants`, `ejectRemoteParticipants`
- Messages: `sendAppMessage`, `appMessage`, `appMessageFromRestApi`
- Screen share: `startScreenShare`, `stopScreenShare`, with the iOS broadcast extension and the Android media-projection service
- Cloud: recording and live streaming start, stop, and layout updates, transcription start and stop, plus their status fields
- Stats: `networkStats`, `networkConnectionStatusUpdated`, opt-in audio level observers
- Video: `VideoView` with `participantId` and `videoSource` (`camera`, `screenVideo`, or a custom name), and `captureVideoFrame` for one I420 frame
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
- Adding or removing a raw RTMP URL on a stream that is already running. Add and remove take preconfigured endpoint names. RTMP URLs belong on `startLiveStream`.

`updatePublishing` covers codec, Adaptive Bitrate, start bitrate, the adaptive cap, `maxQuality`, and the encodings ladder. `encodings: {mode: 'adaptiveHEVC'}` is iOS and rejects on Android with `unsupportedEncoding`. `preferredCodec: 'h265'` is the single-encoding path. Capture size, the ladder, and subscribe `maxQuality` are three different knobs. [Media](media.md#what-the-camera-sends) explains which to set.

`addCustomVideoTrack` and `addCustomAudioTrack` are the native source methods. The Nitro object is that source: video frames are I420 planes, and iOS converts them to the NV12 buffer the encoder takes; Android passes the planes to `CustomVideoSourceYUV420`. Audio is 16-bit PCM. This package still never creates a JavaScript `MediaStreamTrack`.

Daily Prebuilt, `daily-js` iframes, and `Daily.createCallObject` are a different product. [MIGRATION.md](../MIGRATION.md) maps that API onto this one.
