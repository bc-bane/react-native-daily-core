# Messages and cloud

App messages, recording, live streaming, and transcription are room features on top of a joined call. They use the same methods as the iOS, Android, and Flutter clients. Owner permissions and room configuration still decide whether the server accepts them. A participant token that cannot record gets a rejected promise and a `recordingError`.

## App messages

`sendAppMessage` takes a string and an optional recipient id. Omit the recipient to broadcast.

```ts
await call.sendAppMessage('hello');
await call.sendAppMessage(JSON.stringify({type: 'reaction', emoji: 'wave'}), participantId);
```

Plain text is sent as a JSON string. A string that is already JSON (an object, an array, or a quoted string) is sent as that JSON. That matches the native SDK, which sends a JSON value rather than an arbitrary object graph.

Incoming messages come back as strings:

```tsx
call.on('appMessage', ({message, from}) => {
  const sender = call.participants().all[from];
  const name = sender?.info.userName ?? 'Guest';
  let body = message;
  try {
    const parsed = JSON.parse(message) as unknown;
    if (parsed && typeof parsed === 'object' && 'emoji' in parsed) {
      body = String((parsed as {emoji: string}).emoji);
    }
  } catch {
    // Plain text was already unwrapped to a string.
  }
  appendLine({name, body});
});
```

`from` is the sender’s participant id. Look up the name at receive time. `appMessageFromRestApi` is `{ message }` with no sender; those are messages your server posted to the room.

Messages are not stored. Persist them in component state or in your backend if history matters. They are not a replacement for a chat service when you need delivery after someone rejoins.

## Recording

Recording has to be enabled on the Daily room. `startRecording` resolves with the stream id the events will carry.

```ts
const {streamId} = await call.startRecording();
await call.stopRecording(streamId);
```

| Option | Role |
| --- | --- |
| `streamId` | Ask for a specific id. Omit it and Daily assigns one. |
| `forceNew` | Start another recording even if one is active. |

```ts
call.on('recordingStarted', ({streamId}) => setRecordingId(streamId));
call.on('recordingStopped', ({streamId}) => clearRecording(streamId));
call.on('recordingError', ({streamId, message}) => show(message));
```

Layout objects from daily-js are not accepted. The native SDK records with the room’s recording configuration. `stopRecording()` with no id stops the current recording.

Keep the stream id from the return value or from `recordingStarted`. The promise can resolve and the event can also fire; setting state from both is safe if you key on the id.

## Live streaming

`startLiveStream` needs endpoints. Pass RTMP URLs, or the names of endpoints already configured on the room. When both are present, preconfigured names win on iOS because that is how the bridge builds `LiveStreamEndpoints`.

```ts
const {streamId} = await call.startLiveStream({
  rtmpUrls: ['rtmp://a.rtmp.youtube.com/live2/stream-key'],
});

await call.addLiveStreamingEndpoints({
  streamId,
  preconfigured: ['studio-backup'],
});

await call.removeLiveStreamingEndpoints({
  streamId,
  preconfigured: ['studio-backup'],
});

await call.stopLiveStream(streamId);
```

| Option | Role |
| --- | --- |
| `rtmpUrls` | RTMP destinations for a new stream. |
| `preconfigured` | Names of endpoints configured in the Daily dashboard. |
| `streamId` | Id to use or to target. |
| `forceNew` | Start a new stream beside an existing one. |

`addLiveStreamingEndpoints` and `removeLiveStreamingEndpoints` only change preconfigured endpoints on a stream that is already running. The remove method does not take RTMP URLs. To drop an RTMP destination, stop the stream and start it again with the remaining URLs.

| Event | Payload |
| --- | --- |
| `liveStreamStarted` | `{ streamId }` |
| `liveStreamStopped` | `{ streamId }` |
| `liveStreamError` | `{ streamId, message }` |
| `liveStreamWarning` | `{ streamId, message }` |

Warnings are recoverable conditions from the SDK (a destination blipped). Errors mean that stream failed. Surface `message` and clear the “live” indicator on `liveStreamStopped` or `liveStreamError`.

There is no `updateLiveStream` for layout changes.

## Transcription

```ts
await call.startTranscription({
  language: 'en',
  model: 'general',
  profanityFilter: false,
  punctuate: true,
  includeRawResponse: false,
});

call.on('transcriptionStarted', () => setCaptionsOn(true));
call.on('transcriptionMessage', ({participantId, text}) => {
  const name = call.participants().all[participantId]?.info.userName ?? 'Guest';
  setCaption(`${name}: ${text}`);
});
call.on('transcriptionStopped', ({stoppedByError}) => {
  setCaptionsOn(false);
  if (stoppedByError) {
    setCaption('Transcription stopped because of an error');
  }
});
call.on('transcriptionError', ({message}) => setCaption(message));

await call.stopTranscription();
```

Every field on the settings object is optional. Omit the object to start with the room’s transcription defaults.

`transcriptionMessage` is one utterance: `participantId`, `text`, and `timestamp`. Replace the caption label with the latest line, or append if you are building a transcript. The client does not accumulate lines.

`updateTranscription` is not on the 0.42.0 mobile SDKs. Stop and start again to change language or model.

`transcriptionStarted` arrives as an object the SDK filled in. Treat it as “transcription is on” and read the fields you care about if they are present. `stoppedByError` on stop is the bit that distinguishes a user stop from a failure.

## Who can press the button

Gate recording, streaming, and transcription on `participants().local.info.isOwner` unless your token policy says otherwise. The server still enforces it. Hiding the button avoids an error toast for guests; handling `recordingError`, `liveStreamError`, and `transcriptionError` covers a token that looked like an owner and was not.

Cloud features need a joined call. Disable the controls while `callState()` is anything other than `joined`.
