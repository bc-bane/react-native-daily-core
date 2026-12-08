import React, {useEffect, useState} from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {SafeAreaView} from 'react-native-safe-area-context';
import {type CallClient, type CallConfiguration} from 'react-native-daily-core';
import {errorText, formatWhen} from './format';
import {Segmented} from './ui';
import {paper} from './theme';

export type ReceivePreset = 'auto' | 'saver' | 'hd';

export function Lobby({
  client,
  url,
  token,
  name,
  cameraOn,
  microphoneOn,
  receive,
  busy,
  error,
  onChangeUrl,
  onChangeToken,
  onChangeName,
  onChangeCamera,
  onChangeMicrophone,
  onChangeReceive,
  onJoin,
}: {
  client: CallClient;
  url: string;
  token: string;
  name: string;
  cameraOn: boolean;
  microphoneOn: boolean;
  receive: ReceivePreset;
  busy: boolean;
  error: string | null;
  onChangeUrl: (value: string) => void;
  onChangeToken: (value: string) => void;
  onChangeName: (value: string) => void;
  onChangeCamera: (value: boolean) => void;
  onChangeMicrophone: (value: boolean) => void;
  onChangeReceive: (value: ReceivePreset) => void;
  onJoin: () => void;
}): React.ReactElement {
  const [advanced, setAdvanced] = useState(token.trim().length > 0);
  const [room, setRoom] = useState<CallConfiguration | null>(null);
  const [checking, setChecking] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const canJoin = url.trim().length > 0 && !busy;

  useEffect(() => {
    setRoom(null);
    setLookupError(null);
  }, [url, token]);

  async function checkRoom() {
    const roomUrl = url.trim();
    if (!roomUrl || checking) {
      return;
    }
    setChecking(true);
    setLookupError(null);
    try {
      const config = await client.callConfigFor(roomUrl, token.trim() || undefined);
      setRoom(config);
    } catch (caught) {
      setRoom(null);
      setLookupError(errorText(caught));
    } finally {
      setChecking(false);
    }
  }

  function applyRoom() {
    if (!room) {
      return;
    }
    onChangeCamera(room.initialCameraEnabled);
    onChangeMicrophone(room.initialMicrophoneEnabled);
    if (room.initialUserName) {
      onChangeName(room.initialUserName);
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}>
          <View style={styles.brand}>
            <View style={styles.mark}>
              <Ionicons name="videocam" size={22} color={paper.ink} />
            </View>
            <Text style={styles.kicker}>Daily</Text>
            <Text style={styles.title}>Join a room</Text>
            <Text style={styles.copy}>
              You’ll show up with the camera and microphone you choose here. The call also appears in the Phone app.
            </Text>
          </View>

          <View style={styles.card}>
            <Field label="Your name" value={name} onChangeText={onChangeName} placeholder="Ada" autoCapitalize="words" />
            <Field
              label="Room URL"
              value={url}
              onChangeText={onChangeUrl}
              placeholder="https://your-team.daily.co/room"
              autoCapitalize="none"
              keyboardType="url"
            />
            <Pressable
              accessibilityRole="button"
              disabled={url.trim().length === 0 || checking}
              onPress={() => void checkRoom()}
              style={styles.textButton}>
              <Text style={[styles.textButtonLabel, (url.trim().length === 0 || checking) && styles.dim]}>
                {checking ? 'Checking room…' : 'Check room'}
              </Text>
            </Pressable>
            {lookupError ? <Text style={styles.error}>{lookupError}</Text> : null}
            {room ? <RoomSummary room={room} onApply={applyRoom} /> : null}

            <Pressable
              accessibilityRole="button"
              onPress={() => setAdvanced(value => !value)}
              style={styles.disclosure}>
              <Text style={styles.disclosureLabel}>Token and network</Text>
              <Ionicons name={advanced ? 'chevron-up' : 'chevron-down'} size={16} color={paper.stone} />
            </Pressable>
            {advanced ? (
              <View style={styles.advanced}>
                <Field
                  label="Meeting token"
                  value={token}
                  onChangeText={onChangeToken}
                  placeholder="Optional"
                  autoCapitalize="none"
                />
                <View style={styles.receive}>
                  <Text style={styles.label}>Incoming video</Text>
                  <Segmented
                    tone="light"
                    value={receive}
                    onChange={onChangeReceive}
                    options={[
                      {value: 'auto', label: 'Auto'},
                      {value: 'saver', label: 'Saver'},
                      {value: 'hd', label: 'HD'},
                    ]}
                  />
                  <Text style={styles.hint}>
                    Auto starts the download estimate at 1 Mbps. Saver uses 0.4. HD uses 2.5.
                  </Text>
                </View>
              </View>
            ) : null}
          </View>

          <View style={styles.toggles}>
            <CircleToggle
              label="Camera"
              on={cameraOn}
              icon={cameraOn ? 'videocam' : 'videocam-off'}
              onPress={() => onChangeCamera(!cameraOn)}
            />
            <CircleToggle
              label="Mic"
              on={microphoneOn}
              icon={microphoneOn ? 'mic' : 'mic-off'}
              onPress={() => onChangeMicrophone(!microphoneOn)}
            />
          </View>

          <View style={styles.spacer} />
          {error ? <Text style={styles.errorBanner}>{error}</Text> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{disabled: !canJoin, busy}}
            disabled={!canJoin}
            onPress={() => {
              Keyboard.dismiss();
              onJoin();
            }}
            style={({pressed}) => [styles.join, !canJoin && styles.joinDisabled, pressed && canJoin && styles.joinPressed]}>
            <Text style={styles.joinLabel}>{busy ? 'Joining…' : 'Join'}</Text>
          </Pressable>
          <Text style={styles.footnote}>
            Joining reports this room to the system call UI, using the room name as the handle.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function RoomSummary({
  room,
  onApply,
}: {
  room: CallConfiguration;
  onApply: () => void;
}): React.ReactElement {
  const expires = formatWhen(room.roomExpiration);
  const send = room.permissionsOnJoin.canSend;
  const admin = room.permissionsOnJoin.canAdmin;
  return (
    <View style={styles.room}>
      <Text style={styles.roomName}>{room.roomName}</Text>
      <Text style={styles.roomMeta}>{room.isOwner ? 'You join as host' : 'You join as guest'}</Text>
      <Text style={styles.roomMeta}>
        Camera {room.initialCameraEnabled ? 'on' : 'off'} · Mic {room.initialMicrophoneEnabled ? 'on' : 'off'}
      </Text>
      <Text style={styles.roomMeta}>Recording {room.recordingMode}</Text>
      {send.length > 0 ? <Text style={styles.roomMeta}>Can send {send.join(', ')}</Text> : null}
      {admin.length > 0 ? <Text style={styles.roomMeta}>Can admin {admin.join(', ')}</Text> : null}
      {room.initialUserName ? <Text style={styles.roomMeta}>Token name {room.initialUserName}</Text> : null}
      {expires ? <Text style={styles.roomMeta}>Expires {expires}</Text> : null}
      <Pressable accessibilityRole="button" onPress={onApply} style={styles.apply}>
        <Text style={styles.applyLabel}>Use room defaults</Text>
      </Pressable>
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  autoCapitalize = 'sentences',
  keyboardType = 'default',
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  autoCapitalize?: 'none' | 'words' | 'sentences';
  keyboardType?: 'default' | 'url';
}): React.ReactElement {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#A39B92"
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        keyboardType={keyboardType}
        keyboardAppearance="light"
        style={styles.input}
      />
    </View>
  );
}

function CircleToggle({
  label,
  on,
  icon,
  onPress,
}: {
  label: string;
  on: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}): React.ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${on ? 'on' : 'off'}`}
      accessibilityState={{selected: on}}
      onPress={onPress}
      style={styles.toggle}>
      <View style={[styles.circle, on ? styles.circleOn : styles.circleOff]}>
        <Ionicons name={icon} size={26} color={on ? '#F7F5F2' : paper.stone} />
      </View>
      <Text style={styles.toggleLabel}>{label}</Text>
      <Text style={styles.toggleState}>{on ? 'On' : 'Off'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: paper.background},
  flex: {flex: 1},
  content: {flexGrow: 1, paddingHorizontal: 22, paddingTop: 12, paddingBottom: 18, gap: 22},
  brand: {gap: 8},
  mark: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: paper.inset,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  kicker: {
    color: paper.clay,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  title: {color: paper.ink, fontSize: 40, fontWeight: '700', letterSpacing: -1, lineHeight: 44},
  copy: {color: paper.stone, fontSize: 16, lineHeight: 22},
  card: {
    backgroundColor: paper.card,
    borderRadius: 24,
    padding: 16,
    gap: 14,
    shadowColor: '#1A1612',
    shadowOpacity: 0.06,
    shadowRadius: 24,
    shadowOffset: {width: 0, height: 10},
    elevation: 3,
  },
  field: {gap: 6},
  label: {color: paper.ink, fontSize: 13, fontWeight: '600'},
  input: {
    backgroundColor: paper.inset,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: paper.ink,
    fontSize: 16,
  },
  textButton: {alignSelf: 'flex-start'},
  textButtonLabel: {color: paper.ink, fontWeight: '700', fontSize: 15},
  dim: {opacity: 0.4},
  error: {color: paper.danger, fontSize: 14, lineHeight: 20},
  room: {backgroundColor: paper.inset, borderRadius: 16, padding: 14, gap: 3},
  roomName: {color: paper.ink, fontSize: 17, fontWeight: '700'},
  roomMeta: {color: paper.stone, fontSize: 14, lineHeight: 20},
  apply: {marginTop: 8, alignSelf: 'flex-start'},
  applyLabel: {color: paper.ink, fontWeight: '700', fontSize: 15},
  disclosure: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  disclosureLabel: {color: paper.ink, fontWeight: '700', fontSize: 15},
  advanced: {gap: 14},
  receive: {gap: 8},
  hint: {color: paper.stone, fontSize: 13, lineHeight: 18},
  toggles: {flexDirection: 'row', justifyContent: 'center', gap: 28},
  toggle: {alignItems: 'center', gap: 6, minWidth: 84},
  circle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleOn: {backgroundColor: paper.ink},
  circleOff: {
    backgroundColor: paper.card,
    borderWidth: 1,
    borderColor: paper.line,
  },
  toggleLabel: {color: paper.ink, fontWeight: '700', fontSize: 15},
  toggleState: {color: paper.stone, fontSize: 13},
  spacer: {flexGrow: 1, minHeight: 8},
  errorBanner: {
    backgroundColor: paper.dangerBg,
    color: paper.danger,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    overflow: 'hidden',
    fontSize: 14,
    lineHeight: 20,
  },
  join: {
    backgroundColor: paper.ink,
    borderRadius: 18,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinDisabled: {opacity: 0.35},
  joinPressed: {opacity: 0.86},
  joinLabel: {color: '#F7F5F2', fontSize: 17, fontWeight: '700'},
  footnote: {color: paper.stone, fontSize: 13, lineHeight: 18, textAlign: 'center'},
});
