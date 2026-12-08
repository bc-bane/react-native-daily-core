# Errors

Failed commands reject with `DailyCallError`. The `error` event carries problems the SDK reports while a call is already up. Both have a `message`. Rejections from this package also have a `code`.

```ts
import {DailyCallError} from 'react-native-daily-core';

try {
  await call.join({url, token});
} catch (caught) {
  if (caught instanceof DailyCallError) {
    console.log(caught.code, caught.message);
  }
}
```

Show `message` to the user when it describes something they can fix (permission, bad room, declined dialog). Log `code` for support. A native failure that was not a structured `{ code, message }` payload becomes `code: 'unknown'` and the original string as `message`.

## Codes this package sets

| Code | When | What to do |
| --- | --- | --- |
| `released` | A method ran after `release()`, or the client was released while the call was in flight. | Ignore it during unmount. Otherwise you used a client you already tore down. |
| `systemCallDisabled` | `join({ systemCall })` or `displayIncomingCall` ran without the build flag, or the client was created without `systemCall`. | [Installation](installation.md) and [System calls](system-calls.md). Both switches are required. |
| `callNotPermitted` | A second system call started while one is already being set up or is active. | Wait until `leave()` finishes. This integration is one call at a time. |
| `systemCallEnded` | The user ended the system call before audio started, CallKit reset, or Telecom could not activate the call. | Return to the lobby. The Daily room was not joined, or was left. |
| `screenShareDenied` | Android media-projection consent was denied. | Leave the share button idle. Ask again on the next tap. |
| `screenShareCanceled` | The iOS broadcast picker was dismissed. Also emitted as `screenShareCanceled`. | Leave the share button idle. |
| `screenShareFailed` | The iOS extension is not configured, or the picker had no window. | Check [Screen share](screen-share.md) setup. |
| `unsupportedCodec` | `updatePublishing` was given a codec this platform does not publish. `h265` is the iOS case; Android accepts `vp8`, `vp9`, and `h264`. | Pick a codec that platform lists, or branch on `Platform.OS`. |
| `unsupportedEncoding` | `encodings` was `{mode: 'adaptiveHEVC'}` on Android, an unknown mode, or a ladder that is not `low`, `low`+`medium`, or all three. | Use the ladder on Android. Use `adaptiveHEVC` on iOS when you want H.265 plus an H.264 fallback. |
| `customTrackNotReady` | `pushFrame` ran before `addCustomVideoTrack` or `addCustomAudioTrack` resolved for that source. | Await the add, then push. |
| `invalidFrame` | An I420 plane, rotation, sample rate, or channel count was not one the SDK can encode, or `captureVideoFrame` had no playable track. | Width and height are positive even numbers. Audio is 16-bit, one or two channels. Capture a track whose `state` is `playable`. |
| `daily` | The Daily SDK returned an error that this package wrapped. | Read `message`. Typical causes are an invalid room URL, a rejected token, or a device the SDK cannot open. |
| `unknown` | The bridge rejected with a plain string. | Read `message`. Unsupported actions surface here. |

Join failures are `daily` (or `unknown` if the SDK string was not JSON). The client stays usable. `callState()` moves according to the SDK, usually to `left` after a fatal join error, and the next `join()` is a new attempt.

## The error event

```tsx
call.on('error', event => {
  setBanner(event.message);
});
```

The payload is `{ message, code? }`. Use it for failures that are not the result of the method you just awaited: a camera that dies mid-call, a transport error, a recording fault that also has `recordingError`. You can listen to both. The specific cloud events are the better UI signal for recording, streaming, and transcription because they include the stream id.

`participantLeft` with reason `ejected` is not an `error` event. Handle it on `participantLeft` and, for the local participant, leave the call UI.

## Screen share and the promise

`startScreenShare` rejects and, on iOS cancel, also emits `screenShareCanceled`. One banner is enough. If you set an error banner in both the `catch` and the event, the second write looks like a second failure. Prefer the rejection at the call site, and use the event to clear a “sharing” flag if the promise was already resolved and the user later cancels from the system UI. Cancel-before-start rejects the promise. Stop-from-the-status-bar emits `systemBroadcastStopped`.

## System-call failures

`systemCallEnded` rejects the `join()` that was waiting for the audio session. Do not also call `leave()`; the system call is already ending, and `leave()` from the app asks the system to end again. [System calls](system-calls.md) lists the sequences.

A bad room URL after the system call has connected reports the system call as failed and rejects `join`. The Phone or Telecom UI should dismiss. If it stays up, call `leave()` once to force the local end.

## Logging

`message` can include an SDK description of the room URL path. Avoid logging meeting tokens. Pass tokens as the `token` argument and as the incoming-call `token` field, and keep them out of `handle`, user names, and analytics.
