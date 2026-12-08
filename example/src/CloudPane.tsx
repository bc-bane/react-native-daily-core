import React, {useEffect, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {useNetworkStats, useParticipants, type CallClient, type StreamingLayout} from 'react-native-daily-core';
import {useClientSnapshot} from './clientState';
import {errorText, loss, rate} from './format';
import {stage} from './theme';
import {Hint, Section, Segmented, SolidButton, SwitchRow, TextField} from './ui';

type LayoutPreset = 'default' | 'speaker' | 'portrait' | 'audio';

export type CloudActivity = {
  recording: boolean;
  recordingId?: string;
  streaming: boolean;
  streamId?: string;
  transcribing: boolean;
  capture: {participantId: string; videoSource: 'camera' | 'screenVideo'} | null;
  patternOn: boolean;
  patternBusy: boolean;
  onPattern: (enabled: boolean) => Promise<void>;
  link: string | null;
};

export function CloudPane({
  client,
  visible,
  activity,
  onError,
}: {
  client: CallClient;
  visible: boolean;
  activity: CloudActivity;
  onError: (message: string) => void;
}): React.ReactElement {
  const {local} = useParticipants(client);
  const network = useNetworkStats(client);
  const config = useClientSnapshot(client, call => call.callConfiguration());
  const [preset, setPreset] = useState<LayoutPreset>('speaker');
  const [rtmp, setRtmp] = useState('');
  const [language, setLanguage] = useState('');
  const [punctuate, setPunctuate] = useState(true);
  const [pending, setPending] = useState<string | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const admin = config?.permissionsOnJoin.canAdmin ?? [];
  const latest = network?.stats?.latest;

  useEffect(() => {
    setPending(null);
  }, [activity.recording, activity.streaming, activity.transcribing]);

  async function run(action: () => Promise<void>) {
    try {
      await action();
    } catch (caught) {
      onError(errorText(caught));
    } finally {
      setPending(null);
    }
  }

  async function chooseLayout(next: LayoutPreset) {
    const layout = streamingLayout(next);
    if (activity.recording) {
      await client.updateRecording({streamId: activity.recordingId, layout});
    }
    if (activity.streaming) {
      await client.updateLiveStream({streamId: activity.streamId, layout});
    }
    setPreset(next);
  }

  async function toggleRecording() {
    setPending(activity.recording ? 'Stopping recording…' : 'Starting recording…');
    if (activity.recording) {
      await client.stopRecording(activity.recordingId);
      return;
    }
    await client.startRecording({streamingSettings: {layout: streamingLayout(preset)}});
  }

  async function toggleStream() {
    if (activity.streaming) {
      setPending('Stopping live stream…');
      await client.stopLiveStream(activity.streamId);
      return;
    }
    const url = rtmp.trim();
    if (!url) {
      onError('Enter an RTMP URL to start a live stream.');
      return;
    }
    setPending('Starting live stream…');
    await client.startLiveStream({
      rtmpUrls: [url],
      streamingSettings: {layout: streamingLayout(preset)},
    });
  }

  async function toggleTranscription() {
    setPending(activity.transcribing ? 'Stopping transcription…' : 'Starting transcription…');
    if (activity.transcribing) {
      await client.stopTranscription();
      return;
    }
    await client.startTranscription({
      punctuate,
      ...(language.trim() ? {language: language.trim()} : {}),
    });
  }

  async function grabFrame() {
    if (!activity.capture) {
      onError('Nobody is on stage to capture.');
      return;
    }
    const frame = await client.captureVideoFrame(activity.capture.participantId, activity.capture.videoSource);
    setShot(`${frame.width}×${frame.height}`);
  }

  return (
    <View style={styles.stack}>
      <Hint>
        {`${local?.info.isOwner ? 'You are a host. ' : ''}${
          admin.length > 0
            ? `This token can admin ${admin.join(', ')}.`
            : 'This token has no admin permissions. Recording, streaming, and transcription need them.'
        }`}
      </Hint>
      {pending && visible ? <Text style={styles.pending}>{pending}</Text> : null}

      <Section title="Layout" hint="Used for the next recording or stream, and applied immediately if one is already running.">
        <Segmented
          value={preset}
          onChange={next => void run(() => chooseLayout(next))}
          options={[
            {value: 'speaker', label: 'Speaker'},
            {value: 'default', label: 'Grid'},
            {value: 'portrait', label: 'Portrait'},
            {value: 'audio', label: 'Audio'},
          ]}
        />
      </Section>

      <Section title="Recording">
        <SolidButton
          label={activity.recording ? 'Stop recording' : 'Start recording'}
          tone={activity.recording ? 'danger' : 'primary'}
          disabled={pending != null}
          onPress={() => void run(toggleRecording)}
        />
      </Section>

      <Section title="Transcription" hint="Captions show on the call while transcription is on.">
        <TextField
          label="Language"
          value={language}
          onChangeText={setLanguage}
          placeholder="en, optional"
        />
        <SwitchRow label="Punctuation" value={punctuate} onValueChange={setPunctuate} />
        <SolidButton
          label={activity.transcribing ? 'Stop transcription' : 'Start transcription'}
          tone={activity.transcribing ? 'danger' : 'primary'}
          disabled={pending != null}
          onPress={() => void run(toggleTranscription)}
        />
      </Section>

      <Section title="Live stream">
        <TextField label="RTMP URL" value={rtmp} onChangeText={setRtmp} placeholder="rtmp://…" />
        <SolidButton
          label={activity.streaming ? 'Stop live stream' : 'Start live stream'}
          tone={activity.streaming ? 'danger' : 'primary'}
          disabled={pending != null}
          onPress={() => void run(toggleStream)}
        />
      </Section>

      <Section
        title="Custom video"
        hint="Publishes a moving color bar as a custom track named pattern. It shows in the corner of the call.">
        <SolidButton
          label={
            activity.patternBusy
              ? 'Working…'
              : activity.patternOn
                ? 'Stop test pattern'
                : 'Start test pattern'
          }
          tone={activity.patternOn ? 'danger' : 'quiet'}
          disabled={activity.patternBusy}
          onPress={() => void run(() => activity.onPattern(!activity.patternOn))}
        />
      </Section>

      <Section title="Frame" hint="Grabs one I420 frame from whoever is on stage.">
        <SolidButton label="Capture frame" tone="quiet" onPress={() => void run(grabFrame)} />
        {shot ? <Hint>{`Last frame ${shot}.`}</Hint> : null}
      </Section>

      <Section title="Network">
        <Stat label="Quality" value={network ? `${network.quality} · ${network.threshold}` : '—'} />
        <Stat label="Link" value={activity.link || '—'} />
        <Stat label="Send" value={rate(latest?.sendBitsPerSecond)} />
        <Stat label="Receive" value={rate(latest?.receiveBitsPerSecond)} />
        <Stat label="Video send" value={rate(latest?.videoSendBitsPerSecond)} />
        <Stat label="Video receive" value={rate(latest?.videoRecvBitsPerSecond)} />
        <Stat label="Send loss" value={loss(latest?.totalSendPacketLoss)} />
        <Stat label="Receive loss" value={loss(latest?.totalRecvPacketLoss)} />
      </Section>
    </View>
  );
}

function streamingLayout(preset: LayoutPreset): StreamingLayout {
  switch (preset) {
    case 'speaker':
      return {preset: 'activeParticipant'};
    case 'portrait':
      return {preset: 'portrait', variant: 'vertical'};
    case 'audio':
      return {preset: 'audioOnly'};
    default:
      return {preset: 'default'};
  }
}

function Stat({label, value}: {label: string; value: string}): React.ReactElement {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {gap: 22},
  pending: {color: stage.text, fontSize: 14},
  stat: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: stage.card,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  statLabel: {color: stage.muted, fontSize: 14},
  statValue: {color: stage.text, fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right'},
});
