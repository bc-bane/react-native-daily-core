import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {stage} from './theme';

export function Sheet({
  title,
  visible,
  onClose,
  header,
  scroll = false,
  children,
}: {
  title: string;
  visible: boolean;
  onClose: () => void;
  header?: React.ReactNode;
  scroll?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const insets = useSafeAreaInsets();
  const {height} = useWindowDimensions();
  const body = scroll ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{maxHeight: height * 0.64}}
      contentContainerStyle={styles.scroll}>
      {children}
    </ScrollView>
  ) : (
    children
  );
  return (
    <Modal
      animationType="slide"
      transparent
      statusBarTranslucent
      visible={visible}
      onRequestClose={onClose}>
      <View style={styles.dock}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.backdrop}
          onPress={onClose}
        />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.sheet, {paddingBottom: Math.max(insets.bottom, 16)}]}>
            <View style={styles.handle} />
            <View style={styles.titleRow}>
              <Text style={styles.title}>{title}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={onClose}
                hitSlop={8}
                style={styles.close}>
                <Ionicons name="close" size={18} color={stage.text} />
              </Pressable>
            </View>
            {header}
            {body}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  tone = 'dark',
}: {
  value: T;
  options: {value: T; label: string}[];
  onChange: (value: T) => void;
  tone?: 'dark' | 'light';
}): React.ReactElement {
  const light = tone === 'light';
  return (
    <View style={[styles.segment, light && styles.segmentLight]}>
      {options.map(option => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{selected}}
            onPress={() => onChange(option.value)}
            style={[styles.segmentItem, selected && (light ? styles.segmentOnLight : styles.segmentOn)]}>
            <Text
              numberOfLines={1}
              style={[
                styles.segmentLabel,
                light ? styles.segmentLabelLight : null,
                selected && (light ? styles.segmentLabelOnLight : styles.segmentLabelOn),
              ]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export function Hint({children}: {children: string}): React.ReactElement {
  return <Text style={styles.hint}>{children}</Text>;
}

export function SwitchRow({
  label,
  detail,
  value,
  disabled,
  onValueChange,
}: {
  label: string;
  detail?: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (value: boolean) => void;
}): React.ReactElement {
  return (
    <View style={[styles.rowCard, disabled && styles.disabled]}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        trackColor={{false: '#3A3F4A', true: stage.accent}}
        thumbColor="#fff"
      />
    </View>
  );
}

export function Choice({
  label,
  detail,
  selected,
  onPress,
}: {
  label: string;
  detail?: string;
  selected?: boolean;
  onPress: () => void;
}): React.ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{selected}}
      onPress={onPress}
      style={[styles.choice, selected && styles.choiceOn]}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {selected ? <Ionicons name="checkmark" size={18} color={stage.accent} /> : null}
    </Pressable>
  );
}

export function SolidButton({
  label,
  onPress,
  disabled,
  tone = 'primary',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'danger' | 'quiet';
}): React.ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({pressed}) => [
        styles.solid,
        tone === 'danger' && styles.solidDanger,
        tone === 'quiet' && styles.solidQuiet,
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
      ]}>
      <Text
        style={[
          styles.solidLabel,
          tone === 'primary' && styles.solidLabelInk,
          tone === 'danger' && styles.solidLabelDanger,
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  autoCapitalize = 'none',
}: {
  label?: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  autoCapitalize?: 'none' | 'sentences' | 'words';
}): React.ReactElement {
  return (
    <View style={styles.fieldWrap}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={stage.faint}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        keyboardAppearance="dark"
        style={styles.field}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {flex: 1, justifyContent: 'flex-end'},
  backdrop: {...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.55)'},
  sheet: {
    backgroundColor: stage.sheet,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 8,
    gap: 14,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  titleRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12},
  title: {flex: 1, color: stage.text, fontSize: 20, fontWeight: '700', letterSpacing: -0.3},
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  scroll: {gap: 18, paddingBottom: 8},
  segment: {
    flexDirection: 'row',
    backgroundColor: stage.card,
    borderRadius: 12,
    padding: 3,
    gap: 2,
  },
  segmentLight: {backgroundColor: '#E4DDD2'},
  segmentItem: {flex: 1, borderRadius: 9, paddingVertical: 8, alignItems: 'center', paddingHorizontal: 4},
  segmentOn: {backgroundColor: '#343A46'},
  segmentOnLight: {
    backgroundColor: '#fff',
    shadowColor: '#1A1612',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: {width: 0, height: 2},
  },
  segmentLabel: {color: stage.muted, fontSize: 13, fontWeight: '600'},
  segmentLabelLight: {color: '#6E675F'},
  segmentLabelOn: {color: stage.text},
  segmentLabelOnLight: {color: '#1A1612'},
  section: {gap: 8},
  sectionHead: {gap: 2, paddingHorizontal: 4},
  sectionTitle: {
    color: stage.faint,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  hint: {color: stage.muted, fontSize: 13, lineHeight: 18},
  rowCard: {
    backgroundColor: stage.card,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowText: {flex: 1, gap: 2},
  rowLabel: {color: stage.text, fontSize: 16, fontWeight: '600'},
  rowDetail: {color: stage.muted, fontSize: 13, lineHeight: 18},
  choice: {
    backgroundColor: stage.card,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  choiceOn: {backgroundColor: '#232A28'},
  solid: {
    backgroundColor: stage.fill,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  solidQuiet: {backgroundColor: stage.card},
  solidDanger: {backgroundColor: '#3A1818'},
  solidLabel: {color: stage.text, fontSize: 16, fontWeight: '700'},
  solidLabelInk: {color: stage.ink},
  solidLabelDanger: {color: '#FFD0CB'},
  pressed: {opacity: 0.82},
  disabled: {opacity: 0.4},
  fieldWrap: {gap: 6},
  fieldLabel: {color: stage.muted, fontSize: 13, fontWeight: '600'},
  field: {
    color: stage.text,
    backgroundColor: stage.card,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
});
