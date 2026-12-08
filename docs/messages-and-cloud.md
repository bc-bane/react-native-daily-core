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
| `streamingSettings.video` | `width`, `height`, `fps`, `bitrate`, and `backgroundColor` for this recording. |
| `streamingSettings.layout` | How the recording is composed. See the layout table below. |

```ts
call.on('recordingStarted', ({streamId, recordingId, startedBy, layout}) => setRecordingId(recordingId ?? streamId));
call.on('recordingStopped', ({streamId}) => clearRecording(streamId));
call.on('recordingError', ({streamId, message}) => show(message));
```

`streamingSettings` is optional. Omit it and the room’s recording configuration is used. `updateRecording({layout, streamId})` changes the layout of a recording that is already running. Layout is the only field an update accepts.

| `layout.preset` | Extra fields |
| --- | --- |
| `default` | Optional `maxCamStreams`. |
| `audioOnly` | None. |
| `rawTracksAudioOnly` | None. Valid when the room records raw tracks. |
| `activeParticipant` | None. |
| `singleParticipant` | `sessionId`. |
| `portrait` | `variant` of `vertical` or `inset`, and optional `maxCamStreams`. |
| `custom` | `compositionId`, optional `compositionParams` (boolean, number, or string), optional `sessionAssets`. |

```ts
await call.startRecording({
  streamingSettings: {
    video: {width: 1280, height: 720, fps: 30, backgroundColor: '#000000'},
    layout: {preset: 'activeParticipant'},
  },
});
await call.updateRecording({layout: {preset: 'default', maxCamStreams: 9}});
```

`stopRecording()` with no id stops the current recording.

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
| `streamingSettings` | The same `video` and `layout` object as recording. |

`addLiveStreamingEndpoints` and `removeLiveStreamingEndpoints` only change preconfigured endpoints on a stream that is already running. The remove method does not take RTMP URLs. To drop an RTMP destination, stop the stream and start it again with the remaining URLs.

| Event | Payload |
| --- | --- |
| `liveStreamStarted` | `{ streamId, startedBy, layout }` |
| `liveStreamStopped` | `{ streamId }` |
| `liveStreamError` | `{ streamId, message }` |
| `liveStreamWarning` | `{ streamId, message }` |

Warnings are recoverable conditions from the SDK (a destination blipped). Errors mean that stream failed. Surface `message` and clear the “live” indicator on `liveStreamStopped` or `liveStreamError`.

`updateLiveStream({layout, streamId})` changes the layout of a stream that is already running. Destinations stay on `addLiveStreamingEndpoints` and `removeLiveStreamingEndpoints`.

## Transcription

```ts
await call.startTranscription({
  language: 'en',
  model: 'general',
  profanityFilter: false,
  redact: ['pci', 'ssn'],
  punctuate: true,
  endpointing: {silencePeriodMs: 500},
  includeRawResponse: false,
  extra: {numerals: true},
});

call.on('transcriptionStarted', ({transcriptId, startedBy, language, model}) => setCaptionsOn(true));
call.on('transcriptionMessage', ({participantId, text, rawResponse}) => {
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

`transcriptionMessage` is one utterance: `participantId`, `text`, `timestamp`, and `rawResponse` when the SDK sent the Deepgram payload. Replace the caption label with the latest line, or append if you are building a transcript. The client does not accumulate lines.

`endpointing` is a boolean, or `{silencePeriodMs}`. `redact` is a list of Deepgram redaction categories. `extra` is any other Deepgram setting as JSON. Updating a transcription that is already running is not on the 0.42.0 CallClient. Stop and start again to change language or model.

`transcriptionStarted` includes `transcriptId`, `startedBy`, `language`, and `model`. `stoppedByError` on stop distinguishes a user stop from a failure.

## Who can press the button

Gate recording, streaming, and transcription on `participants().local.info.isOwner` unless your token policy says otherwise. The server still enforces it. Hiding the button avoids an error toast for guests; handling `recordingError`, `liveStreamError`, and `transcriptionError` covers a token that looked like an owner and was not.

Cloud features need a joined call. Disable the controls while `callState()` is anything other than `joined`.
