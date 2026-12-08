# Documentation

`react-native-daily-core` is a React Native binding to Daily’s iOS and Android `CallClient`. Start with [Compared with react-native-daily-js](compared-to-react-native-daily-js.md) if you are choosing a stack. Start with [Concepts](concepts.md) if you already are. Start with [System calls](system-calls.md) if you are wiring CallKit or the Android system call UI.

| Guide | Read it when you are… |
| --- | --- |
| [Compared with react-native-daily-js](compared-to-react-native-daily-js.md) | Deciding between this package and `@daily-co/react-native-daily-js` |
| [Concepts](concepts.md) | Learning the model shared with daily-client-ios, daily-client-android, and daily-flutter |
| [Installation](installation.md) | Installing in a vanilla React Native app or an Expo development build, including screen share and system calls |
| [Building a call](building-a-call.md) | Writing the lobby and the in-call screen |
| [Participants and video](participants-and-video.md) | Rendering tiles, placeholders, and screen video |
| [Media](media.md) | Muting, choosing a codec or bitrate, publishing a custom source, flipping the camera, picking a speaker, drawing a level meter |
| [Subscriptions](subscriptions.md) | Saving bandwidth, hiding a tile’s video, or moderating |
| [Screen share](screen-share.md) | Shipping ReplayKit or Android media projection |
| [Messages and cloud](messages-and-cloud.md) | Adding chat, recording, RTMP, or captions |
| [React](react.md) | Choosing hooks, events, or a timer |
| [System calls](system-calls.md) | Making a Daily room appear as a phone call |
| [Errors](errors.md) | Handling a rejected promise or the `error` event |
| [Reference](reference.md) | Looking up a signature |
| [Native API](native-api.md) | Checking whether a Daily feature exists in this package |
| [Example app](example.md) | Seeing which API each screen in `example/` calls |

[MIGRATION.md](../MIGRATION.md) maps `@daily-co/react-native-daily-js` onto this API. The Cursor skill that applies that map is [`.cursor/skills/migrate-from-daily-js/SKILL.md`](../.cursor/skills/migrate-from-daily-js/SKILL.md). Copy it into the app you are migrating. The `example/` app is the manual test client. [Example app](example.md) maps its screens onto the API. It uses system calls, screen share, chat, and cloud controls together.
