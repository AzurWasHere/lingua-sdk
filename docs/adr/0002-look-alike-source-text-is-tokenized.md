# 0002. Source text that looks like a token is tokenized itself

Status: accepted

## Context

Issue #2. Restore matches tokens tolerantly, to accept engine re-spellings. Source text that already looks like a token would then be ambiguous on restore.

## Decision

`protectTerms` in `packages/core/src/formats/sentinels.ts` tokenizes source text that matches the tolerant `TOKEN_PATTERN`, as it does a `doNotTranslate` term. Restore stays lenient.

## Consequences

Lenient restore stays unambiguous. Rejected: strict matching only, which fails on engine re-spellings.
