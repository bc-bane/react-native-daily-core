# Subscriptions

A subscription is the decision to receive a track, and at which profile. Daily’s native SDKs separate that decision from the participant’s media state: you can be `unsubscribed` while their camera is `receivable`, and you can be `subscribed` while their camera is still `loading`.

This package exposes the per-participant state, the profile list, and the same bulk updates the native SDKs use. `setSubscriptionState` changes one person. `updateSubscriptions` changes many people or many profiles in one call. `updateSubscriptionProfiles` writes the definition of a profile.

## Read the current settings

```ts
const settings = call.subscriptions();
const remote = settings[participantId];
remote?.profile; // "base" or another profile name
remote?.media.camera; // "subscribed" | "staged" | "unsubscribed"
remote?.media.microphone;
remote?.media.screenVideo;
remote?.media.screenAudio;

const profiles = call.subscriptionProfiles();
profiles.base; // camera, microphone, screenVideo, screenAudio, plus custom maps and receiveSettings
```

`useSubscriptions(call)` tracks that map. `subscriptionProfiles()` is filled from `subscriptionProfilesUpdated` and from snapshots. `base` is the profile Daily always provides. Other names appear when the room or a future SDK configuration defines them.

The same subscription state is copied onto `participant.media.*.subscribed`. Use `subscriptions()` when you are editing settings. Use `participant.media.*.state` when you are deciding whether a `VideoView` has frames.

## Change one person’s tracks

```ts
await call.setSubscriptionState(participantId, {
  camera: 'unsubscribed',
  microphone: 'subscribed',
});

await call.setSubscriptionState(participantId, {
  camera: 'subscribed',
});
```

Keys you omit are left alone. The states are:

| State | Effect |
| --- | --- |
| `subscribed` | Receive and play the track. |
| `staged` | Keep the subscription negotiated without playing it. Promoting to `subscribed` is quicker than subscribing from scratch. |
| `unsubscribed` | Do not receive the track. `participant.media` for that track moves toward `receivable` or `off` instead of `playable`. |

### Use cases

**Active-speaker gallery.** Subscribe to microphone for everyone so the mix stays intact. Subscribe to camera for the featured participant and `stage` or `unsubscribe` the others. When `activeSpeakerChanged` fires, swap the camera subscription. Audio never has to blip.

```ts
async function followSpeaker(call: CallClient, nextId: string | null, previousId: string | null) {
  if (previousId && previousId !== nextId) {
    await call.setSubscriptionState(previousId, {camera: 'staged'});
  }
  if (nextId) {
    await call.setSubscriptionState(nextId, {camera: 'subscribed'});
  }
}
```

**Audio-only listener.** On each `participantJoined`, set that id’s camera and screen video to `unsubscribed` and leave the microphone subscribed. Do this for remote ids. The local participant’s subscription object is not how you mute yourself; use inputs.

**One person.** The example’s people list hides or shows that person’s camera, and can lower the quality you download. Read `media.camera.subscribed` and flip it:

```ts
const subscribed = participant.media?.camera.subscribed !== 'unsubscribed';
await call.setSubscriptionState(participant.id, {
  camera: subscribed ? 'unsubscribed' : 'subscribed',
});
```

A video value can be a state string, or an object with `subscriptionState` and `receiveSettings.maxQuality`. `maxQuality` is `low`, `medium`, or `high`. `null` returns that receive setting to the SDK default. Audio values stay a state string. Custom tracks use the same shapes under `customVideo` and `customAudio`.

```ts
await call.setSubscriptionState(participantId, {
  camera: {subscriptionState: 'subscribed', receiveSettings: {maxQuality: 'low'}},
  customVideo: {slides: 'subscribed'},
  customAudio: {music: 'unsubscribed'},
});
```

`maxQuality` here is what you download. It does not change the sender’s capture size or their encodings ladder. Those are `updateInputs` and `updatePublishing` on the publishing client. [Media](media.md#what-the-camera-sends) is the choice.

```ts
await call.updateSubscriptions({
  participants: {
    [participantId]: {media: {camera: 'staged'}},
  },
  participantsWithProfiles: {
    base: {media: {camera: 'subscribed'}},
  },
});

await call.updateSubscriptionProfiles({
  gallery: {camera: 'subscribed', microphone: 'subscribed'},
});
```

`updateSubscriptions` applies profile changes first, then per-participant changes, matching the SDK. A `profile` of `null` on a participant returns them to the default profile.

**Screen share is large, cameras are not.** When any `screenVideo` becomes `playable`, unsubscribe the other cameras and subscribe to that `screenVideo`. Restore cameras when `screenVideo` returns to `off`.

Apply these changes from the `activeSpeakerChanged` or `participantUpdated` handler, and ignore events for `info.isLocal`.

## Profiles

A profile is a named set of track states. `setSubscriptionProfile` points a participant at one of the names in `subscriptionProfiles()`.

```ts
await call.setSubscriptionProfile(participantId, 'base');
```

The argument is the profile name, the same string you read from `subscriptions()[id].profile` and from the keys of `subscriptionProfiles()`. After it resolves, that participant’s `media` fields match the profile unless you then override a track with `setSubscriptionState`.

Rooms that only have `base` do not need profiles. Per-track `setSubscriptionState` is the control to use. `updateSubscriptionProfiles` authors a profile the SDK will apply to everyone currently using that name.

## Permissions

Owners change what a participant may do. `updatePermissions` sends `hasPresence`, `canSend`, `canAdmin`, and `canReceive`.

```ts
await call.updatePermissions(participantId, {
  canSend: ['microphone'],
});

await call.updatePermissions(participantId, {
  hasPresence: false,
});
```

`canSend` is the full list you want them to have, not a patch: `camera`, `microphone`, `screenVideo`, `screenAudio`, `customVideo`, `customAudio`. Passing `['microphone']` removes camera and screen share from that participant. `canAdmin` is `participants`, `streaming`, and `transcription`. `hasPresence: false` hides them; their `participantLeft` reason becomes `hidden` for everyone else.

`canReceive.base` needs a boolean for camera, microphone, screen video, and screen audio. Optional `customVideo` and `customAudio` maps name a track, or `*`, to a boolean. `byUserId` and `byParticipantId` override `base` for one remote person, and each field there is optional. `callConfigFor` returns the same maps on `permissionsOnJoin.canReceive`.

Calling `updatePermissions` with the local participant id updates your own permissions. Any other id is sent as a remote-participant update. Both require an owner token. A non-owner rejection arrives as `DailyCallError`.

`updateRemoteParticipants` batches permission and input changes:

```ts
await call.updateRemoteParticipants([
  {
    id: remoteId,
    inputsEnabled: {microphone: false},
    permissions: {canSend: ['camera', 'microphone']},
  },
]);
```

`inputsEnabled` forces that remote participant’s camera or microphone off or on. Use it for an owner “mute someone else” control. Their `inputsUpdated` fires on their own client; yours updates through `participantUpdated`.

`ejectRemoteParticipants` removes people from the room:

```ts
await call.ejectRemoteParticipants([remoteId]);
```

Their clients see `participantLeft` with reason `ejected` and the call ends for them. Confirm in the UI before calling it. Eject is not reversible from this client; they rejoin with a new token if your server issues one.

## What this does not automate

`setSubscribeToTracksAutomatically` from daily-js is not on the native CallClient, so it is not here. The base profile is the default. If the product wants a different default, apply `setSubscriptionState` inside `participantJoined` for each remote participant.

Subscription changes are asynchronous. The tile should keep using `media.state` to decide between `VideoView` and a placeholder, and treat the button label as optimistic only until `subscriptionsUpdated` or `participantUpdated` catches up. The cache updates when the SDK snapshot for that mutation returns.
