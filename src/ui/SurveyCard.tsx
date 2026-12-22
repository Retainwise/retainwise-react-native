import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { RetainwiseClient } from '../core/client';
import { ENDINGS, type SurveySession } from '../core/session';
import type { AnswerValue } from '../core/types';
import { openable, personal } from '../core/util';
import { T, TAP } from './parts';
import {
  ButtonQuestion, ContactQuestion, MessageImage, MessageQuestion, MultiQuestion, ScaleQuestion, SingleQuestion, StarsQuestion,
  TextQuestion, YesNoQuestion, type QuestionProps
} from './questions';
import type { Theme } from './theme';

const BY_TYPE: Record<string, React.ComponentType<QuestionProps>> = {
  nps: ScaleQuestion, rating: ScaleQuestion, ces: ScaleQuestion, stars: StarsQuestion, single: SingleQuestion, multi: MultiQuestion,
  yesno: YesNoQuestion, text: TextQuestion, contact: ContactQuestion, message: MessageQuestion, button: ButtonQuestion
};

/** Move the screen reader to the new question's title. */
function focus(ref: React.RefObject<any>) {
  setTimeout(() => {
    try {
      const node = ref.current;
      if (!node) return;
      const anyInfo = AccessibilityInfo as any;
      if (typeof anyInfo.sendAccessibilityEvent === 'function') { anyInfo.sendAccessibilityEvent(node, 'focus'); return; }
      const tag = findNodeHandle(node as any);
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    } catch (e) { /* ignore */ }
  }, 120);
}

/**
 * One survey, one question at a time: the close button, the logo, the question, its controls, "2 of 5" and the
 * badge. Endings (thanks, redirect) close by themselves after 4 s and 1.2 s.
 */
export function SurveyCard({ session, client, theme }: { session: SurveySession; client: RetainwiseClient; theme: Theme }) {
  const [i, setI] = useState(() => session.first());
  const title = useRef<any>(null);
  const s = session.survey;
  const t = session.strings;
  const look = s.appearance || {};
  const traits = session.personalTraits;
  const q = session.questions[i];

  useEffect(() => {
    if (!q) return;
    focus(title);
    if (!ENDINGS.has(q.type)) return;
    client.thanks(session);
    const ms = q.type === 'redirect' ? 1200 : 4000;
    const timer = setTimeout(() => {
      if (q.type === 'redirect' && !session.preview && openable(q.url)) Linking.openURL(q.url).catch(() => undefined);
      client.closeSurvey(true, session);
    }, ms);
    return () => clearTimeout(timer);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!q) return null;

  const onAnswer = (v?: AnswerValue) => {
    const r = client.answer(session, i, v);
    if (r.next >= 0) setI(r.next);
  };

  const steps = session.steps;
  const step = steps > 1 && !ENDINGS.has(q.type) ? session.number(i) + ' ' + t.of + ' ' + steps : '';
  const text = personal(q.text, traits);
  const Body = BY_TYPE[q.type] || TextQuestion;
  const badge = typeof look.badge === 'string' && /^https:\/\//.test(look.badge) ? look.badge : null;
  const logo = typeof look.logo === 'string' && /^[0-9a-f-]{36}$/.test(look.logo) ? client.apiHost + '/media/' + look.logo : null;

  return (
    <View testID="rw-card">
      <Pressable
        testID="rw-close"
        accessibilityRole="button"
        accessibilityLabel={t.close}
        onPress={() => client.dismiss(session)}
        hitSlop={4}
        style={({ pressed }) => [st.close, pressed && { backgroundColor: theme.sub }]}
      >
        <T theme={theme} maxFontSizeMultiplier={1} style={{ color: theme.mu, fontSize: 18, lineHeight: 20 }}>{'✕'}</T>
      </Pressable>
      {logo ? <Image accessible={false} source={{ uri: logo }} resizeMode="contain" style={st.logo} /> : null}
      {q.type === 'message' && q.image && !ENDINGS.has(q.type) ? <MessageImage id={q.image} apiHost={client.apiHost} theme={theme} /> : null}
      <T theme={theme} ref={title} accessibilityRole="header" testID="rw-question" style={st.q}>{text}</T>
      {q.body ? <T theme={theme} style={[st.body, { color: theme.mu }]}>{personal(q.body, traits)}</T> : null}
      {ENDINGS.has(q.type) ? null : (
        <Body
          key={q.id + ':' + i}
          q={q}
          theme={theme}
          t={t}
          step={step}
          last={session.isLast(i)}
          label={text}
          traits={traits}
          apiHost={client.apiHost}
          voice={client.voiceNotes}
          org={s.org}
          onAnswer={onAnswer}
        />
      )}
      {look.powered_by !== false || badge ? (
        <Pressable
          disabled={!badge}
          accessibilityRole={badge ? 'link' : 'text'}
          accessibilityLabel={t.by + ' retainwise'}
          onPress={() => { if (badge) Linking.openURL(badge).catch(() => undefined); }}
          style={[st.badge, badge ? { minHeight: TAP } : null]}
        >
          <T theme={theme} maxFontSizeMultiplier={1.4} style={{ color: theme.mu, fontSize: 11.5 }}>
            {t.by + ' '}<Text style={{ fontWeight: '600', color: theme.fg }}>retainwise</Text>
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  close: { position: 'absolute', top: -8, right: -8, width: TAP, height: TAP, borderRadius: 8, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  logo: { height: 28, width: 140, marginBottom: 12, alignSelf: 'flex-start' },
  q: { fontSize: 17, fontWeight: '600', lineHeight: 23, paddingRight: 36, marginBottom: 14 },
  body: { fontSize: 14.5, lineHeight: 20, marginTop: -8, marginBottom: 12 },
  badge: { alignSelf: 'center', marginTop: 14, minHeight: 24, justifyContent: 'center' }
});
