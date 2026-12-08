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

`facingMode` is `user` (front) or `environment` (back). Flipping the camera does not require a new `VideoView`. Keep `mirror` true for the local front camera and false for the back camera, or the preview feels backwards.

```tsx
const [facing, setFacing] = useState<'user' | 'environment'>('user');

async function flip() {
  const next = facing === 'user' ? 'environment' : 'user';
  await call.updateInputs({camera: {facingMode: next}});
  setFacing(next);
}
```

The SDK does not echo the current facing mode back through `inputs()`, so the screen keeps that piece of state. If `updateInputs` rejects, leave the previous facing in place.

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

`updatePublishing` is the settings object the SDKs use when the codec or the bitrate changes. Omitted keys stay as they are. `publishing().camera.sendSettings` and `publishing().screenVideo.sendSettings` are the values the SDK is using after the next `publishingUpdated`.

```ts
await call.updatePublishing({
  camera: {
    sendSettings: {
      preferredCodec: 'h265',
      allowAdaptiveLayers: true,
      startBitrate: 800_000,
      adaptiveLayerMaxBitrate: 1_200_000,
    },
  },
});
```

| Field | Meaning |
| --- | --- |
| `preferredCodec` | `vp8`, `vp9`, `h264`, or `h265`. `h265` is the iOS codec, including [Daily Adaptive HEVC](https://www.daily.co/blog/introducing-daily-adaptive-hevc-for-ios-native-video/) when `allowAdaptiveLayers` is true. Android accepts `vp8`, `vp9`, and `h264`, and rejects `h265` with `unsupportedCodec`. `null` clears a codec chosen earlier. |
| `allowAdaptiveLayers` | Lets the SDK adapt the layers it publishes. |
| `startBitrate` | Bits per second the encoder starts at, before bandwidth estimation moves it. At least 1000. The SDK default is 1000000. |
| `adaptiveLayerMaxBitrate` | Cap, in bits per second, on how far adaptive bitrate can ramp. A cap never goes below 200000. `null` removes a cap set earlier. |

`vp9` is used when the SFU offers it. Recordings and RTMP streams do not carry VP9. The encoding ladder and `maxQuality` stay on the SDK defaults.

`setIsPublishing` remains the boolean shorthand for camera and microphone. A system-call hold uses that shorthand, so it pauses sending and leaves the codec and bitrate in place.

## Initial state on join

`join({ clientSettings: { camera, microphone } })` sets the input state as part of joining. Leaving a key out leaves the SDK default, which also depends on the room and the token (`initialCameraEnabled` and `initialMicrophoneEnabled` on `callConfigFor`).

`clientSettings.connection.initialReceiveBitrate` is the download bandwidth, in bits per second, that the SFU starts from. The SDK accepts 30000 through 4294967295 and defaults to 1000000. It applies on join and again when the call reconnects. Set the name first if the lobby collected one:

```ts
await call.setUserName('Ada');
await call.join({
  url,
  token,
  clientSettings: {
    camera: true,
    microphone: false,
    connection: {initialReceiveBitrate: 500_000},
  },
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

Compare before `setState`. A fresh object every tick re-renders the whole stage even when nobody moved. The example’s animation-frame loop does the same comparison. Stop the observers when you leave the screen so a backgrounded lobby is not still sampling.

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
