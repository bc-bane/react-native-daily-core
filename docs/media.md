# Media

Capture, sending, and the devices under them are separate settings. The native SDKs expose them as inputs, publishing, and the audio device. Mute writes inputs. “Stop sending my camera” writes publishing. The speaker button writes the audio device.

## Inputs

```ts
const inputs = call.inputs();
inputs.camera.isEnabled;
inputs.microphone.isEnabled;
inputs.screenVideo.isEnabled;

await call.setInputsEnabled({microphone: false});
await call.setInputsEnabled({camera: true, microphone: true});
```

Omitted keys stay as they are. `setInputsEnabled({ microphone: false })` does not turn the camera off.

`useInputs(call)` is the value to bind to a button. It updates when you call the method, when a moderator changes your inputs, and when CallKit or Telecom mutes the call. A `useState` boolean that you only flip inside the button handler will drift from the real microphone the first time the system UI mutes it.

`updateInputs` is the settings object the SDKs use when more than a boolean changes:

```ts
await call.updateInputs({
  camera: {isEnabled: true, facingMode: 'environment'},
});

await call.updateInputs({
  camera: {facingMode: facing === 'user' ? 'environment' : 'user'},
});
```

`facingMode` is `user` (front) or `environment` (back). The same camera object also accepts `deviceId`, `width`, `height`, and `frameRate`. `null` for `deviceId` returns the camera to the SDK default. Torch and zoom can be set here as well as through `setCameraTorch` and `setCameraZoom`. The microphone object accepts `isEnabled` and `deviceId`. `setAudioDevice` is still the playback route, not the microphone.

`inputs().camera.settings` reports the active `deviceId`, `width`, `height`, `frameRate`, `facingMode`, `torch`, and `zoom`. `inputs().microphone.settings.deviceId` is the capture device. Flipping the camera does not require a new `VideoView`. Keep `mirror` true for the local front camera and false for the back camera, or the preview feels backwards.

```tsx
const [facing, setFacing] = useState<'user' | 'environment'>('user');

async function flip() {
  const next = facing === 'user' ? 'environment' : 'user';
  await call.updateInputs({camera: {facingMode: next}});
  setFacing(next);
}
```

Read the facing mode back from `inputs().camera.settings.facingMode` after `inputsUpdated`. If `updateInputs` rejects, leave the previous facing in place.

Torch and zoom apply to the active camera. They reject when the device cannot do them (front camera and torch, for example). Catch that and show a short note rather than treating it as a dropped call.

```ts
await call.setCameraTorch(true);
await call.setCameraZoom(1.5);
```

`setCameraZoom` takes a ratio. `1` is no zoom. The useful range depends on the device; a slider from 1 to 4 covers typical phone cameras. Reset to `1` when the camera turns off if you want the next session to start wide.

Screen-video input is normally driven by [Screen share](screen-share.md), not by `updateInputs`. `startScreenShare` and `stopScreenShare` are the supported path because iOS has to present the broadcast picker and Android has to obtain the media-projection consent.

## Publishing

```ts
await call.setIsPublishing({camera: false});
await call.setIsPublishing({camera: true, microphone: true});
```

| Goal | Call |
| --- | --- |
| Mute, including the hardware capture | `setInputsEnabled({ microphone: false })` |
| Camera privacy light off | `setInputsEnabled({ camera: false })` |
| Keep a local preview, stop sending it | `setIsPublishing({ camera: false })` with the input still enabled |
| Resume sending | `setIsPublishing({ camera: true })` |

Publishing `false` while the input is `false` is just off. Publishing `true` while the input is `false` does not turn the device on; enable the input first.

Hold on a [system call](system-calls.md) sets both camera and microphone publishing to `false` and restores the previous publishing when the hold ends. Your buttons should read `usePublishing` if you display a distinct “not sending” state. A plain mute button should keep reading `useInputs`.

`publishing().screenVideo.isPublishing` becomes true once a screen share is actually sending. Pair it with `local.media.screenVideo.state === 'playable'` if the control should reflect that remote participants can receive it.

## What the camera sends

Leave `updatePublishing` unset for a normal call. The SDK then publishes VP8, starts the encoder at 1 Mbps, and runs [Daily Adaptive Bitrate](https://docs.daily.co/docs/guides/architecture-and-monitoring/adaptive-bitrate) on the camera. That has been the native default since Daily 0.38. In a two-person call one layer is sent, and when the network can take it that layer rises to about 2 Mbps at 720p. When a third participant joins, the SDK returns to the static simulcast ladder until the room is two people again. Screen share stays on its own encodings. Adaptive Bitrate applies to VP8 camera video.

Call `updatePublishing` when you need a different codec, a different opening bitrate, or a ceiling on that ramp. Omitted keys stay as they are. `null` on `preferredCodec` or `adaptiveLayerMaxBitrate` clears a value you set earlier. Once `updatePublishing` resolves, `publishing().camera.sendSettings` is what the SDK is using. `publishing().screenVideo.sendSettings` is the same shape for the share. A system-call hold uses `setIsPublishing` and leaves the codec and bitrate in place.

`sendSettings` also carries `maxQuality` and `encodings`. Those are the simulcast ladder. They are separate from the capture size on `updateInputs` and from `receiveSettings.maxQuality` on a subscription.

| Knob | What it changes |
| --- | --- |
| `updateInputs` `width`, `height`, `frameRate` | The camera capture size, before the encoder. |
| `encodings` | How that capture is scaled into the layers the SFU forwards. |
| `maxQuality` on publish | The highest layer this client will send: `low`, `medium`, or `high`. |
| `receiveSettings.maxQuality` | The highest layer this client will download for one remote video. |

A ladder is `low`, or `low` and `medium`, or all three. Each layer has `maxBitrate`, `maxFramerate`, and `scaleResolutionDownBy`. Leave `encodings` unset to keep the SDK ladder. `publishing().camera.sendSettings.encodings` is `null` until the SDK reports one, and `maxQuality` defaults to `high`.

`encodings: {mode: 'adaptiveHEVC'}` is the iOS mode that publishes H.265 together with an H.264 fallback. Android rejects that mode with `unsupportedEncoding`. `preferredCodec: 'h265'` is a different choice: one H.265 encoding and no fallback.

Microphone and custom audio `sendSettings` are `{channelConfig, bitrate}` or `{quality: 'speech' | 'music'}`. `speech` is mono. `music` is stereo at 192000 bits per second. `bitrate: null` clears a bitrate you set. The snapshot always reports `channelConfig` and `bitrate`.

### Codec

| Choose | When |
| --- | --- |
| `vp8` | The default, and the one to keep. Recordings, RTMP, Adaptive Bitrate, and every Daily client already handle it. |
| `h264` | Someone in the room, or a pipeline after the room, expects H.264. iOS and Android both publish it. |
| `vp9` | You are trying the experimental codec. It is used when you set it and the SFU offers it. iOS sends one SVC encoding, so the SFU can still forward a lower spatial layer. Android sends one full-resolution encoding. Recording and RTMP do not carry VP9, and Adaptive Bitrate stays off for it. |
| `h265` | The publishers are on iOS and a single H.265 stream is what you want. Android rejects it with `unsupportedCodec`. Receivers need an H.265 decoder. This is one encoding, with no H.264 fallback beside it. |

A mixed iOS and Android app should stay on `vp8` unless the iOS build is the only one publishing H.265:

```ts
import {Platform} from 'react-native';

await call.updatePublishing({
  camera: {
    sendSettings: {
      preferredCodec: Platform.OS === 'ios' ? 'h265' : 'vp8',
    },
  },
});
```

### Adaptive Bitrate

Leave `allowAdaptiveLayers` unset and the camera keeps adapting. Set it to `false` when you want the static simulcast ladder instead (the same result as `enable_adaptive_simulcast: false` on the room, which applies to every client).

`adaptiveLayerMaxBitrate` is the ceiling for that camera layer, in bits per second. A cap never goes below 200000. The uncapped ramp is about 2 Mbps at 720p, so a cap is how you leave headroom for other media or stay inside a known upload budget. `null` removes a cap.

```ts
await call.updatePublishing({
  camera: {sendSettings: {adaptiveLayerMaxBitrate: 1_500_000}},
});

// Later, let it ramp again.
await call.updatePublishing({
  camera: {sendSettings: {adaptiveLayerMaxBitrate: null}},
});
```

### Where the encoder starts

`startBitrate` is the opening rate, in bits per second, before bandwidth estimation moves it. The default is 1000000. The minimum is 1000. It applies to the camera and to screen video.

Raise it when the first seconds are on a fast network and 1 Mbps looks soft before the estimate climbs. Lower it when that opening burst congests a small link. A picture that settles after a couple of seconds does not need this field.

```ts
await call.updatePublishing({
  camera: {sendSettings: {startBitrate: 2_000_000}},
});
```

## What you download

`clientSettings.connection.initialReceiveBitrate` is your expected download, in bits per second. The SFU starts its estimate of what it can send you from this number, and that same number is the first target bitrate other participants are given for video they send you. The default is 1000000. The SDK accepts 30000 through 4294967295. The value is applied on join and again when the call reconnects.

Leave it at the default for a 1:1 or a small meeting. Set it when you know the download budget, such as a gallery on a constrained network. Above the real link, the opening seconds overshoot and stall. Below it, incoming video stays soft until the estimate climbs.

```ts
await call.join({
  url,
  token,
  clientSettings: {
    camera: true,
    microphone: false,
    connection: {initialReceiveBitrate: 2_500_000},
  },
});
```

## Custom tracks

A custom track is video or audio that does not come from the device camera or microphone. Construct a `CustomVideoSource` or `CustomAudioSource`, register it by name, then publish that name. The source is a Nitro object. Daily attaches to it and receives native frames. There is no `MediaStreamTrack` to pass in.

Video frames are I420. Width and height are positive even numbers. `dataY`, `dataU`, and `dataV` are the three planes, each with its stride. `rotation` is `0`, `90`, `180`, or `270`. `timestampNs` is the frame time in nanoseconds. Stereo audio is interleaved little-endian 16-bit PCM, one or two channels.

A custom track is not sent until you publish it. `updatePublishing` takes the same `sendSettings` on a custom video track that it takes on the camera.

```ts
import {CustomVideoSource, CustomAudioSource} from 'react-native-daily-core';

const slides = new CustomVideoSource();
const music = new CustomAudioSource();
await call.addCustomVideoTrack('slides', slides);
await call.addCustomAudioTrack('music', music);
await call.updatePublishing({
  customVideo: {slides: {isPublishing: true}},
  customAudio: {music: {isPublishing: true}},
});

slides.pushFrame({
  width: 640,
  height: 360,
  dataY,
  dataU,
  dataV,
  strideY: 640,
  strideU: 320,
  strideV: 320,
  rotation: 0,
  timestampNs: Date.now() * 1_000_000,
});
music.pushFrame({sampleRateHz: 48000, channelCount: 1, samples});
```

Show it with the track name as `videoSource`. `participants().local.media.customVideo.slides` is the same `state` and `subscribed` shape as the camera. When `state` is `off`, `offReasons` lists why: `user`, `remoteMute`, `bandwidth`, `sendPermission`, `receivePermission`. `publishing().customVideo.slides` reports whether it is going out.

`captureVideoFrame(participantId, videoSource)` returns one I420 frame from a track whose state is `playable`. `videoSource` is `camera`, `screenVideo`, or a custom video name. The frame uses the same planes as `pushFrame`. A track that is not playable rejects with `invalidFrame`. This is one frame, for a snapshot or a still, not a continuous tap.

```tsx
<VideoView client={call} participantId={local.id} videoSource="slides" />
```

Push a frame only after `addCustomVideoTrack` or `addCustomAudioTrack` resolves. Doing it earlier rejects with `customTrackNotReady`. A bad plane size or a channel count other than 1 or 2 rejects with `invalidFrame`. `removeCustomVideoTrack('slides')` and `removeCustomAudioTrack('music')` drop the track. `updateCustomVideoTrack` and `updateCustomAudioTrack` replace the source and keep the name.

iOS converts the I420 planes into the NV12 buffer Daily’s encoder consumes. Android hands the same planes to `CustomVideoSourceYUV420`. Both sides are the SDK’s custom-source API. The JavaScript format is I420 and 16-bit PCM on either platform.

## Initial state on join

`join({ clientSettings: { camera, microphone } })` sets the input state as part of joining. Leaving a key out leaves the SDK default, which also depends on the room and the token (`initialCameraEnabled` and `initialMicrophoneEnabled` on `callConfigFor`). The receive bitrate in that same object is covered in [What you download](#what-you-download). Set the name first if the lobby collected one:

```ts
await call.setUserName('Ada');
await call.join({
  url,
  token,
  clientSettings: {camera: true, microphone: false},
});
```

## Devices

`availableDevices()` returns four lists: `camera`, `microphone`, `speaker`, and `audio`. Each item is `{ deviceId, groupId, kind, label }`. `useAvailableDevices` updates when the SDK reports a route change, which includes Bluetooth connecting and a wired headset being unplugged.

`audioDevice()` is the current output id, or `null` before one is chosen. `setAudioDevice(deviceId)` selects it. The getter updates from `audioDeviceUpdated` after the SDK accepts the change, so a failed call does not leave the UI showing a device that is not active.

```tsx
function SpeakerPicker({call}: {call: CallClient}) {
  const devices = useAvailableDevices(call);
  const outputs = devices.speaker.length > 0 ? devices.speaker : devices.audio;
  return (
    <>
      {outputs.map(device => (
        <Button
          key={device.deviceId}
          title={device.label || device.deviceId}
          onPress={() => void call.setAudioDevice(device.deviceId)}
        />
      ))}
    </>
  );
}
```

On Android during a system call, these output ids are also Telecom endpoints: `speakerphone`, `earpiece`, `bluetooth`, and `wired`. Changing the route in the system UI calls `setAudioDevice` for you, and changing it in the app asks Telecom to follow. Prefer one control, usually the system call UI, while that call is up. Details are in [System calls](system-calls.md).

iOS route changes go through the Daily audio session. Labels come from the SDK and can be empty on some routes; fall back to `deviceId`.

## Audio levels

Levels are opt-in because they are frequent. Start them when the call reaches `joined` and stop them when that effect cleans up.

```ts
await call.startLocalAudioLevelObserver(200);
await call.startRemoteParticipantsAudioLevelObserver(200);

call.localAudioLevel(); // 0..1 for the local microphone
call.remoteParticipantsAudioLevel(); // { [participantId]: number }
```

`intervalMs` is the SDK interval. `0` or omitting it uses the SDK default. `200` is a good match for a speaking border. The values land on the getters through a side channel. They do not update `useParticipants` and they do not emit `localAudioLevel` events on the call. Sample the getters:

```tsx
function levelsEqual(left: {[id: string]: number}, right: {[id: string]: number}): boolean {
  const leftIds = Object.keys(left);
  const rightIds = Object.keys(right);
  return leftIds.length === rightIds.length && rightIds.every(id => left[id] === right[id]);
}

useEffect(() => {
  const timer = setInterval(() => {
    const localId = call.participants().local?.id;
    const next = {...call.remoteParticipantsAudioLevel()};
    if (localId) {
      next[localId] = call.localAudioLevel();
    }
    setLevels(previous => (levelsEqual(previous, next) ? previous : next));
  }, 200);
  return () => clearInterval(timer);
}, [call]);
```

Compare before `setState`. A fresh object every tick re-renders the whole stage even when nobody moved. The example samples on a timer and does the same comparison. Stop the observers when you leave the screen so a backgrounded lobby is not still sampling.

Use levels for meters and borders. Use `activeSpeaker()` for who is featured. Levels of `0` are normal for a muted microphone and for silence.

## Network

`networkStats()` is the latest quality sample, or `null` before the first one and after `leave()`.

```ts
interface NetworkStats {
  quality: number;
  threshold: string;
  previousThreshold: string | null;
}
```

`useNetworkStats(call)` is enough for a label such as `Network ${stats.quality} · ${stats.threshold}`. `networkStatsUpdated` is the same object if you want a log line when the threshold changes.

`networkConnectionStatusUpdated` is `{ status: string }` and is an event only. The cache does not store it. Listen if you show a “reconnecting” banner:

```tsx
call.on('networkConnectionStatusUpdated', ({status}) => {
  setConnection(status);
});
```

The status strings come from the native SDK. Treat an interrupted status as “keep the UI, media may stall,” and let `participant.media.*.state === 'interrupted'` explain a single frozen tile.

## Proxy and ICE

Both are optional, both return promises, and both are the native SDK methods of the same name.

```ts
await call.setProxyUrl('https://proxy.example.com');
await call.setProxyUrl(null);

await call.setIceConfig({
  iceServers: [{urls: ['stun:stun.example.com:3478']}],
});
await call.setIceConfig(null);
```

Set them before `join` when a network requires a TURN relay. `IceConfig` is `{ iceServers: { urls, username?, credential? }[] }`. Clearing with `null` returns to Daily’s default servers.
