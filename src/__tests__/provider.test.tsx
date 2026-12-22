import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import {
  _client, getActiveRouteName, MemoryStorage, Retainwise, RetainwiseProvider, retainwiseOnStateChange, useRetainwise, useRetainwiseScreen
} from '../index';
import { settle } from './helpers';

const calls: Array<{ path: string; body: any }> = [];
const g: any = globalThis;
beforeAll(() => {
  g.fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ path: url.replace(/^.*\/api\/v1\//, ''), body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ survey: null }) };
  });
});
afterAll(() => { _client.destroy(); });

function Settings() {
  useRetainwiseScreen('Settings');
  const api = useRetainwise();
  return <Text>{api === Retainwise ? 'has api' : 'no api'}</Text>;
}

describe('RetainwiseProvider', () => {
  it('configures, identifies before the first check, renders children, follows log out', async () => {
    const storage = new MemoryStorage();
    const user = { id: 'u_7', userHash: 'b'.repeat(64), email: 'ana@example.com', plan: 'pro' };
    const tree = (u: typeof user | null) => (
      <RetainwiseProvider apiKey="pk_test_abc" apiHost="https://api.eu.retainwise.io" user={u} storage={storage}>
        <Settings />
      </RetainwiseProvider>
    );
    await render(tree(user));
    expect(screen.getByText('has api')).toBeOnTheScreen();
    await settle(_client);
    expect(calls.map((c) => c.path).slice(0, 2)).toEqual(['identify', 'surveys/eligible']);
    expect(calls[0].body).toMatchObject({ user_id: 'u_7', user_hash: 'b'.repeat(64), email: 'ana@example.com', attributes: { plan: 'pro' } });
    expect(calls[1].body).toMatchObject({ platform: 'ios', screen: 'Settings', user_id: 'u_7' });
    expect(_client.identity.userId).toBe('u_7');

    // Same user again (a re-render): nothing new is sent.
    const before = calls.length;
    await screen.rerender(tree({ ...user }));
    await settle(_client);
    expect(calls.slice(before).filter((c) => c.path === 'identify')).toHaveLength(0);

    // Logged out: reset.
    const anon = _client.identity.anonymousId;
    await screen.rerender(tree(null));
    await settle(_client);
    expect(_client.identity.userId).toBeNull();
    expect(_client.identity.anonymousId).not.toBe(anon);
  });
});

describe('React Navigation', () => {
  const state = {
    index: 1,
    routes: [
      { name: 'Home' },
      { name: 'Tabs', state: { index: 0, routes: [{ name: 'Billing', state: { routes: [{ name: 'Invoices' }, { name: 'Invoice' }], index: 1 } }, { name: 'Team' }] } }
    ]
  };

  it('finds the focused route in nested navigators', () => {
    expect(getActiveRouteName(state)).toBe('Invoice');
    expect(getActiveRouteName({ routes: [] })).toBeNull();
    expect(getActiveRouteName(undefined)).toBeNull();
  });

  it('reports each screen change once', async () => {
    const before = calls.length;
    retainwiseOnStateChange(state);
    retainwiseOnStateChange(state);
    retainwiseOnStateChange({ index: 0, routes: [{ name: 'Home' }] });
    retainwiseOnStateChange(undefined);
    await settle(_client);
    const screens = calls.slice(before).filter((c) => c.path === 'surveys/eligible').map((c) => c.body.screen);
    expect(screens).toEqual(['Invoice', 'Home']);
  });
});
