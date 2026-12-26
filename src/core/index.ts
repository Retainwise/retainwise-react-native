/** The framework-free core: usable (and tested) without React or React Native. */
export * from './types';
export { RetainwiseClient, DEFAULT_API_HOST } from './client';
export type { RetainwiseConfig, DeviceInfo, ClientDeps, ShowOptions } from './client';
export { SurveySession, ENDINGS, testRule, testCondition } from './session';
export type { AnswerResult } from './session';
export { MemoryStorage, KEYS } from './storage';
export type { Storage } from './storage';
export type { Recordings, VoiceClip } from './voice';
export { STRINGS, stringsFor, fill } from './strings';
export type { Strings, StringKey } from './strings';
export { SDK_VERSION, CLIENT_HEADER, RetainwiseHttpError } from './http';
export type { FetchLike } from './http';
export { uuid, anonId, flat, clock, personal, onColor, linkOk, openable, placeholder, voiceAnswer, phoneOk, EMAIL_RE } from './util';
