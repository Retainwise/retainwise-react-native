import React, { createContext, useContext, useEffect, useRef } from 'react';
import type { RetainwiseConfig } from '../core/client';
import type { Storage } from '../core/storage';
import type { Traits } from '../core/types';
import { client, Retainwise, type RetainwiseApi } from '../Retainwise';
import { RetainwiseSurveys } from './RetainwiseSurveys';

/** The signed-in person: your user id, the user hash from your server, and any traits (email, name, plan…). */
export type RetainwiseUser = { id: string | number; userHash?: string | null } & Traits;

export interface RetainwiseProviderProps {
  /** Your publishable key (pk_live_… or pk_test_…). */
  apiKey: string;
  /** Your data region's host from the install code. Default https://api.retainwise.io (US). */
  apiHost?: string;
  /**
   * The signed-in person, or null/undefined when nobody is. Changing the id (or traits) identifies again;
   * going from a user to none calls reset(), as at log out.
   */
  user?: RetainwiseUser | null;
  debug?: boolean;
  locale?: string;
  appVersion?: string;
  /** Offer voice notes on open questions that allow them (needs expo-audio and a declared microphone permission). */
  voiceNotes?: boolean;
  storage?: Storage;
  /** Space under the bottom sheet; see RetainwiseSurveys. */
  bottomInset?: number;
  children?: React.ReactNode;
}

const Ctx = createContext<RetainwiseApi>(Retainwise);

/** The retainwise API, e.g. const retainwise = useRetainwise(); retainwise.track('Exported'). */
export function useRetainwise(): RetainwiseApi { return useContext(Ctx); }

let lastUser: string | null = null; // the identity last sent, so re-renders and Strict Mode don't send it twice

/**
 * Wrap your app once, near the root:
 *
 *   <RetainwiseProvider apiKey="pk_live_…" apiHost="https://api.retainwise.io" user={user && { id: user.id, userHash, email: user.email }}>
 *     <App />
 *   </RetainwiseProvider>
 *
 * It configures the SDK, keeps the identity in step with `user`, and renders surveys over your app.
 */
export function RetainwiseProvider(props: RetainwiseProviderProps) {
  const { apiKey, apiHost, user, debug, locale, appVersion, voiceNotes, storage, bottomInset, children } = props;
  // Configure and identify during the first render (not in an effect), so they are queued before any screen()
  // or track() that child components make in their own effects, which run first.
  const cfg: RetainwiseConfig = { key: apiKey, apiHost, debug, locale, appVersion, voiceNotes, storage };
  const sent = useRef(false);
  if (!sent.current) { sent.current = true; client.configure(cfg); }
  useEffect(() => { client.configure(cfg); }, [apiKey, apiHost, debug, locale, appVersion, voiceNotes]); // eslint-disable-line react-hooks/exhaustive-deps

  let key: string | null = null;
  try { key = user && user.id != null && user.id !== '' ? JSON.stringify(user) : null; } catch (e) { key = null; }
  if (key !== lastUser) {
    const before = lastUser;
    lastUser = key;
    if (key && user) {
      const { id, userHash, ...traits } = user;
      client.identify(id, traits as Traits, userHash);
    } else if (before) {
      client.reset();
    }
  }

  return (
    <Ctx.Provider value={Retainwise}>
      {children}
      <RetainwiseSurveys bottomInset={bottomInset} />
    </Ctx.Provider>
  );
}

/** For tests: forget the identity the provider last sent. */
export function _resetProvider(): void { lastUser = null; }
