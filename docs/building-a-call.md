# Building a call

A Daily call screen is a lobby, a joined stage, and a client that outlives both. This guide walks that structure with the pieces the iOS, Android, and Flutter quickstarts use, in the shape this package expects. The `example/` app is that structure as a full meeting UI: speaker and gallery layouts, screen share, chat, devices, publishing, cloud controls, and system calls. [Example app](example.md) is the control-by-control map.

## Own the client above the screen

Create in a parent that stays mounted for the whole feature. Join and leave from children. Release when the feature unmounts.

```tsx
function CallFeature({url, token}: {url: string; token?: string}) {
  const [call, setCall] = useState<CallClient | null>(null);
  const [error, setError] = useState<string | null>(null);
  const status = useCallState(call);

  useEffect(() => {
    let alive = true;
    let client: CallClient | null = null;
    void CallClient.create()
      .then(created => {
        if (!alive) {
          created.release();
          return;
        }
        client = created;
        setCall(created);
      })
      .catch(caught => {
        if (alive) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      });
    return () => {
      alive = false;
      client?.release();
    };
  }, []);

  if (error) {
    return <Text>{error}</Text>;
  }
  if (!call) {
    return <Text>Starting…</Text>;
  }
  const inCall = status === 'joining' || status === 'joined' || status === 'leaving';
  return inCall ? (
    <CallScreen call={call} onLeave={() => void call.leave()} />
  ) : (
    <Lobby call={call} url={url} token={token} />
  );
}
```

Android shows an ongoing-call notification while the client is joined, with the default title “In a call.” Custom title and text are `notification` on `CallClient.create`, and that option is applied by the same runtime setup as [system calls](system-calls.md), so the system-call build flag has to be on or `create` rejects with `systemCallDisabled`. iOS keeps the call audible with the audio session, and with the Phone UI when system calls are on.

Switching on `joining` as well as `joined` means the stage appears immediately and updates as people arrive, which matches the native quickstarts. `leaving` stays on the stage until the snapshot says `left`, so the UI does not flash the lobby while hangup is in flight.

## Lobby

The lobby collects the name and the initial capture choice, then joins. `setUserName` before `join` puts the name on the local participant at join time. `clientSettings` is the capture state for this join.

`callConfigFor` is optional and useful when the lobby should reflect the room: whether this token is an owner, whether the room expects camera on, and whether the room or token is already expired. `ensureCallPermissions` is the Android camera, microphone, and notification request in [Installation](installation.md).

```tsx
function Lobby({call, url, token}: {call: CallClient; url: string; token?: string}) {
  const [name, setName] = useState('Guest');
  const [cameraOn, setCameraOn] = useState(true);
  const [microphoneOn, setMicrophoneOn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setBusy(true);
    setError(null);
    try {
      await ensureCallPermissions();
      await call.setUserName(name.trim() || 'Guest');
      await call.join({
        url: url.trim(),
        token: token?.trim() || undefined,
        clientSettings: {camera: cameraOn, microphone: microphoneOn},
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View>
      <TextInput value={name} onChangeText={setName} />
      <Button title={cameraOn ? 'Camera on' : 'Camera off'} onPress={() => setCameraOn(value => !value)} />
      <Button title={microphoneOn ? 'Mic on' : 'Mic off'} onPress={() => setMicrophoneOn(value => !value)} />
      <Button title={busy ? 'Joining…' : 'Join'} onPress={() => void join()} disabled={busy} />
      {error ? <Text>{error}</Text> : null}
    </View>
  );
}
```

A rejected `join` leaves the client usable. Show `error.message` and let the person try again. Room-not-found, expired token, and ejected-on-join all arrive this way. The `error` event is for failures after you are already joined.

Preview in the lobby is the joined local tile. This package has no separate pre-call camera session. If you need a true preview before anyone else can see you, join with `clientSettings: { camera: true, microphone: false }` and `setIsPublishing({ camera: false })` immediately after join, then publish when they tap Start. For most rooms, the lobby toggles plus `clientSettings` are enough.

## Stage

Render one `VideoView` per participant who has a playable camera. Everyone else gets a placeholder. The view fills whatever layout you give it.

```tsx
function CallScreen({call, onLeave}: {call: CallClient; onLeave: () => void}) {
  const {local} = useParticipants(call);
  const remotes = useRemoteParticipants(call);
  const inputs = useInputs(call);
  const speaker = useActiveSpeaker(call);
  const featured = remotes.find(person => person.id === speaker?.id) ?? remotes[0] ?? local;

  return (
    <View style={{flex: 1}}>
      {featured ? <Tile call={call} participant={featured} large /> : <Text>Waiting for others</Text>}
      <View style={{flexDirection: 'row'}}>
        {remotes
          .filter(person => person.id !== featured?.id)
          .map(person => (
            <Tile key={person.id} call={call} participant={person} />
          ))}
      </View>
      <Button
        title={inputs.microphone.isEnabled ? 'Mute' : 'Unmute'}
        onPress={() => void call.setInputsEnabled({microphone: !inputs.microphone.isEnabled})}
      />
      <Button
        title={inputs.camera.isEnabled ? 'Stop camera' : 'Start camera'}
        onPress={() => void call.setInputsEnabled({camera: !inputs.camera.isEnabled})}
      />
      <Button title="Leave" onPress={onLeave} />
    </View>
  );
}
```

`Tile` belongs in [Participants and video](participants-and-video.md). The rule that matters here: drive the buttons from `useInputs`, because a system-call mute and a remote moderator can change the microphone without your button handler running.

## Events that are not render state

Hooks cover the values the stage reads every frame. Use `on` / `off` for things that should happen once: a banner, a chat line, a recording indicator.

```tsx
useEffect(() => {
  const onError = (event: {message: string}) => setBanner(event.message);
  const onMessage = (event: {message: string; from: string}) => {
    const sender = call.participants().all[event.from];
    setLines(current => [
      ...current,
      {from: sender?.info.userName ?? 'Guest', text: event.message},
    ]);
  };
  call.on('error', onError);
  call.on('appMessage', onMessage);
  return () => {
    call.off('error', onError);
    call.off('appMessage', onMessage);
  };
}, [call]);
```

Register and remove the same function. An inline arrow in `on` and a different arrow in `off` leaks the first handler.

## Speaking indicator

Audio levels are sampled, not stored in the hook cache. Start the observers after `joined`, stop them on cleanup, and copy the getters into React on an interval if a border or a meter needs them.

```tsx
const status = useCallState(call);

useEffect(() => {
  if (status !== 'joined') {
    return;
  }
  void call.startRemoteParticipantsAudioLevelObserver(200);
  void call.startLocalAudioLevelObserver(200);
  const timer = setInterval(() => {
    setLevels(call.remoteParticipantsAudioLevel());
    setLocalLevel(call.localAudioLevel());
  }, 200);
  return () => {
    clearInterval(timer);
    void call.stopRemoteParticipantsAudioLevelObserver();
    void call.stopLocalAudioLevelObserver();
  };
}, [call, status]);
```

A level above about `0.08` is a reasonable “this tile is speaking” threshold. The example uses that cutoff. `useActiveSpeaker` is the better signal for who should be the large tile; levels are the better signal for a live border on every tile.

## Leave, then the next join

`onLeave` calls `call.leave()` and the parent flips back to the lobby because `callState` becomes `left`. The same client joins again. Call `release()` only when `CallFeature` unmounts.

If `leave()` rejects, the promise error is the thing to show. The system-call integration also ends the Phone or Telecom call from `leave()`, which [System calls](system-calls.md) covers. A hangup that starts in the system UI calls `leave()` for you, and the hook updates to `left`.

## What to add next

| Product need | Guide |
| --- | --- |
| Placeholders, screen tiles, names | [Participants and video](participants-and-video.md) |
| Flip camera, speaker, torch, network label | [Media](media.md) |
| Gallery that does not decode every camera | [Subscriptions](subscriptions.md) |
| Share the screen | [Screen share](screen-share.md) |
| Chat, record, stream, captions | [Messages and cloud](messages-and-cloud.md) |
| Lock-screen incoming call | [System calls](system-calls.md) |
