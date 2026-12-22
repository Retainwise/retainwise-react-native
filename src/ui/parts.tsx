import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import type { Theme } from './theme';

/** Minimum tap target: 44 pt on iOS (Apple HIG), 48 dp on Android (Material). */
export const TAP = Platform.OS === 'android' ? 48 : 44;

/** Text in the survey's font and colour. Font scaling stays on; tight controls cap it so the layout holds. */
export const T = React.forwardRef<any, TextProps & { theme: Theme; style?: StyleProp<TextStyle> }>(function T({ theme, style, ...rest }, ref) {
  return <Text {...rest} ref={ref} style={[{ color: theme.fg, fontFamily: theme.fontFamily }, style]} />;
});

interface PrimaryProps {
  theme: Theme;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  role?: 'button' | 'link';
  testID?: string;
}

/** The brand-coloured action button (Next, Submit, a button question). */
export function Primary({ theme, label, onPress, disabled, role = 'button', testID }: PrimaryProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.primary,
        { backgroundColor: theme.c, borderRadius: theme.ri, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 }
      ]}
    >
      <T theme={theme} maxFontSizeMultiplier={1.6} style={[s.primaryText, { color: theme.on }]}>{label}</T>
    </Pressable>
  );
}

/** A quiet text button (Skip). */
export function Quiet({ theme, label, onPress, testID }: { theme: Theme; label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={s.quiet}>
      <T theme={theme} maxFontSizeMultiplier={1.6} style={{ color: theme.mu, fontSize: 14 }}>{label}</T>
    </Pressable>
  );
}

/** "2 of 5" on the left, the actions on the right. */
export function Footer({ theme, step, children }: { theme: Theme; step: string; children?: React.ReactNode }) {
  return (
    <View style={s.footer}>
      <T theme={theme} maxFontSizeMultiplier={1.4} style={{ color: theme.mu, fontSize: 12, fontVariant: ['tabular-nums'], flexShrink: 1 }}>{step}</T>
      <View style={s.actions}>{children}</View>
    </View>
  );
}

/** A bordered choice (single answer, multiple answers, yes/no). */
export function Choice({
  theme, selected, onPress, children, role, label, style, testID, checked
}: {
  theme: Theme; selected?: boolean; onPress: () => void; children: React.ReactNode; role: 'button' | 'radio' | 'checkbox';
  label: string; style?: StyleProp<ViewStyle>; testID?: string; checked?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={role === 'button' ? { selected: !!selected } : { checked: !!(checked ?? selected) }}
      onPress={onPress}
      style={({ pressed }) => [
        s.choice,
        {
          borderColor: selected || pressed ? theme.c : theme.ln,
          backgroundColor: selected ? theme.c : theme.bg,
          borderRadius: theme.ri
        },
        style
      ]}
    >
      {children}
    </Pressable>
  );
}

const s = StyleSheet.create({
  primary: { minHeight: TAP, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 15, fontWeight: '600' },
  quiet: { minHeight: TAP, paddingHorizontal: 8, justifyContent: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, gap: 10 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  choice: { minHeight: TAP, borderWidth: 1, justifyContent: 'center' }
});
