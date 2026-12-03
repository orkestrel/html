# html quality and performance campaign

## Goal

Make `@orkestrel/html` parse, shape, and render at a cost linear in its input with a host-native constant, keep every law its guide states under untrusted input, and align its tests and guide with that contract, so that msg's HTML layer and every other dependent can process a real mail or web body in milliseconds.

**Exit criterion.** Every row of § Claims is closed (implemented, repaired red-then-green, retained, or excluded with its reason), no finding stands above § Release bar, the § Performance bar holds in an interleaved comparison against bec4eac, and the release chain passes in a fresh clone of the accepted commit.

## Repositories

- `@orkestrel/html`, https://github.com/orkestrel/html: the package under work.
- `@orkestrel/msg`, https://github.com/orkestrel/msg: the consumer whose HTML layer opened this campaign. It adopts the release after it publishes.
- `@orkestrel/markdown`, `@orkestrel/template`, and `@orkestrel/browser` depend on html; their adoption is recorded in § Deferrals.

## Governing skills

- `orkestrel-harden` governs every unit: the hardening, methods, and equivalence references.
- `orkestrel-falsify` governs the audit round on the integrated result.
- `orkestrel-matrix` governs any tokenizer or tree-builder state the units make explicit.
- `orkestrel-publish` governs the release, which waits for the user's one-time code.

## Bounds

- Contract: the `@orkestrel/html` core barrel, its types in `src/core/types.ts`, and `guides/html.md`. A law the guide states holds for every input after the campaign as it was meant to before it; a change to a law is a design ruling with its reason.
- Hosts: Node 22.12 or later and the browsers the `core` environment serves.
- Inputs are untrusted: a malformed input ends in a document, never a throw, a hang, or a superlinear cost, and sanitized output stays safe when a browser parses it.
- Out of bounds: a namespace-aware tree, CSS parsing, a streaming tokenizer over partial input, and conformance with the WHATWG tree-construction algorithm beyond what the guide states.

## Claims

The design round rules each row. Evidence is `tmp/units/perf-evidence.md` for the P rows and the audit report (`tmp/units/audit-brief.md`) for the Q rows.

| Row | Capability | Ruling | Unit | Evidence |
| --- | ---------- | ------ | ---- | -------- |
| P1 | Source normalization without per-character allocation, the offsets map included | open | | Profiles: parse |
| P2 | Tokenizer per-token costs: `decodeEntities`, `scanHTMLIndex`, `#implied`, `lowercaseASCII`, `parseStartTag` | open | | Profiles: parse |
| P3 | Tree passes: `pruneDocument`, `walkNodes`, `mergeText`, `collapseText`, and distill's repeated whole-tree walks, in counted forms | open | | Profiles: sanitize, distill |
| P4 | Provenance derivation on every shaping result (`#derive`, `#traceSpan`, `resolveDerivations`) | open | | Profiles: sanitize, distill |
| P5 | `renderHTML` and `renderText` growth on attribute-heavy and nested-formatting input | open | | Census |
| Q1.1 | D1: a doctype identifier holding `>` survives sanitize and reopens the document in a browser | open | | `tmp/units/audit-report.md` D1 |
| Q1.2 | D2: `xmp`, `noembed`, and `noframes` are missing from `UNSAFE_ELEMENTS`, so a widened allowlist opens a handler | open | | D2 |
| Q1.3 | D3: `renderHTML` emits a raw body whose close sequence ends in `/` | open | | D3 |
| Q1.4 | D4: content past `MAX_DEPTH` slips through the sanitize floor and the distill prune as text | open | | D4 |
| Q1.5 | D5: `distill` with `base` writes refused schemes and loses idempotence | open | | D5 |
| Q1.6 | D6: `distill` collapses whitespace in inline elements nested in `pre` or `code` | open | | D6 |
| Q1.7 | D7: the AST fixpoint law fails on namespaced and non-ASCII attribute names, invalid doctype names, and a U+00A0 after a raw close | open | | D7 |
| Q1.8 | D8: sanitize is not a fixpoint on a URL with a control inside a character reference | open | | D8 |
| Q1.9 | D9: the sanitize fixpoint fails through a reparse when an unwrapped barrier exposes a block | open | | D9 |
| Q1.10 | D10: parse cost is quadratic on a quoted `>` with no bare close | open | | D10 |
| Q1.11 | D11: a guard-valid document that shares one node at several positions renders, walks, and folds incompletely | open | | D11 |
| Q1.12 | Code quality: untyped `throw new Error`, unexported `HTMLParse` and `HTMLStream`, forwarding `walk` and `fold`, the spine duplicated four times, an inline literal union, `attributeOf` and the non-guard `is*` names, multi-line comments, and exports without `@example` | open | | audit § Code quality |
| Q1.13 | Test sufficiency: assertions that cannot fail and the corpus gaps behind D1 to D11 | open | | audit § Test sufficiency |
| Q2 | Guide truth: no false sentence in `guides/html.md`, the README, or a TSDoc block | open | | the audit report |
| Q3 | `sanitize` unwraps `title` into body text: `<html><head><title>Weekly</title></head><body><p>B</p></body></html>` sanitizes to `Weekly<p>B</p>` | open | | `/home/user/msg/tmp/probes/html-layer.ts` on 0.0.20 |
| Q4 | An unclosed `head` never closes: `<head><title>T</title><p>Body text</p>` parses with the `p` inside `head`, so a consumer's `head` prune empties the body | open | | the same probe |
| Q5 | The parser keeps the line feed that follows a `pre` start tag: `<pre>\nx</pre>` reads `\nx` through `renderText` | open | | the same probe |
| Q6 | Host floor: `engines.node` reads `>=22.12.0` while the runtime dependency `@orkestrel/contract` 0.0.28 and scaffold's `DEFAULT_ENGINES` read `>=22.18.0` | open | | installed manifests, 2026-12-03 |

## Performance bar

The design round sets the factor per stage from the census and the profiles. Every stage stays linear: four times the input reads within the calibrated spread of four times the time.

## Release bar

A finding outside the claims blocks the release when it:

- lets sanitized output carry script, a handler, a refused URL scheme, or an unsafe element once a browser parses it;
- changes a well-formed input's document, or a law the guide states, without a design ruling;
- lets any input throw, hang, or cost superlinear time or memory;
- makes a public type, a guide sentence, or a TSDoc block false;
- slows a stage below its performance bar.

Every other finding enters § Deferrals.

## Stops

- The design round runs once, on one brief, after the audit reports. Reopen trigger: the user's ruling.
- Each unit takes one fix round. Reopen trigger: a fix round that closes its findings without adding a mechanism.
- Cost work stops at the performance bar. Reopen trigger: a consumer reading over the bar.

## Deferrals

| Deferral | Reopen trigger |
| -------- | -------------- |
| `@orkestrel/markdown`, `@orkestrel/template`, and `@orkestrel/browser` adopt html 0.0.21 | the release publishes and the user rules the wave |

## Open decisions

None recorded.

## State

- bec4eac adopts scaffold 0.0.154 and test 0.0.54; the release chain passes on that tree (`tmp/units/adopt-chain`).
- Census on the 0.0.20 build and profiles on bec4eac read 2026-12-03.
- The audit ran 2026-12-03 on `tmp/units/audit-brief.md` and confirmed 11 defects (`tmp/units/audit-report.md`): D1, D2, and D5 put a live handler or a refused scheme into sanitized or distilled output, and D10 is a quadratic parse. The design round runs on `tmp/units/design-brief.md`.
- msg's HTML layer (msg plan § HTML layer) pins `^0.0.21` and relies on the Q3 and Q4 rulings; Q3 to Q6 come from msg's design reconciliation of 2026-12-03.

## Sequence

1. Audit and census, then one design round with a subjective and an objective lane on one brief; reconcile into rulings, units, owned files, and bars.
2. Implement the units, each defect red then green and each rewrite against its shipped form, then measure.
3. Falsify round, release chain in a fresh clone, release on the user's one-time code, then msg adopts.
