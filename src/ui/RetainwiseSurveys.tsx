import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, useColorScheme,
  useWindowDimensions, View
} from 'react-native';
import type { RetainwiseClient } from '../core/client';
import type { SurveySession } from '../core/session';
import { client as defaultClient } from '../Retainwise';
import { SurveyCard } from './SurveyCard';
import { themeFor } from './theme';

export interface RetainwiseSurveysProps {
  /**
   * Space under the bottom sheet for the home indicator / gesture bar. Default: a safe guess (34 pt on iPhones
   * without a home button, 16 elsewhere). Pass the bottom inset from react-native-safe-area-context if you use it.
   */
  bottomInset?: number;
  /** For tests: another client than the app's one. */
  client?: RetainwiseClient;
}

function guessInset(w: number, h: number): number {
  if (Platform.OS !== 'ios' || (Platform as any).isPad) return 16;
  return Math.max(w, h) >= 812 ? 34 : 16;
}

/**
 * Renders the survey retainwise decides to show, in a Modal: a bottom sheet, or a centred card for surveys whose
 * position is "modal". Mounted for you by <RetainwiseProvider>; mount it yourself (once, near the root) if you
 * use only the imperative API.
 */
export function RetainwiseSurveys({ bottomInset, client = defaultClient }: RetainwiseSurveysProps) {
  const [session, setSession] = useState<SurveySession | null>(null);
  useEffect(() => client.attach(setSession), [client]);
  if (!session) return null;
  return <SurveyModal key={session.responseId} session={session} client={client} bottomInset={bottomInset} />;
}

function SurveyModal({ session, client, bottomInset }: { session: SurveySession; client: RetainwiseClient; bottomInset?: number }) {
  const scheme = useColorScheme();
  const { width, height } = useWindowDimensions();
  const theme = themeFor(session.survey.appearance, scheme);
  const centred = theme.centred;
  const inset = bottomInset != null ? bottomInset : guessInset(width, height);
  const slide = useRef(new Animated.Value(centred ? 0 : 40)).current;
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let off = false;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (reduce) => {
        if (off) return;
        if (reduce) { slide.setValue(0); fade.setValue(1); return; }
        Animated.parallel([
          Animated.timing(slide, { toValue: 0, duration: 220, useNativeDriver: true }),
          Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true })
        ]).start();
      },
      () => { slide.setValue(0); fade.setValue(1); }
    );
    return () => { off = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cardWidth = centred ? Math.min(440, width - 24) : Math.min(width, 560);
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={() => client.dismiss(session)}
    >
      <View style={[StyleSheet.absoluteFill, { backgroundColor: centred ? 'rgba(11,13,18,0.45)' : 'rgba(11,13,18,0.25)' }]} importantForAccessibility="no" accessibilityElementsHidden />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[st.fill, centred ? st.centre : st.bottom]}
        pointerEvents="box-none"
      >
        <Animated.View
          accessibilityViewIsModal
          accessibilityLabel="Survey"
          style={[
            st.card,
            {
              width: cardWidth,
              maxHeight: height * (centred ? 0.85 : 0.9),
              backgroundColor: theme.bg,
              borderColor: theme.ln,
              opacity: fade,
              transform: [{ translateY: slide }]
            },
            centred
              ? { borderRadius: theme.r, borderWidth: 1 }
              : { borderTopLeftRadius: theme.r, borderTopRightRadius: theme.r, borderTopWidth: 1, paddingBottom: inset }
          ]}
        >
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={st.content}>
            <SurveyCard session={session} client={client} theme={theme} />
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1 },
  centre: { justifyContent: 'center', alignItems: 'center' },
  bottom: { justifyContent: 'flex-end', alignItems: 'center' },
  card: {
    overflow: 'hidden',
    shadowColor: '#0B0D12', shadowOpacity: 0.16, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 12
  },
  content: { padding: 20, paddingTop: 22 }
});
