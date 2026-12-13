# 0003. A lost token keeps the source text, never a damaged translation

Status: accepted

## Context

Issue #2. The old convention was to fall back to per-fragment translation and always flag `needsReview`. That forced hand review of correct output and did not stop damaged text reaching catalogs.

## Decision

Drivers report token loss as `RestoreResult.tokenLost` (`packages/core/src/formats/types.ts`). On loss, fall back to per-fragment translation. If a token is lost again, `translate` (`complete()` in `translate.ts`) writes the source text, never the damaged result, and lists the key in `LocaleReport.keptSource`. `needsReview` is flagged only on real loss, plus incomplete plural branches in icu per-literal mode.

This supersedes the AGENTS.md convention "fall back to per-fragment translation and flag `needsReview`" (not an ADR).

## Consequences

Correct fallbacks need no review, and no damaged text is written. Rejected: keeping the unconditional flag and adding an accept option to `check`.
