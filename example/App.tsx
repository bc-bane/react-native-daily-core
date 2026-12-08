import React, {useEffect, useState} from 'react';
import {PermissionsAndroid, Platform, StatusBar, StyleSheet, Text, View} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {CallClient, useCallState} from 'react-native-daily-core';
import preset from './daily.env.json';
import {CallScreen} from './src/CallScreen';
import {errorText} from './src/format';
import {Lobby, type ReceivePreset} from './src/Lobby';
import {paper} from './src/theme';

export default function App(): React.ReactElement {
  return (
    <SafeAreaProvider>
      <CallApp />
    </SafeAreaProvider>
  );
}

let appClient: Promise<CallClient> | null = null;

function loadClient(): Promise<CallClient> {
  if (!appClient) {
    appClient = CallClient.create({
      systemCall: {
        displayName: 'Daily Example',
        supportsVideo: true,
        includesCallsInRecents: true,
      },
      notification: {
        title: 'Daily Example',
        text: "You're in a call. Tap to return.",
      },
    }).catch(error => {
      appClient = null;
      throw error;
    });
  }
  return appClient;
}

function CallApp(): React.ReactElement {
  const [call, setCall] = useState<CallClient | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [url, setUrl] = useState(preset.url);
  const [token, setToken] = useState(preset.token);
  const [name, setName] = useState('Guest');
  const [cameraOn, setCameraOn] = useState(true);
  const [microphoneOn, setMicrophoneOn] = useState(true);
  const [receive, setReceive] = useState<ReceivePreset>('auto');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = useCallState(call);
  const inCall = status === 'joining' || status === 'joined' || status === 'leaving';

  useEffect(() => {
    let active = true;
    // Folding and leaving the app can recreate the activity. Releasing here
    // dropped the call and rejected the in-flight audio observers.
    void loadClient()
      .then(created => {
        if (active) {
          setCall(created);
        }
      })
      .catch(caught => {
        if (active) {
          setInitError(errorText(caught));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function ensurePermissions() {
    if (Platform.OS !== 'android') {
      return;
    }
    await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.CAMERA,
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    ]);
  }

  async function join() {
    if (!call || url.trim().length === 0) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await ensurePermissions();
      await call.setUserName(name.trim() || 'Guest');
      const roomUrl = url.trim();
      const bitrate = receive === 'saver' ? 400_000 : receive === 'hd' ? 2_500_000 : undefined;
      await call.join({
        url: roomUrl,
        token: token.trim() || undefined,
        clientSettings: {
          camera: cameraOn,
          microphone: microphoneOn,
          ...(bitrate ? {connection: {initialReceiveBitrate: bitrate}} : {}),
        },
        systemCall: {
          handle: roomHandle(roomUrl),
          handleType: 'generic',
          hasVideo: cameraOn,
        },
      });
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    if (!call) {
      return;
    }
    try {
      await call.leave();
    } catch (caught) {
      setError(errorText(caught));
    }
  }

  if (initError) {
    return <Boot label={initError} error />;
  }

  if (!call) {
    return <Boot label="Starting…" />;
  }

  if (inCall) {
    return <CallScreen client={call} onLeave={() => void leave()} />;
  }

  return (
    <>
      <StatusBar barStyle="dark-content" />
      <Lobby
        client={call}
        url={url}
        token={token}
        name={name}
        cameraOn={cameraOn}
        microphoneOn={microphoneOn}
        receive={receive}
        busy={busy}
        error={error}
        onChangeUrl={setUrl}
        onChangeToken={setToken}
        onChangeName={setName}
        onChangeCamera={setCameraOn}
        onChangeMicrophone={setMicrophoneOn}
        onChangeReceive={setReceive}
        onJoin={() => void join()}
      />
    </>
  );
}

function Boot({label, error}: {label: string; error?: boolean}): React.ReactElement {
  return (
    <SafeAreaView style={styles.boot}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.bootMark} />
      <Text style={[styles.bootLabel, error && styles.bootError]}>{label}</Text>
    </SafeAreaView>
  );
}

function roomHandle(roomUrl: string): string {
  const path = roomUrl.split('?')[0]?.split('/').filter(Boolean).pop();
  return path || 'Daily';
}

const styles = StyleSheet.create({
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 28,
    backgroundColor: paper.background,
  },
  bootMark: {width: 48, height: 48, borderRadius: 16, backgroundColor: paper.inset},
  bootLabel: {color: paper.ink, fontSize: 16, textAlign: 'center'},
  bootError: {color: paper.danger},
});
