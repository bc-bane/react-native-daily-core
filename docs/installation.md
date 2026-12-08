# Installation

The package links a Nitro module and the Daily 0.42.0 iOS and Android SDKs. After install, rebuild the native apps. Metro’s fast refresh does not pick up the new pods or the manifest merge.

## Requirements

- Node >= 22.13 (`.nvmrc`)
- React >= 19
- React Native >= 0.82, New Architecture only
- iOS deployment target >= 16.4
- Android `minSdkVersion` >= 24
- Kotlin >= 2.2. `co.daily:client` 0.42.0 is built with Kotlin 2.2.20. A 1.9 compiler cannot read that metadata. React Native 0.88 ships Kotlin 2.2.0.
- Android Gradle Plugin >= 8.5.1 and NDK r28 or newer if you compile native code yourself

`react-native-nitro-modules` 0.37.1 is a dependency. The app does not install it again, and it does not need `expo-modules-core` for this library.

## Expo

```bash
npm install react-native-daily-core
```

```json
{
  "plugins": ["react-native-daily-core"]
}
```

Then `npx expo run:ios` or `npx expo run:android` (or prebuild, then a native build). The plugin writes:

- `NSCameraUsageDescription` and `NSMicrophoneUsageDescription`, if you have not set them
- `UIBackgroundModes`: `audio`
- `DailySystemCallEnabled` = false in Info.plist and in the Android manifest meta-data

Plugin options:

| Option | Default | What it adds |
| --- | --- | --- |
| `enableScreenShare` | `false` | iOS broadcast upload extension, App Group `group.<bundle id>`, and the Info.plist keys `startScreenShare()` reads. Pass `appGroup` to override the group id. |
| `enableSystemCall` | `false` | iOS `voip` background mode and `DailySystemCallEnabled`. Android `MANAGE_OWN_CALLS`, `FOREGROUND_SERVICE_PHONE_CALL`, and `TelecomCallService`. |

```json
{
  "plugins": [
    ["react-native-daily-core", {
      "enableScreenShare": true,
      "enableSystemCall": true,
      "appGroup": "group.com.example.app"
    }]
  ]
}
```

Turn on `enableSystemCall` only when the product should appear in the system phone UI. The runtime behavior, push payload, and review implications are [System calls](system-calls.md). Screen-share setup details are [Screen share](screen-share.md).

`@daily-co/config-plugin-rn-daily-js` configures the daily-js WebRTC stack. Do not use it with this package.

## Vanilla React Native

```bash
npm install react-native-daily-core
cd ios && pod install
```

Do not add `pod 'Daily'` or `pod 'DailySystemBroadcast'` to the app target. The podspec already depends on them, and autolinking installs this package.

Set the Podfile platform to at least 16.4:

```ruby
platform :ios, '16.4'
```

Info.plist for an ordinary call:

- `NSCameraUsageDescription`
- `NSMicrophoneUsageDescription`
- `UIBackgroundModes` = `audio`

`audio` keeps an active session playing in the background. A call with the microphone and camera off can still be suspended.

The Android library manifest merges camera, microphone, audio settings, network state, wake lock, notifications, the camera and microphone foreground-service types, media projection, `DailyOngoingMeetingForegroundService`, and `DailyScreenShareForegroundService`. You can delete copies of those entries from the app manifest if they were only there for an older Daily install.

On Android 13 and newer, request `POST_NOTIFICATIONS` at runtime if the ongoing-call notification should be visible. Declare the media-projection foreground service in the Play Console when you ship screen share.

### System calls without the Expo plugin

Both of these must be true or every system-call API rejects with `systemCallDisabled`:

1. The build flag the native code reads: Info.plist `DailySystemCallEnabled` = true, and Android `application` meta-data `DailySystemCallEnabled` = `true`.
2. `CallClient.create({ systemCall: { displayName } })` in JavaScript.

Also add, on iOS, `voip` to `UIBackgroundModes`. On Android, add `MANAGE_OWN_CALLS` and `FOREGROUND_SERVICE_PHONE_CALL`, and a non-exported service:

```xml
<service
  android:name="com.daily.reactlibrary.TelecomCallService"
  android:exported="false"
  android:foregroundServiceType="phoneCall|camera|microphone" />
```

Declare that phone-call foreground service in the Play Console. The service is not in the library manifest on purpose, so apps that never opt in do not ship a phone-call component.

### iOS screen share without the Expo plugin

From the app root, once:

```bash
npx react-native-daily-core setup-ios-screen-share
cd ios && pod install
```

The command adds a `DailyScreenCaptureExtension` target, an App Group of `group.<bundle id>` (`--app-group` overrides it), and the Info.plist keys `startScreenShare()` reads. Running it again does not overwrite a `SampleHandler` that already subclasses `DailyBroadcastSampleHandler`. Confirm the App Group for that bundle id in Xcode under Signing & Capabilities, or in the Apple Developer portal. Signing uses the development team already set on the app target.

## Monorepo

With pnpm, depend on the library with `link:` so `ios/`, `android/`, and `nitro.json` are on disk:

```json
"react-native-daily-core": "link:../react-native-daily-core"
```

Add the library path to Metro `watchFolders` when it lives outside the app. The example app sets `experiments.autolinkingModuleResolution` so Metro resolves this package from the app rather than from a second copy of React Native inside the library.

## Permissions at runtime

iOS shows the camera and microphone prompts when the SDK first captures. Android needs a runtime request before join:

```ts
import {PermissionsAndroid, Platform} from 'react-native';

async function ensureCallPermissions() {
  if (Platform.OS !== 'android') {
    return;
  }
  await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.CAMERA,
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
  ]);
}
```

Denied capture shows up as media state `blocked` after join, and as an `error` event when the SDK reports one. Requesting the permissions in the lobby, before `join`, avoids a joined call with a blocked camera.

## Verify the install

A clean native build that reaches `CallClient.create()` is the check. If `NitroModules.createHybridObject` throws, the New Architecture is off or the app was not rebuilt after `pod install`.

The example app is Expo SDK 58:

```bash
cd example
npm install
cp daily.env.json.example daily.env.json
npm run ios
npm run android
```

Put a room URL in `daily.env.json`. For an iOS device build, pick your development team in Xcode after the first prebuild. That signing change stays in the generated `example/ios` project.
