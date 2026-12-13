# 0002. Source text that looks like a token is tokenized itself

Status: accepted

## Context

Issue #2. Restore matches tokens tolerantly, to accept engine re-spellings. Source text that already looks like a token would then be ambiguous on restore.

## Decision

`protectTerms` in `packages/core/src/formats/sentinels.ts` tokenizes source text that matches the tolerant `TOKEN_PATTERN`, as it does a `doNotTranslate` term. Restore stays lenient.

## Consequences

Lenient restore stays unambiguous. Rejected: strict matching only, which fails on engine re-spellings.

The tolerant pattern needs a doubled bracket on at least one side (`[[0]`, `[0]]`, `[[0]]`). A single-bracketed number (`[1]`) is never a token and never tokenized: plural example numbers are inserted before tokenizing, so `[#]` or `[{{count}}]` becomes `[1]`, which must reach the engine as a number and swap back. Rejected: also accepting `[1]`, which hid those example numbers and flagged correct translations.
