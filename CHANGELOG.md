# Changelog

## 0.2.0

- Voice notes reach you: the recording is sent after its answer is saved, stored encrypted in your data region and
  written out as text. Before this version only the text `Voice note (0:12)` was saved and the audio stayed on the phone.
- Recordings are AAC in an .m4a file on both platforms (Android used AMR before, which browsers can't play), one
  channel, 32 kbps.
- The recording is sent on its own and tried again for an hour, so it never holds up the survey or the other answers.
  It is deleted from the phone once it is sent, when it can't be, and when the person deletes it or closes the survey.
- The line under the button now says the note "is written out as text" (English, French, German, Spanish).
- "Powered by retainwise" shows our blue mark, as on websites, and a thank-you starts with a green tick. When the thank-you has no
  words of its own under it, a line says "Your feedback is on its way." (English, French, German, Spanish).
- If the server takes no recordings the button is not shown, and a placeholder that talks about voice is replaced.
- Before you update: change the microphone text in your `app.json` or `Info.plist`, your App Store and Google Play privacy
  answers and your privacy notice, since recordings now leave the phone. See "Voice notes" in the README.

## 0.1.1

- The company's privacy notice shows under the survey: its own line and a "Privacy notice" link, in the survey's
  language (English, French, German, Spanish), opened in the browser. On when it is on in Settings, Privacy.

## 0.1.0 - 2026-12-22

First version of `@retainwise/react-native`.

- `RetainwiseProvider` (configure, identity from `user`, renders surveys), `RetainwiseSurveys`, `useRetainwise`.
- Imperative API: `Retainwise.configure`, `identify`, `track`, `screen`, `group`, `set`, `show`, `close`, `reset`,
  `addListener`, plus `preview` and `flush`.
- Screen tracking: `useRetainwiseScreen`, `retainwiseOnStateChange` for React Navigation (Expo Router documented).
- Every collect call carries `platform`, `screen`, `app_version`, `os_version`, `device` and
  `X-Retainwise-Client: react-native/0.1.0`.
- Serial request queue; calls before `configure` are queued; anonymous id `a_` + 32 hex kept in AsyncStorage
  (memory fallback).
- Save-as-you-go answers with a client-made response id; dismissals; offline answers kept and retried with
  backoff, on launch and when the app returns (4xx never retried).
- All question types, logic, show-if / hide-if, promoters-only, personal text, the survey's translation and built-in
  strings in English, French, German and Spanish; the survey's look (colour, radius, light/dark/auto, logo, badge,
  bottom sheet or centred card).
- Optional voice notes with `expo-audio` (audio stays on the device; the answer is `Voice note (0:12)` text; changed in
  0.2.0).
- Accessibility: labels and roles on every control, focus moved to each question, 44 pt / 48 dp targets, font
  scaling, Reduce Motion.
