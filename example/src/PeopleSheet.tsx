import React, {useState} from 'react';
import {Alert, Pressable, StyleSheet, Text, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {
  useParticipants,
  useRemoteParticipants,
  type CallClient,
  type Participant,
  type VideoQuality,
} from 'react-native-daily-core';
import {useClientSnapshot} from './clientState';
import {tryCall} from './format';
import {avatarColor, stage} from './theme';
import {Section, Segmented, Sheet} from './ui';

type ReceiveChoice = 'off' | VideoQuality;

export function PeopleSheet({
  client,
  visible,
  pinnedId,
  levels,
  onPin,
  onMessage,
  onClose,
  onError,
}: {
  client: CallClient;
  visible: boolean;
  pinnedId: string | null;
  levels: {[id: string]: number};
  onPin: (id: string) => void;
  onMessage: (person: {id: string; name: string}) => void;
  onClose: () => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const {local} = useParticipants(client);
  const remotes = useRemoteParticipants(client);
  const counts = useClientSnapshot(client, call => call.participantCounts());
  const config = useClientSnapshot(client, call => call.callConfiguration());
  const [receive, setReceive] = useState<ReceiveChoice>('high');
  const admin = config?.permissionsOnJoin.canAdmin ?? [];
  const canModerate = Boolean(local?.info.isOwner || admin.includes('participants'));
  const people = local ? [local, ...remotes] : remotes;
  const present = Math.max(counts.present, people.length);

  async function setEveryone(choice: ReceiveChoice) {
    await Promise.all(
      remotes.map(person =>
        client.setSubscriptionState(person.id, {
          camera:
            choice === 'off'
              ? 'unsubscribed'
              : {subscriptionState: 'subscribed', receiveSettings: {maxQuality: choice}},
        }),
      ),
    );
    setReceive(choice);
  }

  return (
    <Sheet
      title="People"
      visible={visible}
      onClose={onClose}
      scroll
      header={
        <Text style={styles.count}>
          {present} in this room{counts.hidden > 0 ? ` · ${counts.hidden} hidden` : ''}
        </Text>
      }>
      {remotes.length > 0 ? (
        <Section
          title="Camera quality"
          hint="This is what you download. It does not change what other people send.">
          <Segmented
            value={receive}
            onChange={choice => void tryCall(() => setEveryone(choice), onError)}
            options={[
              {value: 'high', label: 'High'},
              {value: 'medium', label: 'Medium'},
              {value: 'low', label: 'Low'},
              {value: 'off', label: 'Off'},
            ]}
          />
        </Section>
      ) : (
        <Text style={styles.empty}>You’re the only person in this room.</Text>
      )}
      {people.map(person => (
        <PersonRow
          key={person.id}
          client={client}
          person={person}
          level={levels[person.id] ?? 0}
          pinned={pinnedId === person.id}
          canModerate={canModerate}
          onPin={() => onPin(person.id)}
          onMessage={() => onMessage({id: person.id, name: person.info.userName || 'Guest'})}
          onError={onError}
        />
      ))}
      <Text style={styles.note}>
        {canModerate
          ? 'Host actions mute or remove someone. Hiding a camera only affects you.'
          : 'Hiding a camera only stops you from receiving it.'}
      </Text>
    </Sheet>
  );
}

function PersonRow({
  client,
  person,
  level,
  pinned,
  canModerate,
  onPin,
  onMessage,
  onError,
}: {
  client: CallClient;
  person: Participant;
  level: number;
  pinned: boolean;
  canModerate: boolean;
  onPin: () => void;
  onMessage: () => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const name = person.info.isLocal ? 'You' : person.info.userName || 'Guest';
  const micOff = person.media?.microphone.state === 'off' || person.media?.microphone.state === 'blocked';
  const cameraOff = person.media?.camera.state === 'off' || person.media?.camera.state === 'blocked';
  const hidden = person.media?.camera.subscribed === 'unsubscribed';
  const remote = !person.info.isLocal;
  return (
    <View style={styles.card}>
      <View style={styles.identity}>
        <View style={[styles.avatar, {backgroundColor: avatarColor(person.info.userName || person.id)}]}>
          <Text style={styles.initial}>{(person.info.userName || name).slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={styles.identityText}>
          <View style={styles.nameLine}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            {person.info.isOwner ? <Text style={styles.badge}>Host</Text> : null}
            {pinned ? <Ionicons name="pin" size={12} color={stage.accent} /> : null}
          </View>
          <Text style={styles.meta}>
            {micOff ? 'Mic off' : 'Mic on'} · {cameraOff ? 'Camera off' : hidden ? 'Camera hidden' : 'Camera on'}
          </Text>
          <View style={styles.meter}>
            <View style={[styles.meterFill, {width: `${Math.min(100, Math.round(level * 100))}%`}]} />
          </View>
        </View>
      </View>
      <View style={styles.actions}>
        <Mini label={pinned ? 'Pinned' : 'Pin'} onPress={onPin} />
        {remote ? <Mini label="Message" onPress={onMessage} /> : null}
        {remote ? (
          <Mini
            label={hidden ? 'Show' : 'Hide'}
            onPress={() =>
              void tryCall(
                () =>
                  client.setSubscriptionState(person.id, {
                    camera: hidden
                      ? {subscriptionState: 'subscribed', receiveSettings: {maxQuality: 'high'}}
                      : 'unsubscribed',
                  }),
                onError,
              )
            }
          />
        ) : null}
        {remote && canModerate ? (
          <Mini
            label="Mute"
            disabled={micOff}
            onPress={() =>
              void tryCall(
                () => client.updateRemoteParticipants([{id: person.id, inputsEnabled: {microphone: false}}]),
                onError,
              )
            }
          />
        ) : null}
        {remote && canModerate ? (
          <Mini
            label="Stop video"
            disabled={cameraOff}
            onPress={() =>
              void tryCall(
                () => client.updateRemoteParticipants([{id: person.id, inputsEnabled: {camera: false}}]),
                onError,
              )
            }
          />
        ) : null}
        {remote && canModerate ? (
          <Mini
            label="Remove"
            danger
            onPress={() => {
              Alert.alert('Remove from call', `Remove ${name} from the room?`, [
                {text: 'Cancel', style: 'cancel'},
                {
                  text: 'Remove',
                  style: 'destructive',
                  onPress: () => void tryCall(() => client.ejectRemoteParticipants([person.id]), onError),
                },
              ]);
            }}
          />
        ) : null}
      </View>
    </View>
  );
}

function Mini({
  label,
  onPress,
  disabled,
  danger,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}): React.ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.mini, danger && styles.miniDanger, disabled && styles.disabled]}>
      <Text style={[styles.miniLabel, danger && styles.miniLabelDanger]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  count: {color: stage.muted, fontSize: 14},
  empty: {color: stage.muted, fontSize: 15, lineHeight: 21},
  note: {color: stage.faint, fontSize: 13, lineHeight: 18},
  card: {backgroundColor: stage.card, borderRadius: 18, padding: 12, gap: 12},
  identity: {flexDirection: 'row', gap: 12, alignItems: 'center'},
  avatar: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center'},
  initial: {color: '#fff', fontSize: 18, fontWeight: '700'},
  identityText: {flex: 1, gap: 4},
  nameLine: {flexDirection: 'row', alignItems: 'center', gap: 6},
  name: {color: stage.text, fontSize: 16, fontWeight: '700', flexShrink: 1},
  badge: {
    color: stage.ink,
    backgroundColor: stage.fill,
    overflow: 'hidden',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 11,
    fontWeight: '700',
  },
  meta: {color: stage.muted, fontSize: 13},
  meter: {height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden'},
  meterFill: {height: 3, backgroundColor: stage.accent},
  actions: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  mini: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  miniDanger: {backgroundColor: '#3A1818'},
  miniLabel: {color: stage.text, fontSize: 13, fontWeight: '700'},
  miniLabelDanger: {color: '#FFD0CB'},
  disabled: {opacity: 0.35},
});
