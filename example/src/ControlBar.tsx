import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useInputs, type CallClient} from 'react-native-daily-core';
import {errorText} from './format';
import {stage} from './theme';

export function ControlBar({
  client,
  chatAlert,
  leaving,
  onChat,
  onLeave,
  onError,
}: {
  client: CallClient;
  chatAlert: boolean;
  leaving: boolean;
  onChat: () => void;
  onLeave: () => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const inputs = useInputs(client);
  const micOn = inputs.microphone.isEnabled;
  const cameraOn = inputs.camera.isEnabled;
  const sharing = inputs.screenVideo.isEnabled;

  async function toggleMic() {
    try {
      await client.setInputsEnabled({microphone: !micOn});
    } catch (caught) {
      onError(errorText(caught));
    }
  }

  async function toggleCamera() {
    try {
      await client.setInputsEnabled({camera: !cameraOn});
    } catch (caught) {
      onError(errorText(caught));
    }
  }

  async function toggleShare() {
    try {
      if (sharing) {
        await client.stopScreenShare();
      } else {
        await client.startScreenShare();
      }
    } catch (caught) {
      onError(errorText(caught));
    }
  }

  return (
    <View style={styles.bar}>
      <View style={styles.capsule}>
        <Round
          label={micOn ? 'Mute microphone' : 'Unmute microphone'}
          icon={micOn ? 'mic' : 'mic-off'}
          filled={!micOn}
          onPress={() => void toggleMic()}
        />
        <Round
          label={cameraOn ? 'Stop camera' : 'Start camera'}
          icon={cameraOn ? 'videocam' : 'videocam-off'}
          filled={!cameraOn}
          onPress={() => void toggleCamera()}
        />
        <Round
          label={sharing ? 'Stop screen share' : 'Share screen'}
          icon="desktop-outline"
          active={sharing}
          onPress={() => void toggleShare()}
        />
        <Round label="Chat" icon="chatbubble-ellipses" alert={chatAlert} onPress={onChat} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Leave call"
        disabled={leaving}
        onPress={onLeave}
        style={({pressed}) => [styles.hangup, pressed && styles.pressed, leaving && styles.disabled]}>
        <View style={styles.hangupIcon}>
          <Ionicons name="call" size={26} color="#fff" />
        </View>
      </Pressable>
    </View>
  );
}

function Round({
  label,
  icon,
  filled,
  active,
  alert,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  filled?: boolean;
  active?: boolean;
  alert?: boolean;
  onPress: () => void;
}): React.ReactElement {
  const iconColor = filled ? stage.ink : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({pressed}) => [styles.round, pressed && styles.pressed]}>
      <View style={[styles.roundFace, filled && styles.filled, active && styles.active]}>
        <Ionicons name={icon} size={22} color={active ? stage.ink : iconColor} />
        {alert ? <View style={styles.alert} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  capsule: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(22,22,24,0.78)',
    borderRadius: 32,
    borderWidth: 1,
    borderColor: stage.line,
    padding: 6,
    gap: 2,
  },
  round: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center'},
  roundFace: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filled: {backgroundColor: stage.fill},
  active: {backgroundColor: stage.accent},
  alert: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: stage.info,
  },
  hangup: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: stage.hangup,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hangupIcon: {transform: [{rotate: '135deg'}]},
  pressed: {opacity: 0.82},
  disabled: {opacity: 0.5},
});
