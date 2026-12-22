# Changelog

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
- Optional voice notes with `expo-audio` (audio stays on the device; the answer is `Voice note (0:12)` text).
- Accessibility: labels and roles on every control, focus moved to each question, 44 pt / 48 dp targets, font
  scaling, Reduce Motion.
