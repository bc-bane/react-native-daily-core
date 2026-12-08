# Installation

The package links a Nitro module and the Daily 0.42.0 iOS and Android SDKs. After install, rebuild the native apps. Metro’s fast refresh does not pick up new pods or a manifest change.

A vanilla React Native app and an Expo app install the same package. Expo’s config plugin writes the native files for you. A vanilla app edits those files directly. The lists below are the same work.

## Requirements

- Node >= 22.13 (`.nvmrc`)
- React >= 19
- React Native >= 0.82. That line is New Architecture only, which this package requires.
- iOS deployment target >= 16.4
- Android `minSdkVersion` >= 24
- Kotlin >= 2.2. `co.daily:client` 0.42.0 is built with Kotlin 2.2.20. A 1.9 compiler cannot read that metadata. React Native 0.88 ships Kotlin 2.2.0. An older 0.82 template often needs the version raised.
- Android Gradle Plugin >= 8.5.1, and NDK r28 or newer when you compile native code yourself

`react-native-nitro-modules` 0.37.1 is a dependency of this package. Do not install it again. This library does not need `expo-modules-core`.

## Vanilla React Native

### Install

From the app root:

```bash
npm install react-native-daily-core
cd ios && pod install
cd ..
npx react-native run-ios
npx react-native run-android
```

Autolinking picks up the package. Do not add `pod 'Daily'` or `pod 'DailySystemBroadcast'` to the app target. The podspec already depends on them.

### iOS

In `ios/Podfile`:

```ruby
platform :ios, '16.4'
```

In the app `Info.plist`:

```xml
<key>NSCameraUsageDescription</key>
<string>Daily needs camera access for video calls</string>
<key>NSMicrophoneUsageDescription</key>
<string>Daily needs microphone access for video calls</string>
<key>UIBackgroundModes</key>
<array>
  <string>audio</string>
</array>
```

`audio` keeps an active session playing in the background. A call with the microphone and camera both off can still be suspended.

Leave `DailySystemCallEnabled` out until you follow the system-call steps below. Missing means off.

### Android

Raise `minSdk` to at least 24 where this app already sets it. In the React Native template that is `minSdk` in `android/gradle/libs.versions.toml`. Older templates set `minSdkVersion` in the `ext` block of `android/build.gradle`.

Set the Kotlin version to 2.2 or newer in the same kind of place: `kotlin` in `gradle/libs.versions.toml`, or `kotlinVersion` in `android/build.gradle`.

The library manifest merges into the app. You do not copy these into `AndroidManifest.xml` for an ordinary call:

- Camera, microphone, audio settings, network state, wake lock, and notification permissions
- Foreground-service types for camera, microphone, and media projection
- `DailyOngoingMeetingForegroundService` (`camera|microphone`)
- `DailyScreenShareForegroundService` (`mediaProjection`)

Delete copies of those entries from the app manifest if they were only there for an older Daily install.

Before you ship, declare the foreground service types you actually use in the Play Console. An ordinary call uses camera and microphone. Screen share adds media projection. System calls add phone call.

On Android 13 and newer, request `POST_NOTIFICATIONS` at runtime or the ongoing-call notification stays hidden.

### Screen share

Android needs no extra Gradle module and no extra manifest entry. Call `startScreenShare()` while the activity is in the foreground. Declare the media-projection foreground service in the Play Console before you ship it.

iOS needs a ReplayKit upload extension. From the app root, once:

```bash
npx react-native-daily-core setup-ios-screen-share
cd ios && pod install
```

The command adds a `DailyScreenCaptureExtension` target, an App Group of `group.<bundle id>` (`--app-group` overrides the id), and `DailyScreenCaptureExtensionBundleIdentifier` in the app Info.plist. Create that App Group for the bundle id in the Apple Developer portal, then confirm it on the app target and the extension target in Xcode under Signing & Capabilities. Signing uses the development team already set on the app target.

Running the command again does not overwrite a `SampleHandler` that already subclasses `DailyBroadcastSampleHandler`.

Behavior after that, including the Android capture dialog, is [Screen share](screen-share.md).

### System calls

Skip this section when the app should never appear in the Phone app or the Android system call UI. Every system-call API rejects with `systemCallDisabled` until both the native flag and the JavaScript option are set.

**iOS.** Add `voip` to the background modes you already set, and turn the flag on:

```xml
<key>UIBackgroundModes</key>
<array>
  <string>audio</string>
  <string>voip</string>
</array>
<key>DailySystemCallEnabled</key>
<true/>
```

**Android.** Add the permission, the phone-call foreground-service permission, the flag, and both services inside `<manifest>` / `<application>`:

```xml
<uses-permission android:name="android.permission.MANAGE_OWN_CALLS" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_PHONE_CALL" />

<application>
  <meta-data
    android:name="DailySystemCallEnabled"
    android:value="true" />

  <service
    android:name="com.daily.reactlibrary.TelecomCallService"
    android:exported="false"
    android:foregroundServiceType="phoneCall|camera|microphone" />

  <service
    android:name="com.daily.reactlibrary.DailyTransactionalConnectionService"
    android:exported="true"
    android:permission="android.permission.BIND_TELECOM_CONNECTION_SERVICE">
    <intent-filter>
      <action android:name="android.telecom.ConnectionService" />
    </intent-filter>
  </service>
</application>
```

`TelecomCallService` is the ongoing call notification. `DailyTransactionalConnectionService` is the phone-account identity Android 15 uses for `TelecomManager.addCall`. Telecom does not bind that service. Without it, an in-app mute on Android 15 cannot request the system mute button, and the call falls back to the Jetpack path.

These two services are not in the library manifest. An app that never opts in should not ship a phone-call component. Declare the phone-call foreground service in the Play Console when you ship it.

**JavaScript.** Create the client with a display name:

```ts
const call = await CallClient.create({
  systemCall: {displayName: 'Acme'},
});
```

Push payloads, hold, mute, and the killed-app path are [System calls](system-calls.md).

## Expo

This package does not run in Expo Go. It links the Daily native SDKs and a Nitro module, and Expo Go does not include them. Use a development build: `npx expo run:ios`, `npx expo run:android`, or an EAS build. `npx expo start` only loads JavaScript into a client you have already built. After you add the plugin or change its options, build the native app again.

The Expo SDK has to ship React Native 0.82 or newer. The example app is Expo SDK 58 with React Native 0.88. Upgrade the SDK before adding this package if the installed `react-native` is older.

The plugin writes the native files on prebuild. `npx expo run:ios` and `npx expo run:android` run prebuild when `ios/` and `android/` are missing, then compile. An EAS build runs the same plugin on the builder. Edit `app.json` or `app.config.js`. A hand edit inside a generated `ios/` or `android/` directory is replaced the next time prebuild runs.

### Install

If the app still has `@daily-co/config-plugin-rn-daily-js`, remove that package and its plugin entry. It configures the daily-js WebRTC stack.

```bash
npm install react-native-daily-core
```

Set the iOS bundle id and the Android package. `enableScreenShare` reads the bundle id, and prebuild fails without it:

```json
{
  "expo": {
    "newArchEnabled": true,
    "ios": {
      "bundleIdentifier": "com.example.app"
    },
    "android": {
      "package": "com.example.app"
    },
    "plugins": ["react-native-daily-core"]
  }
}
```

React Native 0.82 and newer is New Architecture only. Leave `newArchEnabled` true.

```bash
npx expo run:ios
npx expo run:android
```

### What the plugin writes

With no options, an ordinary call gets:

- `NSCameraUsageDescription` and `NSMicrophoneUsageDescription`, only when the app has not set its own strings. The defaults are “Daily needs camera access for video calls” and “Daily needs microphone access for video calls”.
- `UIBackgroundModes` including `audio`. The plugin removes `voip` unless `enableSystemCall` is true.
- `DailySystemCallEnabled` set to false in Info.plist and in the Android application meta-data.
- These Android permissions on the app manifest: camera, record audio, modify audio settings, foreground service, foreground-service types for camera, microphone, and media projection, and post notifications. The library manifest merges the same permissions plus `DailyOngoingMeetingForegroundService` and `DailyScreenShareForegroundService`.

`MANAGE_OWN_CALLS`, `FOREGROUND_SERVICE_PHONE_CALL`, `TelecomCallService`, and `DailyTransactionalConnectionService` are removed on the next prebuild while `enableSystemCall` is false. The plugin owns those entries.

Before you ship, declare the foreground service types you use in the Play Console. An ordinary call uses camera and microphone. Screen share adds media projection. System calls add phone call. On Android 13 and newer, request `POST_NOTIFICATIONS` at runtime. The shared snippet is under [Permissions at runtime](#permissions-at-runtime).

### Platform versions

Expo SDK 58 generates a project that already meets iOS 16.4, `minSdk` 24, and Kotlin 2.2. If a prebuild comes out lower, pin the floors with `expo-build-properties` so the next prebuild keeps them:

```bash
npx expo install expo-build-properties
```

```json
{
  "plugins": [
    "react-native-daily-core",
    ["expo-build-properties", {
      "ios": {"deploymentTarget": "16.4"},
      "android": {"minSdkVersion": 24, "kotlinVersion": "2.2.0"}
    }]
  ]
}
```

`co.daily:client` 0.42.0 is built with Kotlin 2.2.20. A 1.9 compiler cannot read that metadata.

### Screen share

`enableScreenShare` adds the iOS ReplayKit upload extension. Android screen share needs no extra plugin option: the library manifest already merges the media-projection service. Declare that foreground service in the Play Console before you ship it.

```json
["react-native-daily-core", {"enableScreenShare": true}]
```

Prebuild then adds:

- A `DailyScreenCaptureExtension` target whose bundle id is `<ios bundle id>.ScreenCaptureExtension`
- An App Group of `group.<ios bundle id>`, unless you pass `appGroup`
- `DailyScreenCaptureExtensionBundleIdentifier` and `RTCAppGroupIdentifier` in the app Info.plist
- The App Group entitlement on the app and on the extension
- `pod 'DailySystemBroadcast'` on the extension target only

Create that App Group for the app id in the Apple Developer portal. The plugin writes the entitlement. It does not register the group with Apple. A local development build can create it when automatic signing has permission. An EAS archive needs the group to exist already.

In an Expo app, leave `npx react-native-daily-core setup-ios-screen-share` unused. That command is the vanilla path. The plugin writes the same extension, and a later prebuild regenerates it from `app.json`.

Behavior after the build, including the Android capture dialog, is [Screen share](screen-share.md).

### System calls

Leave this off until the app should appear in the Phone app or the Android system call UI. Every system-call API rejects with `systemCallDisabled` until both the native flag and the JavaScript option are set.

```json
["react-native-daily-core", {"enableSystemCall": true}]
```

That writes the same native list as the vanilla system-call section: iOS `voip` plus `DailySystemCallEnabled`, and on Android `MANAGE_OWN_CALLS`, `FOREGROUND_SERVICE_PHONE_CALL`, the meta-data flag, `TelecomCallService`, and `DailyTransactionalConnectionService`. Setting the option back to false removes those on the next prebuild. Declare the phone-call foreground service in the Play Console when you ship it.

JavaScript still has to opt in:

```ts
const call = await CallClient.create({
  systemCall: {displayName: 'Acme'},
});
```

Push payloads, hold, mute, and the killed-app path are [System calls](system-calls.md).

### Both options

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

`appGroup` overrides the default `group.<bundle id>`. Use the same id in the Apple Developer portal.

### After you change an option

Build again:

```bash
npx expo run:ios
npx expo run:android
```

When `ios/` and `android/` are already in the project, run `npx expo prebuild` first so the plugin rewrites them. `npx expo prebuild --clean` regenerates both native directories from the config. Use it when a stale extension or service is still in the generated project. It deletes native customizations that were not made by a config plugin.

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

Denied capture shows up as media state `blocked` after join, and as an `error` event when the SDK reports one. Request the permissions in the lobby, before `join`, so the room does not open with a blocked camera.

## Verify

Rebuild, then reach `CallClient.create()`. If `NitroModules.createHybridObject` throws, the native app was not rebuilt after install. In Expo that means a new development build. A reload in Expo Go cannot load this package.

The `example/` app is an Expo SDK 58 client with screen share and system calls turned on in its plugin. It is a manual test once `daily.env.json` has a room URL. It is not the vanilla install path, and it is not the minimal Expo setup. A new Expo app starts from the plugin with both options off.

```bash
cd example
npm install
cp daily.env.json.example daily.env.json
npm run ios
npm run android
```
