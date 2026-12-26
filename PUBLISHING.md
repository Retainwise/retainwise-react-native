# Releasing @retainwise/react-native

1. Update `CHANGELOG.md` and the version in `package.json` **and** `src/core/http.ts` (`SDK_VERSION`, sent in
   `X-Retainwise-Client` and exposed as `Retainwise.version`). `npm version` changes only package.json.
2. Push to `main` and wait for CI (types, tests, and a new Expo app bundling the packed package) to pass.
3. Publish from a clean checkout. npm asks for the two-step code of an account in the `retainwise` organisation:

   ```sh
   npm ci
   npm pack --dry-run          # runs prepack (typecheck, tests, build); check the files: lib/, src/ (no __tests__), README.md, CHANGELOG.md, LICENSE
   npm publish --access public # scoped packages are private unless --access public
   ```

4. Tag the commit (`git tag 0.2.0 && git push origin 0.2.0`) and create a GitHub release with the CHANGELOG entry.

Later, npm trusted publishing from GitHub Actions can replace step 3 (no token; add `--provenance`).

To withdraw a broken release within 72 hours: `npm unpublish @retainwise/react-native@<version>`; after that,
`npm deprecate`.

Before 1.0, also check by hand in Expo Go on an iPhone and an Android phone: the bottom sheet and the centred card,
every question type ("Preview every question type" in `example/`), dark mode, a large text size, VoiceOver and
TalkBack, the keyboard over the text question, a voice note (record, play, delete, record again, send, then hear it and
read it in retainwise), and airplane mode then back (answers and a voice note arrive).
