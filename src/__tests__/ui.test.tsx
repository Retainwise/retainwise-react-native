import { Linking } from 'react-native';
import { act, fireEvent, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { MemoryStorage, RetainwiseClient, type Question, type Survey } from '../core';
import { RetainwiseSurveys } from '../ui/RetainwiseSurveys';
import { themeFor } from '../ui/theme';
import { fakeFetch, IOS, KEY, settle, survey } from './helpers';

const made: RetainwiseClient[] = [];
afterEach(() => { while (made.length) made.pop()!.destroy(); });

async function setup(s: Survey, opts: { voiceNotes?: boolean; traits?: Record<string, string> } = {}) {
  const f = fakeFetch((p) => (p === 'surveys/eligible' ? { status: 200, json: { survey: s } } : { status: 200, json: {} }));
  const client = new RetainwiseClient({ fetch: f.fetch as any, device: () => IOS, storage: new MemoryStorage() });
  made.push(client);
  const events: string[] = [];
  for (const e of ['shown', 'answered', 'completed', 'closed', 'thanks'] as const) client.addListener(e, () => events.push(e));
  await render(<RetainwiseSurveys client={client} bottomInset={0} />);
  client.configure({ key: KEY, voiceNotes: opts.voiceNotes });
  if (opts.traits) client.identify('u_1', opts.traits);
  await settle(client);
  const saves = () => f.calls.filter((c) => c.path === 'responses').map((c) => c.body);
  return { client, calls: f.calls, saves, events };
}

function one(q: Question, over: Partial<Survey> = {}): Survey {
  return survey({ questions: [q, { id: 'end', type: 'thanks', text: 'Thank you!', body: 'It helps.' }], ...over });
}

const user = () => userEvent.setup();

describe('privacy notice and consent', () => {
  it('shows the company line and a link to its notice, in the survey language', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    await setup(one({ id: 'y', type: 'yesno', text: 'Nützlich?' }, {
      locale: 'de', appearance: { powered_by: false, privacy: { url: 'https://tidewell.io/privacy', text: 'Wir verbessern damit unseren Kaffee.' } }
    }));
    const link = await screen.findByRole('link', { name: 'Wir verbessern damit unseren Kaffee. Datenschutzhinweis' });
    await user().press(link);
    expect(open).toHaveBeenCalledWith('https://tidewell.io/privacy');
    open.mockRestore();
  });

  it('shows nothing when there is no notice, or its link is not https', async () => {
    await setup(one({ id: 'y', type: 'yesno', text: 'Useful?' }));
    expect(await screen.findByText('Useful?')).toBeOnTheScreen();
    expect(screen.queryByTestId('rw-privacy')).toBeNull();
    await setup(one({ id: 'y2', type: 'yesno', text: 'Helpful?' }, { appearance: { privacy: { url: 'javascript:alert(1)' } } }));
    expect(await screen.findByText('Helpful?')).toBeOnTheScreen();
    expect(screen.queryByTestId('rw-privacy')).toBeNull();
  });

  it('a no to the consent question ends the survey: thanks, and only the no is sent', async () => {
    const h = await setup(survey({ questions: [
      { id: 'consent', type: 'yesno', text: 'Can we use your answers to improve our service?', required: true, logic: [{ op: 'eq', value: 'no', goto: 'bye' }] } as Question,
      { id: 'score', type: 'nps', text: 'How likely?', required: true },
      { id: 'bye', type: 'thanks', text: 'Thank you!' }
    ] }));
    await user().press(await screen.findByRole('radio', { name: 'No' }));
    expect(await screen.findByText('Thank you!')).toBeOnTheScreen();
    await settle(h.client);
    expect(h.saves()).toHaveLength(1);
    expect(h.saves()[0]).toMatchObject({ answers: { consent: 'no' }, completed: true });
  });
});

describe('rendering every question type', () => {
  it('NPS: personal text, eleven choices, a tap answers and moves on', async () => {
    const h = await setup(survey(), { traits: { first_name: 'Ana' } });
    expect(await screen.findByRole('header', { name: 'How likely are you to recommend us, Ana?' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Close survey' })).toBeOnTheScreen();
    for (let v = 0; v <= 10; v++) expect(screen.getByTestId('rw-scale-' + v)).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: '0, Not likely' })).toBeOnTheScreen();
    expect(screen.getByText('1 of 2')).toBeOnTheScreen();
    expect(screen.getByText('retainwise')).toBeOnTheScreen();
    await user().press(screen.getByRole('radio', { name: '9' }));
    expect(await screen.findByRole('header', { name: 'Why?' })).toBeOnTheScreen();
    await settle(h.client);
    expect(h.saves()[0]).toMatchObject({ answers: { q1: 9 }, completed: false });
    expect(screen.getByText('2 of 2')).toBeOnTheScreen();

    // Optional text: Submit is enabled while empty.
    const submit = screen.getByRole('button', { name: 'Submit' });
    expect(submit).toBeEnabled();
    await user().type(screen.getByLabelText('Why?'), 'Fast support');
    await user().press(submit);
    expect(await screen.findByText('Thanks!')).toBeOnTheScreen();
    await settle(h.client);
    expect(h.saves().pop()).toMatchObject({ answers: { q1: 9, q2: 'Fast support' }, completed: true });
    expect(h.events).toEqual(['shown', 'answered', 'completed', 'thanks']);
  });

  it('NPS wraps into two rows on a narrow card, keeping 44 pt targets', async () => {
    await setup(survey());
    const group = await screen.findByTestId('rw-scale');
    await fireEvent(group, 'layout', { nativeEvent: { layout: { width: 320, height: 100 } } });
    const btn = screen.getByTestId('rw-scale-0');
    const width = [].concat(btn.props.style).reduce((w: number, s: any) => (s && s.width) || w, 0);
    expect(width).toBeGreaterThanOrEqual(44);
    expect(screen.getByText('0 = Not likely', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('rating uses its scale; CES 1 to 7', async () => {
    const h = await setup(one({ id: 'r', type: 'rating', text: 'Rate it', scale: 4, required: true }));
    expect(await screen.findByTestId('rw-scale-4')).toBeOnTheScreen();
    expect(screen.queryByTestId('rw-scale-5')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('rw-scale-0')).not.toBeOnTheScreen();
    await user().press(screen.getByRole('radio', { name: '3' }));
    expect(await screen.findByText('Thank you!')).toBeOnTheScreen();
    expect(screen.getByText('It helps.')).toBeOnTheScreen();
    await settle(h.client);
    expect(h.saves()[0]).toMatchObject({ answers: { r: 3 }, completed: true });
  });

  it('CES shows seven choices with default labels', async () => {
    await setup(one({ id: 'c', type: 'ces', text: 'Easy?', labels: { low: 'Strongly disagree', high: 'Strongly agree' } }));
    expect(await screen.findByRole('radio', { name: '7, Strongly agree' })).toBeOnTheScreen();
    expect(screen.queryByTestId('rw-scale-8')).not.toBeOnTheScreen();
  });

  it('stars: five radios, a tap answers', async () => {
    const h = await setup(one({ id: 's', type: 'stars', text: 'Stars?', required: true }));
    expect(await screen.findByRole('radio', { name: '5 stars' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled();
    await user().press(screen.getByRole('radio', { name: '4 stars' }));
    expect(await screen.findByText('Thank you!')).toBeOnTheScreen();
    await settle(h.client);
    expect(h.saves()[0].answers).toEqual({ s: 4 });
  });

  it('single answer', async () => {
    const h = await setup(one({ id: 'p', type: 'single', text: 'Plan?', options: [{ id: 'free', label: 'Free' }, { id: 'pro', label: 'Pro' }] }));
    await user().press(await screen.findByRole('radio', { name: 'Pro' }));
    expect(await screen.findByText('Thank you!')).toBeOnTheScreen();
    await settle(h.client);
    expect(h.saves()[0].answers).toEqual({ p: 'pro' });
  });

  it('several answers: checkboxes, required, kept in option order', async () => {
    const h = await setup(one({ id: 'm', type: 'multi', text: 'Which?', required: true, options: [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' }, { id: 'c', label: 'Gamma' }] }));
    const next = await screen.findByRole('button', { name: 'Next' });
    expect(next).toBeDisabled();
    await user().press(screen.getByRole('checkbox', { name: 'Gamma' }));
    await user().press(screen.getByRole('checkbox', { name: 'Alpha' }));
    expect(screen.getByRole('checkbox', { name: 'Alpha' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Beta' })).not.toBeChecked();
    expect(next).toBeEnabled();
    await user().press(next);
    expect(await screen.findByText('Thank you!')).toBeOnTheScreen();
    await settle(h.client);
    expect(h.saves()[0].answers).toEqual({ m: ['a', 'c'] });
  });

  it('yes/no with custom labels', async () => {
    const h = await setup(one({ id: 'y', type: 'yesno', text: 'Found it?', labels: { yes: 'Yep', no: 'Nope' } }));
    await user().press(await screen.findByRole('radio', { name: 'Nope' }));
    expect(await screen.findByText('Thank you!')).toBeOnTheScreen();
    await settle(h.client);
    expect(h.saves()[0].answers).toEqual({ y: 'no' });
  });

  it('required text: Submit waits for an answer; no voice button without expo-audio', async () => {
    const h = await setup(one({ id: 't', type: 'text', text: 'Tell us', required: true, placeholder: 'Your thoughts', voice: true }), { voiceNotes: true });
    const submit = await screen.findByRole('button', { name: 'Submit' });
    expect(submit).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Record a voice note' })).not.toBeOnTheScreen();
    await user().type(screen.getByPlaceholderText('Your thoughts'), '  Needs dark mode  ');
    expect(submit).toBeEnabled();
    await user().press(submit);
    await screen.findByText('Thank you!');
    await settle(h.client);
    expect(h.saves()[0].answers).toEqual({ t: 'Needs dark mode' });
  });

  it('contact: labelled fields, checks email and phone', async () => {
    const h = await setup(one({ id: 'k', type: 'contact', text: 'Can we follow up?', fields: ['name', 'email', 'phone'], privacy: 'We only use this to reply.' }));
    const submit = await screen.findByRole('button', { name: 'Submit' });
    expect(screen.getByText('We only use this to reply.')).toBeOnTheScreen();
    expect(submit).toBeEnabled(); // optional and empty
    await user().type(screen.getByLabelText('Email'), 'ana@');
    expect(submit).toBeDisabled();
    await user().clear(screen.getByLabelText('Email'));
    await user().type(screen.getByLabelText('Email'), 'ana@example.com');
    await user().type(screen.getByLabelText('Phone'), '12');
    expect(submit).toBeDisabled();
    await user().type(screen.getByLabelText('Phone'), '345 678');
    await user().type(screen.getByLabelText('Name'), 'Ana');
    expect(submit).toBeEnabled();
    await user().press(submit);
    await screen.findByText('Thank you!');
    await settle(h.client);
    expect(h.saves()[0].answers).toEqual({ k: { name: 'Ana', email: 'ana@example.com', phone: '12345 678' } });
  });

  it('message: a panel with its own button, no answer', async () => {
    const h = await setup(survey({ questions: [
      { id: 'msg', type: 'message', text: 'New: exports', body: 'Export any report to CSV.', label: 'Got it' },
      { id: 'n', type: 'nps', text: 'Score?' }
    ] }));
    expect(await screen.findByText('Export any report to CSV.')).toBeOnTheScreen();
    await user().press(screen.getByRole('button', { name: 'Got it' }));
    expect(await screen.findByRole('header', { name: 'Score?' })).toBeOnTheScreen();
    await settle(h.client);
    expect(h.saves()[0].answers).toEqual({});
  });

  it('button: opens an absolute link and answers true; Skip skips', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    const h = await setup(one({ id: 'b', type: 'button', text: 'Leave a review?', label: 'Review us, {{first_name | friend}}', url: 'https://example.com/review' }));
    await user().press(await screen.findByRole('link', { name: 'Review us, friend' }));
    expect(open).toHaveBeenCalledWith('https://example.com/review');
    await screen.findByText('Thank you!');
    await settle(h.client);
    expect(h.saves()[0].answers).toEqual({ b: true });
    open.mockRestore();
  });

  it('localised built-in strings and survey overrides', async () => {
    await setup(one({ id: 'm', type: 'multi', text: 'Welche?', options: [{ id: 'a', label: 'A' }] }, { locale: 'de', ui: { close: 'Zu' } }));
    expect(await screen.findByRole('button', { name: 'Weiter' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Zu' })).toBeOnTheScreen();
    expect(screen.getByText(/Bereitgestellt von/)).toBeOnTheScreen();
  });

  it('logic: a detractor skips to the end', async () => {
    const h = await setup(survey({ questions: [
      { id: 'n', type: 'nps', text: 'Score?', logic: [{ op: 'lte', value: 6, goto: 'end' }] },
      { id: 'why', type: 'text', text: 'Why?' },
      { id: 'bye', type: 'thanks', text: 'Bye' }
    ] }));
    await user().press(await screen.findByRole('radio', { name: '2' }));
    expect(await screen.findByText('Bye')).toBeOnTheScreen();
    await settle(h.client);
    expect(h.saves()[0]).toMatchObject({ answers: { n: 2 }, completed: true });
  });
});

describe('closing', () => {
  it('the close button dismisses an unfinished survey', async () => {
    const h = await setup(survey());
    await user().press(await screen.findByRole('button', { name: 'Close survey' }));
    await waitFor(() => expect(screen.queryByTestId('rw-card')).not.toBeOnTheScreen());
    await settle(h.client);
    expect(h.calls.map((c) => c.path)).toContain('displays/dismiss');
    expect(h.events).toEqual(['shown', 'closed']);
  });

  it('the thank-you step closes by itself, without a dismissal', async () => {
    const h = await setup(one({ id: 'y', type: 'yesno', text: 'OK?' }));
    const yes = await screen.findByRole('radio', { name: 'Yes' });
    jest.useFakeTimers();
    try {
      await fireEvent.press(yes);
      await act(async () => { await jest.advanceTimersByTimeAsync(200); });
      expect(screen.getByText('Thank you!')).toBeOnTheScreen();
      await act(async () => { await jest.advanceTimersByTimeAsync(4100); });
      expect(screen.queryByTestId('rw-card')).not.toBeOnTheScreen();
      await h.client.idle();
      expect(h.calls.map((c) => c.path)).not.toContain('displays/dismiss');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('theme', () => {
  it('maps the look: colours, radius, dark mode, fonts, position', () => {
    const light = themeFor({ color: '#FFE14D', radius: 20, theme: 'light' }, 'dark');
    expect(light).toMatchObject({ dark: false, bg: '#FFFFFF', c: '#FFE14D', on: '#0B0D12', r: 20, ri: 12, centred: false });
    expect(themeFor({ theme: 'auto' }, 'dark')).toMatchObject({ dark: true, bg: '#17181C', c: '#2846EB', on: '#fff', r: 10 });
    expect(themeFor({ theme: 'auto' }, 'light').dark).toBe(false);
    expect(themeFor({ theme: 'dark', radius: 99, color: 'red' as any }, null)).toMatchObject({ dark: true, r: 24, c: '#2846EB' });
    expect(themeFor({ radius: 0 }, null).r).toBe(0);
    expect(themeFor({ position: 'modal', font: 'serif' }, null)).toMatchObject({ centred: true, fontFamily: 'Georgia' });
  });

  it('a modal-position survey renders as a centred card', async () => {
    await setup(survey({ appearance: { position: 'modal', theme: 'dark', color: '#16A34A', radius: 16 } }));
    expect(await screen.findByTestId('rw-card')).toBeOnTheScreen();
  });
});
