# DailyExample

Expo SDK 58 app for trying `react-native-daily-core`. Node 22.13 or newer. The library guides are in [../docs/README.md](../docs/README.md). [What this app calls](../docs/example.md) maps each screen to the API. Screen share and system calls are on. Join reports the room to CallKit or Core-Telecom.

The lobby can look a room up with `callConfigFor` before you join, and it can set the starting download estimate. The call is a meeting UI: speaker and gallery layouts, pin, screen share, chat (including a private message), people and host controls, camera and audio devices, publishing and codecs, recording, transcription, live streaming, a custom video track, and a captured video frame.

```bash
npm install
cp daily.env.json.example daily.env.json
npm run ios
npm run android
```

`expo run` generates `ios/` and `android/` locally. Those folders are gitignored. For a device build, set the Apple Development team in Xcode after the first prebuild. Do not commit that signing change.
