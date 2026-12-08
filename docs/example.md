# Example app

The `example/` app is a manual client for `react-native-daily-core`. It is an Expo development build with screen share and system calls turned on. This page is the map from that UI to the API it calls. Run steps are in [example/README.md](../example/README.md). Signatures are in [Reference](reference.md). What the native SDKs do not ship is in [Native API](native-api.md).

The app keeps one `CallClient` for the whole process. The lobby and the call screen are two views of that client. `useCallState` picks the view: `joining`, `joined`, and `leaving` show the call. Anything else shows the lobby, including a call that was already `joined` when `create()` returned an adopted system call.

## Where the code lives

| File | What it drives |
| --- | --- |
| `example/App.tsx` | `CallClient.create`, `join`, `leave`, `release`, Android permission prompts |
| `example/src/Lobby.tsx` | Name, room URL, token, `callConfigFor`, the download estimate |
| `example/src/CallScreen.tsx` | Hooks, cloud and chat state, events that are not render state |
| `example/src/Stage.tsx` | `VideoView`, active speaker, pin, gallery, camera flip |
| `example/src/ControlBar.tsx` | Microphone, camera, screen share, hangup |
| `example/src/PeopleSheet.tsx` | Subscriptions and host actions |
| `example/src/MediaPane.tsx` | Devices, capture, publishing |
| `example/src/CloudPane.tsx` | Recording, transcription, RTMP, a frame grab, network stats |
| `example/src/testPattern.ts` | `CustomVideoSource` |
| `example/src/clientState.ts` | `subscribe` for getters that have no hook |

`example/src/clientState.ts` is a small `useSyncExternalStore` wrapper. It reads `callConfiguration()`, `participantCounts()`, and `audioDevice()`. Those getters are stable values on the client. The same `subscribe` callback is what `useCallState` and the other hooks use. Audio levels are not on that store. The call screen samples them on a timer.

## Client lifetime

`App` creates the client once and releases it when the root unmounts. A failed `create` stays on the boot screen. `release()` is not the hangup button. Hangup is `leave()`.

```tsx
await CallClient.create({
  systemCall: {
    displayName: 'Daily Example',
    supportsVideo: true,
    includesCallsInRecents: true,
  },
  notification: {
    title: 'Daily Example',
    text: "You're in a call. Tap to return.",
  },
});
```

`systemCall` turns on the CallKit and Core-Telecom shell for this client. `includesCallsInRecents` writes the room handle into the iOS Phone recents. `notification` is the Android ongoing-call notification. Both require the Expo plugin options in `example/app.json`: `enableScreenShare` and `enableSystemCall`. The guide is [System calls](system-calls.md).

On Android, Join requests `CAMERA`, `RECORD_AUDIO`, and `POST_NOTIFICATIONS` before `setUserName` and `join`. iOS prompts from the system when the SDK opens the devices.

Rejected promises are `DailyCallError`. The lobby and the in-call banner show `message`, after stripping the native wrapper text. The in-call `error` event uses the same path. Codes are in [Errors](errors.md).

## Lobby

The lobby does not open a camera. This package has no pre-call preview. The two circles are the `clientSettings` that Join will send.

| Control | API |
| --- | --- |
| Your name | `setUserName` immediately before `join`. Empty becomes `Guest`. |
| Check room | `callConfigFor(url, token)`. The card shows `roomName`, `isOwner`, `initialCameraEnabled`, `initialMicrophoneEnabled`, `recordingMode`, `permissionsOnJoin.canSend`, `permissionsOnJoin.canAdmin`, `initialUserName`, and `roomExpiration`. |
| Use room defaults | Copies `initialCameraEnabled`, `initialMicrophoneEnabled`, and `initialUserName` into the form. It does not join. |
| Incoming video | `clientSettings.connection.initialReceiveBitrate` on `join`. Auto omits it (the SDK default, 1 Mbps). Saver sends `400000`. HD sends `2500000`. |
| Camera and Mic | `clientSettings.camera` and `clientSettings.microphone`. |
| Join | `join({ url, token, clientSettings, systemCall })`. |
| System call handle | The last path segment of the room URL, with `handleType: 'generic'` and `hasVideo` matching the camera circle. |

A rejected `join` leaves the client usable and returns to the lobby with the error. `leaving` stays on the call screen until the state is `left`, so the lobby does not flash during hangup.

## Call screen

The header reads `callConfiguration().roomName`, a clock started when the state becomes `joined`, and `useNetworkStats`. The dot color follows `networkStats.threshold`. `networkConnectionStatusUpdated` replaces that label when the status string reports an interruption, reconnect, offline link, or failure. The people count is `max(participantCounts().present, participants in the map)`. `hidden` is shown in the people sheet. A Host pill is `participants().local.info.isOwner`.

Chips are not extra network calls. REC, LIVE, and CC follow the cloud events below. SHARE is `useInputs().screenVideo.isEnabled`.

### Stage

`VideoView` is the only video surface. `videoSource` is `camera`, `screenVideo`, or the custom name `pattern`. `objectFit` is `contain` for a screen share and for the pattern, and `cover` for a camera. `mirror` is on for the local front camera. `useInputs().camera.settings.facingMode === 'environment'` turns the mirror off. The flip button calls `updateInputs({ camera: { facingMode } })`.

A tile mounts `VideoView` when that source is `playable`. A camera also stays mounted for `loading` and `interrupted`. `off`, `blocked`, and `receivable` are an initial on a colored placeholder. `blocked` and `interrupted` add a short label. A microphone in `off` or `blocked` draws the muted icon. The name is `info.userName`, or `You` for the local participant.

Who is large, in speaker layout:

1. The first remote whose `media.screenVideo.state` is `playable`.
2. The pinned participant, including you.
3. The remote from `useActiveSpeaker`.
4. The first remote.
5. The local participant, so a solo call still shows your camera.

Your own screen share does not take the stage. You already see that screen. The local camera stays on the stage, and the SHARE chip marks the send. One other person is a picture-in-picture. More than one other person is a filmstrip. Tapping the large tile pins or unpins them. Tapping anyone else pins them. Gallery lays everyone out in equal tiles, and a tap there pins that person and returns to speaker layout. A level above `0.08`, or being the active speaker, outlines a small tile and lights the dot on the large nameplate.

### Bottom bar

The buttons read `useInputs`. A mute from CallKit or the Android system UI moves the same flags, so the icons are not local booleans.

| Button | API |
| --- | --- |
| Microphone | `setInputsEnabled({ microphone })` |
| Camera | `setInputsEnabled({ camera })` |
| Screen share | `startScreenShare()` or `stopScreenShare()`. Canceling the system picker emits `screenShareCanceled`. |
| Chat | Opens the message sheet. The badge is local. |
| Hang up | `leave()`, which also ends the system call. |

`setInputsEnabled` turns the device on or off. "Send camera" and "Send microphone" in the media sheet are `setIsPublishing`. Those keep the preview and stop the track other people receive. A system-call hold also clears publishing and restores it. The media switches read `usePublishing`, so they follow a hold.

### Audio levels

While the state is `joined`, the screen calls `startLocalAudioLevelObserver(200)` and `startRemoteParticipantsAudioLevelObserver(200)`. A 120 ms timer reads `localAudioLevel()` and `remoteParticipantsAudioLevel()` and skips `setState` when every value is unchanged. Leaving the call screen calls the matching `stop…Observer` methods. Levels draw the speaking outline and the meter in the people list. They do not choose the large tile. `useActiveSpeaker` does that.

## People

The sheet lists `local` and `useRemoteParticipants`. Each row shows `info.isOwner`, microphone and camera `state`, and `media.camera.subscribed`.

| Control | API |
| --- | --- |
| Camera quality | `setSubscriptionState` on every remote. High, Medium, and Low send `{ subscriptionState: 'subscribed', receiveSettings: { maxQuality } }`. Off sends `'unsubscribed'`. Screen video is left alone. |
| Hide / Show | The same call for one participant. Show uses `maxQuality: 'high'`. |
| Mute | `updateRemoteParticipants([{ id, inputsEnabled: { microphone: false } }])`. Shown when `info.isOwner` or `callConfiguration().permissionsOnJoin.canAdmin` includes `participants`. |
| Stop video | The same update with `inputsEnabled: { camera: false }`. |
| Remove | `ejectRemoteParticipants([id])`, after a confirm dialog. |
| Pin | Local layout state. It does not change the room. |
| Message | Opens chat with `sendAppMessage(text, participantId)`. |

`participantJoined` and `participantLeft` raise a banner for remotes. `participantLeft` with `reason: 'ejected'` says they were removed. `reason: 'left'` says they left. `hidden` does not toast.

## Audio and video

The `…` button opens Media and Cloud. Media is `example/src/MediaPane.tsx`.

| Control | API |
| --- | --- |
| Front / Rear | `updateInputs({ camera: { facingMode: 'user' \| 'environment' } })` |
| Torch | `setCameraTorch`. Disabled unless the active camera is `environment`. The switch reads `inputs().camera.settings.torch`. |
| Zoom | `setCameraZoom` from 1 to 4, on slider release. The label reads `inputs().camera.settings.zoom`. |
| 360p / 720p / 1080p | `updateInputs({ camera: { width, height, frameRate } })`. 360p is 640×360 at 24 fps. 720p is 1280×720 at 30. 1080p is 1920×1080 at 30. The hint prints the settings the SDK reports back. |
| Send camera / Send microphone | `setIsPublishing`. Disabled while that input is off. Publishing `true` does not turn a device on. |
| Microphone list | `useAvailableDevices().microphone`, then `updateInputs({ microphone: { deviceId } })`. The check mark is `inputs().microphone.settings.deviceId`. |
| Speech / Music | `updatePublishing({ microphone: { sendSettings: { quality: 'speech' \| 'music' } } })`. The control treats `sendSettings.channelConfig === 'stereo'` as Music. |
| Speaker list | `availableDevices().speaker` plus `availableDevices().audio`, then `setAudioDevice`. The check mark is `audioDevice()`. |
| Low / Medium / High | `updatePublishing({ camera: { sendSettings: { maxQuality } } })` |
| Adaptive bitrate | `updatePublishing({ camera: { sendSettings: { allowAdaptiveLayers } } })` |
| Codec | `updatePublishing({ camera: { sendSettings: { preferredCodec } } })`. The choices are `vp8`, `h264`, and `vp9`. iOS also offers `h265`. |

Capture size, publish `maxQuality`, and subscribe `maxQuality` are three different knobs. The people sheet changes only the last one. [Media](media.md) is the longer explanation.

## Chat

`sendAppMessage(text)` goes to everyone. `sendAppMessage(text, participantId)` is the private path from a people row. The composer clears only after the promise resolves.

`appMessage` appends a line. The handler ignores `from` when it is the local participant id, because the sender already appended their own line. The display name is `participants().all[from].info.userName` at the moment the event arrives. `appMessageFromRestApi` is a centered system line. The list keeps the last 200 messages.

## Recording, transcription, and streaming

Cloud buttons stay enabled even when the token cannot admin them. The sheet prints `permissionsOnJoin.canAdmin` so a rejection is expected. The SDK error is the banner.

The layout chips apply to the next start, and to a session that is already running.

| Chip | `streamingSettings.layout` |
| --- | --- |
| Speaker | `{ preset: 'activeParticipant' }` |
| Grid | `{ preset: 'default' }` |
| Portrait | `{ preset: 'portrait', variant: 'vertical' }` |
| Audio | `{ preset: 'audioOnly' }` |

| Control | API | Event that moves the chip |
| --- | --- | --- |
| Start / Stop recording | `startRecording({ streamingSettings })`, `stopRecording(streamId)` | `recordingStarted` stores `streamId`. `recordingStopped` clears it. `recordingError` is a banner. |
| Change layout while recording | `updateRecording({ streamId, layout })` | |
| Language and Punctuation | `startTranscription({ punctuate, language })`. An empty language field is omitted. | `transcriptionStarted`, `transcriptionStopped`, `transcriptionError` |
| Captions | `transcriptionMessage`. The overlay is `userName: text` and clears after eight seconds. | |
| RTMP URL | `startLiveStream({ rtmpUrls: [url], streamingSettings })`, `stopLiveStream(streamId)` | `liveStreamStarted` stores `streamId`. `liveStreamStopped` clears it. `liveStreamError` and `liveStreamWarning` are banners. |
| Change layout while streaming | `updateLiveStream({ streamId, layout })` | |

Changing the layout while both a recording and a stream are up updates both.

## Custom video and a captured frame

Start test pattern builds a `CustomVideoSource`, then:

```ts
await client.addCustomVideoTrack('pattern', source);
await client.updatePublishing({customVideo: {pattern: {isPublishing: true}}});
```

A 125 ms timer pushes a 320×180 I420 frame (`testPatternFrame`). Width and height are even. `timestampNs` comes from `performance.now()`. Stop publishes `isPublishing: false` and calls `removeCustomVideoTrack('pattern')`. The corner preview is a `VideoView` with `videoSource="pattern"` on the local participant. There is no `CustomAudioSource` in the example.

Capture frame calls `captureVideoFrame(participantId, videoSource)` for whoever is large on stage. A presentation uses `screenVideo`. Anything else uses `camera`. The sheet shows the returned `width` and `height`. It does not decode the planes.

## Network

`useNetworkStats` fills the Cloud sheet: `quality`, `threshold`, and `stats.latest` for send and receive bitrate, video bitrate, and `totalSendPacketLoss` / `totalRecvPacketLoss`. The header uses the same hook for the dot. `networkConnectionStatusUpdated` is the link line.

## What the example does not call

These exist on the client and are left off the UI:

- `setProxyUrl`, `setIceConfig`
- `updatePublishing` fields other than `maxQuality`, `allowAdaptiveLayers`, `preferredCodec`, and microphone `quality`. The example does not set `startBitrate`, `adaptiveLayerMaxBitrate`, or `encodings` (`adaptiveHEVC` included).
- `CustomAudioSource`, `addCustomAudioTrack`, `updateCustomVideoTrack`, `updateCustomAudioTrack`
- `useSubscriptions` as a screen. Hide and quality go through `setSubscriptionState` and `participant.media.*.subscribed`. The example does not call `updateSubscriptions`, `updateSubscriptionProfiles`, or `setSubscriptionProfile`.
- `updatePermissions`
- `addLiveStreamingEndpoints`, `removeLiveStreamingEndpoints`
- `displayIncomingCall` and `reportIncomingCall`. Join is an outgoing system call. Answering a push is described in [System calls](system-calls.md), and `create()` will still adopt a client that joined that way.

Dial-out, waiting rooms, and the other absent SDK methods are not missing from the example. They are absent from the native client. [Native API](native-api.md) is that list.
