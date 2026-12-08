# React

The client is an imperative object with a snapshot cache. Hooks subscribe to that cache. Events are for side effects. Audio levels are a third path, because they would overwhelm both.

## Hooks

All of these take `CallClient | null` and use `useSyncExternalStore`. A `null` client returns the empty value, so a screen can call them unconditionally before `create()` resolves.

| Hook | Empty value | Reads |
| --- | --- | --- |
| `useCallState` | `'initialized'` | `callState()` |
| `useParticipants` | `{ local: null, all: {} }` | `participants()` |
| `useRemoteParticipants` | `[]` | remote entries of `participants().all` |
| `useInputs` | camera, microphone, and screen video disabled | `inputs()` |
| `usePublishing` | nothing publishing | `publishing()` |
| `useActiveSpeaker` | `null` | `activeSpeaker()` |
| `useAvailableDevices` | empty device lists | `availableDevices()` |
| `useNetworkStats` | `null` | `networkStats()` |
| `useSubscriptions` | `{}` | `subscriptions()` |

`useCallState(null)` and a live client that has never joined both return `initialized`. Branch on `call === null` before you branch on the status.

```tsx
function Stage({call}: {call: CallClient | null}) {
  const status = useCallState(call);
  const {local} = useParticipants(call);
  if (!call || status !== 'joined') {
    return null;
  }
  return local ? <VideoView client={call} participantId={local.id} style={{flex: 1}} /> : null;
}
```

The subscription fires after a newer revision is applied. Reading the getter during render, without a hook, does not re-render. That includes `call.inputs()` inside a component body. Use the hook, or copy the getter into state from an event.

`useRemoteParticipants` returns a new array when the participant snapshot changes. Memoize derived layout (who is featured, who is in the strip) on the participant ids if a child is expensive, not on the array identity alone.

## Create, release, and Strict Mode

```tsx
useEffect(() => {
  let alive = true;
  let client: CallClient | null = null;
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
```

React Strict Mode runs the effect twice in development. The `alive` flag releases the client that lost the race, so you do not leak a native client whose React state was thrown away. `release()` is idempotent.

Do not `release()` inside `leave()`. The lobby joins the same client again.

## Events

Use events for messages, errors, recording, transcription, broadcast start and stop, and connection status. Those are not all cached as hook values (`networkConnectionStatusUpdated` and the cloud events are event-only).

```tsx
useEffect(() => {
  const onError = (event: {message: string; code?: string}) => setBanner(event.message);
  call.on('error', onError);
  return () => {
    call.off('error', onError);
  };
}, [call]);
```

The handler passed to `off` must be the handler passed to `on`. A component that both hooks and listens should let the hook own render data and let the listener own the toast, so you do not set the same state twice.

Handlers run synchronously while the cache is already updated. Calling `call.participants()` inside `participantJoined` sees the new person. Throwing from a handler is reported asynchronously and does not skip the rest of the listeners.

## Audio levels

`localAudioLevel()` and `remoteParticipantsAudioLevel()` change without notifying hook subscribers. Putting them in `useSyncExternalStore` would re-render on every sample. Sample on a timer and bail out when the numbers are unchanged. [Media](media.md) has the pattern. Start the observers in an effect gated on `status === 'joined'`.

The `localAudioLevel` and `remoteParticipantsAudioLevel` names exist on the event map for parity with the SDK. The native bridge delivers samples on the audio-level listener, not as those events. Subscribe with the observer methods and read the getters.

## What to keep out of render

- `JSON.parse` of every app message during render. Parse in the event handler and store the line.
- A new `VideoView` `style` object is fine; a new `participantId` remounts the native view, which is what you want when the tile’s person changes. Stable keys (`participant.id`) keep the native view alive across parent re-renders.
- Do not call `join`, `setInputsEnabled`, or `release` during render. They are effects and event handlers.
- Do not store the whole `CallClient` event payload in state when the hook already has it. Store ids (`selectedId`, `recordingStreamId`) and read the participant from the hook.

## Multiple components, one client

Pass the client down, or put it in context. Hooks filter to that instance. Two components that both call `useParticipants(call)` share the cache and re-render together, which is the point of the external store.

```tsx
const CallContext = createContext<CallClient | null>(null);

function useCall(): CallClient | null {
  return useContext(CallContext);
}
```

Creating the context value as the client object is stable between joins. Avoid wrapping it in `{ call }` with a fresh object if you want context consumers to skip renders, or split the context from the call state so a `callState` change does not rebuild the client reference. The client reference itself does not change across `join` and `leave`.

## TypeScript

The package exports the client, the view, the hooks, `DailyCallError`, `displayIncomingCall`, and the types in `src/types.ts`. Event payloads are checked against `CallClientEventMap`. `participantLeft.reason` is a `string`; compare it to `left`, `hidden`, and `ejected`. `setSubscriptionProfile` takes a profile name (`'base'`, or any other key of `subscriptionProfiles()`).
