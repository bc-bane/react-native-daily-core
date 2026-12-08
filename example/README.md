# DailyExample

Expo SDK 58 app for trying `react-native-daily-core`. Node 22.13 or newer. The library guides are in [../docs/README.md](../docs/README.md). This app enables screen share and system calls, and its join reports the room to CallKit or Core-Telecom.

```bash
npm install
cp daily.env.json.example daily.env.json
npm run ios
npm run android
```

`expo run` generates `ios/` and `android/` locally. Those folders are gitignored. For a device build, set the Apple Development team in Xcode after the first prebuild. Do not commit that signing change.
