# @retainwise/react-native

In-app NPS and feedback surveys for React Native and Expo apps. Hear why customers stay or leave, and act on it.

- Pure JavaScript: no native module of its own, so it works in **Expo Go**, Expo dev builds and bare React Native apps.
- Renders surveys itself with React Native components: a bottom sheet (or a centred card), your survey's colours,
  radius and dark mode, every question type, the survey's language.
- Answers are saved after each question and kept on the device when the network fails, then sent later.
- Optional voice notes on open questions (with `expo-audio`): you play them in retainwise and read them written out.

> Version 0.2.0 is a beta. Its 90 tests run on every change, and each change is bundled into a new Expo app
> (GitHub Actions). It has not yet been tried by hand on many phones: please report anything that looks wrong in Issues.

## Install

### Expo

```sh
npx expo install @retainwise/react-native @react-native-async-storage/async-storage
```

Optional extras, each picked up automatically when installed:

```sh
npx expo install expo-application   # sends your app version, for targeting by version
npx expo install expo-localization  # the person's preferred languages (otherwise the device locale from Intl)
npx expo install expo-audio expo-file-system   # voice notes (see below)
```

### Bare React Native

```sh
npm install @retainwise/react-native @react-native-async-storage/async-storage
cd ios && pod install
```

`@react-native-async-storage/async-storage` is an optional peer dependency: it keeps the visitor id and unsent
answers between launches. Without it everything still works, but ids last only while the app runs. You can also
pass any storage with the same `getItem` / `setItem` / `removeItem` shape (an MMKV wrapper, for example) as
`storage`.

Requirements: React Native 0.73+ and React 18.2+ (tested with React Native 0.89 and React 19.3).

## Quick start

Wrap your app once, near the root. Use your **publishable key** (`pk_live_…`, safe to ship in an app) and the API
host of your data region, both from your install code in retainwise.

```tsx
import { RetainwiseProvider } from '@retainwise/react-native';

export default function App() {
  const { user } = useAuth(); // your own auth
  return (
    <RetainwiseProvider
      apiKey="pk_live_..."
      apiHost="https://api.retainwise.io" // EU: https://api.eu.retainwise.io · India: https://api.in.retainwise.io
      user={user ? { id: user.id, userHash: user.retainwiseHash, email: user.email, name: user.name, plan: user.plan } : null}
    >
      <Navigation />
    </RetainwiseProvider>
  );
}
```

That's it: the provider checks for a survey when the app starts and whenever you report a screen or an event,
and shows it over your app. Surveys show in apps only when their "Where people answer" includes **In your mobile
app**.

- `user` changes → the person is identified again. `user` goes from someone to `null` → `reset()` (log out).
- `email` and `name` are kept as contact fields; every other trait (`plan`, `company_size`…) is an attribute you
  can target and filter by. Only flat values travel (strings, numbers, booleans, dates).
- Traits also fill personal text in surveys, e.g. `Hi {{first_name | there}}`.

### Events and screens

```tsx
import { Retainwise, useRetainwiseScreen } from '@retainwise/react-native';

Retainwise.track('Exported report', { format: 'csv' }); // surveys triggered by this event may show

function SettingsScreen() {
  useRetainwiseScreen('Settings'); // surveys with screen rules ("Settings", "starts with Billing"…)
  return …;
}
```

### React Navigation

Report every screen change from the navigation container (screens stay mounted when you navigate away and back,
so this is more accurate than the hook):

```tsx
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { retainwiseOnStateChange } from '@retainwise/react-native';

const navigationRef = useNavigationContainerRef();

<NavigationContainer
  ref={navigationRef}
  onReady={() => retainwiseOnStateChange(navigationRef.getRootState())}
  onStateChange={retainwiseOnStateChange}
>
```

The screen name is the focused route's `name`, nested navigators included (`Tabs › Billing › Invoice` reports
`Invoice`). The same name is reported once until it changes.

### Expo Router

Report the path from your root layout:

```tsx
// app/_layout.tsx
import { Slot, usePathname } from 'expo-router';
import { RetainwiseProvider, useRetainwiseScreen } from '@retainwise/react-native';

function ScreenTracking() {
  useRetainwiseScreen(usePathname()); // "/settings", "/billing/invoices"…
  return null;
}

export default function Layout() {
  return (
    <RetainwiseProvider apiKey="pk_live_..." apiHost="https://api.retainwise.io">
      <ScreenTracking />
      <Slot />
    </RetainwiseProvider>
  );
}
```

Screen rules then match paths, e.g. "starts with /billing".

## Identity verification

The publishable key is public, so a bare user id proves nothing. Turn on identity verification in retainwise and
send `userHash`: the HMAC-SHA256 (hex) of the user id with your workspace's **identity secret**, made on **your
server** (never in the app). The server SDKs have a helper:

```ts
// your server (Node)
import { identityHash } from '@retainwise/node';
const userHash = identityHash(user.id, process.env.RETAINWISE_IDENTITY_SECRET);
```

Send it to the app with your user profile and pass it through: `user={{ id, userHash, … }}` or
`Retainwise.identify(id, traits, userHash)`. The SDK never computes it.

## Imperative API

Everything the provider does is also available directly. Every call is safe at any time: calls made before
`configure` are queued and run in order once it is ready, and nothing ever throws into your app.

```ts
import { Retainwise } from '@retainwise/react-native';

Retainwise.configure({ key: 'pk_live_...', apiHost: 'https://api.eu.retainwise.io', debug: __DEV__ });
Retainwise.identify('user_42', { email: 'ana@example.com', plan: 'pro' }, userHashFromYourServer);
Retainwise.group('acc_7', { name: 'Orbitly', plan: 'Scale' }); // the person's company
Retainwise.set({ language: 'de', country: 'DE' });              // facts your app knows better than the device
Retainwise.screen('Settings');
Retainwise.track('Upgraded', { plan: 'pro' });
Retainwise.show('nps');                  // open a survey by key (its trigger and delay are skipped; who and how often still apply)
Retainwise.show('nps', { force: true }); // skip every rule: test key or development only
Retainwise.close();                      // close without counting it as dismissed
Retainwise.reset();                      // log out: forget the user, start a new anonymous visitor
const sub = Retainwise.addListener('completed', (e) => analytics.log('survey_completed', e));
sub.remove();
```

If you use only the imperative API, render `<RetainwiseSurveys />` once near your root so surveys have somewhere
to show (the provider does this for you).

| Option (`configure` / provider prop) | |
|---|---|
| `key` / `apiKey` | Publishable key, `pk_live_…` or `pk_test_…`. Required. |
| `apiHost` | Your region's API host. Default `https://api.retainwise.io`. Requests never go to another region. |
| `debug` | Log what the SDK does (`[retainwise] …`). |
| `locale` | Language override; otherwise `set({ language })`, then the device's languages. |
| `appVersion` | Your app version for targeting; read from `expo-application` when installed. |
| `voiceNotes` | Offer voice notes (see below). Default off. |
| `storage` | A storage with `getItem` / `setItem` / `removeItem`. Default AsyncStorage, else memory. |
| `bottomInset` (provider, `RetainwiseSurveys`) | Space under the bottom sheet; pass `useSafeAreaInsets().bottom` if you use `react-native-safe-area-context`. |

Events: `shown`, `answered`, `completed`, `closed`, `thanks`, each with `{ surveyId, responseId?, questionId?,
completed?, preview? }`. `answered` and `completed` fire when the person answers (the save itself may be retried
later if the network is down).

## Voice notes

Open questions with "Let people answer with a voice note" can be answered by recording a short note (up to 2 minutes).
You play it in retainwise and read it written out. It works the same as on the web:

- **When it records.** The microphone is asked for only when the person taps **Record a voice note**, and released as
  soon as they stop. They can play the note, delete it or record it again. Nothing is sent until they press Next or
  Submit. If they delete it or close the survey first, the recording is deleted.
- **What is sent.** First the answer, as text: `Voice note (0:12)`, or what they typed, a blank line, then
  `Voice note (0:12)`. Then the recording (AAC in an .m4a file, about 0.25 MB a minute), to your data region over https.
  It is stored encrypted there, and its words are added to the answer.
- **On a bad network.** The recording goes up on its own, so the survey and the other answers never wait for it. If it
  fails it is tried again after 3, 15 and 60 seconds, then every 5 minutes and when the app is opened again, for an
  hour. Offline, it waits with its answer and goes when that is saved, also after a restart.
- **If it never gets through,** the recording is deleted from the phone and the answer stays as text: you see
  `Voice note (0:12)` with nothing to play. The server takes a recording for 2 hours after the survey's first saved
  answer, so a phone that is offline for longer loses it.
- If retainwise can't take recordings, the button goes away and people type.

The recording is personal data. When you turn voice notes on, add **Audio Data** to your App Store privacy answers and
**Voice or sound recordings** to Google Play's Data safety form, and make sure your privacy notice covers it.

Voice notes need three things, otherwise there is simply no button and typing works as usual:

1. `expo-audio` installed (Expo's current audio library; it is in Expo Go). In a bare app, install the Expo
   modules first (`npx install-expo-modules`). `expo-file-system` deletes the recording from the phone once it is sent
   or not wanted. Expo apps have it already; without it the file stays in the app's cache until the system clears it.
2. The microphone permission declared. Expo: add the plugin in `app.json`, which sets iOS
   `NSMicrophoneUsageDescription` and Android `RECORD_AUDIO`:
   ```json
   { "expo": { "plugins": [["expo-audio", { "microphonePermission": "To answer a survey with a voice note. It is sent with your answer and written out as text." }]] } }
   ```
   Bare: add `NSMicrophoneUsageDescription` to `Info.plist` and
   `<uses-permission android:name="android.permission.RECORD_AUDIO" />` to `AndroidManifest.xml`.
3. `voiceNotes` switched on: `<RetainwiseProvider voiceNotes …>` or `configure({ voiceNotes: true, … })`.
   It is off by default because on iOS, asking for the microphone without the declaration ends the app, and
   JavaScript can't check the declaration.

If the person refuses the microphone, the button stays (tapping it asks again where the system allows) and, once
the system won't ask again, a note says to allow it in Settings, with a button that opens them.

## How it behaves

- **Which survey:** `POST /api/v1/surveys/eligible` at launch, on every `screen()`, every `track()` and `show()`.
  The server returns at most one survey. A survey with a delay is asked for again when it is due; `delay_ms` is
  honoured before showing.
- **App facts on every call:** `platform` (`ios` / `android` from `Platform.OS`), the current `screen`,
  `app_version`, `os_version` and `device` (`phone` / `tablet`) go with every request, so displays and answers are
  labelled "In the iOS app" / "In the Android app" with the screen they showed on. Every request also sends
  `X-Retainwise-Client: react-native/0.2.0`. "Who is asking" (ids, screen) is stamped when you make a call, not
  when it is sent.
- **One queue:** all requests run one after another, so `identify` reaches the server before the next check and
  answers arrive in order. A slow API is given up on after 10 seconds.
- **Answers:** saved after each question with the whole answer set and one response id made on the device, then
  once more with `completed: true`. Closing an unfinished survey records a dismissal.
- **Offline:** answers that fail with a network error or a 5xx are kept (memory and storage) and retried with
  backoff (2 s, 5 s, 15 s… up to 5 minutes), on the next launch and whenever the app returns to the foreground.
  A 4xx is never retried. Kept answers are dropped after 7 days. A voice note waiting to be sent is kept too.
  Nothing else is stored.
- **Stored on the device:** the anonymous id (`a_` + 32 hex), the user id and hash, `set()` language/country,
  visit timestamps (for "after N seconds" rules) and unsent answers. `reset()` clears the identity.
- **Wrong region:** if the key belongs to another region, the server says so and the SDK stops sending (logged
  as a warning).

## How surveys look

- A bottom sheet over a light backdrop; surveys whose position is **Modal** are a centred card. Android's back
  button closes the survey (counted as dismissed).
- The survey's colour, corner radius, light/dark/auto theme (auto follows the system), logo and "Powered by
  retainwise" badge. Fonts: serif and mono map to the system's serif and monospace faces; others use the system
  font. Custom CSS from the web widget does not apply on mobile.
- Every question type: NPS (0–10), rating (3–10), five stars, CES (1–7), one answer, several answers, yes/no, open
  text (with optional voice note), contact details (name, email, phone, checked as you type), message panels,
  button (opens a link), thank-you and redirect endings (the thank-you step closes itself after 4 seconds).
- Logic (jumps, end), show-if / hide-if, promoters-only questions, required questions, personal text.
- The survey's translation, and built-in strings (Next, Submit, Skip…) in English, French, German and Spanish.

### Accessibility

- Every control has a screen-reader label and role (radio, checkbox, button, link, header); the screen reader
  moves to each new question's title.
- Tap targets are at least 44 pt (iOS) / 48 dp (Android). On a phone, the 0–10 NPS scale wraps into two rows so
  each number keeps a full-size target.
- Text follows the system font size (Dynamic Type / font scale); tight controls cap the scale so they stay usable.
- The text answer is lifted above the keyboard. Animations are skipped when Reduce Motion is on.

## Testing your app

The core (`@retainwise/react-native/core`) has no React or React Native imports and runs in Node. In your own
Jest tests you can render surveys from a payload without a server:

```ts
Retainwise.preview(surveyPayload); // renders in <RetainwiseProvider>/<RetainwiseSurveys>, saves nothing
```

## Developing this package

```sh
npm install
npm run typecheck   # tsc --noEmit
npm test            # Jest: the core, plus every question type rendered with @testing-library/react-native
npm run build       # lib/ (CommonJS + .d.ts); Metro uses src/ directly
# against a local server (php -S 127.0.0.1:8351 -t public public/index.php, keys from php bin/keys.php show):
RETAINWISE_LIVE=1 RETAINWISE_KEY=pk_test_... RETAINWISE_LIVE_MOBILE=1 npm run test:live
```

`example/` is an Expo app (source only) that previews every question type, shows a survey from a server, uses
React Navigation screen tracking and voice notes: `cd example && npm install && npx expo start`.

## Licence

MIT
