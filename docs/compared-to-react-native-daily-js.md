# Compared with `@daily-co/react-native-daily-js`

`@daily-co/react-native-daily-js` and `react-native-daily-core` both put a Daily room on a phone. They do it with different runtimes. The first runs Daily’s JavaScript client, `daily-js`, on top of a React Native WebRTC stack. This package runs Daily’s iOS and Android SDKs, the same `CallClient` used by [daily-client-ios](https://docs.daily.co/docs/ios), [daily-client-android](https://docs.daily.co/docs/android), and [daily-flutter](https://docs.daily.co/docs/flutter).

`@daily-co/react-native-daily-js` remains Daily’s maintained React Native client. This package is a separate library. Web apps stay on [`daily-js`](https://docs.daily.co/reference/daily-js). Use this page to decide which mobile stack you want, then use [MIGRATION.md](../MIGRATION.md) if you move call sites.

## Two stacks

```mermaid
flowchart TB
  subgraph jsClient [react-native-daily-js]
    appJs[React UI]
    dailyJs[daily-js call machine]
    webrtc[react-native-webrtc]
    appJs --> dailyJs --> webrtc
    webrtc --> track[MediaStreamTrack]
    track --> mediaView[DailyMediaView]
  end
  subgraph nativeClient [react-native-daily-core]
    appNative[React UI]
    cache[CallClient cache and hooks]
    nitro[Nitro control channel]
    sdk[Daily iOS and Android SDKs]
    core[daily-core]
    appNative --> cache --> nitro --> sdk --> core
    sdk --> video[VideoView]
    sdk --> speaker[Speaker]
  end
```

In the JavaScript client, a participant owns tracks. You pass `participant.videoTrack` into `DailyMediaView`, and you can pass that same track to anything else that speaks WebRTC. The call state machine, the signaling client, and a large part of the session logic execute in JavaScript.

In this package, a participant owns a description of media: `state` and `subscribed` for camera, microphone, screen video, and screen audio. `VideoView` takes a participant id. The SDK finds the track. Microphone and screen audio are played by the SDK. JavaScript sends commands and reads snapshots. It does not hold a `MediaStreamTrack`.

That split is the source of every benefit and every missing feature below.

## What you gain

### Media stays in the native SDK

A `daily-js` call in React Native has to get camera frames, decoded remote video, and audio across the boundary between the WebRTC engine and JavaScript. `DailyMediaView` exists because the view needs a track object the JS runtime can point at. Level meters, device enumeration, and mute all go through that WebRTC layer, plus the daily-js wrappers around it.

Here the bridge carries JSON: join, mute, subscribe, a participant snapshot, an event. Frames and PCM stay inside the Daily SDK, which is the same place they stay in a Swift or Kotlin app. The practical consequences:

- The JS thread is not on the path that paints video or mixes audio. A busy React render does not have to touch the frames.
- There is no `MediaStreamTrack` to attach, detach, or keep alive across a re-render. A tile is a `VideoView` with a stable `participantId`. When that person toggles the camera, the native view follows the track.
- Audio output is the SDK audio session. You do not build an audio view, and you do not keep a hidden `<RTCView>` mounted so remote audio will play.
- Call controls are methods on `CallClient` (`setInputsEnabled`, `setIsPublishing`, `setAudioDevice`). They are the same methods the native SDKs document, not a second API layered on `daily-js`.

The cost of this path is in [What you give up](#what-you-give-up): if your feature needs the track object itself, this library cannot hand it to you.

### The call machine is daily-core

Daily’s mobile SDKs share a Rust core, [daily-core](https://www.daily.co/blog/introducing-dailys-native-mobile-libraries/), so iOS, Android, and Flutter join, subscribe, and recover the same way. This package is a React Native binding to those SDKs (`Daily` 0.42.0 and `co.daily:client` 0.42.0). It does not embed `daily-js`.

That matters when the behavior you care about is decided inside the core rather than inside the JavaScript client:

- Libwebrtc upgrades ship in the native SDK. The 0.42.0 SDKs use libwebrtc M153, including the H.265 RTP behavior current browsers expect, and they prefix the SDK’s public WebRTC Objective-C classes (`DailyRTCVideoTrack` instead of `RTCVideoTrack`) so they do not collide with another WebRTC in the same app. A `daily-js` plus `react-native-webrtc` app gets a new WebRTC build only when that JavaScript stack is republished.
- Android 16 KB page-size alignment is a property of the native SDK binaries. Google Play requires 16 KB alignment for native code on newer devices. Depending on `co.daily:client` takes the build Daily ships for that requirement, instead of a pinned WebRTC fork that has to be realigned on its own schedule.
- Codec and bitrate use the same fields as the Swift, Kotlin, and Flutter clients: `updatePublishing` for `preferredCodec`, `allowAdaptiveLayers`, `startBitrate`, `adaptiveLayerMaxBitrate`, `maxQuality`, and `encodings`, and `clientSettings.connection.initialReceiveBitrate` on join. The camera default is VP8 with Adaptive Bitrate already on. `h265` is a single iOS encoding. `encodings: {mode: 'adaptiveHEVC'}` is the iOS mode with an H.264 fallback, and Android rejects it. [Media](media.md#what-the-camera-sends) is the choice.
- Fixes that Daily lands in the mobile SDKs (reconnect deadlocks, simulcast layer selection, stats that read zero, per-minute native leaks) arrive by bumping the pod and the Maven artifact. They do not wait for a `daily-js` release and a matching `react-native-webrtc` pin.

Swift, Kotlin, and Flutter docs describe the same objects you import here: `CallClient`, `callState`, `inputs`, `publishing`, `subscriptions`, `VideoView`. A team that already runs Daily on iOS or Android can read those guides and recognize this API. [Concepts](concepts.md) is that model, written for React.

### The install is the native SDK plus Nitro

`@daily-co/react-native-daily-js` brings a JavaScript engine into a native app, so it also brings the pieces that engine expects. A typical install adds:

- `@daily-co/react-native-webrtc`, pinned exactly, because the fork and `daily-js` move together
- `react-native-background-timer`, so JavaScript timers still fire when the app is backgrounded
- `react-native-get-random-values`, because the JS client needs Web Crypto-style randomness
- Often `base-64`, `react-native-url-polyfill`, and `@react-native-async-storage/async-storage`

The iOS deployment target is held down by that WebRTC pod (historically iOS 12, or 14 when screen share is on). The Expo config plugin for that package configures the WebRTC stack and a screen-share extension written for it.

This package depends on `react-native-nitro-modules` and the Daily pods. Autolinking pulls in `Daily` and `DailySystemBroadcast`. The app does not add `pod 'Daily'`. There is no WebRTC npm package, no background-timer package, and no random-bytes polyfill. Importing this package does not install `RTCPeerConnection` or other browser globals onto the JS runtime.

What you still configure yourself is the normal mobile call setup: camera and microphone usage strings, the iOS `audio` background mode, and Android’s ongoing-call foreground service, which the library manifest merges. Screen share is still a system feature. iOS needs a ReplayKit upload extension. Android needs media-projection consent and a Play Console declaration. The extension is Daily’s `DailySystemBroadcast`, added by `enableScreenShare` or `npx react-native-daily-core setup-ios-screen-share`, rather than the `rn-screen-share-extension` target the JavaScript client uses. Steps are in [Installation](installation.md) and [Screen share](screen-share.md).

Fewer native dependencies also means fewer duplicate native libraries. A `react-native-webrtc` fork and another WebRTC SDK in the same binary have a history of colliding Objective-C class names. This package does not ship that fork. The Daily SDK is the WebRTC in the call.

### The room can be a phone call

Nothing in `@daily-co/react-native-daily-js` reports the room to CallKit or to Android Telecom. Background audio is “keep the JS timer and the WebRTC audio session alive.” The in-call UI is entirely yours. Incoming calls are whatever notification UI you build.

This package can place the same Daily room into the system phone UI. `enableSystemCall` plus `CallClient.create({ systemCall })` registers CallKit and PushKit on iOS and Core-Telecom on Android. `join({ systemCall })` waits until the system has activated the audio session, then joins Daily. An incoming VoIP push that carries the room URL joins inside that callback, including when the process was just created, and the next `CallClient.create()` adopts the client that is already in the room. Mute and hold from the lock screen change `inputs` and `publishing`, so React buttons stay aligned if they read the hooks.

That integration is large enough to have its own guide: [System calls](system-calls.md). It is optional. A meeting app that should never appear in the Phone app leaves the flag off and still gets the native media path. The `voip` background mode, `MANAGE_OWN_CALLS`, and the Telecom service are added only by that flag.

### React reads a cache instead of mirroring tracks

`daily-js` is event-heavy: `participant-updated` tells you a track appeared, and your component stores that track and passes it to `DailyMediaView`. Miss an event, or keep a stale track, and the tile is blank or frozen.

This client keeps a snapshot. `participants()`, `inputs()`, `publishing()`, and `subscriptions()` are current after each applied event. Hooks (`useParticipants`, `useInputs`, `useCallState`, and the others in [React](react.md)) subscribe with `useSyncExternalStore`. The stage maps participants to `VideoView` and does not store tracks. Audio levels are the exception, on purpose: they update getters on a side channel so a meter does not re-render the tree on every sample.

Inputs and publishing are separate, matching the native SDKs. `setInputsEnabled({ microphone: false })` mutes the device. `setIsPublishing({ camera: false })` stops sending while the camera can stay on for a local preview. `daily-js` mixes those ideas into `setLocalAudio`, `setLocalVideo`, and send settings. The split is the one you want once a system-call hold pauses publishing without turning the camera light off, or a moderator mutes an input you did not toggle yourself.

## What you give up

The native `CallClient` in SDK 0.42.0 is a smaller surface than `daily-js`. This package exposes that surface, plus hooks and system calls. It does not reimplement the missing methods in JavaScript. The full list is [Native API](native-api.md). The ones that most often decide the choice:

| You need this | Where it lives |
| --- | --- |
| `startDialOut`, dial-in, DTMF, SIP transfer | `daily-js`, or the Daily REST API from your server. Not on the mobile CallClient. |
| Waiting room, knocking, `requestAccess` | `daily-js`. |
| Publish video or audio that is not the device camera or microphone | `CustomVideoSource` and `CustomAudioSource`, then `addCustomVideoTrack` / `addCustomAudioTrack`. Frames are I420 and 16-bit PCM, passed through Nitro into the SDK’s custom source. `daily-js` takes a `MediaStreamTrack` from `react-native-webrtc` instead. This call never creates that object. |
| Daily’s video processor plugin or background blur | The native SDKs. Not wrapped here. `captureVideoFrame` returns one I420 frame from a playable track. `daily-js` can process a `MediaStreamTrack` in JavaScript. |
| Pre-call network, websocket, and peer-connection tests | `daily-js`. |
| `setUserData`, `geo()`, meeting session state | `daily-js`. |
| Change transcription settings without restarting it | `daily-js`. Here you stop and start again. Recording and live stream layout updates are `updateRecording` and `updateLiveStream`. |
| `subscribeToTracksAutomatically` | `daily-js`. Here the base profile is the default, and you change people with `setSubscriptionState`. |
| One `DailyCall` type shared with a web app | `daily-js` on both sides. A shared module in this repo has to call `CallClient` on React Native and `daily-js` on web. The participant shape, event names, and lifecycle (`leave` / `release` versus `destroy`) differ. [MIGRATION.md](../MIGRATION.md) is the map. |
| React Native older than 0.82, or the legacy architecture | `@daily-co/react-native-daily-js`. This package requires React Native 0.82 or newer, which is New Architecture only, plus Nitro. iOS deployment target is 16.4. Android `minSdkVersion` is 24. |

A call that is “cameras, microphones, screen share, chat messages, recording, transcription, and an optional phone-call shell” fits this package. A call that is “a programmable WebRTC session, with raw tracks and the full daily-js owner API” fits `@daily-co/react-native-daily-js`.

There is also a product difference, separate from the API list. `@daily-co/react-native-daily-js` is the client Daily publishes and supports as their React Native SDK. This repository is an independent binding. Choosing it means owning the upgrade of the Daily pod and the Maven artifact, and treating Daily’s native SDK changelog as the source of call-behavior changes.

## Pros and cons

Rows are the decision, not a score. “Pro” means an advantage of choosing that library for that row.

| | `react-native-daily-core` | `@daily-co/react-native-daily-js` |
| --- | --- | --- |
| Call runtime | Pro: Daily’s Rust core, through the official iOS and Android SDKs. Same join, subscribe, and recovery behavior as Swift, Kotlin, and Flutter. | Pro: `daily-js`, the same client the web docs describe. Con: mobile is a second runtime, not the native SDK. |
| Video | Pro: `VideoView` binds a participant id. Frames stay in the SDK. Tiles do not store tracks. | Pro: `DailyMediaView` accepts a `MediaStreamTrack`, so any WebRTC view or processor can use the same object. Con: the track has to cross into JavaScript and stay in sync with participant events. |
| Audio | Pro: played inside the SDK. No audio component. | Con: audio is a WebRTC track. Playback depends on that stack staying running, including when JavaScript is suspended. |
| JS thread | Pro: the bridge is a control channel. Rendering a participant list does not touch frames or samples. | Con: the call machine and track lifecycle run in JavaScript, next to your UI. |
| Dependencies | Pro: Nitro plus the Daily SDK. No WebRTC npm package, background timer, or random polyfill. No WebRTC globals installed by the import. | Con: exact pin of `@daily-co/react-native-webrtc`, plus timer, randomness, and often storage and encoding polyfills. Pro: those packages are how the JS client gets a browser-like environment. |
| WebRTC upgrades | Pro: libwebrtc, H.265 interop, and Android 16 KB alignment arrive with the native SDK version this package depends on. | Con: upgrades wait on `daily-js` and the WebRTC fork. Pro: the fork is chosen to match `daily-js`, so the pair is tested together. |
| iOS video codecs | Pro: `updatePublishing` matches the native codec list. `vp8` with Adaptive Bitrate is the default. `h265` publishes a single H.265 encoding on iOS. `adaptiveHEVC` publishes H.265 with an H.264 fallback on iOS. Android codecs are `vp8`, `vp9`, and `h264`, plus the encodings ladder. | Con: Adaptive HEVC is not part of the `daily-js` React Native stack. |
| Screen share | Pro: `startScreenShare()` uses Daily’s broadcast extension and the Android media-projection service shipped here. | Pro: documented Daily path via `rn-screen-share-extension` and the WebRTC config plugin. Con: a second extension and plugin, tied to the WebRTC stack. Both still need a user consent step. ReplayKit is an OS requirement. |
| Background calls | Pro: the SDK audio session plus the iOS `audio` background mode and the Android ongoing-call foreground service. | Pro: battle-tested with `react-native-background-timer` keeping the JS client alive. Con: a muted call and a suspended JS runtime are a failure mode you have to design for. |
| System phone UI | Pro: optional CallKit, PushKit, and Android Core-Telecom. Incoming room URL joins before React mounts. Lock-screen mute and hold drive the same inputs and publishing the UI reads. | Con: no CallKit or Telecom integration. Incoming UI is yours. |
| API you already know | Pro: matches native `CallClient` docs. Hooks cover the snapshot. | Pro: matches `daily-js` docs and existing web code. Event names, `Daily.createCallObject`, and track fields are the ones a web team already uses. |
| Feature surface | Con: no dial-out, waiting room, `MediaStreamTrack`, pre-call tests, `setUserData`, or `updateTranscription`. Owner actions of that kind belong on your server or stay on `daily-js`. | Pro: the full `daily-js` client, including those methods. |
| Custom media | Pro: `CustomVideoSource` and `CustomAudioSource` publish I420 and 16-bit PCM through the native SDK. Con: no `getUserMedia` and no `MediaStreamTrack`. | Pro: `mediaDevices` and tracks are re-exported. Filters can run on the track object. |
| Sharing code with web | Con: `CallClient` is not a `DailyCall`. Shared modules need a seam. | Pro: React Native and web can share call-object patterns, event names, and helpers. |
| React Native versions | Con: 0.82 or newer, New Architecture only, React 19, iOS 16.4. | Pro: supports the React Native range Daily currently publishes for that package, including apps that are not on 0.82. |
| Who publishes it | Con: this repository. You bump the Daily iOS pod and `co.daily:client` when you want SDK fixes. | Pro: Daily publishes and supports it as their React Native SDK. |
| Learning curve on a new app | Pro: one client, `join`, hooks, `VideoView`. [Building a call](building-a-call.md) is the whole loop. | Con: track bookkeeping, WebRTC install, and the daily-js object model. Pro: Daily’s existing guides, examples, and Prebuilt-to-custom migration notes assume this API. |

## When to choose this package

Choose `react-native-daily-core` when most of these are true:

- The app is React Native 0.82 or newer and can stay on the New Architecture.
- The call UI is a grid of cameras, an active speaker, screen share, chat, and maybe recording or captions.
- You want the phone itself to present the call: lock screen, recents, mute, hold, and incoming rings that join a Daily room.
- You already ship, or plan to ship, a Swift, Kotlin, or Flutter Daily client and want one mental model.
- Play’s 16 KB page-size requirement, or an iOS WebRTC collision with another SDK, is a problem the WebRTC fork is causing.
- You do not need raw tracks, a waiting room inside the client, or dial-out from the device.

Stay on `@daily-co/react-native-daily-js` when most of these are true:

- The app cannot move to React Native 0.82.
- A large amount of call logic is shared with a web `daily-js` app and rewriting the seam is the larger project.
- The product uses dial-out, a waiting room, a `MediaStreamTrack`, or daily-js test and session APIs on the device.
- You need Daily to be the publisher of the React Native SDK you ship.

The two packages should not be imported together. They pull different WebRTC stacks and different native audio sessions. Pick one client per app.

## Where to go from here

- [Concepts](concepts.md) for the call model this package actually implements.
- [System calls](system-calls.md) for the phone-call integration the other library does not have.
- [Native API](native-api.md) for the methods that stop at the 0.42.0 SDK boundary.
- [MIGRATION.md](../MIGRATION.md) for the method, event, and install map if you are rewriting an existing `@daily-co/react-native-daily-js` app. Copy [`.cursor/skills/migrate-from-daily-js`](../.cursor/skills/migrate-from-daily-js/SKILL.md) into that app so Cursor follows the map.
