import { useEffect, useRef, useState } from 'react';
import { Dimensions, Image, Linking, StyleSheet, TextInput, View, type KeyboardTypeOptions } from 'react-native';
import type { AnswerValue, ContactField, Question, Traits } from '../core/types';
import type { Strings } from '../core/strings';
import { EMAIL_RE, openable, personal, phoneOk, placeholder, voiceAnswer } from '../core/util';
import type { VoiceClip } from '../core/voice';
import { Choice, Footer, Primary, Quiet, T, TAP } from './parts';
import type { Theme } from './theme';
import { VoiceNote, voiceAvailable, type TakeClip, type VoiceState } from './voice';

export interface QuestionProps {
  q: Question;
  theme: Theme;
  t: Strings;
  /** "2 of 5", or '' for a one-question survey */
  step: string;
  /** Is this the last question (its button says Submit)? */
  last: boolean;
  /** The question text, for screen-reader labels of groups and fields */
  label: string;
  traits: Traits;
  apiHost: string;
  /** voice notes switched on for this app (configure({ voiceNotes: true })), and the server takes them */
  voice: boolean;
  org?: string;
  onAnswer: (value?: AnswerValue, clip?: VoiceClip | null) => void;
}

/** A short pause after a tap so the selection is seen before the next question (as in the widget). */
function useLater() {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (fn: () => void, ms: number) => {
    if (timer.current) return; // one answer per question
    timer.current = setTimeout(fn, ms);
  };
}

// ------------------------------------------------------------------ NPS, rating, CES

export function ScaleQuestion({ q, theme, step, label, onAnswer }: QuestionProps) {
  const lo = q.type === 'nps' ? 0 : 1;
  const hi = q.type === 'nps' ? 10 : q.type === 'ces' ? 7 : Math.max(3, Math.min(10, Number(q.scale) || 5));
  const values: number[] = [];
  for (let v = lo; v <= hi; v++) values.push(v);
  const [w, setW] = useState(() => Math.min(Dimensions.get('window').width, 560) - 40);
  const [picked, setPicked] = useState<number | null>(null);
  const later = useLater();
  const gap = 6;
  // Every button keeps a 44 pt target: when the row would be too tight (0-10 on a phone), it wraps into two rows.
  const fits = values.length * TAP + (values.length - 1) * gap <= w;
  const perRow = fits ? values.length : Math.ceil(values.length / 2);
  const bw = Math.max(TAP, Math.floor((w - (perRow - 1) * gap) / perRow));
  const rows = fits ? [values] : [values.slice(0, perRow), values.slice(perRow)];
  const pick = (v: number) => {
    if (picked !== null) return;
    setPicked(v);
    later(() => onAnswer(v), 160);
  };
  return (
    <View>
      <View testID="rw-scale" accessibilityRole="radiogroup" accessibilityLabel={label} onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ gap }}>
        {rows.map((row, ri) => (
          <View key={ri} style={[st.row, { gap }]}>
            {row.map((v) => {
              const end = q.labels && (v === lo ? q.labels.low : v === hi ? q.labels.high : '');
              return (
                <Choice
                  key={v}
                  testID={'rw-scale-' + v}
                  theme={theme}
                  role="radio"
                  label={end ? v + ', ' + end : String(v)}
                  selected={picked === v}
                  onPress={() => pick(v)}
                  style={{ width: bw, alignItems: 'center' }}
                >
                  <T theme={theme} maxFontSizeMultiplier={1.3} style={[st.scaleText, picked === v && { color: theme.on }]}>{v}</T>
                </Choice>
              );
            })}
          </View>
        ))}
      </View>
      {q.labels && (q.labels.low || q.labels.high) ? (
        <View style={st.ends} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <T theme={theme} style={st.endText}>{!fits ? lo + ' = ' : ''}{q.labels.low}</T>
          <T theme={theme} style={[st.endText, { textAlign: 'right' }]}>{!fits ? hi + ' = ' : ''}{q.labels.high}</T>
        </View>
      ) : null}
      <Footer theme={theme} step={step} />
    </View>
  );
}

// ------------------------------------------------------------------ five stars

export function StarsQuestion({ q, theme, t, step, last, label, onAnswer }: QuestionProps) {
  const [picked, setPicked] = useState(0);
  const later = useLater();
  return (
    <View>
      <View style={st.stars} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {[1, 2, 3, 4, 5].map((v) => (
          <Choice
            key={v}
            testID={'rw-star-' + v}
            theme={{ ...theme, ln: 'transparent', c: 'transparent' }}
            role="radio"
            label={v + ' ' + t.stars}
            checked={picked === v}
            onPress={() => { setPicked(v); later(() => onAnswer(v), 200); }}
            style={{ width: TAP, alignItems: 'center', borderWidth: 0, backgroundColor: 'transparent' }}
          >
            <T theme={theme} maxFontSizeMultiplier={1.2} style={{ fontSize: 30, color: v <= picked ? theme.c : theme.ln }}>{'★'}</T>
          </Choice>
        ))}
      </View>
      <Footer theme={theme} step={step}>
        <Primary theme={theme} testID="rw-next" label={last ? t.submit : t.next} disabled={q.required !== false && !picked} onPress={() => onAnswer(picked || undefined)} />
      </Footer>
    </View>
  );
}

// ------------------------------------------------------------------ one answer, yes/no

export function SingleQuestion({ q, theme, step, label, onAnswer }: QuestionProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const later = useLater();
  return (
    <View>
      <View style={st.list} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {(q.options || []).map((o) => (
          <Choice
            key={o.id}
            testID={'rw-option-' + o.id}
            theme={theme}
            role="radio"
            label={o.label}
            selected={picked === o.id}
            onPress={() => { if (picked) return; setPicked(o.id); later(() => onAnswer(o.id), 160); }}
            style={st.option}
          >
            <T theme={theme} style={[st.optionText, picked === o.id && { color: theme.on }]}>{o.label}</T>
          </Choice>
        ))}
      </View>
      <Footer theme={theme} step={step} />
    </View>
  );
}

export function YesNoQuestion({ q, theme, t, step, label, onAnswer }: QuestionProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const later = useLater();
  return (
    <View>
      <View style={st.yn} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {(['yes', 'no'] as const).map((y) => {
          const text = (q.labels && q.labels[y]) || t[y];
          return (
            <Choice
              key={y}
              testID={'rw-' + y}
              theme={theme}
              role="radio"
              label={text}
              selected={picked === y}
              onPress={() => { if (picked) return; setPicked(y); later(() => onAnswer(y), 160); }}
              style={{ flex: 1, alignItems: 'center' }}
            >
              <T theme={theme} style={[st.optionText, { fontWeight: '500' }, picked === y && { color: theme.on }]}>{text}</T>
            </Choice>
          );
        })}
      </View>
      <Footer theme={theme} step={step} />
    </View>
  );
}

// ------------------------------------------------------------------ several answers

export function MultiQuestion({ q, theme, t, step, label, onAnswer }: QuestionProps) {
  const [on, setOn] = useState<string[]>([]);
  const toggle = (id: string) => setOn((cur) => (cur.indexOf(id) > -1 ? cur.filter((x) => x !== id) : cur.concat(id)));
  const ordered = () => (q.options || []).map((o) => o.id).filter((id) => on.indexOf(id) > -1);
  return (
    <View>
      <View style={st.list} accessibilityLabel={label}>
        {(q.options || []).map((o) => {
          const checked = on.indexOf(o.id) > -1;
          return (
            <Choice key={o.id} testID={'rw-option-' + o.id} theme={theme} role="checkbox" label={o.label} checked={checked} onPress={() => toggle(o.id)} style={[st.option, st.check]}>
              <View style={[st.box, { borderColor: checked ? theme.c : theme.mu, backgroundColor: checked ? theme.c : 'transparent', borderRadius: Math.min(4, theme.ri) }]}>
                {checked ? <T theme={theme} maxFontSizeMultiplier={1} style={{ color: theme.on, fontSize: 12, fontWeight: '700' }}>{'✓'}</T> : null}
              </View>
              <T theme={theme} style={[st.optionText, { flex: 1 }]}>{o.label}</T>
            </Choice>
          );
        })}
      </View>
      <Footer theme={theme} step={step}>
        <Primary theme={theme} testID="rw-next" label={t.next} disabled={!!q.required && !on.length} onPress={() => onAnswer(ordered())} />
      </Footer>
    </View>
  );
}

// ------------------------------------------------------------------ open text (and voice notes)

export function TextQuestion({ q, theme, t, step, last, label, voice, org, onAnswer }: QuestionProps) {
  const [text, setText] = useState('');
  const [v, setV] = useState<VoiceState>({ has: false, recording: false, seconds: 0 });
  const take: TakeClip = useRef<(() => VoiceClip | null) | null>(null);
  const [withVoice] = useState(() => !!q.voice && voice && voiceAvailable()); // decided once: never pulled away mid-recording
  const disabled = v.recording || (!!q.required && !text.trim() && !v.has);
  return (
    <View>
      <TextInput
        testID="rw-text"
        accessibilityLabel={label}
        value={text}
        onChangeText={setText}
        placeholder={placeholder(q.placeholder, withVoice, t.type)}
        placeholderTextColor={theme.mu}
        multiline
        maxLength={5000}
        textAlignVertical="top"
        style={[st.input, st.textarea, { color: theme.fg, backgroundColor: theme.bg, borderColor: theme.ln, borderRadius: theme.ri, fontFamily: theme.fontFamily }]}
      />
      {withVoice ? <VoiceNote theme={theme} t={t} org={org} take={take} onChange={setV} /> : null}
      <Footer theme={theme} step={step}>
        <Primary
          theme={theme}
          testID="rw-next"
          label={last ? t.submit : t.next}
          disabled={disabled}
          onPress={() => onAnswer(v.has ? voiceAnswer(text, v.seconds) : text.trim().slice(0, 5000), v.has && take.current ? take.current() : null)}
        />
      </Footer>
    </View>
  );
}

// ------------------------------------------------------------------ contact details

const FIELD: Record<ContactField, { keyboard: KeyboardTypeOptions; auto: 'name' | 'email' | 'tel'; content: 'name' | 'emailAddress' | 'telephoneNumber'; max: number }> = {
  name: { keyboard: 'default', auto: 'name', content: 'name', max: 120 },
  email: { keyboard: 'email-address', auto: 'email', content: 'emailAddress', max: 200 },
  phone: { keyboard: 'phone-pad', auto: 'tel', content: 'telephoneNumber', max: 200 }
};

export function ContactQuestion({ q, theme, t, step, last, onAnswer }: QuestionProps) {
  const fields = (q.fields && q.fields.length ? q.fields : ['email']) as ContactField[];
  const [vals, setVals] = useState<Partial<Record<ContactField, string>>>({});
  const valid = (f: ContactField) => {
    const x = (vals[f] || '').trim();
    if (!x) return !q.required;
    return f === 'email' ? EMAIL_RE.test(x) : f === 'phone' ? phoneOk(x) : x.length <= 120;
  };
  const ok = fields.every(valid);
  const submit = () => {
    const out: Partial<Record<ContactField, string>> = {};
    for (const f of fields) { const x = (vals[f] || '').trim(); if (x) out[f] = x; }
    onAnswer(Object.keys(out).length ? out : undefined);
  };
  return (
    <View>
      {fields.map((f) => (
        <View key={f} style={st.field}>
          <T theme={theme} style={{ color: theme.mu, fontSize: 13 }} nativeID={'rw-label-' + f}>{t[f]}</T>
          <TextInput
            testID={'rw-field-' + f}
            accessibilityLabel={t[f]}
            accessibilityLabelledBy={'rw-label-' + f}
            value={vals[f] || ''}
            onChangeText={(x) => setVals((cur) => ({ ...cur, [f]: x }))}
            keyboardType={FIELD[f].keyboard}
            autoComplete={FIELD[f].auto}
            textContentType={FIELD[f].content}
            autoCapitalize={f === 'name' ? 'words' : 'none'}
            autoCorrect={false}
            maxLength={FIELD[f].max}
            style={[st.input, { color: theme.fg, backgroundColor: theme.bg, borderColor: theme.ln, borderRadius: theme.ri, fontFamily: theme.fontFamily }]}
          />
        </View>
      ))}
      {q.privacy ? <T theme={theme} style={{ color: theme.mu, fontSize: 12, marginTop: 2 }}>{q.privacy}</T> : null}
      <Footer theme={theme} step={step}>
        <Primary theme={theme} testID="rw-next" label={last ? t.submit : t.next} disabled={!ok} onPress={submit} />
      </Footer>
    </View>
  );
}

// ------------------------------------------------------------------ a panel to read, a button

export function MessageQuestion({ q, theme, t, step, onAnswer }: QuestionProps) {
  return (
    <Footer theme={theme} step={step}>
      <Primary theme={theme} testID="rw-next" label={q.label || t.next} onPress={() => onAnswer(undefined)} />
    </Footer>
  );
}

export function MessageImage({ id, apiHost, theme }: { id: string; apiHost: string; theme: Theme }) {
  const [ratio, setRatio] = useState(16 / 9);
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return (
    <Image
      accessible={false}
      source={{ uri: apiHost + '/media/' + id }}
      onLoad={(e: any) => { const s = e && e.nativeEvent && e.nativeEvent.source; if (s && s.width && s.height) setRatio(s.width / s.height); }}
      style={{ width: '100%', aspectRatio: ratio, borderRadius: theme.ri, marginBottom: 12 }}
      resizeMode="cover"
    />
  );
}

export function ButtonQuestion({ q, theme, t, step, traits, onAnswer }: QuestionProps) {
  const url = openable(q.url) ? q.url : null;
  return (
    <Footer theme={theme} step={step}>
      <Quiet theme={theme} testID="rw-skip" label={t.skip} onPress={() => onAnswer(undefined)} />
      <Primary
        theme={theme}
        testID="rw-button"
        role={url ? 'link' : 'button'}
        label={personal(q.label || t.next, traits)}
        onPress={() => {
          if (url) Linking.openURL(url).catch(() => undefined);
          onAnswer(true);
        }}
      />
    </Footer>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center' },
  scaleText: { fontSize: 15, fontWeight: '500', fontVariant: ['tabular-nums'] },
  ends: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8, gap: 12 },
  endText: { fontSize: 12, opacity: 0.75, flexShrink: 1 },
  stars: { flexDirection: 'row', gap: 2 },
  list: { gap: 8 },
  option: { paddingHorizontal: 14, paddingVertical: 10 },
  optionText: { fontSize: 15 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  box: { width: 20, height: 20, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  yn: { flexDirection: 'row', gap: 8 },
  input: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: TAP },
  textarea: { minHeight: 96 },
  field: { gap: 4, marginBottom: 10 }
});
