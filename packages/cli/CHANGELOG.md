# @lingua-api/cli

## 0.1.2

### Patch Changes

- 62a0f30: Protect placeholders, tags and `doNotTranslate` terms with `[[0]]`, `[[1]]`, … sentinel tokens instead of `LNG0`, `LNG1`, …. Engines translated the old token as an acronym (LibreTranslate returned `GNL0` for Spanish), which broke placeholders and protected terms. The new token holds no letters, and restore also accepts the fullwidth, Arabic-Indic and bidi-marked forms engines return for Japanese, Arabic and similar targets.
  
  The per-fragment fallback now flags `needsReview` only when a token is actually lost. When a token cannot be restored even by the fallback, the message keeps its source text instead of the damaged translation, is flagged for review and is listed under `keptSource` in the translate report. Entries flagged by earlier versions are retranslated cleanly by `lingua translate --force`.
- Updated dependencies [62a0f30]
  - @lingua-api/core@0.1.2

## 0.1.1

### Patch Changes

- b18079f: First release published from CI through npm Trusted Publishing, with provenance.
- Updated dependencies [b18079f]
  - @lingua-api/core@0.1.1

## 0.1.0

### Minor Changes

- 0555ab6: Initial release: the `lingua` CLI (`init`, `extract`, `translate`, `check`, `watch`) keeps next-intl, react-intl, i18next and vue-i18n catalogs in sync with the source-locale catalog by machine-translating through the Lingua API. Catalog shape, key order and indentation are preserved; ICU, i18next and vue-i18n placeholders, tags and `doNotTranslate` terms are protected with sentinel tokens; plural/select branches are translated as full sentences and expanded to each target locale's plural categories; `lingua.lock.json` makes every run diff-only, keeps hand-edited translations as manual overrides and powers the offline `lingua check` CI gate. The optional `@lingua-api/next-intl`, `@lingua-api/react-intl`, `@lingua-api/i18next` and `@lingua-api/vue-i18n` integrations add `useTranslations` / `createTranslations` / `<T>` for writing source strings inline with content-hash ids and native runtime fallback, and `@lingua-api/client` is the zero-dependency HTTP client with retries and rate-limit-aware scheduling.

### Patch Changes

- Updated dependencies [0555ab6]
  - @lingua-api/core@0.1.0
