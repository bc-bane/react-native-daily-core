---
name: migrate-from-daily-js
description: >-
  Rewrites React Native call sites from @daily-co/react-native-daily-js
  onto react-native-daily-core. Use when editing Daily.createCallObject,
  DailyCall, DailyMediaView, setLocalAudio, setLocalVideo,
  @daily-co/react-native-daily-js, @daily-co/config-plugin-rn-daily-js,
  or react-native-webrtc in a React Native or Expo app.
---

# Migrate from daily-js

Read `MIGRATION.md` for the method, event, and removed-API map. Read `docs/installation.md` for install steps. In this repository those files are at the repo root. In an app that depends on the package, they are `node_modules/react-native-daily-core/MIGRATION.md` and `node_modules/react-native-daily-core/docs/installation.md`. Those files are the source of truth. This skill is the order of work.

The destination package is `react-native-daily-core`. It is not a newer `@daily-co/react-native-daily-js`. Leave web `daily-js` call sites alone.

## Before editing call sites

1. Remove `@daily-co/react-native-daily-js`, `@daily-co/react-native-webrtc`, `react-native-background-timer`, and `react-native-get-random-values`. Remove `@react-native-async-storage/async-storage` only when the app does not import it. Remove `@daily-co/config-plugin-rn-daily-js` and its plugin entry.
2. Install `react-native-daily-core`. Do not add `react-native-nitro-modules`, `expo-modules-core`, `pod 'Daily'`, or `pod 'DailySystemBroadcast'` on the app target. The podspec already depends on Daily 0.42.0. `DailySystemBroadcast` belongs on the screen-share extension target only, and the install step adds it there.
3. Install for the project type in `docs/installation.md`.
   - **Expo.** Add the config plugin, set `ios.bundleIdentifier` and `android.package`, then make a development build (`npx expo run:ios`, `npx expo run:android`, or EAS). This package does not run in Expo Go. `enableScreenShare` adds the iOS ReplayKit extension. `enableSystemCall` adds CallKit and Android Telecom, including `DailyTransactionalConnectionService`. Both default off. Do not also run `setup-ios-screen-share`. If the generated project is below iOS 16.4, `minSdk` 24, or Kotlin 2.2, pin those with `expo-build-properties`.
   - **Vanilla.** `pod install`, Podfile platform `16.4`, camera and microphone usage strings, `UIBackgroundModes` = `audio`, Android `minSdk` 24, Kotlin >= 2.2. iOS screen share is `npx react-native-daily-core setup-ios-screen-share`, then `pod install`. System calls are the Info.plist flag, `voip`, and the Android manifest entries in Installation.
4. Delete the old `ReactNativeDailyJSScreenShareExtension` target and the `rn-screen-share-extension` setup. Android screen share needs no extra Gradle module.
5. Rebuild the native apps. Metro refresh does not pick up a new pod, plugin, or manifest change.

## Rewrite call sites

Follow the tables in `MIGRATION.md`.

- `Daily.createCallObject()` becomes `await CallClient.create()`. `join` takes `clientSettings` for the camera and microphone. `destroy()` becomes `leave()` then `release()`.
- Import `{CallClient, VideoView}` from `react-native-daily-core`. `DailyMediaView` becomes `VideoView` with `client`, `participantId`, and `videoSource`. There is no `MediaStreamTrack`, `RTCView`, or `mediaDevices` export.
- `setLocalAudio` / `setLocalVideo` become `setInputsEnabled`. Participant fields move under `info` and `media`. `meetingState()` becomes `callState()`. Event names are camelCase and have no `action` field.
- When a call has no `CallClient` equivalent, stop and say it was removed. Do not invent a JavaScript substitute or import `daily-js`. Owner actions such as dial-out, DTMF, SIP, waiting rooms, and `setUserData` stay on the app backend. The removed list is in `MIGRATION.md`.
- System calls are new. Add them only when the app asks for the Phone app or the Android system call UI. They need the native flag from Installation and `CallClient.create({ systemCall: { displayName } })`.

## Checks

- React Native sources no longer import `@daily-co/react-native-daily-js` or `@daily-co/react-native-webrtc`.
- The app Podfile has no `pod 'Daily'`. The platform is at least `16.4`.
- An Expo app runs a development build, and its plugin options match the features you migrated (screen share, system calls).
- `NitroModules.createHybridObject` throwing means the native app was not rebuilt after install.
