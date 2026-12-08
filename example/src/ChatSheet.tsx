import React, {useEffect, useRef, useState} from 'react';
import {FlatList, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {errorText} from './format';
import {Sheet} from './ui';
import {stage} from './theme';

export type ChatLine = {
  id: string;
  name: string;
  text: string;
  mine: boolean;
  system?: boolean;
};

export function ChatSheet({
  visible,
  messages,
  draft,
  recipient,
  onChangeDraft,
  onClearRecipient,
  onClose,
  onSend,
}: {
  visible: boolean;
  messages: ChatLine[];
  draft: string;
  recipient: {id: string; name: string} | null;
  onChangeDraft: (value: string) => void;
  onClearRecipient: () => void;
  onClose: () => void;
  onSend: (text: string) => Promise<void>;
}): React.ReactElement {
  const {height} = useWindowDimensions();
  const [error, setError] = useState<string | null>(null);
  const list = useRef<FlatList<ChatLine>>(null);

  useEffect(() => {
    if (messages.length > 0) {
      list.current?.scrollToEnd({animated: true});
    }
  }, [messages.length]);

  const canSend = draft.trim().length > 0;
  return (
    <Sheet
      title="Chat"
      visible={visible}
      onClose={onClose}
      header={
        recipient ? (
          <View style={styles.recipient}>
            <Text style={styles.recipientText}>To {recipient.name}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Message everyone" onPress={onClearRecipient}>
              <Text style={styles.recipientClear}>Everyone</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={styles.subtitle}>Messages stay in this call.</Text>
        )
      }>
      <View style={{height: height * 0.42}}>
        <FlatList
          ref={list}
          style={styles.messages}
          data={messages}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="chatbubble-ellipses-outline" size={28} color={stage.faint} />
              <Text style={styles.emptyText}>Say hello when someone joins.</Text>
            </View>
          }
          renderItem={({item}) => <Bubble line={item} />}
        />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.composer}>
        <TextInput
          value={draft}
          onChangeText={onChangeDraft}
          placeholder={recipient ? `Message ${recipient.name}` : 'Message everyone'}
          placeholderTextColor={stage.faint}
          keyboardAppearance="dark"
          style={styles.input}
          maxLength={2000}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          disabled={!canSend}
          onPress={() => {
            const text = draft.trim();
            if (!text) {
              return;
            }
            void (async () => {
              try {
                await onSend(text);
                onChangeDraft('');
                setError(null);
              } catch (caught) {
                setError(errorText(caught));
              }
            })();
          }}
          style={[styles.send, !canSend && styles.sendOff]}>
          <Ionicons name="arrow-up" size={18} color={stage.ink} />
        </Pressable>
      </View>
    </Sheet>
  );
}

function Bubble({line}: {line: ChatLine}): React.ReactElement {
  if (line.system) {
    return <Text style={styles.system}>{line.text}</Text>;
  }
  return (
    <View style={[styles.bubbleWrap, line.mine && styles.bubbleWrapMine]}>
      {line.mine ? null : <Text style={styles.name}>{line.name}</Text>}
      <View style={[styles.bubble, line.mine ? styles.mine : styles.theirs]}>
        <Text style={[styles.body, line.mine && styles.bodyMine]}>{line.text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  subtitle: {color: stage.muted, fontSize: 13},
  recipient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: stage.card,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  recipientText: {color: stage.text, fontWeight: '600'},
  recipientClear: {color: stage.accent, fontWeight: '700'},
  list: {gap: 10, paddingVertical: 4, flexGrow: 1},
  messages: {flex: 1},
  empty: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 48},
  emptyText: {color: stage.muted, fontSize: 15},
  bubbleWrap: {alignItems: 'flex-start', gap: 4, maxWidth: '86%'},
  bubbleWrapMine: {alignSelf: 'flex-end', alignItems: 'flex-end'},
  name: {color: stage.muted, fontSize: 12, fontWeight: '600', marginLeft: 4},
  bubble: {borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10},
  theirs: {backgroundColor: stage.card, borderTopLeftRadius: 6},
  mine: {backgroundColor: stage.fill, borderTopRightRadius: 6},
  body: {color: stage.text, fontSize: 16, lineHeight: 21},
  bodyMine: {color: stage.ink},
  system: {color: stage.muted, textAlign: 'center', fontSize: 13, paddingVertical: 4},
  error: {color: '#FFD0CB', fontSize: 13},
  composer: {flexDirection: 'row', alignItems: 'flex-end', gap: 8},
  input: {
    flex: 1,
    color: stage.text,
    backgroundColor: stage.card,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    maxHeight: 100,
  },
  send: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: stage.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendOff: {opacity: 0.35},
});
