import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Pressable, StatusBar, StyleSheet, Text, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  useActiveSpeaker,
  useCallState,
  useInputs,
  useNetworkStats,
  useParticipants,
  useRemoteParticipants,
  type CallClient,
  type Participant,
} from 'react-native-daily-core';
import {ChatSheet, type ChatLine} from './ChatSheet';
import {useClientSnapshot} from './clientState';
import {ControlBar} from './ControlBar';
import {clock, dailyMessage, linkProblem, networkColor, networkLabel} from './format';
import {MoreSheet} from './MoreSheet';
import {PeopleSheet} from './PeopleSheet';
import {selectFeatured, Stage, type StageLayout} from './Stage';
import {useTestPattern} from './testPattern';
import {stage} from './theme';

type SheetName = 'chat' | 'people' | 'more' | null;
type Notice = {tone: 'info' | 'error'; text: string};

export function CallScreen({
  client,
  onLeave,
}: {
  client: CallClient;
  onLeave: () => void;
}): React.ReactElement {
  const insets = useSafeAreaInsets();
  const status = useCallState(client);
  const {local, all} = useParticipants(client);
  const remotes = useRemoteParticipants(client);
  const speaker = useActiveSpeaker(client);
  const inputs = useInputs(client);
  const network = useNetworkStats(client);
  const config = useClientSnapshot(client, call => call.callConfiguration());
  const counts = useClientSnapshot(client, call => call.participantCounts());
  const levels = useAudioLevels(client, status === 'joined');
  const pattern = useTestPattern(client);
  const [layout, setLayout] = useState<StageLayout>('speaker');
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [messages, setMessages] = useState<ChatLine[]>([]);
  const [draft, setDraft] = useState('');
  const [unread, setUnread] = useState(false);
  const [recipient, setRecipient] = useState<{id: string; name: string} | null>(null);
  const [caption, setCaption] = useState<{id: number; text: string} | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingId, setRecordingId] = useState<string | undefined>();
  const [streaming, setStreaming] = useState(false);
  const [streamId, setStreamId] = useState<string | undefined>();
  const [transcribing, setTranscribing] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState<string | null>(null);
  const sheetRef = useRef<SheetName>(null);
  useEffect(() => {
    sheetRef.current = sheet;
  }, [sheet]);

  useEffect(() => {
    if (status !== 'joined') {
      setElapsed(null);
      return undefined;
    }
    const started = Date.now();
    const update = () => setElapsed(clock(Date.now() - started));
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [status]);

  useEffect(() => {
    if (pinnedId && !all[pinnedId]) {
      setPinnedId(null);
    }
  }, [all, pinnedId]);

  useEffect(() => {
    if (recipient && !all[recipient.id]) {
      setRecipient(null);
    }
  }, [all, recipient]);

  useEffect(() => {
    if (!caption) {
      return undefined;
    }
    const id = setTimeout(() => setCaption(null), 8000);
    return () => clearTimeout(id);
  }, [caption]);

  useEffect(() => {
    if (!notice) {
      return undefined;
    }
    const id = setTimeout(() => setNotice(null), notice.tone === 'error' ? 6400 : 3200);
    return () => clearTimeout(id);
  }, [notice]);

  useEffect(() => {
    const fail = (message: string) => setNotice({tone: 'error', text: dailyMessage(message)});
    const note = (text: string) => setNotice({tone: 'info', text});
    const onError = (event: {message: string}) => fail(event.message);
    const onJoined = (person: Participant) => {
      if (!person.info.isLocal) {
        note(`${person.info.userName || 'Someone'} joined`);
      }
    };
    const onLeft = (event: {participant: Participant; reason: string}) => {
      if (event.participant.info.isLocal) {
        return;
      }
      const name = event.participant.info.userName || 'Someone';
      if (event.reason === 'ejected') {
        note(`${name} was removed`);
      } else if (event.reason === 'left') {
        note(`${name} left`);
      }
    };
    const onMessage = (event: {message: string; from: string}) => {
      if (event.from === client.participants().local?.id) {
        return;
      }
      const sender = client.participants().all[event.from];
      setMessages(current =>
        trim([
          ...current,
          {
            id: `in-${Date.now()}-${current.length}`,
            name: sender?.info.userName || 'Guest',
            text: event.message,
            mine: false,
          },
        ]),
      );
      if (sheetRef.current !== 'chat') {
        setUnread(true);
      }
    };
    const onRest = (event: {message: string}) => {
      setMessages(current =>
        trim([
          ...current,
          {id: `rest-${Date.now()}`, name: 'Room', text: event.message, mine: false, system: true},
        ]),
      );
      if (sheetRef.current !== 'chat') {
        setUnread(true);
      }
    };
    const onCaption = (event: {participantId: string; text: string}) => {
      const who = client.participants().all[event.participantId];
      setCaption({id: Date.now(), text: `${who?.info.userName || 'Guest'}: ${event.text}`});
    };
    const onRecordingStarted = (event: {streamId: string}) => {
      setRecording(true);
      setRecordingId(event.streamId);
    };
    const onRecordingStopped = () => {
      setRecording(false);
      setRecordingId(undefined);
    };
    const onRecordingError = (event: {message: string}) => fail(event.message);
    const onLiveStarted = (event: {streamId: string}) => {
      setStreaming(true);
      setStreamId(event.streamId);
    };
    const onLiveStopped = () => {
      setStreaming(false);
      setStreamId(undefined);
    };
    const onLiveError = (event: {message: string}) => fail(event.message);
    const onLiveWarning = (event: {message: string}) => note(dailyMessage(event.message));
    const onTranscriptionStarted = () => setTranscribing(true);
    const onTranscriptionStopped = () => setTranscribing(false);
    const onTranscriptionError = (event: {message: string}) => fail(event.message);
    const onShareCanceled = () => note('Screen share canceled.');
    const onLink = (event: {status: string}) => setLink(event.status);
    client.on('error', onError);
    client.on('participantJoined', onJoined);
    client.on('participantLeft', onLeft);
    client.on('appMessage', onMessage);
    client.on('appMessageFromRestApi', onRest);
    client.on('transcriptionMessage', onCaption);
    client.on('recordingStarted', onRecordingStarted);
    client.on('recordingStopped', onRecordingStopped);
    client.on('recordingError', onRecordingError);
    client.on('liveStreamStarted', onLiveStarted);
    client.on('liveStreamStopped', onLiveStopped);
    client.on('liveStreamError', onLiveError);
    client.on('liveStreamWarning', onLiveWarning);
    client.on('transcriptionStarted', onTranscriptionStarted);
    client.on('transcriptionStopped', onTranscriptionStopped);
    client.on('transcriptionError', onTranscriptionError);
    client.on('screenShareCanceled', onShareCanceled);
    client.on('networkConnectionStatusUpdated', onLink);
    return () => {
      client.off('error', onError);
      client.off('participantJoined', onJoined);
      client.off('participantLeft', onLeft);
      client.off('appMessage', onMessage);
      client.off('appMessageFromRestApi', onRest);
      client.off('transcriptionMessage', onCaption);
      client.off('recordingStarted', onRecordingStarted);
      client.off('recordingStopped', onRecordingStopped);
      client.off('recordingError', onRecordingError);
      client.off('liveStreamStarted', onLiveStarted);
      client.off('liveStreamStopped', onLiveStopped);
      client.off('liveStreamError', onLiveError);
      client.off('liveStreamWarning', onLiveWarning);
      client.off('transcriptionStarted', onTranscriptionStarted);
      client.off('transcriptionStopped', onTranscriptionStopped);
      client.off('transcriptionError', onTranscriptionError);
      client.off('screenShareCanceled', onShareCanceled);
      client.off('networkConnectionStatusUpdated', onLink);
    };
  }, [client]);

  const featured = selectFeatured(local, remotes, speaker?.id ?? null, pinnedId);
  const showChips = recording || streaming || transcribing || inputs.screenVideo.isEnabled;
  const topChrome = insets.top + (showChips ? 112 : 78);
  const bottomChrome = insets.bottom + 112 + (caption ? 58 : 0);
  const peopleCount = Math.max(counts.present, Object.keys(all).length);
  const problem = linkProblem(link);
  const failText = (message: string) => setNotice({tone: 'error', text: message});

  async function send(text: string) {
    await client.sendAppMessage(text, recipient?.id);
    setMessages(current =>
      trim([
        ...current,
        {
          id: `local-${Date.now()}`,
          name: recipient ? `To ${recipient.name}` : 'You',
          text,
          mine: true,
        },
      ]),
    );
  }

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      <Stage
        client={client}
        layout={layout}
        pinnedId={pinnedId}
        onPin={setPinnedId}
        onChangeLayout={setLayout}
        levels={levels}
        topChrome={topChrome}
        bottomChrome={bottomChrome}
        joined={status === 'joined'}
        patternOn={pattern.on}
        onError={failText}
      />
      <View style={[styles.header, {top: insets.top + 8}]}>
        <View style={styles.headerText}>
          <View style={styles.titleRow}>
            <Text style={styles.room} numberOfLines={1}>
              {config?.roomName || 'Daily'}
            </Text>
            {local?.info.isOwner ? <Text style={styles.host}>Host</Text> : null}
          </View>
          <View style={styles.metaRow}>
            <View style={[styles.dot, {backgroundColor: networkColor(network?.threshold)}]} />
            <Text style={styles.meta} numberOfLines={1}>
              {status === 'joining'
                ? 'Connecting'
                : `${elapsed ? `${elapsed} · ` : ''}${problem ?? networkLabel(network?.threshold)}`}
            </Text>
          </View>
          {showChips ? (
            <View style={styles.chips}>
              {recording ? <Chip label="REC" color="#FF453A" /> : null}
              {streaming ? <Chip label="LIVE" color="#FF9F0A" /> : null}
              {transcribing ? <Chip label="CC" color="rgba(255,255,255,0.16)" /> : null}
              {inputs.screenVideo.isEnabled ? <Chip label="SHARE" color="#1E6B45" /> : null}
            </View>
          ) : null}
        </View>
        <View style={styles.headerActions}>
          <IconButton
            icon={layout === 'speaker' ? 'grid-outline' : 'square-outline'}
            label={layout === 'speaker' ? 'Gallery layout' : 'Speaker layout'}
            onPress={() => setLayout(current => (current === 'speaker' ? 'grid' : 'speaker'))}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${peopleCount} people`}
            onPress={() => setSheet('people')}
            style={styles.peopleButton}>
            <Ionicons name="people" size={18} color={stage.text} />
            <Text style={styles.peopleCount}>{peopleCount}</Text>
          </Pressable>
          <IconButton icon="ellipsis-horizontal" label="Audio, video, and recording" onPress={() => setSheet('more')} />
        </View>
      </View>
      {caption ? (
        <View pointerEvents="none" style={[styles.caption, {bottom: insets.bottom + 92}]}>
          <Text style={styles.captionText}>{caption.text}</Text>
        </View>
      ) : null}
      {notice ? (
        <Pressable
          onPress={() => setNotice(null)}
          style={[styles.notice, {top: insets.top + 8}, notice.tone === 'error' ? styles.noticeError : styles.noticeInfo]}>
          <Text style={styles.noticeText}>{notice.text}</Text>
        </Pressable>
      ) : null}
      <View style={[styles.controls, {bottom: Math.max(insets.bottom, 10)}]}>
        <ControlBar
          client={client}
          chatAlert={unread && sheet !== 'chat'}
          leaving={status === 'leaving'}
          onChat={() => {
            setUnread(false);
            setSheet('chat');
          }}
          onLeave={onLeave}
          onError={failText}
        />
      </View>
      {status === 'leaving' ? (
        <View style={styles.leaving}>
          <ActivityIndicator color="#fff" />
          <Text style={styles.leavingText}>Leaving…</Text>
        </View>
      ) : null}
      {sheet === 'chat' ? (
        <ChatSheet
          visible
          messages={messages}
          draft={draft}
          recipient={recipient}
          onChangeDraft={setDraft}
          onClearRecipient={() => setRecipient(null)}
          onClose={() => setSheet(null)}
          onSend={send}
        />
      ) : null}
      {sheet === 'people' ? (
        <PeopleSheet
          client={client}
          visible
          pinnedId={pinnedId}
          levels={levels}
          onPin={id => {
            setPinnedId(id);
            setLayout('speaker');
            setSheet(null);
          }}
          onMessage={person => {
            setRecipient(person);
            setUnread(false);
            setSheet('chat');
          }}
          onClose={() => setSheet(null)}
          onError={failText}
        />
      ) : null}
      {sheet === 'more' ? (
        <MoreSheet
          client={client}
          visible
          onClose={() => setSheet(null)}
          onError={failText}
          activity={{
            recording,
            recordingId,
            streaming,
            streamId,
            transcribing,
            capture: featured.person
              ? {
                  participantId: featured.person.id,
                  videoSource: featured.presentation ? 'screenVideo' : 'camera',
                }
              : null,
            patternOn: pattern.on,
            patternBusy: pattern.busy,
            onPattern: pattern.setEnabled,
            link,
          }}
        />
      ) : null}
    </View>
  );
}

function useAudioLevels(client: CallClient, active: boolean): {[id: string]: number} {
  const [levels, setLevels] = useState<{[id: string]: number}>({});
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    let cancelled = false;
    void client.startLocalAudioLevelObserver(200).catch(() => undefined);
    void client.startRemoteParticipantsAudioLevelObserver(200).catch(() => undefined);
    const id = setInterval(() => {
      if (cancelled) {
        return;
      }
      const localId = client.participants().local?.id;
      const next: {[id: string]: number} = {...client.remoteParticipantsAudioLevel()};
      if (localId) {
        next[localId] = client.localAudioLevel();
      }
      setLevels(current => (sameLevels(current, next) ? current : next));
    }, 120);
    return () => {
      cancelled = true;
      clearInterval(id);
      void client.stopLocalAudioLevelObserver().catch(() => undefined);
      void client.stopRemoteParticipantsAudioLevelObserver().catch(() => undefined);
    };
  }, [active, client]);
  return levels;
}

function sameLevels(left: {[id: string]: number}, right: {[id: string]: number}): boolean {
  const leftIds = Object.keys(left);
  const rightIds = Object.keys(right);
  return leftIds.length === rightIds.length && rightIds.every(id => left[id] === right[id]);
}

function trim(lines: ChatLine[]): ChatLine[] {
  return lines.length > 200 ? lines.slice(lines.length - 200) : lines;
}

function IconButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}): React.ReactElement {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.iconButton}>
      <Ionicons name={icon} size={20} color={stage.text} />
    </Pressable>
  );
}

function Chip({label, color}: {label: string; color: string}): React.ReactElement {
  return (
    <View style={[styles.chip, {backgroundColor: color}]}>
      <Text style={styles.chipText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: stage.bg},
  header: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  headerText: {flex: 1, gap: 4},
  titleRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  room: {color: stage.text, fontSize: 17, fontWeight: '700', letterSpacing: -0.2, flexShrink: 1},
  host: {
    color: stage.ink,
    backgroundColor: stage.fill,
    overflow: 'hidden',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 11,
    fontWeight: '700',
  },
  metaRow: {flexDirection: 'row', alignItems: 'center', gap: 6},
  dot: {width: 7, height: 7, borderRadius: 4},
  meta: {color: 'rgba(247,245,242,0.86)', fontSize: 13, fontWeight: '600', flexShrink: 1},
  chips: {flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2},
  chip: {borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3},
  chipText: {color: '#fff', fontSize: 11, fontWeight: '800', letterSpacing: 0.6},
  headerActions: {flexDirection: 'row', alignItems: 'center', gap: 8},
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.38)',
    borderWidth: 1,
    borderColor: stage.line,
  },
  peopleButton: {
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.38)',
    borderWidth: 1,
    borderColor: stage.line,
  },
  peopleCount: {color: stage.text, fontWeight: '700', fontSize: 14},
  caption: {
    position: 'absolute',
    left: 28,
    right: 28,
    zIndex: 3,
    backgroundColor: 'rgba(0,0,0,0.62)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  captionText: {color: '#fff', textAlign: 'center', fontSize: 15, lineHeight: 20},
  notice: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 5,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  noticeError: {backgroundColor: '#3A1818'},
  noticeInfo: {backgroundColor: 'rgba(20,20,22,0.92)'},
  noticeText: {color: stage.text, fontSize: 14, lineHeight: 20},
  controls: {position: 'absolute', left: 0, right: 0, zIndex: 3},
  leavingText: {color: '#fff', fontWeight: '600'},
  leaving: {
    ...StyleSheet.absoluteFill,
    zIndex: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
});
