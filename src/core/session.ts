import type { AnswerValue, Answers, Condition, Question, Rule, Survey, Traits } from './types';
import { stringsFor, type Strings } from './strings';
import { uuid } from './util';

/** Steps that end the survey. */
export const ENDINGS: ReadonlySet<string> = new Set(['thanks', 'redirect']);

/* eslint-disable eqeqeq */
/** One rule against one answer (same semantics as the widget, including its loose equality). */
export function testRule(r: Rule, v: AnswerValue | undefined): boolean {
  const n = Number(r.value);
  const list: unknown[] = Array.isArray(r.value) ? r.value : [];
  const vals: unknown[] = v === undefined ? [undefined] : ([] as unknown[]).concat(v as never);
  switch (r.op) {
    case 'answered': return v !== undefined;
    case 'skipped': return v === undefined;
    case 'eq': return v !== undefined && (Array.isArray(v) ? v.indexOf(r.value as string) > -1 : (v as unknown) == r.value);
    case 'neq': return v === undefined || (v as unknown) != r.value;
    case 'in': return vals.some((y) => list.indexOf(y) > -1);
    case 'not_in': return !vals.some((y) => list.indexOf(y) > -1);
    case 'contains': return typeof v === 'string' && v.toLowerCase().indexOf(String(r.value).toLowerCase()) > -1;
    case 'gt': return (v as number) > n;
    case 'gte': return (v as number) >= n;
    case 'lt': return (v as number) < n;
    case 'lte': return (v as number) <= n;
  }
  return false;
}
/* eslint-enable eqeqeq */

/** show_if / hide_if: all or any of the rules. */
export function testCondition(c: Condition, answers: Answers): boolean {
  const any = c.match === 'any';
  const rules = c.rules || [];
  for (const r of rules) {
    const ok = testRule(r, answers[r.q as string]);
    if (any === ok) return ok;
  }
  return !any;
}

export interface AnswerResult {
  /** The next question index, or -1 when the survey is over (close it). */
  next: number;
  /** Was this the last answer (the next step is an ending, or there is none)? */
  completed: boolean;
}

/**
 * One showing of one survey: which questions are shown, where logic jumps, the answers so far, and the ids
 * (the response id is made here, once, and reused for every save, so retries are idempotent on the server).
 */
export class SurveySession {
  readonly survey: Survey;
  readonly questions: Question[];
  readonly responseId = uuid();
  readonly displayId = uuid();
  readonly strings: Strings;
  readonly preview: boolean;
  answers: Answers = {};
  done = false;
  private traits: Traits;

  constructor(survey: Survey, traits: Traits = {}, preview = false) {
    this.survey = survey;
    this.questions = Array.isArray(survey.questions) ? survey.questions : [];
    this.traits = traits;
    this.preview = preview;
    this.strings = stringsFor(survey.locale, survey.ui);
  }

  get personalTraits(): Traits { return this.traits; }

  /** Question steps (endings don't count), for "2 of 5". */
  get steps(): number { return this.questions.filter((q) => !ENDINGS.has(q.type)).length; }

  /** The 1-based number of question i among the steps. */
  number(i: number): number {
    let n = 0;
    for (let z = 0; z <= i && z < this.questions.length; z++) if (!ENDINGS.has(this.questions[z].type)) n++;
    return n;
  }

  shown(j: number): boolean {
    const q = this.questions[j];
    if (!q) return false;
    if (q.show_if && !testCondition(q.show_if, this.answers)) return false;
    if (q.hide_if && testCondition(q.hide_if, this.answers)) return false;
    if (q.promoters_only) return this.questions.some((y) => y.type === 'nps' && (this.answers[y.id] as number) >= 9);
    return true;
  }

  /** The first shown question at or after j, or -1. */
  from(j: number): number {
    while (j < this.questions.length && !this.shown(j)) j++;
    return j < this.questions.length ? j : -1;
  }

  /** Where to start: the first shown question, or -1 (nothing to show). */
  first(): number { return this.from(0); }

  index(id: string): number {
    for (let i = 0; i < this.questions.length; i++) if (this.questions[i].id === id) return i;
    return -1;
  }

  /** Where question i leads with the answers so far: logic first (the first matching rule), else the next shown one. */
  next(i: number): number {
    const q = this.questions[i];
    const rules = (q && q.logic) || [];
    for (const r of rules) {
      if (testRule(r, this.answers[r.q || q.id])) {
        if (r.goto === 'end') {
          for (let m = i + 1; m < this.questions.length; m++) if (ENDINGS.has(this.questions[m].type) && this.shown(m)) return m;
          return -1;
        }
        const g = this.index(r.goto);
        if (g > i) return this.from(g); // logic only jumps forward
      }
    }
    return this.from(i + 1);
  }

  /** Is question i the last one to answer (its button says Submit)? */
  isLast(i: number): boolean {
    const n = this.next(i);
    return n < 0 || ENDINGS.has(this.questions[n].type);
  }

  /** Record an answer (undefined, '' or [] = skipped) and work out where to go. */
  answer(i: number, v: AnswerValue | undefined): AnswerResult {
    const q = this.questions[i];
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete this.answers[q.id];
    else this.answers[q.id] = v;
    const n = this.next(i);
    const completed = n < 0 || ENDINGS.has(this.questions[n].type);
    if (completed) this.done = true;
    return { next: n, completed };
  }
}
