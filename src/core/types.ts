/**
 * The survey payload the API returns from POST /api/v1/surveys/eligible (Survey::publicPayload on the server),
 * and the shapes the SDK works with. Framework-free: nothing here imports React or React Native.
 */

export type QuestionType =
  | 'nps' | 'rating' | 'stars' | 'ces' | 'single' | 'multi' | 'yesno' | 'text' | 'contact'
  | 'message' | 'button' | 'thanks' | 'redirect';

export type RuleOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'not_in' | 'contains' | 'answered' | 'skipped';

export interface Rule {
  /** The question whose answer is tested (default: the question the rule sits on). */
  q?: string;
  op: RuleOp;
  value?: unknown;
}

export interface LogicRule extends Rule {
  /** A later question id, or "end". Jumps only go forward. */
  goto: string;
}

export interface Condition {
  match?: 'all' | 'any';
  rules: Rule[];
}

export interface Option { id: string; label: string }

export type ContactField = 'name' | 'email' | 'phone';

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  body?: string;
  required?: boolean;
  /** rating: 3-10 */
  scale?: number;
  labels?: { low?: string; high?: string; yes?: string; no?: string };
  options?: Option[];
  placeholder?: string;
  /** message / button: the button text */
  label?: string;
  /** contact: a note under the fields */
  privacy?: string;
  fields?: ContactField[];
  /** button / redirect: https://… or /path */
  url?: string;
  promoters_only?: boolean;
  /** message: an image asset id */
  image?: string;
  logic?: LogicRule[];
  show_if?: Condition;
  hide_if?: Condition;
  /** text: may also be answered with a voice note */
  voice?: boolean;
}

export type Position = 'bottom-right' | 'bottom-left' | 'modal' | 'slide' | 'banner';
export type Font = 'system' | 'sans' | 'serif' | 'rounded' | 'mono';

export interface Appearance {
  position?: Position;
  color?: string;
  radius?: number;
  theme?: 'light' | 'dark' | 'auto';
  powered_by?: boolean;
  /** Free plans: where the "Powered by retainwise" badge links to (https). */
  badge?: string;
  font?: Font;
  /** The company's privacy notice, shown under the survey: an https link and an optional line. */
  privacy?: { url: string; text?: string };
  /** Logo asset id, served from {apiHost}/media/{id}. */
  logo?: string;
  /** Custom CSS for the browser widget. Not used on mobile. */
  css?: string;
}

export interface Survey {
  id: string;
  version: number;
  locale?: string;
  questions: Question[];
  appearance?: Appearance;
  /** Built-in string overrides from the survey's translation (next, submit, close, ...). */
  ui?: Partial<Record<string, string>>;
  delay_ms?: number;
  /** The workspace name, sent for surveys with voice notes (the consent line names it). */
  org?: string;
}

export type ContactAnswer = Partial<Record<ContactField, string>>;
export type AnswerValue = number | string | string[] | boolean | ContactAnswer;
export type Answers = Record<string, AnswerValue>;

export interface EligibleResponse {
  survey: Survey | null;
  recheck_in?: number;
  debug?: unknown;
}

/** Plain values only: nested objects, functions and the like are dropped before sending. */
export type Traits = Record<string, string | number | boolean | null | Date | undefined>;

export type RetainwiseEvent = 'shown' | 'answered' | 'completed' | 'closed' | 'thanks';

export interface EventPayload {
  surveyId: string;
  /** shown: was this a preview (nothing saved)? */
  preview?: boolean;
  /** answered, completed */
  responseId?: string;
  questionId?: string;
  /** closed: did the person finish the survey? */
  completed?: boolean;
}

export type Listener = (payload: EventPayload) => void;
export interface Subscription { remove(): void }
