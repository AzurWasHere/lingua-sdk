# 0001. Sentinel tokens are letter-free `[[<n>]]`

Status: accepted

## Context

Issue #2. LibreTranslate translated the old `LNG<n>` sentinel as an acronym (`LNG0` became `GNL0` in Spanish), so placeholders and `doNotTranslate` terms broke.

## Decision

Format drivers swap placeholders, tags and `doNotTranslate` terms for `[[<n>]]` tokens, built by `createTokenizer` and matched by `TOKEN_PATTERN` in `packages/core/src/formats/sentinels.ts`. A token never contains letters. Restore accepts the fullwidth, Arabic-Indic and bidi-marked forms engines return.

## Consequences

Engines have no word to translate, and the brackets give a clear boundary. Rejected: `{n}` (`escapeIcu` would quote it; clashes with ICU and vue syntax), private-use characters (engines may strip them), XML placeholders (belong to the out-of-scope markup transport).
