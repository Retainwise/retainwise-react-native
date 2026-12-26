import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Linking, Pressable, StyleSheet, View } from 'react-native';
import { fill, type Strings } from '../core/strings';
import { clock } from '../core/util';
import type { VoiceClip } from '../core/voice';
import { recordings } from '../native/recordings';
import { T, TAP } from './parts';
import type { Theme } from './theme';

/*
 * Voice notes on open questions (voice: true), the same rules as the browser widget (docs/SDK.md, Voice notes):
 * the microphone is asked for only when "Record a voice note" is pressed. The person can play the recording, delete it
 * or record again; it leaves the phone only when they send their answer (take, then core/voice.ts) and is deleted when
 * they don't. The answer itself is text: "Voice note (0:12)".
 *
 * Uses the optional peer dependency expo-audio (Expo's current audio library; expo-av is the older one). Without
 * it, or without configure({ voiceNotes: true }), there is no button and typing works as usual.
 */

interface Perm { granted: boolean; canAskAgain?: boolean; status?: string }
interface RecorderLike {
  prepareToRecordAsync(options?: unknown): Promise<void>;
  record(): void;
  stop(): Promise<void>;
  uri: string | null;
}
interface PlayerLike {
  play(): void;
  pause(): void;
  seekTo(seconds: number): Promise<void> | void;
  playing?: boolean;
  currentTime?: number;
  duration?: number;
  release?(): void;
  remove?(): void;
}
interface ExpoAudio {
  useAudioRecorder(options: unknown): RecorderLike;
  useAudioRecorderState(recorder: RecorderLike, interval?: number): { isRecording?: boolean; durationMillis?: number; metering?: number };
  requestRecordingPermissionsAsync?: () => Promise<Perm>;
  AudioModule?: { requestRecordingPermissionsAsync?: () => Promise<Perm> };
  setAudioModeAsync(mode: Record<string, unknown>): Promise<void>;
  createAudioPlayer(source: { uri: string } | null): PlayerLike;
}

let audio: ExpoAudio | null | undefined;
/** expo-audio, when the app has it. */
export function loadAudio(): ExpoAudio | null {
  if (audio !== undefined) return audio;
  audio = null;
  try {
    const m = require('expo-audio');
    if (m && typeof m.useAudioRecorder === 'function' && typeof m.createAudioPlayer === 'function' && typeof m.setAudioModeAsync === 'function') audio = m as ExpoAudio;
  } catch (e) { /* not installed */ }
  return audio;
}
export function voiceAvailable(): boolean { return !!loadAudio(); }
/** For tests. */
export function _resetAudio(): void { audio = undefined; }

/**
 * AAC in an .m4a file, one channel, 32 kbps: 2 minutes is about 0.5 MB, and the server takes 990 KB. Not one of
 * expo-audio's presets: on Android LOW_QUALITY records AMR, which browsers can't play, and HIGH_QUALITY is too big.
 */
export const RECORDING = {
  extension: '.m4a', sampleRate: 22050, numberOfChannels: 1, bitRate: 32000, isMeteringEnabled: true,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: 'aac ', audioQuality: 64, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
  web: { mimeType: 'audio/webm', bitsPerSecond: 32000 }
};

const removeFile = (uri: string | null) => { if (uri) recordings.remove(uri); };

/** Filled by the recorder: hands over the recording to send with the answer, or null when there is none. */
export type TakeClip = { current: (() => VoiceClip | null) | null };

export interface VoiceState { has: boolean; recording: boolean; seconds: number }

type Stage = 'idle' | 'asking' | 'rec' | 'saving' | 'review' | 'denied' | 'none';

const MAX = 120;
const BARS = 28;

function say(msg: string) { try { AccessibilityInfo.announceForAccessibility(msg); } catch (e) { /* ignore */ } }

export function VoiceNote(props: { theme: Theme; t: Strings; org?: string; take: TakeClip; onChange: (s: VoiceState) => void }) {
  const A = loadAudio();
  if (!A) return null;
  return <Recorder {...props} A={A} />;
}

/** The whole recording squeezed into n bars (0 to 1), scaled so a quiet voice still has a shape. */
function squeeze(levels: number[], bars: number): number[] {
  const n = levels.length;
  const out: number[] = [];
  let top = 0.0001;
  for (let j = 0; j < bars; j++) {
    const a = Math.floor((j * n) / bars);
    const b = Math.max(a + 1, Math.floor(((j + 1) * n) / bars));
    let m = 0;
    for (let k = a; k < b && k < n; k++) m = Math.max(m, levels[k]);
    out.push(m);
    top = Math.max(top, m);
  }
  return out.map((v) => (n ? v / top : 0.15));
}

function Recorder({ A, theme, t, org, take, onChange }: { A: ExpoAudio; theme: Theme; t: Strings; org?: string; take: TakeClip; onChange: (s: VoiceState) => void }) {
  const recorder = A.useAudioRecorder(RECORDING);
  const rs = A.useAudioRecorderState(recorder, 100);
  const [stage, setStageState] = useState<Stage>('idle');
  const [hard, setHard] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const [secs, setSecs] = useState(0);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const uri = useRef<string | null>(null);
  /** The file being recorded, known before the recorder is gone (reading it from a released recorder throws). */
  const live = useRef<string | null>(null);
  const t0 = useRef(0);
  const stopT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const player = useRef<PlayerLike | null>(null);
  const playT = useRef<ReturnType<typeof setInterval> | null>(null);
  const dead = useRef(false);
  const stageRef = useRef<Stage>('idle');
  const maxHit = useRef(false);
  // The stage is read inside async steps, before React re-renders: keep a ref in step with it.
  const setStage = (next: Stage) => { stageRef.current = next; setStageState(next); };

  useEffect(() => {
    onChange({ has: stage === 'review', recording: stage === 'asking' || stage === 'rec' || stage === 'saving', seconds: stage === 'review' ? secs : 0 });
  }, [stage, secs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Levels for the waveform while recording (metering is in dB, about -60 quiet to 0 loud).
  useEffect(() => {
    if (stage !== 'rec' || typeof rs.metering !== 'number') return;
    const lvl = Math.max(0.06, Math.min(1, (rs.metering + 60) / 60));
    setLevels((l) => l.concat(lvl).slice(-10 * MAX - 100));
  }, [rs.metering, rs.durationMillis]); // eslint-disable-line react-hooks/exhaustive-deps

  const stopPlayer = useCallback(() => {
    if (playT.current) clearInterval(playT.current);
    playT.current = null;
    const p = player.current;
    player.current = null;
    if (p) {
      try { p.pause(); } catch (e) { /* ignore */ }
      try { if (p.release) p.release(); else if (p.remove) p.remove(); } catch (e) { /* ignore */ }
    }
    setPlaying(false);
    setAt(0);
  }, []);

  const discard = useCallback(() => {
    stopPlayer();
    removeFile(uri.current);
    uri.current = null;
    setSecs(0);
    setLevels([]);
  }, [stopPlayer]);

  const clearTimers = () => {
    if (stopT.current) clearTimeout(stopT.current);
    if (tick.current) clearInterval(tick.current);
    stopT.current = null;
    tick.current = null;
  };

  // Stop: the microphone is given back here (the recorder stops and recording is switched off in the audio session).
  const end = useCallback(async () => {
    if (stageRef.current !== 'rec') return;
    const length = Math.min(MAX, (Date.now() - t0.current) / 1000);
    clearTimers();
    setStage('saving');
    try { await recorder.stop(); } catch (e) { /* ignore */ }
    try { await A.setAudioModeAsync({ allowsRecording: false }); } catch (e) { /* ignore */ }
    if (dead.current) { removeFile(live.current); return; }
    uri.current = recorder.uri || live.current;
    if (!uri.current || length < 0.6) {
      removeFile(uri.current);
      uri.current = null;
      setStage('idle');
      say(t.vShort);
      return;
    }
    setSecs(length);
    setStage('review');
    say((maxHit.current ? t.vMax + ' ' : '') + fill(t.vDone, { time: clock(length) }));
  }, [A, recorder, t]);

  const start = useCallback(async () => {
    if (stageRef.current === 'asking' || stageRef.current === 'rec' || stageRef.current === 'saving') return;
    discard();
    setStage('asking');
    say(t.vWait);
    let perm: Perm | null = null;
    try {
      const ask = A.requestRecordingPermissionsAsync || (A.AudioModule && A.AudioModule.requestRecordingPermissionsAsync);
      perm = ask ? await ask() : null;
    } catch (e) { perm = null; }
    if (dead.current || (stageRef.current as Stage) !== 'asking') return;
    if (!perm) { setStage('none'); say(t.vNone); return; }
    if (!perm.granted) {
      // Keep the button: tapping it asks again where the system allows that; otherwise point to Settings.
      const blocked = perm.canAskAgain === false;
      setHard(blocked);
      setStage('denied');
      say(blocked ? t.vBlocked : t.vAsk);
      return;
    }
    try {
      await A.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      live.current = dead.current ? null : recorder.uri;
      if (dead.current || (stageRef.current as Stage) !== 'asking') { try { await A.setAudioModeAsync({ allowsRecording: false }); } catch (e) { /* ignore */ } return; }
      recorder.record();
    } catch (e) {
      setStage('none');
      say(t.vNone);
      return;
    }
    t0.current = Date.now();
    maxHit.current = false;
    setLevels([]);
    setNow(0);
    tick.current = setInterval(() => setNow((Date.now() - t0.current) / 1000), 250);
    stopT.current = setTimeout(() => { maxHit.current = true; end(); }, MAX * 1000);
    setStage('rec');
    say(t.vRec);
  }, [A, recorder, discard, end, t]);

  const toggle = useCallback(() => {
    if (stageRef.current !== 'review' || !uri.current) return;
    const p = player.current;
    if (p && playing) { try { p.pause(); } catch (e) { /* ignore */ } setPlaying(false); return; }
    try {
      let cur = p;
      if (!cur) {
        A.setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
        cur = A.createAudioPlayer({ uri: uri.current });
        player.current = cur;
      } else if ((cur.currentTime || 0) >= (cur.duration || secs) - 0.05) {
        try { cur.seekTo(0); } catch (e) { /* ignore */ }
      }
      cur.play();
      setPlaying(true);
      if (playT.current) clearInterval(playT.current);
      playT.current = setInterval(() => {
        const q = player.current;
        if (!q) return;
        const time = q.currentTime || 0;
        setAt(time);
        if (q.playing === false && time >= (q.duration || secs) - 0.1) {
          setPlaying(false);
          setAt(0);
          if (playT.current) clearInterval(playT.current);
          playT.current = null;
          try { q.seekTo(0); } catch (e) { /* ignore */ }
        }
      }, 100);
    } catch (e) {
      stopPlayer();
    }
  }, [A, playing, secs, stopPlayer]);

  const remove = useCallback(() => { discard(); setStage('idle'); say(t.vGone); }, [discard, t]);

  // Never keep recording when the app leaves the screen.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s !== 'active' && stageRef.current === 'rec') end(); });
    return () => { try { sub.remove(); } catch (e) { /* ignore */ } };
  }, [end]);

  // Leaving the question or closing the survey: stop, give the microphone back, delete the audio.
  useEffect(() => () => {
    dead.current = true;
    clearTimers();
    if (stageRef.current === 'rec' || stageRef.current === 'saving') {
      const file = live.current;
      recorder.stop().catch(() => undefined).then(() => removeFile(file));
      A.setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    }
    stopPlayer();
    removeFile(uri.current);
    uri.current = null;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Sending: the file is no longer ours to delete.
  take.current = () => {
    if (stageRef.current !== 'review' || !uri.current) return null;
    const clip = { uri: uri.current, peaks: squeeze(levels, 48).map((v) => Math.round(v * 100)) };
    uri.current = null;
    return clip;
  };

  const consent = org ? fill(t.vConsent, { org }) : t.vConsentAny;
  const note = stage === 'none' ? t.vNone : stage === 'denied' ? (hard ? t.vBlocked : t.vAsk) : consent;
  const left = Math.max(0, MAX - Math.floor(now));

  // Bars: the last levels while recording (newest on the right); the whole recording squeezed in for review.
  let bars: number[];
  if (stage === 'rec' || stage === 'saving') {
    const last = levels.slice(-BARS);
    bars = new Array(BARS - last.length).fill(0).concat(last);
  } else {
    bars = squeeze(levels, BARS);
  }
  const progress = stage === 'review' && secs ? at / secs : -1;

  const showMic = stage === 'idle' || stage === 'asking' || stage === 'denied';
  return (
    <View style={vs.wrap}>
      {showMic ? (
        <Pressable
          testID="rw-voice-record"
          accessibilityRole="button"
          accessibilityLabel={t.vRecord}
          accessibilityState={{ busy: stage === 'asking' }}
          onPress={start}
          style={[vs.mic, { borderColor: theme.ln, backgroundColor: theme.bg, opacity: stage === 'asking' ? 0.6 : 1 }]}
        >
          <View style={[vs.capsule, { borderColor: theme.c }]} />
          <T theme={theme} style={{ fontSize: 14, fontWeight: '500' }}>{t.vRecord}</T>
        </Pressable>
      ) : null}
      {stage === 'rec' || stage === 'saving' || stage === 'review' ? (
        <View style={[vs.bar, { backgroundColor: theme.sub }]} accessibilityLabel={t.vNote}>
          {stage === 'review' ? (
            <Pressable testID="rw-voice-play" accessibilityRole="button" accessibilityLabel={playing ? t.vPause : t.vPlay} onPress={toggle} style={[vs.round, { backgroundColor: theme.c }]}>
              <T theme={theme} maxFontSizeMultiplier={1} style={{ color: theme.on, fontSize: 14 }}>{playing ? '❚❚' : '▶︎'}</T>
            </Pressable>
          ) : (
            <View style={vs.dot} />
          )}
          {stage !== 'review' ? (
            <T theme={theme} maxFontSizeMultiplier={1.3} style={[vs.time, left <= 15 && { color: '#C4320A', fontWeight: '600' }]} accessibilityElementsHidden importantForAccessibility="no">
              {fill(t.vLeft, { time: clock(left) })}
            </T>
          ) : null}
          <View style={vs.wave} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {bars.map((v, j) => (
              <View
                key={j}
                style={{
                  width: 3, borderRadius: 2,
                  height: Math.round(3 + 21 * Math.max(0, Math.min(1, v))),
                  backgroundColor: stage === 'review' ? ((j + 0.5) / BARS <= progress ? theme.c : theme.mu) : theme.c,
                  opacity: stage === 'review' && !((j + 0.5) / BARS <= progress) ? 0.45 : 1
                }}
              />
            ))}
          </View>
          {stage === 'review' ? (
            <>
              <T theme={theme} maxFontSizeMultiplier={1.3} style={vs.time} accessibilityElementsHidden importantForAccessibility="no">{clock(playing || at ? at : secs)}</T>
              <Pressable testID="rw-voice-delete" accessibilityRole="button" accessibilityLabel={t.vDelete} onPress={remove} style={vs.round}>
                <T theme={theme} maxFontSizeMultiplier={1} style={{ color: theme.mu, fontSize: 16 }}>{'✕'}</T>
              </Pressable>
            </>
          ) : (
            <Pressable testID="rw-voice-stop" accessibilityRole="button" accessibilityLabel={t.vStop} onPress={end} disabled={stage === 'saving'} style={[vs.round, { backgroundColor: theme.fg }]}>
              <View style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: theme.bg }} />
            </Pressable>
          )}
        </View>
      ) : null}
      {stage === 'review' ? (
        <Pressable testID="rw-voice-again" accessibilityRole="button" accessibilityLabel={t.vAgain} onPress={start} style={vs.again}>
          <T theme={theme} style={{ fontSize: 13, fontWeight: '500', textDecorationLine: 'underline' }}>{t.vAgain}</T>
        </Pressable>
      ) : null}
      <T theme={theme} style={[vs.note, { color: stage === 'denied' ? theme.fg : theme.mu }]}>{note}</T>
      {stage === 'denied' && hard ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t.vSettings} onPress={() => { Linking.openSettings().catch(() => undefined); }} style={vs.again}>
          <T theme={theme} style={{ fontSize: 13, fontWeight: '500', color: theme.c }}>{t.vSettings}</T>
        </Pressable>
      ) : null}
    </View>
  );
}

const vs = StyleSheet.create({
  wrap: { marginTop: 10, gap: 6, alignItems: 'flex-start' },
  mic: { minHeight: TAP, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  capsule: { width: 8, height: 14, borderRadius: 4, borderWidth: 2 },
  bar: { alignSelf: 'stretch', minHeight: 52, borderRadius: 999, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: { width: TAP, height: TAP, borderRadius: TAP / 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, marginLeft: 10, backgroundColor: '#D92D20' },
  time: { fontSize: 13, fontVariant: ['tabular-nums'] },
  wave: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 24, overflow: 'hidden' },
  again: { minHeight: TAP, justifyContent: 'center' },
  note: { fontSize: 12, lineHeight: 17 }
});
