# Screen share

Screen share is a normal publish of `screenVideo` and `screenAudio`, plus a platform consent step the native SDKs also require. Android asks the user to allow media projection and then starts a foreground service. iOS asks the user to start a ReplayKit broadcast, because an app cannot capture the screen by itself.

The Daily iOS and Android screen-share guides describe that system UI. This package presents it from `startScreenShare()` and resolves the promise when capture is actually running.

## Turn it on at build time

Expo:

```json
["react-native-daily-core", {"enableScreenShare": true}]
```

Vanilla iOS, from the app root:

```bash
npx react-native-daily-core setup-ios-screen-share
cd ios && pod install
```

That adds `DailyScreenCaptureExtension`, an App Group (`group.<ios bundle id>` unless you pass `--app-group`), and `DailyScreenCaptureExtensionBundleIdentifier` in the app Info.plist. The App Group has to exist for the app id in your Apple team. Re-running the command keeps a `SampleHandler` that already subclasses `DailyBroadcastSampleHandler`.

Android needs no extra Gradle module. The library manifest merges `FOREGROUND_SERVICE_MEDIA_PROJECTION` and `DailyScreenShareForegroundService`. Call `startScreenShare()` while the activity is in the foreground. Declare the media-projection foreground service in the Play Console before you ship it.

A room token still has to allow `screenVideo` and, if you want system audio with the share, `screenAudio`. Otherwise the capture can start and `media.screenVideo.state` stays `blocked`.

## Start and stop

```ts
try {
  await call.startScreenShare();
} catch (caught) {
  if (caught instanceof DailyCallError && caught.code === 'screenShareDenied') {
    // Android: the user declined the capture dialog.
  }
  if (caught instanceof DailyCallError && caught.code === 'screenShareCanceled') {
    // iOS: the broadcast picker was dismissed, or the user never started the broadcast.
  }
}

await call.stopScreenShare();
```

`startScreenShare({ title, text })` customizes the Android notification. The defaults are the English strings “Screen sharing” and “Your screen is being shared.” iOS ignores the title and text; the system shows the broadcast picker and then the red status bar.

The promise resolves when capture has started, not when the picker is merely visible. On iOS the picker stays up until the broadcast starts or the user dismisses it. On Android the sequence is: capture consent, media-projection foreground service, then the Daily capture.

`stopScreenShare()` resolves when capture has stopped. On iOS it waits for the system broadcast to stop. If the upload extension cannot be finished from the app, the red status bar stays until the user ends the broadcast from the status bar. Treat that as a successful local stop once the promise resolves, and also listen for `systemBroadcastStopped` if you need to know the user ended it themselves.

## How the UI should follow

```tsx
const {local} = useParticipants(call);
const sharing = local?.media?.screenVideo.state === 'playable';

<Button
  title={sharing ? 'Stop sharing' : 'Share screen'}
  onPress={() => void (sharing ? call.stopScreenShare() : call.startScreenShare())}
/>
```

Remote tiles use the same signal. When `participant.media.screenVideo.state === 'playable'`, point `VideoView` at `videoSource="screenVideo"` and `objectFit="contain"`. When it returns to `off`, point the view back at `camera`. [Participants and video](participants-and-video.md) shows the tile.

Subscribe to a remote screen if your gallery has unsubscribed cameras by default:

```ts
await call.setSubscriptionState(participant.id, {
  screenVideo: 'subscribed',
  screenAudio: 'subscribed',
});
```

Screen audio plays inside the SDK, the same way microphone audio does. There is no screen-audio view.

## Events

| Event | When |
| --- | --- |
| `screenShareCanceled` | iOS picker dismissed without a broadcast. The `startScreenShare` promise also rejects with this code. |
| `systemBroadcastStarted` | iOS broadcast extension started. |
| `systemBroadcastStopped` | iOS broadcast extension stopped, including when the user ends it from the status bar. |
| `publishingUpdated` | `screenVideo.isPublishing` flipped. Both platforms. |
| `participantUpdated` | `media.screenVideo.state` reached `playable` or left it. This is the signal other clients see. |

Bind the button to participant media or publishing, not only to the click, so a status-bar stop on iOS clears the “Sharing” state without another tap.

## Errors

| `DailyCallError.code` | Cause |
| --- | --- |
| `screenShareDenied` | Android capture permission was not granted. |
| `screenShareCanceled` | The iOS picker was dismissed. |
| `screenShareFailed` | The iOS extension bundle id is missing from Info.plist, there is no visible window to host the picker, or the picker button could not be found. |
| `daily` | The SDK rejected the capture for another reason. Read `message`. |

A missing foreground activity on Android rejects with a message that the screen share needs a foreground activity. Call it from a press handler on the visible screen, not from a background task.

## Expectations

- Start the share from a user gesture. Both platforms show a system dialog, and iOS will not start a broadcast without one.
- One share at a time per client. Stop before starting again.
- The broadcast keeps running if the app backgrounds on iOS, which is what ReplayKit is for. Your tiles update when you return.
- Android holds a media-projection foreground service for the duration of the share, with its own notification, separate from the ongoing-call notification.
- `enableScreenShare` does not enable [system calls](system-calls.md), and the reverse is also true. A call can share a screen without appearing in the Phone app.
