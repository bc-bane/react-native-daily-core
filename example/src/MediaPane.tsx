import React, {useEffect, useState} from 'react';
import {Platform, StyleSheet, Text, View} from 'react-native';
import Slider from '@react-native-community/slider';
import {
  useAvailableDevices,
  useInputs,
  usePublishing,
  type CallClient,
  type VideoCodec,
  type VideoQuality,
} from 'react-native-daily-core';
import {useClientSnapshot} from './clientState';
import {tryCall} from './format';
import {stage} from './theme';
import {Choice, Hint, Section, Segmented, SwitchRow} from './ui';

const CAPTURE = {
  '360': {width: 640, height: 360, frameRate: 24},
  '720': {width: 1280, height: 720, frameRate: 30},
  '1080': {width: 1920, height: 1080, frameRate: 30},
} as const;

type CapturePreset = keyof typeof CAPTURE;

export function MediaPane({
  client,
  onError,
}: {
  client: CallClient;
  onError: (message: string) => void;
}): React.ReactElement {
  const inputs = useInputs(client);
  const publishing = usePublishing(client);
  const devices = useAvailableDevices(client);
  const audioDeviceId = useClientSnapshot(client, call => call.audioDevice());
  const facing = inputs.camera.settings?.facingMode === 'environment' ? 'environment' : 'user';
  const reportedZoom = Math.min(4, Math.max(1, inputs.camera.settings?.zoom || 1));
  const [zoom, setZoom] = useState(reportedZoom);
  const [dragging, setDragging] = useState(false);
  const torch = Boolean(inputs.camera.settings?.torch);
  const micId = inputs.microphone.settings?.deviceId ?? null;
  const music = publishing.microphone.sendSettings?.channelConfig === 'stereo';
  const quality = publishing.camera.sendSettings.maxQuality;
  const adaptive = publishing.camera.sendSettings.allowAdaptiveLayers;
  const codec = publishing.camera.sendSettings.preferredCodec;
  const capture = capturePreset(inputs.camera.settings?.height);
  const codecs: VideoCodec[] = Platform.OS === 'ios' ? ['vp8', 'h264', 'vp9', 'h265'] : ['vp8', 'h264', 'vp9'];
  const outputs = uniqueDevices([...devices.speaker, ...devices.audio]);

  useEffect(() => {
    if (!dragging) {
      setZoom(reportedZoom);
    }
  }, [dragging, reportedZoom]);

  return (
    <View style={styles.stack}>
      <Section title="Camera" hint="Flip, light, and zoom apply to the camera that is open now.">
        <Segmented
          value={facing}
          onChange={mode => void tryCall(() => client.updateInputs({camera: {facingMode: mode}}), onError)}
          options={[
            {value: 'user', label: 'Front'},
            {value: 'environment', label: 'Rear'},
          ]}
        />
        <SwitchRow
          label="Torch"
          detail={facing === 'environment' ? 'Rear camera light' : 'Switch to the rear camera first'}
          value={torch}
          disabled={facing !== 'environment'}
          onValueChange={enabled => void tryCall(() => client.setCameraTorch(enabled), onError)}
        />
        <View style={styles.zoom}>
          <Text style={styles.zoomLabel}>Zoom {zoom.toFixed(1)}×</Text>
          <Slider
            minimumValue={1}
            maximumValue={4}
            step={0.1}
            value={zoom}
            minimumTrackTintColor={stage.accent}
            maximumTrackTintColor="#3A3F4A"
            thumbTintColor="#F7F5F2"
            onSlidingStart={() => setDragging(true)}
            onValueChange={setZoom}
            onSlidingComplete={ratio => {
              setDragging(false);
              setZoom(ratio);
              void tryCall(() => client.setCameraZoom(ratio), onError);
            }}
          />
        </View>
        <Segmented
          value={capture ?? '720'}
          onChange={preset =>
            void tryCall(() => client.updateInputs({camera: CAPTURE[preset]}), onError)
          }
          options={[
            {value: '360', label: '360p'},
            {value: '720', label: '720p'},
            {value: '1080', label: '1080p'},
          ]}
        />
        <Hint>
          {inputs.camera.settings
            ? `Capturing ${inputs.camera.settings.width}×${inputs.camera.settings.height} at ${inputs.camera.settings.frameRate} fps.`
            : 'Capture size appears after the camera starts.'}
        </Hint>
      </Section>

      <Section
        title="Sending"
        hint="Stopping a send keeps the preview on and takes you off everyone else’s screen. Mute still turns the device off.">
        <SwitchRow
          label="Send camera"
          detail={inputs.camera.isEnabled ? 'Others can receive your camera' : 'Turn the camera on first'}
          value={publishing.camera.isPublishing}
          disabled={!inputs.camera.isEnabled}
          onValueChange={enabled => void tryCall(() => client.setIsPublishing({camera: enabled}), onError)}
        />
        <SwitchRow
          label="Send microphone"
          detail={inputs.microphone.isEnabled ? 'Others can hear you' : 'Turn the microphone on first'}
          value={publishing.microphone.isPublishing}
          disabled={!inputs.microphone.isEnabled}
          onValueChange={enabled => void tryCall(() => client.setIsPublishing({microphone: enabled}), onError)}
        />
      </Section>

      <Section title="Microphone">
        {devices.microphone.length === 0 ? <Hint>No microphones reported yet.</Hint> : null}
        {devices.microphone.map((device, index) => (
          <Choice
            key={`mic-${device.deviceId}-${index}`}
            label={device.label || 'Microphone'}
            selected={device.deviceId === micId}
            onPress={() =>
              void tryCall(() => client.updateInputs({microphone: {deviceId: device.deviceId}}), onError)
            }
          />
        ))}
        <Segmented
          value={music ? 'music' : 'speech'}
          onChange={mode =>
            void tryCall(
              () => client.updatePublishing({microphone: {sendSettings: {quality: mode}}}),
              onError,
            )
          }
          options={[
            {value: 'speech', label: 'Speech'},
            {value: 'music', label: 'Music'},
          ]}
        />
        <Hint>Speech is mono. Music is stereo at a higher bitrate.</Hint>
      </Section>

      <Section title="Speaker">
        {outputs.length === 0 ? <Hint>No audio outputs reported yet.</Hint> : null}
        {outputs.map((device, index) => (
          <Choice
            key={`out-${device.kind}-${device.deviceId}-${index}`}
            label={device.label || 'Speaker'}
            detail={device.kind}
            selected={device.deviceId === audioDeviceId}
            onPress={() => void tryCall(() => client.setAudioDevice(device.deviceId), onError)}
          />
        ))}
      </Section>

      <Section title="Outgoing video" hint="Leave this on VP8 unless you have a reason to change it.">
        <Segmented
          value={quality}
          onChange={(next: VideoQuality) =>
            void tryCall(
              () => client.updatePublishing({camera: {sendSettings: {maxQuality: next}}}),
              onError,
            )
          }
          options={[
            {value: 'low', label: 'Low'},
            {value: 'medium', label: 'Medium'},
            {value: 'high', label: 'High'},
          ]}
        />
        <SwitchRow
          label="Adaptive bitrate"
          detail="Lets the camera climb when the network can take it"
          value={adaptive}
          onValueChange={enabled =>
            void tryCall(
              () => client.updatePublishing({camera: {sendSettings: {allowAdaptiveLayers: enabled}}}),
              onError,
            )
          }
        />
        <Segmented
          value={codec}
          onChange={(next: VideoCodec) =>
            void tryCall(
              () => client.updatePublishing({camera: {sendSettings: {preferredCodec: next}}}),
              onError,
            )
          }
          options={codecs.map(item => ({value: item, label: item.toUpperCase()}))}
        />
        <Hint>H.265 is iOS only. VP9 is not included in recordings or live streams.</Hint>
      </Section>
    </View>
  );
}

function capturePreset(height: number | undefined): CapturePreset | null {
  if (!height) {
    return null;
  }
  if (height >= 1000) {
    return '1080';
  }
  if (height >= 600) {
    return '720';
  }
  return '360';
}

function uniqueDevices<T extends {kind: string; deviceId: string}>(devices: T[]): T[] {
  const seen = new Set<string>();
  return devices.filter(device => {
    const key = `${device.kind}:${device.deviceId}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

const styles = StyleSheet.create({
  stack: {gap: 22},
  zoom: {gap: 4, paddingHorizontal: 4},
  zoomLabel: {color: stage.text, fontWeight: '600'},
});
