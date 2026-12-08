# react-native-daily-core

A React Native [CallClient](docs/concepts.md) for [Daily](https://www.daily.co/), built on the official iOS and Android SDKs. Video renders in the SDK’s native view. Audio plays inside the SDK. The JavaScript layer keeps a cache of call state and sends commands across [Nitro Modules](https://nitro.margelo.com/).

This package does not import [`daily-js`](https://docs.daily.co/reference/daily-js) or `react-native-webrtc`. It is a separate library from [`@daily-co/react-native-daily-js`](https://github.com/daily-co/react-native-daily-js). Web apps stay on `daily-js`.

The call model matches [daily-client-ios](https://docs.daily.co/docs/ios), [daily-client-android](https://docs.daily.co/docs/android), and [daily-flutter](https://docs.daily.co/docs/flutter): one client, explicit join and leave, participants with media state, and three separate controls for capture, sending, and receiving. React hooks sit on top of that cache. [System calls](docs/system-calls.md) are additional: they put the Daily room into the iOS Phone UI (CallKit) or the Android system call UI (Core-Telecom).

```tsx
import {CallClient, VideoView, useParticipants} from 'react-native-daily-core';

const call = await CallClient.create();
await call.join({
  url: 'https://your-team.daily.co/hello',
  clientSettings: {camera: true, microphone: true},
});

function Stage({call}: {call: CallClient}) {
  const {all} = useParticipants(call);
  return (
    <>
      {Object.values(all).map(participant => (
        <VideoView
          key={participant.id}
          client={call}
          participantId={participant.id}
          mirror={participant.info.isLocal}
          style={{flex: 1}}
        />
      ))}
    </>
  );
}
```

`leave()` drops the room and keeps the client. `release()` destroys the native instance. Call `release()` from the effect that created the client.

## Why this stack

Daily ships [iOS and Android SDKs on a shared Rust core](https://www.daily.co/blog/introducing-dailys-native-mobile-libraries/) so call behavior stays aligned across mobile. This library is the React Native binding for that core (`co.daily:client` and the `Daily` CocoaPod, both 0.42.0).

- The media path is the native SDK. There is no `MediaStreamTrack` to attach, and audio never crosses the bridge as PCM.
- SDK updates, including the current libwebrtc build and Android 16 KB page-size alignment, arrive with the native pods.
- The camera publishes VP8 with Daily Adaptive Bitrate by default. `updatePublishing` changes the codec, the opening bitrate, or that cap. iOS can publish a single H.265 stream with `preferredCodec: 'h265'`. The iOS Adaptive HEVC encodings mode (H.265 plus an H.264 fallback) stays on the SDK default.
- Install does not pull in `@daily-co/react-native-webrtc`, a background timer, or a random-bytes polyfill.

[Compared with `@daily-co/react-native-daily-js`](docs/compared-to-react-native-daily-js.md) is the long version of this choice: media path, install, system calls, and a pros/cons chart against the `daily-js` client. Apps moving off that package should read [MIGRATION.md](MIGRATION.md) before rewriting call sites. The Cursor skill for that rewrite is [`.cursor/skills/migrate-from-daily-js/SKILL.md`](.cursor/skills/migrate-from-daily-js/SKILL.md). Copy it into the app so the agent loads it there. Owner-only features that the 0.42.0 mobile SDKs do not expose (dial-out, waiting rooms) are listed in [docs/native-api.md](docs/native-api.md). Custom video and audio use `CustomVideoSource` and `CustomAudioSource`.

## How a call is put together

```mermaid
flowchart LR
  ui[React UI]
  cache[CallClient cache]
  nitro[Nitro bridge]
  sdk[Daily iOS or Android SDK]
  ui -->|hooks and methods| cache
  cache <-->|events and commands| nitro
  nitro <--> sdk
  sdk --> view[VideoView]
  sdk --> speaker[Speaker]
```

Read state from the client. Change it with a method. React to the next snapshot with a hook or an event. The same split is how the Swift, Kotlin, and Flutter SDKs are organized; the names here match those SDKs.

| You want to… | Read | Change | Hear about it |
| --- | --- | --- | --- |
| Be in a room | `callState()` | `join`, `leave` | `callStateUpdated` |
| See who is there | `participants()` | — | `participantJoined`, `participantUpdated`, `participantLeft` |
| Capture camera or mic | `inputs()` | `setInputsEnabled`, `updateInputs` | `inputsUpdated` |
| Send a track | `publishing()` | `setIsPublishing` | `publishingUpdated` |
| Receive a track | `subscriptions()` | `setSubscriptionState` | `subscriptionsUpdated` |
| Show video | — | `<VideoView>` | `participant.media` |
| Look like a phone call | — | `join({ systemCall })` | see [System calls](docs/system-calls.md) |

`useCallState`, `useParticipants`, `useInputs`, `usePublishing`, `useActiveSpeaker`, `useAvailableDevices`, `useNetworkStats`, and `useSubscriptions` subscribe to that cache with `useSyncExternalStore`. Pass `null` before the client exists. Audio levels update getters on a side channel and do not wake those hooks; sample them on a timer. See [React](docs/react.md).

## Install

React Native 0.82 or newer (New Architecture), Node 22.13 or newer, iOS 16.4 or newer, Android `minSdkVersion` 24 or newer, Kotlin 2.2 or newer.

Vanilla:

```bash
npm install react-native-daily-core
cd ios && pod install
```

Then set the iOS usage strings and `audio` background mode, and confirm the Android `minSdk` and Kotlin version. The library manifest merges the meeting permissions and foreground services. Screen share on iOS is `npx react-native-daily-core setup-ios-screen-share`. System calls are a separate native flag, off until you add it. The copy-paste plist and manifest are in [Installation](docs/installation.md).

Expo apps add the config plugin and ship a development build. This package does not run in Expo Go. `enableScreenShare` adds the iOS ReplayKit extension. `enableSystemCall` adds CallKit and Android Telecom. Both default to false. The plugin options, `expo-build-properties` floors, and the App Group step are in [Installation](docs/installation.md). Leave system calls off until you have read [System calls](docs/system-calls.md).

## A call screen

Create the client once, join from the lobby, and render from hooks.

```tsx
import React, {useEffect, useState} from 'react';
import {Button, View} from 'react-native';
import {
  CallClient,
  VideoView,
  useCallState,
  useInputs,
  useParticipants,
} from 'react-native-daily-core';

export function CallApp({url, token}: {url: string; token?: string}) {
  const [call, setCall] = useState<CallClient | null>(null);
  const status = useCallState(call);
  const {all} = useParticipants(call);
  const inputs = useInputs(call);

  useEffect(() => {
    let client: CallClient | null = null;
    let alive = true;
    void CallClient.create().then(created => {
      if (!alive) {
        created.release();
        return;
      }
      client = created;
      setCall(created);
    });
    return () => {
      alive = false;
      client?.release();
    };
  }, []);

  if (!call) {
    return null;
  }
  if (status !== 'joined' && status !== 'joining') {
    return (
      <Button
        title="Join"
        onPress={() => {
          void call.join({url, token, clientSettings: {camera: true, microphone: true}});
        }}
      />
    );
  }
  return (
    <View style={{flex: 1}}>
      {Object.values(all).map(participant => (
        <VideoView
          key={participant.id}
          client={call}
          participantId={participant.id}
          videoSource="camera"
          mirror={participant.info.isLocal}
          style={{flex: 1}}
        />
      ))}
      <Button
        title={inputs.microphone.isEnabled ? 'Mute' : 'Unmute'}
        onPress={() => {
          void call.setInputsEnabled({microphone: !inputs.microphone.isEnabled});
        }}
      />
      <Button title="Leave" onPress={() => void call.leave()} />
    </View>
  );
}
```

That is the whole loop: create, join, render `VideoView` from `participants()`, toggle inputs, leave, release on unmount. A lobby, active speaker, screen share, chat, and cloud recording are built the same way in [Building a call](docs/building-a-call.md). The `example/` app is a full manual client. [Example app](docs/example.md) maps its screens to the API. Its README has the env file and run commands.

Failures reject with `DailyCallError` (`code` and `message`). Listen for `error` during the call. Codes and what to do with them are in [Errors](docs/errors.md).

## Guides

| Guide | What it answers |
| --- | --- |
| [Compared with react-native-daily-js](docs/compared-to-react-native-daily-js.md) | Why this stack exists, what you gain, what you give up |
| [Concepts](docs/concepts.md) | Call state, participants, inputs, publishing, subscriptions, and how the cache stays current |
| [Installation](docs/installation.md) | Expo and vanilla setup, permissions, background modes |
| [Building a call](docs/building-a-call.md) | Lobby, stage, controls, and teardown |
| [Participants and video](docs/participants-and-video.md) | Media states, `VideoView`, active speaker, counts |
| [Media](docs/media.md) | Camera, microphone, devices, torch, zoom, audio levels, network |
| [Subscriptions](docs/subscriptions.md) | Who you receive, profiles, permissions, eject |
| [Screen share](docs/screen-share.md) | iOS broadcast extension and Android capture consent |
| [Messages and cloud](docs/messages-and-cloud.md) | App messages, recording, live streaming, transcription |
| [React](docs/react.md) | Hooks, events, and what not to put in render |
| [System calls](docs/system-calls.md) | CallKit and Core-Telecom: outgoing, incoming, hold, mute, cold start |
| [Errors](docs/errors.md) | `DailyCallError` codes |
| [Reference](docs/reference.md) | Method, getter, event, and prop lookup |
| [Native API](docs/native-api.md) | What 0.42.0 ships, and what stays on your server |
| [Example app](docs/example.md) | Which API each screen in `example/` calls |
| [Migration](MIGRATION.md) | From `@daily-co/react-native-daily-js`. The agent skill is [`.cursor/skills/migrate-from-daily-js`](.cursor/skills/migrate-from-daily-js/SKILL.md) |

## Requirements

- Node >= 22.13
- React >= 19 and React Native >= 0.82 with the New Architecture
- `react-native-nitro-modules` 0.37.1, installed with this package
- iOS deployment target >= 16.4
- Android `minSdkVersion` >= 24, Android Gradle Plugin 8.5.1 or newer, NDK r28 or newer when you compile native code
- Daily iOS pod 0.42.0 and `co.daily:client` 0.42.0, pulled in by this package. The Android SDK is built with Kotlin 2.2.20, so the app’s Kotlin compiler needs to be 2.2 or newer (React Native 0.88’s is 2.2.0).

Do not add `pod 'Daily'` in the app target. Autolinking already depends on it.
