# System calls

A system call puts a Daily room into the phone UI. On iOS that is CallKit and PushKit. On Android that is AndroidX Core-Telecom (`CallsManager`) plus a phone-call foreground service. Daily still carries the audio and video. The operating system supplies the incoming-call screen, the lock-screen controls, the audio session, mute, hold, and the route to the speaker or a headset.

The iOS, Android, and Flutter Daily SDKs do not include this shell. Those SDKs join a room when you call `join`. This package can delay that join until the system has activated the call audio, and it can report an incoming ring before your React tree is mounted.

Turn this on only if the product should look like a phone call. A meeting app that lives entirely in its own UI should leave the flag off. The `audio` background mode already keeps a normal Daily call playing when the user switches apps, for as long as the session is actually playing.

## What the user sees

**Outgoing.** They tap Join in your app. The system call UI appears (the native call banner, and on iOS the call in the Phone app if recents are enabled). Your `join` promise stays pending until that UI has an audio session. Then the client joins the Daily room. When Daily accepts the join, the system call is marked connected.

**Incoming.** A VoIP push, or your own push handler, asks the library to show the system incoming-call UI. If the payload includes a room URL, answering joins that room inside the audio-activation callback. Your React app can still be launching. The next `CallClient.create()` adopts the native client that already joined.

**In call.** The system mute button turns the Daily microphone input off or on. On Android 15 and later, muting from the app also asks Telecom to move that button, through `CallControl.requestMuteState`. If Telecom rejects the request, Daily stays muted and the system button stays where it was. Older Android versions have no such request, so the system button changes only when the person taps it. Hold stops publishing camera and microphone and restores the previous publishing when the call becomes active again. Ending the call from the system UI leaves the Daily room. Ending it from your Leave button ends the system call and then leaves the room.

**One call.** The CallKit provider is configured with one call group and one call per group. A second outgoing join, or a second incoming report, while a call is being set up or is active, fails with `callNotPermitted` and the message “A system call is already being set up.” Finish `leave()` before starting another.

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> ringing: incoming report
  idle --> connecting: outgoing join
  ringing --> connecting: user answers
  ringing --> ended: user declines or the payload is invalid
  connecting --> active: Daily join succeeds
  connecting --> ended: join fails or the user hangs up
  active --> held: system hold or audio session deactivated
  held --> active: system resume and audio returns
  active --> ended: local or remote hangup
  ended --> idle: provider is clear for the next call
```

JavaScript does not expose that phase. You observe `callState()`, the `join` promise, `inputs()`, and `publishing()`. The diagram is the lifecycle the native integration follows so you can predict those.

## The two switches

Both are required. Either one alone rejects with `systemCallDisabled`.

1. **Build flag.** Native code reads `DailySystemCallEnabled` and will not register with CallKit or Telecom without it. Expo sets it with `["react-native-daily-core", { "enableSystemCall": true }]`. A vanilla app sets the Info.plist boolean, adds `voip` to `UIBackgroundModes`, and adds the Android permission, meta-data, `TelecomCallService`, and `DailyTransactionalConnectionService` from [Installation](installation.md).

2. **Client option.** `CallClient.create({ systemCall })` configures the provider and marks that JavaScript client as allowed to pass `systemCall` into `join`.

```ts
const call = await CallClient.create({
  systemCall: {
    displayName: 'Acme',
    supportsVideo: true,
    includesCallsInRecents: true,
    iconTemplate: 'CallkitIcon',
  },
  notification: {
    title: 'Acme',
    text: "You're in a call. Tap to return.",
    iconName: 'ic_notification',
  },
});
```

`notification` is the Android ongoing-meeting notification (title, text, drawable resource name). It is shown by the meeting foreground service while the client is joined. It is not the incoming-call UI. `create` sends `notification` through the same runtime call as `systemCall`. That call requires the build flag, so a custom notification without `enableSystemCall` rejects `create` with `systemCallDisabled`. With the flag on and only `notification` set, the runtime still configures a CallKit provider named “Call” and registers PushKit, but `join({ systemCall })` stays disabled until `create` is given a `systemCall` object. Pass `systemCall` whenever the flag is on.

`displayName` is the CallKit provider name (“Acme” on the incoming banner’s app label) and the Android Telecom registration name. `supportsVideo` registers the provider as a video app and, on Android, passes `CAPABILITY_SUPPORTS_VIDEO_CALLING`. `includesCallsInRecents` is applied to the CallKit provider. Leave it `true` when the handle is a name you are willing to write into the iOS Phone recents. Set it `false` when the handle is a room slug, an email, or anything else that should not appear in the system phone history. `iconTemplate` is an iOS asset-catalog image. CallKit masks it as a template, so use a single-color glyph on a transparent background. Android does not read `iconTemplate`.

Defaults when a field is omitted: video supported, included in recents, display name `"Call"`.

## Outgoing

```ts
await call.join({
  url,
  token,
  clientSettings: {camera: true, microphone: true},
  systemCall: {
    handle: 'Ada',
    handleType: 'generic',
    hasVideo: true,
  },
});
```

`handle` is the string the system shows for this call. Use a person’s name or a room title. `handleType: 'generic'` is the right value for anything that is not a telephone number. Use `phoneNumber` only when `handle` is a real phone number and you want iOS to treat the CallKit handle as one. Android does not read `handleType`. It uses a `tel:` URI when every character is a digit or a leading `+`, and a `sip:` URI otherwise. A room name with letters stays a generic SIP-style address and does not place a cellular call.

`hasVideo` selects a video call in the system UI and, on iOS, the `videoChat` audio session mode. `false` selects `voiceChat` and an audio-only system call. Set it to match whether this join starts the camera. The Daily room can still carry video later; the flag is what the system UI believes at the start.

```mermaid
sequenceDiagram
  participant App
  participant OS as CallKit or Telecom
  participant Daily
  App->>OS: join with systemCall
  OS->>OS: start outgoing call
  OS->>App: audio session is active
  App->>Daily: join url and token
  Daily-->>App: joined
  App->>OS: report connected
  App-->>App: join promise resolves
```

Until the audio session is active, Daily has not been joined. If the user ends the system call in that window, `join` rejects with `systemCallEnded` and the room is untouched. If Daily rejects the token or the URL, the system call is reported as failed and `join` rejects with the SDK error. If the user is already in a system call, `join` rejects with `callNotPermitted` and the current call stays up.

`clientSettings` is applied on the Daily join, after audio activation, the same as a normal join.

## Incoming

Prefer a payload that includes the room. The library then joins inside the system callback that is allowed to start audio, including when the app process was just created. A payload without a URL only works as a hint to your foreground JavaScript, and only on Android today.

### Payload

| Field | Required | Role |
| --- | --- | --- |
| `callId` | yes | An id for this ring. On iOS it must be a UUID string. A missing or non-UUID id is still reported to CallKit, then ended as failed. Apple requires every VoIP push to report a call. |
| `handle` | yes | The name on the incoming UI. |
| `hasVideo` | no | Defaults to `true`. |
| `url` | strongly recommended | Room URL joined when the user answers. |
| `token` | when the room needs one | Meeting token joined with `url`. |
| `handleType` | no | Honored on outgoing iOS calls. Incoming iOS reports are always a generic handle. |
| `displayName` | no | Present on the TypeScript type. The incoming UI uses `handle`. The provider name comes from `create({ systemCall.displayName })`. |

Do not put the meeting token in `handle`. The handle is shown on the lock screen and, when recents are on, stored by the system.

### iOS VoIP push

When the client is created with `systemCall`, the library registers a PushKit registry for VoIP pushes. A push is delivered to that registry even if JavaScript is not running. The dictionary keys are the payload fields above (`callId`, `handle`, `hasVideo`, `url`, `token`).

The PushKit token is posted on `NotificationCenter` under the name `DailyVoIPToken`, as a hex string. JavaScript does not receive it. Observe that notification from native code, or from a small native module, and upload the token to your server. This package does not talk to APNs. You own the VoIP certificate, the token upload, and the push send. Send the push as a VoIP push. A regular alert push does not reach this registry and, on current iOS, will not satisfy the requirement to report an incoming call immediately.

On receive, the library reports the incoming call to CallKit before it returns from the push callback. That order is the one Apple requires. An invalid payload is still reported, then ended with a failure reason, so the push is completed.

When the user answers, CallKit activates the audio session. If `url` was on the push, the library joins that URL with the token. If `url` was absent, answering configures the audio session and does not join and does not emit a JavaScript event. Always include `url` and `token` on iOS.

### `displayIncomingCall`

Use this from a push handler that runs JavaScript: an FCM data message, a foreground handler, or a headless task that starts before React renders.

```ts
import {displayIncomingCall} from 'react-native-daily-core';

await displayIncomingCall({
  callId: payload.callId,
  handle: payload.callerName,
  hasVideo: true,
  url: payload.roomUrl,
  token: payload.token,
});
```

The function talks to the process-wide runtime (it does not need a `CallClient` instance). That matters when the process was started by the push and React has not created a client yet. The build flag must be on, or it rejects with `systemCallDisabled`.

On Android, showing the call starts `TelecomCallService` and adds an incoming Telecom call. Answering emits `systemCallAnswered` with `{ handle }` (the TypeScript map currently types this payload as `{ callId: string }`; read `handle`). If `url` is set, the library also joins. If `url` is omitted, your foreground app is responsible for joining immediately inside `systemCallAnswered`. That path needs a live React native client and does not cover a killed iOS app. Prefer always sending `url`.

`call.reportIncomingCall(...)` calls the same native `displayIncomingCall` action. `displayIncomingCall` is the function to use from a push handler that does not have a client yet. Both show the system incoming-call UI.

### Cold start and adopting the client

When a push is answered before React has a client, the native layer creates a Daily client, joins, and marks that client as adoptable. The next `CallClient.create()` returns that same native client instead of a second one. `create()` waits for a snapshot, so the first `useCallState` after create can already be `joined`, and `participants()` can already be populated.

```tsx
useEffect(() => {
  let alive = true;
  let client: CallClient | null = null;
  void CallClient.create({systemCall: {displayName: 'Acme'}}).then(created => {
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
```

Write the screen so `joined` right after create shows the call UI, not the lobby. If you always render the lobby until the user taps Join, you hide a call that the system UI already connected. The example app keys the stage off `joining`, `joined`, and `leaving` for this reason.

```mermaid
sequenceDiagram
  participant Push
  participant Native
  participant OS as CallKit or Telecom
  participant React
  Push->>Native: VoIP push or displayIncomingCall
  Native->>OS: report incoming call
  OS->>Native: answered, audio active
  Native->>Native: join url, mark client adoptable
  React->>Native: CallClient.create
  Native-->>React: the client that already joined
```

If the user declines, or the push was invalid, nothing is adoptable and `create()` returns a fresh idle client.

## Mute, hold, and the audio route

These are system actions. Your buttons should read the hooks so they match.

| System action | What the library does |
| --- | --- |
| Mute | `setInputsEnabled({ microphone: false })`. Unmute sets it back to `true`. |
| Hold / set inactive | Remembers camera and microphone publishing, then `setIsPublishing({ camera: false, microphone: false })`. |
| Resume / audio activated again | `setIsPublishing` with the remembered values. |
| End from the system UI | `leave()` on the existing client, unless the app already requested the end. |
| Android route change | `setAudioDevice` with `speakerphone`, `earpiece`, `bluetooth`, or `wired`. |

Mute changes `useInputs`. Hold changes `usePublishing` and does not turn the camera light off by itself; it stops sending. If you also want the light off during hold, the system action will not do that. Leaving the capture running lets resume republish without reopening the camera.

On Android, `setAudioDevice` selects the playback route and, during a system call, requests the matching Telecom endpoint. A Telecom endpoint change calls `setAudioDevice`. The accepted ids are `speakerphone`, `earpiece`, `bluetooth`, and `wired`, plus the matching ids from `availableDevices().speaker` (`SPEAKERPHONE`, `EARPIECE`, `BLUETOOTH`, `WIRED`). Any other id is rejected. On iOS, CallKit owns the route UI; `setAudioDevice` still selects the Daily audio device.

The iOS audio session is `playAndRecord` with `allowBluetooth` and `allowBluetoothA2DP`, in `videoChat` or `voiceChat` from `hasVideo`. Do not reconfigure `AVAudioSession` while a system call is up. CallKit expects to own activation. A second library that sets the category in the background will fight the call.

## Hangup

From the app, `leave()` asks the system to end the call and then leaves the Daily room. The system UI dismisses because the end was requested locally, and the library does not leave a second time when that end arrives.

From the system UI, the library leaves the Daily room. `useCallState` becomes `left`. Your Leave button does not have to run. If you were awaiting `join` and the user cancels first, that promise rejects with `systemCallEnded`.

`release()` destroys the native client. Call it when the feature unmounts, after the user is done with the screen, not as the hangup button. Releasing a joined client tears the native client down (the SDK is left if it was joined) without the same system-call end sequence as `leave()`. Hang up with `leave()`, then release on unmount.

A remote end of the Daily room (eject, room expired, everyone else left and your server ended it) does not by itself know about CallKit. When your app decides the call is over, call `leave()` so the system UI dismisses too. `participantLeft` for a remote person is not the end of the system call.

## Android service types

While a system call is the thing keeping the process in the foreground, the Telecom service is a `phoneCall` service. Camera and microphone types are added only while those inputs are publishing. The ordinary meeting service (`camera|microphone`, no phone-call type) is what a call uses when system calls are off. Shipping `enableSystemCall` means declaring the phone-call foreground service in the Play Console, in addition to the media-projection declaration if you also ship screen share.

Request `POST_NOTIFICATIONS` at runtime. Telecom and the ongoing meeting notification are easy to miss in testing when the permission is denied and the system UI is the only thing on screen.

## Best practices

- Enable the build flag in the binary that will receive pushes. A JavaScript-only flag cannot register PushKit, and a late Info.plist change needs a reinstall.
- Create the client with `systemCall` at startup, not when the user taps Join. Incoming adoption and the PushKit registry are set up in `create`.
- Put `url` and `token` on every incoming payload. Treat the Android-only `systemCallAnswered` path as a fallback, not the design.
- Generate `callId` as a UUID on the server and reuse it if the push is retried, so CallKit updates one call instead of stacking two.
- Use `handleType: 'generic'` and a human-readable `handle`.
- Keep `includesCallsInRecents` off unless the handle belongs in the user’s phone history.
- Keep `hasVideo`, `supportsVideo`, and `clientSettings.camera` consistent for the common case. A video system call with the camera forced off is confusing; an audio system call that then publishes a camera may not show video controls.
- Drive mute icons from `useInputs` and “not sending” icons from `usePublishing`.
- Assume one call per process. Do not offer “add call” in your UI.
- Leave from one place. If the system UI ended the call, wait for `callState === 'left'` instead of calling `leave()` again immediately. A second `leave()` is safe but noisy.
- Keep meeting tokens out of logs, handles, and recents.
- Test on a physical iPhone. CallKit and PushKit do not behave like the simulator for incoming VoIP.

## What to test

| Case | You should see |
| --- | --- |
| Outgoing join | System call appears, then the room connects, then `join` resolves and `callState` is `joined`. |
| Outgoing, user cancels before connect | `join` rejects with `systemCallEnded`. Lobby is usable. |
| Outgoing, bad token | System call ends failed. `join` rejects. A second attempt can start. |
| Second join while the first is up | `callNotPermitted`. The first call stays. |
| Mute from the lock screen or call banner | `inputs().microphone.isEnabled` flips. The in-app button matches. |
| Hold and resume | Publishing goes false, then returns to the previous camera and microphone publishing. |
| End from the system UI | `callState` becomes `left` without tapping Leave. |
| End from Leave | System call UI dismisses and the room is left. |
| iOS VoIP push with `url` and `token`, app killed | Incoming UI, answer joins, `CallClient.create()` wakes up `joined`. |
| iOS VoIP push missing `callId` | A call is reported and then fails. The push completion still runs. |
| Decline | No Daily join. The next `create()` is an idle client. |
| Android incoming without `url`, app in the foreground | `systemCallAnswered` fires. Your handler joins. |
| Bluetooth connect and disconnect during the call | `availableDevices` updates. Android system route and `audioDevice()` agree. |
| App backgrounded for several minutes | The system call keeps the audio session. Returning shows the same participants. |

## Expectations and limits

- This is not a PSTN or cellular call. Nothing is dialed. `phoneNumber` only changes how the system labels the handle.
- Media still depends on a Daily room, a token, and network. The system UI can be up while Daily is still connecting. Keep a joining state on screen.
- The library does not send pushes, store VoIP tokens, or render a custom full-screen incoming activity. You supply the push. Android uses the Telecom incoming UI. iOS uses CallKit.
- Killed-state incoming on iOS is the PushKit path. `displayIncomingCall` cannot run if the process is not alive. Killed-state incoming on Android requires your FCM handler to start the process and call `displayIncomingCall` with `url` and `token`.
- `systemCallAnswered` is emitted on Android when the user answers. iOS answers by activating audio and joining `url` directly.
- Recents, the template icon, and the VoIP registry are iOS. The Telecom service, `MANAGE_OWN_CALLS`, and endpoint ids are Android.
- A fully muted system call is still a system call: the audio session stays with CallKit or Telecom. A fully muted *ordinary* call, with system calls off, can be suspended, because the `audio` background mode only applies while the session is playing.
- Screen share during a system call works the same as [Screen share](screen-share.md). The capture dialogs are additional system UI on top of the call. Start them from a foreground press.
- Provider reset (CallKit `providerDidReset`, or a Telecom registration failure) ends the in-flight setup. The next call needs a new `join` or a new incoming report. If Telecom cannot register, the failure code is `systemCallDisabled` or `callNotPermitted` with the platform message.

## A complete outgoing screen

```tsx
await call.join({
  url: roomUrl,
  token,
  clientSettings: {camera: cameraOn, microphone: microphoneOn},
  systemCall: {
    handle: callerName,
    handleType: 'generic',
    hasVideo: cameraOn,
  },
});
```

That is the example app’s join. The client was created with `systemCall.displayName` and a notification. The plugin was built with `enableSystemCall: true`. Leave stays `call.leave()`. The stage assumes `useCallState` may already be `joined` when the component appears.
