import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, priorityTone, radius } from './theme';

export function ActionButton({ label, onPress, secondary = false, disabled = false, busy = false }: {
  label: string; onPress: () => void; secondary?: boolean; disabled?: boolean; busy?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [styles.button, secondary && styles.secondary, pressed && styles.pressed, (disabled || busy) && styles.disabled]}>
      {busy ? <ActivityIndicator color={secondary ? colors.primary : '#FFFFFF'} /> :
        <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{label}</Text>}
    </Pressable>
  );
}

export function PriorityPill({ priority }: { priority?: string | null }) {
  const tone = priorityTone(priority);
  return <View style={[styles.pill, { backgroundColor: tone.bg }]}><Text style={[styles.pillText, { color: tone.fg }]}>{tone.label}</Text></View>;
}

export function StatusDot({ label, warning = false }: { label: string; warning?: boolean }) {
  return <View style={styles.status}><View style={[styles.dot, { backgroundColor: warning ? colors.amber : colors.green }]} /><Text style={styles.statusText}>{label}</Text></View>;
}

export function initials(name: string | null | undefined) {
  return (name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase() || '?';
}

const styles = StyleSheet.create({
  button: { minHeight: 54, paddingVertical: 14, paddingHorizontal: 13, borderRadius: radius.input, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  buttonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15, textAlign: 'center' },
  secondaryText: { color: colors.primaryDark },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.58 },
  pill: { borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 5, alignSelf: 'flex-start' },
  pillText: { fontSize: 12, fontWeight: '700' },
  status: { flexDirection: 'row', gap: 7, alignItems: 'center', flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { color: colors.muted, fontSize: 12, fontWeight: '600', flexShrink: 1 },
});

export function ChoiceRow({ options, value, onChange }: {
  options: { value: string; label: string }[]; value: string; onChange: (value: string) => void;
}) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
    {options.map(option => {
      const selected = value === option.value;
      return <Pressable key={option.value} accessibilityRole="button" accessibilityState={{ selected }}
        onPress={() => onChange(option.value)} style={{ paddingHorizontal: 12, paddingVertical: 10, minHeight: 44,
          justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: selected ? colors.primary : colors.border,
          backgroundColor: selected ? colors.primarySoft : colors.surface }}>
        <Text style={{ color: selected ? colors.primaryDark : colors.ink, fontSize: 13, fontWeight: selected ? '700' : '500' }}>{option.label}</Text>
      </Pressable>;
    })}
  </View>;
}
