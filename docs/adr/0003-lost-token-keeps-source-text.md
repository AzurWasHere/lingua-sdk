# 0003. A lost token keeps the source text, never a damaged translation

Status: accepted

## Context

Issue #2. The old convention was to fall back to per-fragment translation and always flag `needsReview`. That forced hand review of correct output and did not stop damaged text reaching catalogs.

## Decision

A token counts as lost when it does not appear exactly once, or when the translation adds a bracket in a segment that holds tokens: an engine-added bracket next to a token (`[[[1]]]]`) is damage the tolerant match cannot see. Two checks: a bracket (`[ ] ［ ］ 【 】`) touching a token, across whitespace and bidi marks, on a side where the sent token had none; and more `[`/`［` or `]`/`］` outside tokens than the segment sent. The adjacency check exists because a total count balances when the engine moves a source bracket onto a token. Segments without tokens are not checked, since no token can be damaged there. `restoreTokens` in `packages/core/src/formats/sentinels.ts` takes the sent segment and runs both checks, so every driver gets the rule without its own code; literal source brackets are part of the segment and pass.

Drivers report token loss as `RestoreResult.tokenLost` (`packages/core/src/formats/types.ts`). On loss, fall back to per-fragment translation. If a token is lost again, `translate` (`complete()` in `translate.ts`) writes the source text, never the damaged result, and lists the key in `LocaleReport.keptSource`. `needsReview` is flagged only on real loss, plus incomplete plural branches in icu per-literal mode.

This supersedes the AGENTS.md convention "fall back to per-fragment translation and flag `needsReview`" (not an ADR).

## Consequences

Correct fallbacks need no review, and no damaged text is written. Rejected: keeping the unconditional flag and adding an accept option to `check`. Rejected for the bracket check: a message-level comparison in each driver, which would repeat the rule in three drivers and miss per-fragment fallbacks; stripping extra brackets, which guesses at the engine's intent. A translation that legitimately adds a bracket to a segment with tokens is treated as lost and keeps the source text after the fallback. Known limit: corner quotes (`「」` `『』`) and other wrappers around a token are not checked, because Japanese legitimately quotes names that way; the live run showed none.
