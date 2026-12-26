import { SDK_VERSION } from './core/http';
import { RetainwiseClient, type RetainwiseConfig, type ShowOptions } from './core/client';
import type { Listener, RetainwiseEvent, Subscription, Survey, Traits } from './core/types';
import { defaultStorage, deviceInfo, onForeground } from './native/platform';
import { recordings } from './native/recordings';

/** The one client of the app. The provider, the hooks and the imperative API all use it. */
export const client = new RetainwiseClient({ storage: defaultStorage, device: deviceInfo, onForeground, recordings });

/**
 * The imperative API. Safe to call from anywhere, at any time: calls made before configure are queued.
 *
 *   Retainwise.configure({ key: 'pk_live_…', apiHost: 'https://api.eu.retainwise.io' });
 *   Retainwise.identify('user_42', { email, name, plan: 'pro' }, userHashFromYourServer);
 *   Retainwise.track('Exported report');
 *   Retainwise.screen('Settings');
 */
export const Retainwise = {
  configure(config: RetainwiseConfig): void { client.configure(config); },
  identify(userId: string | number, traits?: Traits | null, userHash?: string | null): void { client.identify(userId, traits, userHash); },
  track(name: string, properties?: Record<string, unknown> | null): void { client.track(name, properties); },
  screen(name: string): void { client.screen(name); },
  group(id: string | number, traits?: Traits | null): void { client.group(id, traits); },
  set(facts: { language?: string | null; country?: string | null }): void { client.set(facts); },
  show(survey: string, options?: ShowOptions): void { client.show(survey, options); },
  close(): void { client.close(); },
  reset(): void { client.reset(); },
  addListener(event: RetainwiseEvent, listener: Listener): Subscription { return client.addListener(event, listener); },
  /** Render a survey payload without saving anything (design previews, tests). */
  preview(survey: Survey): void { client.preview(survey); },
  /** Send answers kept after a network failure now (also automatic on launch and when the app returns). */
  flush(): void { client.flush(); },
  version: SDK_VERSION
};

export type RetainwiseApi = typeof Retainwise;
