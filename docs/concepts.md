# Concepts

Daily’s iOS, Android, and Flutter client guides are organized around the same tasks: join a room, track participants, capture media, publish it, subscribe to other people, and render video. This library uses those names. The React layer adds a cache, hooks, and an optional system-call shell around the room.

Read this page once. The other guides assume it.

## One client owns the room

`CallClient.create()` builds a native Daily client and returns after the first snapshot has filled the cache. There is no process-wide singleton. A second client can exist; the camera still belongs to one of them at a time.

```ts
const call = await CallClient.create();
await call.join({url, token, clientSettings: {camera: true, microphone: true}});
await call.leave();
call.release();
```

`leave()` drops the room and leaves the native client alive, so the next `join()` reuses it. `release()` destroys that native client. Later method calls reject with `released`. Unmount is `release()`. Hangup is `leave()`.

`join` and `leave` run one at a time on the client. A newer lifecycle call supersedes an older in-flight result, so a `leave()` that starts while `join()` is still resolving will not apply the stale join snapshot.

## Call state

```mermaid
stateDiagram-v2
  [*] --> initialized
  initialized --> joining: join
  joining --> joined: room accepts the client
  joining --> left: join fails
  joined --> leaving: leave
  leaving --> left
  left --> joining: join again
```

| State | Meaning |
| --- | --- |
| `initialized` | The client has never joined. This state does not return after the first attempt. |
| `joining` | `join()` is in progress. |
| `joined` | Media can flow. Render the call UI. |
| `leaving` | `leave()` is in progress. |
| `left` | The client has been in a room and is out of it, including after a fatal error. |

`useCallState(null)` also returns `initialized`. Keep the `CallClient | null` in React state so a missing client is not mistaken for a client that is ready to join.

`callConfigFor(url, token?)` fetches room configuration without joining and without changing the cache. Use it in a lobby to learn whether this token is an owner, whether the room starts with camera or microphone, and when the room or token expires. See [Building a call](building-a-call.md).

## Participants

`participants()` returns `{ local, all }`. `all` includes the local participant, keyed by id. After `create()` resolves, `local` is present and stays present across `leave()`.

```ts
const people = call.participants();
people.local?.info.userName;
people.all[id].info.isOwner;
```

A participant has identity and media:

```ts
interface Participant {
  id: string;
  info: {
    isLocal: boolean;
    isOwner: boolean;
    userId: string | null;
    userName: string | null;
  };
  media: {
    camera: {state: MediaStateName; subscribed: TrackSubscriptionState};
    microphone: {state: MediaStateName; subscribed: TrackSubscriptionState};
    screenVideo: {state: MediaStateName; subscribed: TrackSubscriptionState};
    screenAudio: {state: MediaStateName; subscribed: TrackSubscriptionState};
  } | null;
}
```

`media` always includes camera, microphone, screen video, and screen audio. Custom tracks appear on `customVideo` and `customAudio`, keyed by the name you registered. There is no `MediaStreamTrack`. To show someone, pass their id to `VideoView`. To hear them, do nothing: microphone, screen audio, and a published custom audio track play inside the SDK.

### Media state

`state` answers “can I see or hear this track right now?”

| State | What to show |
| --- | --- |
| `off` | The sender is not producing this track. Show a placeholder. |
| `blocked` | Permission or a room rule is blocking it. Show a placeholder. |
| `receivable` | The sender is producing it and you are not subscribed. Subscribe before expecting a picture. |
| `loading` | You are subscribed and the track is not ready. Keep the tile, skip the video view or show a spinner. |
| `playable` | Render `VideoView`, or treat audio as live. |
| `interrupted` | The track was live and the system paused it, often because another call took the audio session. Keep the tile. |

`subscribed` is the subscription you have on that track: `subscribed`, `staged`, or `unsubscribed`. It is the receive setting. `state` is the result. Both update through `participantUpdated`.

`participantLeft` carries a normalized `reason`: `left`, `hidden`, `ejected`, or `unknown`. `hidden` means the participant dropped presence while the session still exists. Remove their tile for every reason.

`participantCounts()` is `{ present, hidden }` and updates on its own event, including people you are not rendering one by one.

`activeSpeaker()` is the participant Daily currently considers the dominant talker, or `null`.

## Three layers of media

This is the distinction the native SDK guides exist to teach. Mixing the layers up is the usual source of “I muted and the camera light stayed on” and “I turned the camera off and the preview died.”

```mermaid
flowchart LR
  hardware[Device]
  inputs[Inputs]
  publishing[Publishing]
  room[Room]
  subscriptions[Your subscriptions]
  remote[Remote participant media]
  hardware --> inputs --> publishing --> room
  room --> subscriptions --> remote
```

**Inputs** are capture. `inputs().camera.isEnabled` is whether the camera is on. `setInputsEnabled({ microphone: false })` mutes the microphone at the device. `updateInputs` also sets `facingMode`, capture size, and device ids. When a track `state` is `off`, `offReasons` says why.

**Publishing** is sending. `setIsPublishing({ camera: false })` stops transmitting the camera while the input can stay on, which is how a local preview works without other people seeing it. The camera already publishes VP8 with Adaptive Bitrate. `updatePublishing` is how you change that codec, the opening bitrate, or the Adaptive Bitrate ceiling. Which value to pick is in [Media](media.md#what-the-camera-sends). Screen share is a publishing change as well as an input change: `publishing().screenVideo.isPublishing` and `inputs().screenVideo.isEnabled` both move when a share starts.

**Subscriptions** are receiving. By default you receive what the room’s base profile allows. `setSubscriptionState(id, { camera: 'unsubscribed' })` stops that person’s camera without affecting anyone else. `staged` keeps the subscription negotiated so promoting them to `subscribed` is faster than a cold subscribe. Profiles are named bundles of those states; `base` is always present. Details and the large-meeting pattern are in [Subscriptions](subscriptions.md).

A mute button writes inputs. A “stop sending video” control writes publishing. A gallery that only decodes the active speaker writes subscriptions.

## How the cache stays current

Native code emits versioned events. The client applies an event only when its revision is newer than the last one it applied, then updates the matching getter and notifies hook subscribers. `join` and `leave` also return a snapshot, applied the same way, so the cache is coherent when the promise resolves.

```ts
call.on('participantJoined', participant => {
  // Getter already includes this participant.
  console.log(call.participants().all[participant.id].info.userName);
});
```

`on` and `off` require the same function reference. Events are per client. A handler that throws is rethrown on a microtask and does not stop the other handlers.

Two channels bypass that event cache:

- Local and remote audio levels update `localAudioLevel()` and `remoteParticipantsAudioLevel()` from a dedicated listener. They do not notify hooks. Sample them. See [Media](media.md).
- System-call UI is owned by CallKit or Telecom. The JavaScript cache learns about mute and hold because those platform actions call `setInputsEnabled` and `setIsPublishing`, which then update `inputs` and `publishing` the normal way. See [System calls](system-calls.md).

## Video and audio

`VideoView` is a native view bound to `(client, participantId, videoSource)`. `videoSource` is `camera` or `screenVideo`. The view follows that participant’s track inside the SDK; you do not hand it a new track when `participantUpdated` fires. You do unmount it when the participant leaves, and you unmount every view for a client you have `release()`d.

Audio has no component. Subscribed microphone and screen-audio tracks play on the SDK audio session. Your UI’s job is a mute icon from `participant.media.microphone.state`, a device picker from `availableDevices()`, and a level meter from the audio-level getters.

## What you configure before media exists

`CallClient.create(options)` accepts two optional objects, both applied once to the process runtime before the client is constructed:

| Option | Effect |
| --- | --- |
| `systemCall` | Opts this client into CallKit or Core-Telecom and configures the provider. Requires the build flag from [Installation](installation.md). |
| `notification` | Android ongoing-call notification title, text, and drawable name. Applied by the same runtime setup as `systemCall`, so the build flag has to be on. Without it, the meeting service uses its default copy (“In a call”). |

`join` accepts `url`, an optional meeting `token`, `clientSettings` (`camera` and `microphone` booleans for the initial capture state), and `systemCall` (the handle shown on the outgoing system call). Room properties such as start-with-camera-off are already in the token and the room configuration; `clientSettings` is the local override for this join.

`setUserName` can be called before `join`. The example lobby does that so the name is on the participant when other people see the join.

## Where the native SDKs stop

Recording, live streaming, and transcription are thin wrappers over the same SDK methods: you start them, you get a stream id back, and you listen for started, stopped, and error events. App messages are strings. If the string is already JSON, it is sent as that JSON; plain text is sent as a JSON string. See [Messages and cloud](messages-and-cloud.md).

Dial-out, waiting rooms, custom WebRTC tracks, and the rest of the daily-js surface that the 0.42.0 mobile SDKs do not implement are absent here on purpose. The list is [Native API](native-api.md).
