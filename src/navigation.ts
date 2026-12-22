import { useEffect } from 'react';
import { client } from './Retainwise';

/**
 * Tell retainwise which screen is open, for surveys targeted at screens:
 *
 *   function SettingsScreen() {
 *     useRetainwiseScreen('Settings');
 *     …
 *   }
 *
 * It runs when the component mounts and when the name changes. With React Navigation, screens stay mounted when
 * you navigate away and back, so prefer retainwiseOnStateChange on the NavigationContainer there.
 */
export function useRetainwiseScreen(name: string | null | undefined): void {
  useEffect(() => { if (name) client.screen(name); }, [name]);
}

/** The minimal shape of a React Navigation state (no dependency on @react-navigation). */
export interface NavigationStateLike {
  index?: number;
  routes: Array<{ name: string; state?: NavigationStateLike }>;
}

/** The focused route's name, descending into nested navigators. */
export function getActiveRouteName(state: NavigationStateLike | undefined | null): string | null {
  let s = state;
  let name: string | null = null;
  while (s && Array.isArray(s.routes) && s.routes.length) {
    const r = s.routes[typeof s.index === 'number' ? s.index : s.routes.length - 1];
    if (!r) break;
    name = r.name;
    s = r.state;
  }
  return name;
}

let lastScreen: string | null = null;

/**
 * React Navigation: report every screen change.
 *
 *   const navigationRef = useNavigationContainerRef();
 *   <NavigationContainer
 *     ref={navigationRef}
 *     onReady={() => retainwiseOnStateChange(navigationRef.getRootState())}
 *     onStateChange={retainwiseOnStateChange}
 *   >
 */
export function retainwiseOnStateChange(state: NavigationStateLike | undefined | null): void {
  try {
    const name = getActiveRouteName(state);
    if (!name || name === lastScreen) return;
    lastScreen = name;
    client.screen(name);
  } catch (e) { /* never break navigation */ }
}

/** For tests. */
export function _resetNavigation(): void { lastScreen = null; }
