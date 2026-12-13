# lingua-sdk

A pnpm monorepo for `lingua`, a build-time tool that keeps an application's translation catalogs in sync with its source-language catalog by machine-translating through the Lingua API. `packages/` holds the published `@lingua-api/*` packages (`client`, `core`, `cli`, and the `next-intl`, `react-intl`, `i18next` and `vue-i18n` integrations) plus the private `shared` package; `examples/` holds five demo apps. Design details are in [docs/architecture.md](docs/architecture.md); the workflow for people is in [CONTRIBUTING.md](CONTRIBUTING.md).

## Project

| Key         | Value         |
| ----------- | ------------- |
| `base`      | `origin/main` |
| `adr`       | `docs/adr`    |
| `interface` | `none`        |

## Gates

| Gate           | Command                                                                     | Notes                                                                                                                                              |
| -------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setup`        | `pnpm install --frozen-lockfile && pnpm build`                              | Workspace packages import each other through `dist`, so nothing typechecks or tests until the packages are built.                                   |
| `copy`         | `none`                                                                      | No untracked env files are needed; tests never use a real API key.                                                                                  |
| `lint`         | `pnpm lint`                                                                 | `biome check .`: lint, format and import order, read-only.                                                                                          |
| `format`       | `pnpm exec biome format .`                                                  | Check mode. Never `pnpm format`, which rewrites files.                                                                                              |
| `typecheck`    | `pnpm build && pnpm typecheck`                                              | The build comes first so cross-package types come from the current source, not a stale `dist`.                                                      |
| `test`         | `pnpm build && pnpm test`                                                   | Vitest, one project per package. The build comes first for the same reason.                                                                         |
| `test-related` | `pnpm build && pnpm exec vitest related --run --passWithNoTests <files>`    |                                                                                                                                                    |
| `test-shared`  | `none`                                                                      | No test uses a shared resource; the CLI tests start their own HTTP server on port 0.                                                                |
| `build`        | `pnpm build`                                                                | Builds `packages/*` with tsdown; needs Node `^22.18` or `^24.11`. CI also runs `pnpm build:examples` and `lingua check` on the examples.            |
| `dev`          | `none`                                                                      | The repo has no interface. A demo app can be started by hand with `pnpm --filter <example package name> dev --port <port>`.                         |

## Visual verification

Unattended: no

This repo has no interface, so no issue should carry the `ui` label. When a change alters what a demo app under `examples/` renders:

1. Run the `test` gate; it covers the hooks and components of every integration through Testing Library in jsdom.
2. Write exact steps for a person: the command `pnpm --filter <example package name> dev --port <port>`, the URL `http://localhost:<port>`, the locale to switch to, and what should appear on the page.
3. Report the change as not visually verified.

## Conventions

- Dependency direction is `client → core → cli`, `shared → core` and `shared →` each integration; integrations never import `@lingua-api/core`.
- Code runs on every Node 22.x and 24.x minor from 22.0.0: no native TS type stripping, `fs.promises.glob`, `util.styleText` or `require(esm)`; use `jiti`, `tinyglobby` and `picocolors`.
- Published packages ship ESM and CJS through tsdown, and their `exports` maps keep `import` and `require` entries with types; `shared` is bundled, never a runtime dependency; `client` stays zero-dependency.
- A change to a published package adds a hand-written changeset file under `.changeset/` (`pnpm changeset` is interactive); `@lingua-api/*` versions are fixed together.
- The API key is read only from the environment variable named by `api.keyEnv`; never log, write or commit a key; a literal `lk_live_` in a config stays a hard error.
- Tests never call the real Lingua API: inject `fetch`, or use a local `node:http` server on port 0.
- The merge rules in `docs/architecture.md` are invariants: `translate` never writes the source catalog; manual translations are never overwritten; catalogs and lockfile are written after every API batch; key order, shape and indentation are preserved.
- Placeholders, tags and `doNotTranslate` terms never reach the engine: format drivers swap them for `[[<n>]]` tokens (never letters an engine could translate), verify that each appears exactly once on restore, and otherwise report `tokenLost` and fall back to per-fragment translation. The fallback is flagged `needsReview` only when a token is lost again; then `translate` writes the source text, never the damaged translation, and reports the key. Tokens never contain letters (`docs/adr/0001-sentinel-tokens-are-letter-free-double-bracket-digits.md`); a lost token keeps the source text (`docs/adr/0003-lost-token-keeps-source-text.md`).
- Source text that looks like a token is tokenized itself in `protectTerms`, so restore can stay lenient (`docs/adr/0002-look-alike-source-text-is-tokenized.md`).
- Plural branches expand to the target locale's `Intl.PluralRules` categories, never the source locale's.
- Key paths are arrays in code and JSON Pointers (RFC 6901) when serialized; lockfile keys stay sorted.
- Integrations keep no module-level singletons; they read the runtime's own context or provider.
- Code works on Windows and Linux: `node:path` for paths, LF line endings.

## Review checklist

### Package boundaries and publishing

- An integration importing `@lingua-api/core`; a new runtime dependency in `client`; `shared` left as a runtime dependency instead of bundled.
- A change to a published package without a changeset.
- An `exports` map missing its ESM entry, CJS entry or types.

### Node and platform compatibility

- An API absent from Node 22.0.0; reliance on `require(esm)` or native TS type stripping.
- An `ExperimentalWarning` printed by the CLI.
- Hardcoded path separators or POSIX-only behaviour.

### Catalog and lockfile data safety

- The source catalog written by `translate`.
- A manual override overwritten, or pruned without being reported.
- Catalogs or lockfile not written after each API batch.
- Key order, catalog shape or indentation lost on write.
- Lockfile keys unsorted or not encoded as JSON Pointers.

### Placeholder and plural correctness

- A placeholder, tag or `doNotTranslate` term sent to the engine untokenized.
- Restore that does not check each token appears exactly once; a lost token that is not reported as `tokenLost`; a damaged or sentinel-bearing translation written to a catalog.
- Plural categories taken from the source locale.
- The number of vue-i18n plural forms changed.

### Secrets and API cost

- The API key read from anywhere but the environment variable, or printed in logs, errors or reports.
- A test that reaches the real API.
- Unchanged strings sent again, bypassing the lockfile diff.
- `check` or `--dry-run` making network requests.

### Integrations and SSR

- A module-level singleton.
- `"use client"` added to the `@lingua-api/next-intl` entry.
- An untranslated message not rendered through the runtime's own formatter.
- The translator shape (`t`, `t.rich`, `t.has`) diverging between integration packages.
