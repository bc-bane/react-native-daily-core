# Participants and video

Every person in the room, including you, is a `Participant`. The iOS and Android quickstarts keep a map of views keyed by participant id and assign a track when that participant joins or updates. Here the native view looks the track up itself. You key React elements by participant id and tell each `VideoView` which client and which source to follow.

## Identity

| Field | Use it for |
| --- | --- |
| `id` | React `key`, `VideoView` `participantId`, subscription and permission calls. Stable for this session. |
| `info.isLocal` | Mirror the preview, label the tile “You”, hide local screen-share video (you already see your screen). |
| `info.userName` | The name you set with `setUserName`, or the name in the meeting token. `null` until one exists. |
| `info.userId` | Your application’s user id, when the meeting token carried one. |
| `info.isOwner` | Show owner controls. Owners can update permissions and eject. The token decides this; the client cannot promote itself. |

`useParticipants(call)` returns `{ local, all }`. `useRemoteParticipants(call)` is `all` with the local participant removed, which is what a strip of other people wants. `all` still contains `local`, so a grid of everyone should use `Object.values(all)` and not also render `local` beside it.

`participantCounts().present` includes hidden participants in the sense Daily counts them: `present` is who has presence, `hidden` is who is in the session without presence. Use the counts for a “12 in this room” label when you are not subscribed to every camera.

## When someone joins, changes, or leaves

Hooks already apply `participantJoined`, `participantUpdated`, and `participantLeft`. A tile list that maps `useRemoteParticipants` adds and removes itself. Listen to the events when you need a side effect, such as a toast:

```tsx
call.on('participantJoined', participant => {
  if (!participant.info.isLocal) {
    setToast(`${participant.info.userName ?? 'Someone'} joined`);
  }
});

call.on('participantLeft', ({participant, reason}) => {
  if (reason === 'ejected') {
    setToast(`${participant.info.userName ?? 'Someone'} was removed`);
  }
});
```

`reason` is `left` (they hung up or the session ended), `hidden` (presence turned off), `ejected`, or `unknown`.

`participantUpdated` fires for media, name, and permission changes. If you keep a selected participant id in state, read the fresh object from `participants().all[id]` inside the handler or from the hook on the next render. Do not keep a copy of the participant object from the join event; it goes stale.

## What the tile shows

```tsx
function Tile({
  call,
  participant,
  large,
}: {
  call: CallClient;
  participant: Participant;
  large?: boolean;
}) {
  const screenOn = participant.media?.screenVideo.state === 'playable';
  const cameraOff =
    participant.media?.camera.state === 'off' ||
    participant.media?.camera.state === 'blocked';
  const name = participant.info.userName || (participant.info.isLocal ? 'You' : 'Guest');

  if (screenOn && participant.info.isLocal) {
    return <Text>You are sharing your screen</Text>;
  }

  return (
    <View style={{flex: large ? 1 : undefined, width: large ? undefined : 120, height: large ? undefined : 160}}>
      {cameraOff && !screenOn ? (
        <Text>{name.slice(0, 1).toUpperCase()}</Text>
      ) : (
        <VideoView
          client={call}
          participantId={participant.id}
          videoSource={screenOn ? 'screenVideo' : 'camera'}
          mirror={participant.info.isLocal && !screenOn}
          objectFit={screenOn ? 'contain' : 'cover'}
          style={{flex: 1}}
        />
      )}
      <Text>{name}</Text>
    </View>
  );
}
```

Pick the source from media state:

| You want | `videoSource` | `objectFit` | `mirror` |
| --- | --- | --- | --- |
| A face | `camera` | `cover` | `true` for the local front camera |
| A screen | `screenVideo` | `contain` | `false` |
| Local screen share | no view | — | Show a “Sharing” label. The local screen track is the device screen; a tile of it is redundant and expensive. |

`loading` and `interrupted` can keep the last view mounted. `receivable` means you have not subscribed: either subscribe (see [Subscriptions](subscriptions.md)) or show the placeholder. `off` and `blocked` are placeholders.

`VideoView` sets `pointerEvents` to `none`. Put the `Pressable` outside it if a tap should select the tile.

## VideoView

| Prop | Type | Default | |
| --- | --- | --- | --- |
| `client` | `CallClient` | required | The client that joined the room. |
| `participantId` | `string` | required | `participant.id`. |
| `videoSource` | `'camera' \| 'screenVideo' \| string` | `'camera'` | `camera`, `screenVideo`, or the name passed to `addCustomVideoTrack`. |
| `mirror` | `boolean` | `false` | Horizontal mirror, for a local front-camera preview. |
| `objectFit` | `'cover' \| 'contain'` | `'cover'` | `cover` crops to the view. `contain` letterboxes. |
| `style` | `StyleProp<ViewStyle>` | — | The native view fills this layout. |

The view refreshes when that participant’s media changes inside the SDK. After `release()`, unmount views that pointed at that client. After `participantLeft`, unmount that id. Leaving the view mounted on a gone id shows an empty native surface.

## Active speaker layout

`useActiveSpeaker(call)` is the participant Daily selected, or `null` when nobody is dominating. A common layout:

1. Prefer the active speaker among remotes.
2. Otherwise the first remote.
3. Otherwise the local participant, so a solo call still has a preview.

```tsx
const speaker = useActiveSpeaker(call);
const featured = remotes.find(person => person.id === speaker?.id) ?? remotes[0] ?? local;
```

The example follows that order, and it puts a remote screen share ahead of the active speaker. Tapping a tile pins that person. With one other person, your camera stays a picture-in-picture. With more, the rest go in a horizontal strip. A gallery layout gives everyone an equal tile. Re-render from the hook. You do not reassign tracks.

The active speaker can be the local participant. Prefer a remote for the large tile unless the viewer pinned someone, and keep the local camera visible somewhere. People look for their own camera when they toggle it.

## Picture-in-picture inside the app

Position a small `Tile` for `local` over the stage when the featured tile is someone else. Give it a fixed width and height. `mirror` stays on for the front camera. This is an in-app overlay. The operating-system picture-in-picture window is not part of this package.

## Names and late identity

`info.userName` can arrive or change in `participantUpdated` after `participantJoined`, because the name can be set just before join and the first event can beat the update. Render `userName || 'Guest'` and the hook will correct the label. The example does this for chat senders too: look up `participants().all[from]` when the message arrives, and fall back to a generic name if that participant has already left.
