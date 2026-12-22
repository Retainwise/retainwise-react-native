import { Platform } from 'react-native';
import type { Appearance } from '../core/types';
import { onColor } from '../core/util';

/** The survey's look, resolved for the device: the widget's palette, the brand colour and radius, light or dark. */
export interface Theme {
  dark: boolean;
  /** text, muted text, card, lines, subtle fill */
  fg: string; mu: string; bg: string; ln: string; sub: string;
  /** brand colour and the text colour on it */
  c: string; on: string;
  /** card radius, and the smaller radius of buttons and fields */
  r: number; ri: number;
  fontFamily?: string;
  /** centred card (position: modal) instead of a bottom sheet */
  centred: boolean;
}

const LIGHT = { fg: '#0B0D12', mu: '#5B606B', bg: '#FFFFFF', ln: '#E3E2DD', sub: '#F4F3EF' };
const DARK = { fg: '#F2F2F3', mu: '#A3A7B0', bg: '#17181C', ln: '#2C2E35', sub: '#23252B' };

/** Fonts the platform has without bundling any: serif and mono map to system faces; sans and rounded use the system font. */
function font(f: Appearance['font']): string | undefined {
  if (f === 'serif') return Platform.OS === 'ios' ? 'Georgia' : 'serif';
  if (f === 'mono') return Platform.OS === 'ios' ? 'Menlo' : 'monospace';
  return undefined;
}

export function themeFor(a: Appearance | undefined, scheme: string | null | undefined): Theme {
  const look = a || {};
  const dark = look.theme === 'dark' || (look.theme === 'auto' && scheme === 'dark');
  const c = /^#[0-9a-f]{6}$/i.test(look.color || '') ? (look.color as string) : '#2846EB';
  const raw = typeof look.radius === 'number' ? look.radius : parseInt(String(look.radius ?? ''), 10);
  const r = Math.max(0, Math.min(24, isNaN(raw) ? 10 : raw));
  return {
    dark,
    ...(dark ? DARK : LIGHT),
    c,
    on: onColor(c),
    r,
    ri: Math.round(r * 0.6),
    fontFamily: font(look.font),
    centred: look.position === 'modal'
  };
}
