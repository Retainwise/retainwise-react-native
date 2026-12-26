import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { RetainwiseClient } from '../core/client';
import { ENDINGS, type SurveySession } from '../core/session';
import type { AnswerValue } from '../core/types';
import { openable, personal } from '../core/util';
import type { VoiceClip } from '../core/voice';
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

/** The retainwise mark (public/assets/brand/logo-mark.svg) in the brand blue, for the "Powered by" line: a small picture, so no SVG library is needed. */
const MARK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADQAAAAnBAMAAACyFHbtAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAhUExURShG6yhG6yhG6yhG6yhG6yhG6yhG6yhG6yhG6yhG6////4HbeEUAAAAKdFJOUwFao8sv2v6KIe18RjdfAAAAAWJLR0QKaND0VgAAAAd0SU1FB+oMGhMlI9WrdAIAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjYtMTItMjZUMTk6Mzc6MzUrMDA6MDBVAEZEAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI2LTEyLTI2VDE5OjM3OjM1KzAwOjAwJF3++AAAACh0RVh0ZGF0ZTp0aW1lc3RhbXAAMjAyNi0xMi0yNlQxOTozNzozNSswMDowMHNI3ycAAAD1SURBVDjLdZOxDsIgEEDPjdGYaMLm6KjGNB07+gVER4m9Szc/oaOzMZr+rfQoSFvupnKPB8cVAJJYbEGK1VEii5N5CGizMyRIWBWY301bMGiz0uemCsTcbhovPaKchFtlMKdpbCpGlJEsMJppG8TbgGgmYTmgiaZdxp3WI5pKTRuskdZLrg8B0VjCO4QFU62XcJ8gGkk8M6CoseSqSBClUv83VESDxhJX8be85iWuIrFY0//PFFGU6naCXN/WHccLIvKJ7gtPH21E9XlIjfrP6J29bsLdCMiCiEoR8SFyYYQiGEmvSBkLIipFdK1EdBCfuVqmox/5yorUbtxQlgAAAABJRU5ErkJggg==';

/**
 * One survey, one question at a time: the close button, the logo, the question, its controls, "2 of 5", the company's
 * privacy notice and the badge. Endings (thanks, redirect) close by themselves after 4 s and 1.2 s.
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

  const onAnswer = (v?: AnswerValue, clip?: VoiceClip | null) => {
    const r = client.answer(session, i, v, clip);
    if (r.next >= 0) setI(r.next);
  };

  const steps = session.steps;
  const step = steps > 1 && !ENDINGS.has(q.type) ? session.number(i) + ' ' + t.of + ' ' + steps : '';
  const text = personal(q.text, traits);
  const Body = BY_TYPE[q.type] || TextQuestion;
  const badge = typeof look.badge === 'string' && /^https:\/\//.test(look.badge) ? look.badge : null;
  const pv = look.privacy && typeof look.privacy.url === 'string' && /^https:\/\/[^\s"'<>\\]+$/i.test(look.privacy.url) && look.privacy.url.length <= 500 ? look.privacy : null;
  const pvText = pv && typeof pv.text === 'string' ? pv.text.trim().slice(0, 160) : '';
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
      {q.type === 'thanks' ? (
        <View testID="rw-tick" accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={st.tick}>
          <View style={st.tickMark} />
        </View>
      ) : null}
      <T theme={theme} ref={title} accessibilityRole="header" testID="rw-question" style={st.q}>{text}</T>
      {q.body ? <T theme={theme} style={[st.body, { color: theme.mu }]}>{personal(q.body, traits)}</T> : null}
      {q.type === 'thanks' && !q.body && t.sent ? <T theme={theme} testID="rw-sent" style={[st.body, { color: theme.mu }]}>{t.sent}</T> : null}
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
          voice={client.takesVoice}
          org={s.org}
          onAnswer={onAnswer}
        />
      )}
      {pv ? (
        <Pressable
          testID="rw-privacy"
          accessibilityRole="link"
          accessibilityLabel={(pvText ? pvText + ' ' : '') + t.privacy}
          onPress={() => { Linking.openURL(pv.url).catch(() => undefined); }}
          style={st.privacy}
        >
          <T theme={theme} style={{ color: theme.mu, fontSize: 12, lineHeight: 17 }}>
            {pvText ? pvText + ' ' : ''}<Text style={{ textDecorationLine: 'underline' }}>{t.privacy}</Text>
          </T>
        </Pressable>
      ) : null}
      {look.powered_by !== false || badge ? (
        <Pressable
          disabled={!badge}
          accessibilityRole={badge ? 'link' : 'text'}
          accessibilityLabel={t.by + ' retainwise'}
          onPress={() => { if (badge) Linking.openURL(badge).catch(() => undefined); }}
          style={[st.badge, badge ? { minHeight: TAP } : null]}
        >
          <T theme={theme} maxFontSizeMultiplier={1.4} style={{ color: theme.mu, fontSize: 11.5 }}>{t.by}</T>
          <Image accessible={false} source={{ uri: MARK }} style={st.mark} />
          <T theme={theme} maxFontSizeMultiplier={1.4} style={{ fontWeight: '600', color: theme.fg, fontSize: 11.5 }}>retainwise</T>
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
  privacy: { marginTop: 14, minHeight: TAP, justifyContent: 'center' },
  badge: { alignSelf: 'center', marginTop: 14, minHeight: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  mark: { width: 13, height: 10, marginHorizontal: 4 },
  tick: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#1F9D55', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  tickMark: { width: 11, height: 19, borderRightWidth: 4, borderBottomWidth: 4, borderColor: '#fff', transform: [{ translateY: -2 }, { rotate: '45deg' }] }
});
