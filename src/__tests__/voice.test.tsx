import { Linking } from 'react-native';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { MemoryStorage, RetainwiseClient, type Survey } from '../core';
import { RetainwiseSurveys } from '../ui/RetainwiseSurveys';
import { fakeFetch, IOS, KEY, settle, survey } from './helpers';

// A stand-in for expo-audio (an optional peer dependency, not installed here).
const audio = {
  perm: { granted: true, canAskAgain: true } as { granted: boolean; canAskAgain: boolean },
  stopped: 0,
  modes: [] as Array<Record<string, unknown>>,
  played: 0
};
jest.mock('expo-audio', () => {
  const recorder = {
    uri: null as string | null,
    prepareToRecordAsync: jest.fn(async () => undefined),
    record: jest.fn(),
    stop: jest.fn(async () => { recorder.uri = 'file:///cache/rec.m4a'; audio.stopped++; })
  };
  return {
    RecordingPresets: { HIGH_QUALITY: { extension: '.m4a' }, LOW_QUALITY: { extension: '.m4a' } },
    useAudioRecorder: () => recorder,
    useAudioRecorderState: () => ({ isRecording: false, durationMillis: 0, metering: -20 }),
    requestRecordingPermissionsAsync: jest.fn(async () => audio.perm),
    setAudioModeAsync: jest.fn(async (m: Record<string, unknown>) => { audio.modes.push(m); }),
    createAudioPlayer: jest.fn(() => ({ play: () => { audio.played++; }, pause: jest.fn(), seekTo: jest.fn(), release: jest.fn(), currentTime: 0, duration: 12, playing: true }))
  };
}, { virtual: true });

const made: RetainwiseClient[] = [];
afterEach(() => { while (made.length) made.pop()!.destroy(); });

const voiceSurvey: Survey = survey({
  org: 'Orbitly',
  questions: [
    { id: 'why', type: 'text', text: 'What should we improve?', voice: true, required: true },
    { id: 'end', type: 'thanks', text: 'Thanks!' }
  ]
});

async function setup(voiceNotes: boolean) {
  const f = fakeFetch((p) => (p === 'surveys/eligible' ? { status: 200, json: { survey: voiceSurvey } } : { status: 200, json: {} }));
  const client = new RetainwiseClient({ fetch: f.fetch as any, device: () => IOS, storage: new MemoryStorage() });
  made.push(client);
  await render(<RetainwiseSurveys client={client} />);
  client.configure({ key: KEY, voiceNotes });
  await settle(client);
  return { client, saves: () => f.calls.filter((c) => c.path === 'responses').map((c) => c.body) };
}

describe('voice notes', () => {
  beforeEach(() => { audio.perm = { granted: true, canAskAgain: true }; audio.stopped = 0; audio.modes = []; audio.played = 0; });

  it('no button unless the app switches voice notes on', async () => {
    await setup(false);
    expect(await screen.findByRole('header', { name: 'What should we improve?' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Record a voice note' })).not.toBeOnTheScreen();
  });

  it('records, reviews and sends "Voice note (0:12)" as text; the audio never leaves the device', async () => {
    const h = await setup(true);
    const user = userEvent.setup();
    expect(await screen.findByText('Your voice note goes to Orbitly with your answer.')).toBeOnTheScreen();
    const submit = screen.getByRole('button', { name: 'Submit' });
    expect(submit).toBeDisabled();

    let now = 1_000_000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      await user.press(screen.getByRole('button', { name: 'Record a voice note' }));
      const stop = await screen.findByRole('button', { name: 'Stop recording' });
      expect(submit).toBeDisabled(); // not while recording
      expect(audio.modes[0]).toMatchObject({ allowsRecording: true });
      now += 12_300;
      await user.press(stop);
      expect(await screen.findByRole('button', { name: 'Play voice note' })).toBeOnTheScreen();
    } finally {
      clock.mockRestore();
    }
    expect(audio.stopped).toBe(1);
    expect(audio.modes.pop()).toMatchObject({ allowsRecording: false }); // the microphone is given back
    expect(screen.getByRole('button', { name: 'Delete voice note' })).toBeOnTheScreen();
    expect(submit).toBeEnabled();
    await user.press(screen.getByRole('button', { name: 'Play voice note' }));
    expect(audio.played).toBe(1);

    await user.type(screen.getByLabelText('What should we improve?'), 'Search is slow');
    await user.press(submit);
    await screen.findByText('Thanks!');
    await settle(h.client);
    const sent = h.saves()[0];
    expect(sent.answers).toEqual({ why: 'Search is slow\n\nVoice note (0:12)' });
    expect(JSON.stringify(sent)).not.toContain('file://');
  });

  it('deleting the recording returns to the button', async () => {
    await setup(true);
    const user = userEvent.setup();
    let now = 5_000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      await user.press(await screen.findByRole('button', { name: 'Record a voice note' }));
      now += 3_000;
      await user.press(await screen.findByRole('button', { name: 'Stop recording' }));
      await user.press(await screen.findByRole('button', { name: 'Delete voice note' }));
    } finally {
      clock.mockRestore();
    }
    expect(await screen.findByRole('button', { name: 'Record a voice note' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled();
  });

  it('a refused microphone (no more prompts) points to Settings; typing still works', async () => {
    audio.perm = { granted: false, canAskAgain: false };
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    await setup(true);
    const user = userEvent.setup();
    await user.press(await screen.findByRole('button', { name: 'Record a voice note' }));
    expect(await screen.findByText(/Allow it in Settings/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Open Settings' }));
    expect(open).toHaveBeenCalled();
    await user.type(screen.getByLabelText('What should we improve?'), 'Typed instead');
    expect(screen.getByRole('button', { name: 'Submit' })).toBeEnabled();
    open.mockRestore();
  });

  it('closing the survey while recording stops it', async () => {
    const h = await setup(true);
    const user = userEvent.setup();
    await user.press(await screen.findByRole('button', { name: 'Record a voice note' }));
    await screen.findByRole('button', { name: 'Stop recording' });
    await act(async () => { h.client.close(); });
    await settle(h.client);
    expect(audio.stopped).toBe(1);
    expect(audio.modes.pop()).toMatchObject({ allowsRecording: false });
  });
});
