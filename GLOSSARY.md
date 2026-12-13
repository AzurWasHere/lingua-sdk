# lingua

A build-time tool that keeps an application's translation catalogs in sync with its source-language catalog by machine-translating through the Lingua API.

## Protecting content from the engine

**Protected term**:
A word or phrase listed in `doNotTranslate` that appears in every locale exactly as written in the source.
_Avoid_: doNotTranslate term, glossary term, brand term

**Protected content**:
Everything in a message that must reach the catalog unchanged: placeholders, tags and protected terms.
_Avoid_: protected text, non-translatable parts

**Sentinel token**:
A stand-in for one piece of protected content, written as digits between double brackets (`[[0]]`), that the engine sees in place of it.
_Avoid_: placeholder token, marker, sentinel (alone)

**Fragment**:
A stretch of message text between pieces of protected content, translated on its own.
_Avoid_: literal, chunk, piece

**Per-fragment fallback**:
The second translation attempt for a message whose sentinel token was lost: only its fragments are translated, and the protected content stays where it was.
_Avoid_: fallback (alone), per-literal mode, split mode

**Kept source text**:
The outcome for a message that could not be translated safely: the catalog holds the source text, and the message is reported for review.
_Avoid_: untranslated, skipped
