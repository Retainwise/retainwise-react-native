import {
  anonId, clock, flat, linkOk, onColor, openable, personal, phoneOk, stringsFor, SurveySession, testRule, uuid, voiceAnswer,
  type Question, type Survey
} from '../core';

function make(questions: Question[], over: Partial<Survey> = {}) {
  return new SurveySession({ id: 's', version: 1, questions, ...over });
}

describe('rules', () => {
  it('matches every operator like the widget', () => {
    expect(testRule({ op: 'answered' }, 3)).toBe(true);
    expect(testRule({ op: 'answered' }, undefined)).toBe(false);
    expect(testRule({ op: 'skipped' }, undefined)).toBe(true);
    expect(testRule({ op: 'eq', value: 9 }, 9)).toBe(true);
    expect(testRule({ op: 'eq', value: '9' }, 9)).toBe(true); // loose, as in the widget
    expect(testRule({ op: 'eq', value: 'a' }, ['a', 'b'])).toBe(true);
    expect(testRule({ op: 'neq', value: 'yes' }, 'no')).toBe(true);
    expect(testRule({ op: 'neq', value: 'yes' }, undefined)).toBe(true);
    expect(testRule({ op: 'in', value: ['a', 'c'] }, ['b', 'c'])).toBe(true);
    expect(testRule({ op: 'not_in', value: ['a'] }, 'b')).toBe(true);
    expect(testRule({ op: 'contains', value: 'PRICE' }, 'the price is high')).toBe(true);
    expect(testRule({ op: 'gt', value: 6 }, 7)).toBe(true);
    expect(testRule({ op: 'gte', value: 7 }, 7)).toBe(true);
    expect(testRule({ op: 'lt', value: 7 }, 6)).toBe(true);
    expect(testRule({ op: 'lte', value: 6 }, 7)).toBe(false);
  });
});

describe('SurveySession', () => {
  const qs: Question[] = [
    { id: 'score', type: 'nps', text: 'Score?', logic: [{ op: 'lte', value: 6, goto: 'why_low' }, { op: 'gte', value: 9, goto: 'review' }] },
    { id: 'why_mid', type: 'text', text: 'What would make it a 10?' },
    { id: 'why_low', type: 'text', text: 'What went wrong?', logic: [{ op: 'answered', goto: 'end' }] },
    { id: 'review', type: 'button', text: 'Leave a review?', url: 'https://example.com/review', promoters_only: true },
    { id: 'plan', type: 'single', text: 'Plan?', options: [{ id: 'free', label: 'Free' }, { id: 'pro', label: 'Pro' }], hide_if: { rules: [{ q: 'score', op: 'lte', value: 6 }] } },
    { id: 'thanks', type: 'thanks', text: 'Thanks!' }
  ];

  it('jumps forward with logic, ends with goto end, counts steps', () => {
    const s = make(qs);
    expect(s.steps).toBe(5);
    expect(s.first()).toBe(0);
    expect(s.answer(0, 3)).toEqual({ next: 2, completed: false });
    expect(s.isLast(2)).toBe(true); // review is promoters only and plan is hidden for detractors: thanks is next
    expect(s.answer(2, 'Too slow')).toEqual({ next: 5, completed: true });
    expect(s.done).toBe(true);
    expect(s.answers).toEqual({ score: 3, why_low: 'Too slow' });
  });

  it('shows promoters-only questions to promoters', () => {
    const s = make(qs);
    expect(s.answer(0, 10)).toEqual({ next: 3, completed: false });
    expect(s.number(3)).toBe(4);
    expect(s.answer(3, true)).toEqual({ next: 4, completed: false });
    expect(s.isLast(4)).toBe(true);
  });

  it('a passive goes on in order and skips the promoter question', () => {
    const s = make(qs);
    expect(s.answer(0, 7).next).toBe(1);
    expect(s.answer(1, undefined).next).toBe(2); // skipped: no answer kept
    expect(s.answers).toEqual({ score: 7 });
    expect(s.answer(2, 'ok').next).toBe(5); // why_low's rule ends the survey
  });

  it('show_if any', () => {
    const s = make([
      { id: 'a', type: 'yesno', text: 'A?' },
      { id: 'b', type: 'text', text: 'B', show_if: { match: 'any', rules: [{ q: 'a', op: 'eq', value: 'yes' }, { q: 'a', op: 'skipped' }] } },
      { id: 'c', type: 'text', text: 'C' }
    ]);
    expect(s.answer(0, 'no').next).toBe(2);
    const t = make(s.questions);
    expect(t.answer(0, 'yes').next).toBe(1);
  });

  it('logic never jumps backwards; an empty survey has no first step', () => {
    const s = make([
      { id: 'a', type: 'text', text: 'A' },
      { id: 'b', type: 'yesno', text: 'B', logic: [{ op: 'answered', goto: 'a' }] }
    ]);
    s.answer(0, 'x');
    expect(s.answer(1, 'yes')).toEqual({ next: -1, completed: true });
    expect(make([]).first()).toBe(-1);
  });

  it('uses the survey locale strings and its overrides', () => {
    const s = make(qs, { locale: 'de', ui: { next: 'Los' } });
    expect(s.strings.next).toBe('Los');
    expect(s.strings.submit).toBe('Senden');
    expect(stringsFor('pt-BR').submit).toBe('Submit');
    expect(stringsFor('es').vRecord).toBe('Grabar una nota de voz');
    expect(stringsFor('fr').vSettings).toBe('Ouvrir les Réglages');
  });
});

describe('helpers', () => {
  it('fills personal text from traits, with fallbacks', () => {
    expect(personal('Hi {{first_name | there}}!', {})).toBe('Hi there!');
    expect(personal('Hi {{first_name | there}}!', { name: 'Ana Ruiz' })).toBe('Hi Ana!');
    expect(personal('Hi {{ first_name|there }}!', { first_name: 'Bo' })).toBe('Hi Bo!');
    expect(personal('On {{plan}}', { plan: 'Pro' })).toBe('On Pro');
    expect(personal('On {{plan}}', {})).toBe('On ');
    expect(personal(undefined, {})).toBe('');
  });

  it('makes the voice answer text', () => {
    expect(voiceAnswer('', 12.4)).toBe('Voice note (0:12)');
    expect(voiceAnswer('  Love it ', 75)).toBe('Love it\n\nVoice note (1:15)');
    expect(voiceAnswer('typed only', 0)).toBe('typed only');
    expect(voiceAnswer('', 0.3)).toBe('Voice note (0:01)');
    expect(clock(0)).toBe('0:00');
    expect(clock(120)).toBe('2:00');
  });

  it('ids', () => {
    expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(anonId()).toMatch(/^a_[0-9a-f]{32}$/);
    const g: any = globalThis;
    const saved = g.crypto;
    try {
      Object.defineProperty(g, 'crypto', { value: undefined, configurable: true, writable: true });
      expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      Object.defineProperty(g, 'crypto', { value: saved, configurable: true, writable: true });
    }
  });

  it('flattens traits', () => {
    const d = new Date('2026-01-02T03:04:05Z');
    expect(flat({ a: 1, b: 'x'.repeat(600), c: { no: 1 }, d, e: null, f: () => 1, g: NaN, h: true })).toEqual({
      a: 1, b: 'x'.repeat(500), d: '2026-01-02T03:04:05.000Z', e: null, h: true
    });
  });

  it('links, colours, phones', () => {
    expect(linkOk('https://x.com/a')).toBe(true);
    expect(linkOk('/pricing')).toBe(true);
    expect(linkOk('//evil.com')).toBe(false);
    expect(linkOk('javascript:alert(1)')).toBe(false);
    expect(openable('/pricing')).toBe(false);
    expect(openable('https://x.com')).toBe(true);
    expect(onColor('#2846EB')).toBe('#fff');
    expect(onColor('#FFE14D')).toBe('#0B0D12');
    expect(phoneOk('+1 (555) 010-2030')).toBe(true);
    expect(phoneOk('12')).toBe(false);
  });
});
