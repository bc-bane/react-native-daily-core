import React, {useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {
  VideoView,
  useActiveSpeaker,
  useInputs,
  useParticipants,
  useRemoteParticipants,
  type CallClient,
  type Participant,
} from 'react-native-daily-core';
import {errorText} from './format';
import {avatarColor, stage} from './theme';

export type StageLayout = 'speaker' | 'grid';

const SPEAKING = 0.08;

export function selectFeatured(
  local: Participant | null,
  remotes: Participant[],
  activeSpeakerId: string | null,
  pinnedId: string | null,
): {person: Participant | null; presentation: boolean} {
  const presenting = remotes.find(person => person.media?.screenVideo.state === 'playable') ?? null;
  if (presenting) {
    return {person: presenting, presentation: true};
  }
  if (pinnedId) {
    if (local?.id === pinnedId) {
      return {person: local, presentation: false};
    }
    const pinned = remotes.find(person => person.id === pinnedId);
    if (pinned) {
      return {person: pinned, presentation: false};
    }
  }
  const speaking = activeSpeakerId
    ? remotes.find(person => person.id === activeSpeakerId) ?? null
    : null;
  return {person: speaking ?? remotes[0] ?? local, presentation: false};
}

export function Stage({
  client,
  layout,
  pinnedId,
  onPin,
  onChangeLayout,
  levels,
  topChrome,
  bottomChrome,
  joined,
  patternOn,
  onError,
}: {
  client: CallClient;
  layout: StageLayout;
  pinnedId: string | null;
  onPin: (id: string | null) => void;
  onChangeLayout: (layout: StageLayout) => void;
  levels: {[id: string]: number};
  topChrome: number;
  bottomChrome: number;
  joined: boolean;
  patternOn: boolean;
  onError: (message: string) => void;
}): React.ReactElement {
  const {local} = useParticipants(client);
  const remotes = useRemoteParticipants(client);
  const speaker = useActiveSpeaker(client);
  const inputs = useInputs(client);
  const facing = inputs.camera.settings?.facingMode === 'environment' ? 'environment' : 'user';
  const {person, presentation} = selectFeatured(local, remotes, speaker?.id ?? null, pinnedId);
  const isSpeaking = (id: string) => id === speaker?.id || (levels[id] ?? 0) > SPEAKING;

  async function flip() {
    try {
      await client.updateInputs({
        camera: {facingMode: facing === 'user' ? 'environment' : 'user'},
      });
    } catch (caught) {
      onError(errorText(caught));
    }
  }

  const mirrorLocal = facing === 'user';
  const everyone = local ? [...remotes, local] : remotes;

  if (layout === 'grid') {
    return (
      <Grid
        client={client}
        people={everyone}
        pinnedId={pinnedId}
        mirrorLocal={mirrorLocal}
        isSpeaking={isSpeaking}
        topChrome={topChrome}
        bottomChrome={bottomChrome}
        onPress={id => {
          onPin(id);
          onChangeLayout('speaker');
        }}
      />
    );
  }

  const others = person ? everyone.filter(item => item.id !== person.id) : [];
  const pip = others.length === 1 ? others[0] : null;
  const strip = pip ? [] : others;

  return (
    <View style={styles.stage}>
      {person ? (
        <View style={StyleSheet.absoluteFill}>
          <PersonTile
            client={client}
            person={person}
            fill
            source={presentation ? 'screen' : 'camera'}
            mirror={mirrorLocal && person.info.isLocal && !presentation}
            speaking={isSpeaking(person.id)}
            pinned={pinnedId === person.id}
            showName={false}
            showFlip={person.info.isLocal && !presentation}
            flipBottom={bottomChrome}
            onFlip={() => void flip()}
            onPress={() => onPin(pinnedId === person.id ? null : person.id)}
          />
        </View>
      ) : (
        <View style={styles.center}>
          <Text style={styles.waiting}>{joined ? 'Waiting for others' : ''}</Text>
        </View>
      )}
      <Scrim edge="top" />
      <Scrim edge="bottom" />
      {strip.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[styles.strip, {top: topChrome}]}
          contentContainerStyle={styles.stripContent}>
          {strip.map(item => (
            <View key={item.id} style={styles.stripItem}>
              <PersonTile
                client={client}
                person={item}
                source={item.media?.screenVideo.state === 'playable' && !item.info.isLocal ? 'screen' : 'camera'}
                mirror={mirrorLocal && item.info.isLocal}
                speaking={isSpeaking(item.id)}
                pinned={pinnedId === item.id}
                showName
                onPress={() => onPin(item.id)}
              />
            </View>
          ))}
        </ScrollView>
      ) : null}
      {pip ? (
        <View style={[styles.pipShadow, {top: topChrome}]}>
          <View style={styles.pip}>
            <PersonTile
              client={client}
              person={pip}
              source="camera"
              mirror={mirrorLocal && pip.info.isLocal}
              speaking={isSpeaking(pip.id)}
              pinned={false}
              showName={false}
              showFlip={pip.info.isLocal}
              onFlip={() => void flip()}
              onPress={() => onPin(pip.id)}
            />
          </View>
        </View>
      ) : null}
      {person ? (
        <View pointerEvents="box-none" style={[styles.namePlate, {bottom: bottomChrome}]}>
          <View style={styles.nameRow}>
            {isSpeaking(person.id) ? <View style={styles.liveDot} /> : null}
            {person.media?.microphone.state === 'off' || person.media?.microphone.state === 'blocked' ? (
              <Ionicons name="mic-off" size={13} color="#fff" />
            ) : null}
            {pinnedId === person.id ? <Ionicons name="pin" size={12} color="#fff" /> : null}
            <Text style={styles.nameText} numberOfLines={1}>
              {presentation ? `${label(person)} is presenting` : label(person)}
            </Text>
          </View>
          {joined && remotes.length === 0 ? <Text style={styles.alone}>Waiting for others</Text> : null}
        </View>
      ) : null}
      {patternOn && local ? (
        <View style={[styles.pattern, {bottom: bottomChrome + 78}]}>
          <VideoView
            client={client}
            participantId={local.id}
            videoSource="pattern"
            objectFit="contain"
            style={StyleSheet.absoluteFill}
          />
          <Text style={styles.patternLabel}>Pattern</Text>
        </View>
      ) : null}
    </View>
  );
}

function Grid({
  client,
  people,
  pinnedId,
  mirrorLocal,
  isSpeaking,
  topChrome,
  bottomChrome,
  onPress,
}: {
  client: CallClient;
  people: Participant[];
  pinnedId: string | null;
  mirrorLocal: boolean;
  isSpeaking: (id: string) => boolean;
  topChrome: number;
  bottomChrome: number;
  onPress: (id: string) => void;
}): React.ReactElement {
  const [width, setWidth] = useState(0);
  const columns = people.length <= 2 ? 1 : 2;
  const gap = 8;
  const inner = Math.max(0, width - 20);
  const tileWidth = inner <= gap ? 0 : (inner - gap * (columns - 1)) / columns;
  const rows: Participant[][] = [];
  for (let index = 0; index < people.length; index += columns) {
    rows.push(people.slice(index, index + columns));
  }
  const scroll = people.length > 4;
  return (
    <View
      style={[styles.grid, {paddingTop: topChrome, paddingBottom: bottomChrome}]}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      {scroll ? (
        <ScrollView contentContainerStyle={styles.gridScroll}>
          {people.map(person => (
            <View key={person.id} style={{width: tileWidth, height: tileWidth * 1.2}}>
              <GridTile
                client={client}
                person={person}
                mirrorLocal={mirrorLocal}
                speaking={isSpeaking(person.id)}
                pinned={pinnedId === person.id}
                onPress={() => onPress(person.id)}
              />
            </View>
          ))}
        </ScrollView>
      ) : (
        rows.map(row => (
          <View key={row.map(person => person.id).join('-')} style={[styles.gridRow, {gap}]}>
            {row.map(person => (
              <View key={person.id} style={{width: tileWidth, height: '100%'}}>
                <GridTile
                  client={client}
                  person={person}
                  mirrorLocal={mirrorLocal}
                  speaking={isSpeaking(person.id)}
                  pinned={pinnedId === person.id}
                  onPress={() => onPress(person.id)}
                />
              </View>
            ))}
          </View>
        ))
      )}
    </View>
  );
}

function GridTile({
  client,
  person,
  mirrorLocal,
  speaking,
  pinned,
  onPress,
}: {
  client: CallClient;
  person: Participant;
  mirrorLocal: boolean;
  speaking: boolean;
  pinned: boolean;
  onPress: () => void;
}): React.ReactElement {
  const sharing = person.media?.screenVideo.state === 'playable' && !person.info.isLocal;
  return (
    <PersonTile
      client={client}
      person={person}
      source={sharing ? 'screen' : 'camera'}
      mirror={mirrorLocal && person.info.isLocal && !sharing}
      speaking={speaking}
      pinned={pinned}
      showName
      onPress={onPress}
    />
  );
}

function PersonTile({
  client,
  person,
  source,
  mirror,
  speaking,
  pinned,
  showName,
  showFlip,
  fill,
  flipBottom,
  onFlip,
  onPress,
}: {
  client: CallClient;
  person: Participant;
  source: 'camera' | 'screen';
  mirror: boolean;
  speaking: boolean;
  pinned: boolean;
  showName: boolean;
  showFlip?: boolean;
  fill?: boolean;
  flipBottom?: number;
  onFlip?: () => void;
  onPress: () => void;
}): React.ReactElement {
  const media = source === 'screen' ? person.media?.screenVideo : person.media?.camera;
  const visible =
    source === 'screen'
      ? media?.state === 'playable'
      : media?.state === 'playable' || media?.state === 'loading' || media?.state === 'interrupted';
  const hint =
    media?.state === 'blocked' ? 'Camera blocked' : media?.state === 'interrupted' ? 'Reconnecting' : null;
  const micOff = person.media?.microphone.state === 'off' || person.media?.microphone.state === 'blocked';
  return (
    <View style={[styles.tile, fill ? styles.fill : styles.rounded, speaking && !fill && styles.speaking]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label(person)}
        onPress={onPress}
        style={styles.tilePress}>
        {visible ? (
          <VideoView
            client={client}
            participantId={person.id}
            videoSource={source === 'screen' ? 'screenVideo' : 'camera'}
            mirror={mirror}
            objectFit={source === 'screen' ? 'contain' : 'cover'}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View style={[styles.placeholder, {backgroundColor: avatarColor(person.info.userName || person.id)}]}>
            <Text style={[styles.initial, fill && styles.initialLarge]}>{initial(person)}</Text>
            {hint ? <Text style={styles.hint}>{hint}</Text> : null}
          </View>
        )}
        {showName ? (
          <View style={styles.tileName}>
            {micOff ? <Ionicons name="mic-off" size={11} color="#fff" /> : null}
            {pinned ? <Ionicons name="pin" size={11} color="#fff" /> : null}
            <Text style={styles.tileNameText} numberOfLines={1}>
              {label(person)}
            </Text>
          </View>
        ) : null}
      </Pressable>
      {showFlip && onFlip ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Flip camera"
          onPress={onFlip}
          style={[styles.flip, fill && flipBottom != null && {bottom: flipBottom, right: 16}]}>
          <Ionicons name="camera-reverse" size={16} color="#fff" />
        </Pressable>
      ) : null}
    </View>
  );
}

function Scrim({edge}: {edge: 'top' | 'bottom'}): React.ReactElement {
  const bands =
    edge === 'top'
      ? ['rgba(0,0,0,0.62)', 'rgba(0,0,0,0.28)', 'rgba(0,0,0,0)']
      : ['rgba(0,0,0,0)', 'rgba(0,0,0,0.32)', 'rgba(0,0,0,0.72)'];
  return (
    <View pointerEvents="none" style={[styles.scrim, edge === 'top' ? styles.scrimTop : styles.scrimBottom]}>
      {bands.map((color, index) => (
        <View key={`${edge}-${index}`} style={{flex: 1, backgroundColor: color}} />
      ))}
    </View>
  );
}

function label(person: Participant): string {
  if (person.info.isLocal) {
    return 'You';
  }
  return person.info.userName || 'Guest';
}

function initial(person: Participant): string {
  const source = person.info.userName || (person.info.isLocal ? 'You' : 'Guest');
  return (source.trim()[0] || '?').toUpperCase();
}

const styles = StyleSheet.create({
  stage: {flex: 1, backgroundColor: stage.bg},
  center: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  waiting: {color: stage.muted, fontSize: 16},
  tile: {flex: 1, backgroundColor: '#101114', overflow: 'hidden'},
  fill: {borderRadius: 0},
  rounded: {borderRadius: 18, borderWidth: 2, borderColor: 'transparent'},
  speaking: {borderColor: stage.accent},
  tilePress: {flex: 1},
  placeholder: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6},
  initial: {color: '#fff', fontSize: 28, fontWeight: '700'},
  initialLarge: {fontSize: 64},
  hint: {color: 'rgba(255,255,255,0.8)', fontSize: 13},
  tileName: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    maxWidth: '88%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  tileNameText: {color: '#fff', fontSize: 12, fontWeight: '600', flexShrink: 1},
  flip: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrim: {position: 'absolute', left: 0, right: 0},
  scrimTop: {top: 0, height: 168},
  scrimBottom: {bottom: 0, height: 230},
  strip: {position: 'absolute', left: 0, right: 0, height: 132, zIndex: 2},
  stripContent: {paddingHorizontal: 12, gap: 8},
  stripItem: {width: 96, height: 124},
  pipShadow: {
    position: 'absolute',
    right: 14,
    width: 108,
    height: 162,
    zIndex: 3,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 16,
    shadowOffset: {width: 0, height: 8},
    elevation: 8,
  },
  pip: {
    flex: 1,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  namePlate: {position: 'absolute', left: 16, right: 120, zIndex: 2, gap: 4},
  nameRow: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: '100%',
  },
  nameText: {color: '#fff', fontSize: 14, fontWeight: '700', flexShrink: 1},
  liveDot: {width: 8, height: 8, borderRadius: 4, backgroundColor: stage.accent},
  alone: {color: 'rgba(255,255,255,0.8)', fontSize: 13, marginLeft: 4},
  pattern: {
    position: 'absolute',
    left: 16,
    width: 132,
    height: 74,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#000',
    zIndex: 3,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  patternLabel: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.45)',
    overflow: 'hidden',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  grid: {flex: 1, backgroundColor: stage.bg, paddingHorizontal: 10, gap: 8},
  gridRow: {flex: 1, flexDirection: 'row', justifyContent: 'center'},
  gridScroll: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8},
});
