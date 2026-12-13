---
"@lingua-api/core": patch
"@lingua-api/cli": patch
---

Protect placeholders, tags and `doNotTranslate` terms with `[[0]]`, `[[1]]`, … sentinel tokens instead of `LNG0`, `LNG1`, …. Engines translated the old token as an acronym (LibreTranslate returned `GNL0` for Spanish), which broke placeholders and protected terms. The new token holds no letters, and restore also accepts the fullwidth, Arabic-Indic and bidi-marked forms engines return for Japanese, Arabic and similar targets.

The per-fragment fallback now flags `needsReview` only when a token is actually lost. When a token cannot be restored even by the fallback, the message keeps its source text instead of the damaged translation, is flagged for review and is listed under `keptSource` in the translate report. Entries flagged by earlier versions are retranslated cleanly by `lingua translate --force`.
