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
- `orkestrel-matrix` governs the tokenizer and tree-builder state the units make explicit: the implied `head` close and the line feed after a preformatted start tag.
- `orkestrel-publish` governs the release, which waits for the user's one-time code.

## Bounds

- Contract: the `@orkestrel/html` core barrel, its types in `src/core/types.ts`, and `guides/html.md`. A law the guide states holds for every input after the campaign as it was meant to before it; a change to a law is a design ruling with its reason.
- Hosts: Node 22.18 or later (Q6) and the browsers the `core` environment serves.
- Inputs are untrusted: a malformed input ends in a document, never a throw, a hang, or a superlinear cost, and sanitized output stays safe when a browser parses it.
- Out of bounds: a namespace-aware tree, CSS parsing, a streaming tokenizer over partial input, and conformance with the WHATWG tree-construction algorithm beyond what the guide states. The implied `head` close (Q4) and the line feed dropped after `pre`, `listing`, and `textarea` (Q5) enter the guide's recovery table; every other tree-construction step stays out.

## Claims

The design round ran 2026-12-03 on `tmp/units/design-brief.md` (lanes `design-subjective` and `design-objective`, `planner` on Claude Opus 5.5); the reports are `tmp/units/design-subjective-report.md` and `tmp/units/design-objective-report.md`. Where the lanes split, § Design rulings rules. Evidence is `tmp/units/perf-evidence.md` for the P rows and `tmp/units/audit-report.md` for the Q rows.

| Row | Capability | Ruling | Unit | Evidence |
| --- | ---------- | ------ | ---- | -------- |
| P1 | Source normalization without per-character allocation, the offsets map included | implement: `HTMLSource` becomes `[source, shifts]`, each shift the normalized index where a CRLF's CR was removed, ascending; `normalizeSource` answers `[html, []]` with no copy when the input holds no CR and no NUL, and otherwise one replace pass and one entry per CRLF; `projectSpan(shifts, start, end)` maps a boundary to itself plus the shifts beneath it | U1 | Profiles: parse |
| P2 | Tokenizer per-token costs: `decodeEntities`, `scanHTMLIndex`, `#implied`, `lowercaseASCII`, `parseStartTag` | implement: `decodeEntities` answers its input when it holds no `&`, else one `replace` with a reference callback; `lowercaseASCII` answers its input when it holds no `A`–`Z`; `scanHTMLIndex` is a counted loop calling its predicate on the same indices in the same order; `parseStartTag`, `scanAttributes`, `scanTag`, and `scanDoctype` scan by counted loops with no per-character array; `#implied` walks the open stack from the top, bounded by `MAX_DEPTH` + 1 entries; `#coalesce` answers its input when no two text children touch | U1 | Profiles: parse |
| P3 | Tree passes: `pruneDocument`, `walkNodes`, `mergeText`, `collapseText`, and distill's repeated whole-tree walks, in counted forms | implement: one exported post-order spine, `reduceNodes`, under `foldNode`, `rewriteDocument`, `pruneDocument`, and `renderHTML`, each supplying its cap rule; it reads `children` through the iterator protocol as bec4eac does and keeps its `WeakSet` over containers alone; `walkNodes` and `renderText` stay their own loops; `extractRegion` takes one `walkNodes` pass; `mergeText` and `collapseText` answer their input when nothing changes | U3 | Profiles: sanitize, distill |
| P4 | Provenance derivation on every shaping result (`#derive`, `#traceSpan`, `resolveDerivations`) | implement: a derived handle keeps its lineage, and its first `span()` call resolves every node once and memoizes; every `span()` answer equals bec4eac's | U4 | Profiles: sanitize, distill |
| P5 | `renderHTML` and `renderText` growth on attribute-heavy and nested-formatting input | retain pending a reading: U6 reads both at four times the census size; `renderHTML` stays on the spine only where it reads no slower than bec4eac | U3, U6 | Census |
| Q1.1 | D1: a doctype identifier holding `>` survives sanitize and reopens the document in a browser | repair: a doctype ends at its first `>`, as a browser reads it; the renderer omits an identifier holding `>` and refuses a doctype name holding HTML whitespace or `>` | U1, U2 | `tmp/units/audit-report.md` D1 |
| Q1.2 | D2: `xmp`, `noembed`, and `noframes` are missing from `UNSAFE_ELEMENTS`, so a widened allowlist opens a handler | repair: `UNSAFE_ELEMENTS` adds `noembed`, `noframes`, `plaintext`, and `xmp`, every element a browser tokenizes as raw text or plaintext while this parser reads markup | U4 | D2 |
| Q1.3 | D3: `renderHTML` emits a raw body whose close sequence ends in `/` | repair: the exported `findRawClose(value, name, offset)` finds `</name` under ASCII case folding followed by HTML whitespace, `/`, or `>`; `scanRawText` and `renderHTMLPart` both call it | U1, U2 | D3 |
| Q1.4 | D4: content past `MAX_DEPTH` slips through the sanitize floor and the distill prune as text | repair: `pruneDocument` hands no children to an element at level `MAX_DEPTH`, the deepest the parser represents; parse, render, walk, and fold keep their caps | U3 | D4 |
| Q1.5 | D5: `distill` with `base` writes refused schemes and loses idempotence | repair: a resolved value `sanitizeURL` refuses keeps its written value, the rule `guides/html.md` states for an unresolvable value | U4 | D5 |
| Q1.6 | D6: `distill` collapses whitespace in inline elements nested in `pre` or `code` | repair: the content prune stops collapsing; text beneath any `pre` or `code` ancestor stays literal, and every other text node collapses through `rewriteDocument` | U4 | D6 |
| Q1.7 | D7: the AST fixpoint law fails on namespaced and non-ASCII attribute names, invalid doctype names, and a U+00A0 after a raw close | repair: the renderer refuses only an empty attribute name or one holding HTML whitespace, `=`, `/`, `"`, `'`, `<`, or `>`, folds every name with `lowercaseASCII`, and renders a literal element as its encoded text children alone; `sanitizeAttributes` keeps refusing `:` as its own rule | U2, U4 | D7 |
| Q1.8 | D8: sanitize is not a fixpoint on a URL with a control inside a character reference | repair: `sanitizeURL` repeats strip and decode to their joint fixpoint within its existing pass bound and refuses a value that does not settle | U4 | D8 |
| Q1.9 | D9: the sanitize fixpoint fails through a reparse when an unwrapped barrier exposes a block | repair by narrowing the law: `sanitize` is a fixpoint on its own output, and `y = parse(render(sanitize(d)))` is a fixpoint of `sanitize` and of the roundtrip | U4, U5 | D9 |
| Q1.10 | D10: parse cost is quadratic on a quoted `>` with no bare close | repair: a per-parse latch; after `scanTag` fails at the end of input, each later tag-like `<` takes the failure recovery path; no answer changes (`tmp/units/design-objective-report.md` § 3 D10 carries the proof) | U1 | D10 |
| Q1.11 | D11: a guard-valid document that shares one node at several positions renders, walks, and folds incompletely | repair: `isHTMLNode` and `isHTMLDocument` refuse a container reached twice and admit a shared leaf; every spine treats a repeated container as childless; the `HTML.map` TSDoc states the one-position law | U3 | D11 |
| Q1.12 | Code quality: untyped `throw new Error`, unexported `HTMLParse` and `HTMLStream`, forwarding `walk` and `fold`, the spine duplicated four times, an inline literal union, `attributeOf` and the non-guard `is*` names, multi-line comments, and exports without `@example` | repair: each throw leaves with the lookup that could miss (U1, U3); `HTMLParse` and `HTMLStream` are barreled with `@example` (U5); `walk` and `fold` are retained; the spine is P3; the union becomes `HTMLTextMode` in `types.ts` (U2); the names are renamed per § Design rulings (U5); every comment holds one line and every export carries `@example` (U5) | U1, U2, U3, U5 | audit § Code quality |
| Q1.13 | Test sufficiency: assertions that cannot fail and the corpus gaps behind D1 to D11 | repair: each assertion that cannot fail becomes a value assertion a named mutant kills, and each defect's corpus rows go red, then green | each unit for its rows | audit § Test sufficiency |
| Q1.14 | D12: a `script` body ends at its first close tag, where a browser follows the script data escape states: `<script><!--<script></script><p>after</p>` parses to a `script` and a `p` that Chromium reads as one `script`, and a legacy `<!-- document.write("<script>…</script>") //-->` body leaves its tail as body text after `sanitize` | repair: `findRawClose` follows the WHATWG script data states when its name folds to `script`, and `renderHTMLPart` writes a raw body only when `findRawClose` finds the written close tag at the body's end | U7 | U2's Chromium reading, 2026-12-03 |
| Q2 | Guide truth: no false sentence in `guides/html.md`, the README, or a TSDoc block | repair: each unit fixes the sentences its change makes false, found by the searches in § Design rulings; U5 sweeps the rest | every unit, U5 | the audit report |
| Q3 | `sanitize` unwraps `title` into body text: `<html><head><title>Weekly</title></head><body><p>B</p></body></html>` sanitizes to `Weekly<p>B</p>` | implement: `METADATA_ELEMENTS` (`base`, `basefont`, `bgsound`, `link`, `meta`, `noframes`, `noscript`, `script`, `style`, `template`, `title`); sanitize removes a member the allowlist does not name whole, so the example reads `<p>B</p>`; an allowlist naming `title` keeps it | U1, U4 | `/home/user/msg/tmp/probes/html-layer.ts` on 0.0.20 |
| Q4 | An unclosed `head` never closes: `<head><title>T</title><p>Body text</p>` parses with the `p` inside `head`, so a consumer's `head` prune empties the body | implement: an open `head` closes at a start tag outside `METADATA_ELEMENTS` and `head`, and at text holding a character other than HTML whitespace, unless a `template` stands between; `IMPLIED_BARRIERS` gains the `head` row; the states enter `tests/fixtures/matrices/parsers.md` | U1 | the same probe |
| Q5 | The parser keeps the line feed that follows a `pre` start tag: `<pre>\nx</pre>` reads `\nx` through `renderText` | implement: the parser drops one LF after a `pre`, `listing`, or `textarea` start tag; the renderer writes one LF when that element's first text child starts with LF; `renderText` preserves whitespace beneath every `PREFORMATTED_ELEMENTS` member | U1, U2 | the same probe |
| Q6 | Host floor: `engines.node` reads `>=22.12.0` while the runtime dependency `@orkestrel/contract` 0.0.28 and scaffold's `DEFAULT_ENGINES` read `>=22.18.0` | repair: `>=22.18.0` in `package.json`, the lockfile root, and the README | U5 | installed manifests, 2026-12-03 |

### Design rulings

- **Exports.** `.claude/rules/architecture.md` states that every declaration in a centralized file is exported, which refuses the module-private spine and raw-close predicate either lane proposed. `reduceNodes` and `findRawClose` are exported with TSDoc, `@example`, and guide rows.
- **P1 representation.** The shift list over the dense offsets map: the brief admits the type change (greenfield, no alias), and the dense map costs one number per input character. msg reads neither `normalizeSource` nor `projectSpan` (Grep, 2026-12-03); a `projectSpan` answer beyond the source is part of the changed contract.
- **`#implied`.** The open-stack walk over the objective lane's inverse tables: the stack never exceeds `MAX_DEPTH` + 1 entries, so the walk is bounded per tag, and `constants.ts` holds written data, so an inverse table would be hand-listed and proven. Reopen: the nesting shape misses the parse factor.
- **D9.** Narrow the law over the objective lane's conditional reparse: the safety law does not depend on it, the pre-check is exact only for implied closes, and its reparse answers `undefined` from `span()`. The stronger law enters § Deferrals.
- **D10.** The objective lane's latch over the subjective lane's browser quote reading: the latch changes no answer and carries a proof, and the browser reading changes the answers of malformed tags.
- **D5.** The written value over the objective lane's removal: `guides/html.md` already states that rule for an unresolvable value, and a second distill resolves to the same refusal.
- **D6.** The subjective lane's `walkNodes` and `rewriteDocument` pass over the objective lane's `collapseDocument`, which would add an export the pass does not need.
- **Q3.** `METADATA_ELEMENTS` over adding `title` to `UNSAFE_ELEMENTS`: `title` acts on nothing, this parser reads it as RCDATA (`LITERAL_ELEMENTS`), and the D7 literal render writes only its text, so an allowlist naming `title` cannot open the D2 hole. msg's input reads `<p>B</p>` under either arm.
- **Q4.** Implement over the objective lane's retain: omitting `</head>` is valid HTML, so bec4eac answers a well-formed input wrongly, and the rule is bounded to one barrier row and one text close. § Bounds names it.
- **Names.** Rename over the subjective lane's retain: `.claude/rules/names.md` § Fixed derivation/construction forms reserves `is*` for a total `Guard<T>` and `*Of` for a combinator, and `matches*` is the predicate prefix. `isVoidElement`, `isRawElement`, `isLiteralElement`, `isBlockElement`, `isEmptyElement`, and `isSafeURL` become `matchesVoidElement`, `matchesRawElement`, `matchesLiteralElement`, `matchesBlockElement`, `matchesEmptyElement`, and `matchesSafeURL`; `attributeOf` becomes `findAttribute`. msg has written no call to them, and the dependents' adoption carries their renames. Each unit names its added declarations in these forms.
- **Audit questions.** (1) A document holding one container at two positions is invalid (D11). (2) Retain: `stream()` and `foldNode` are total over values `isHTMLNode` admits, and their TSDoc states that precondition. (3) `distill` pads an unwrapped `BLOCK_ELEMENTS` member with one space at each edge; `sanitize` is unchanged. (4) `distill` keeps an empty `td` or `th`. (5) Exclude: `sanitize` removes `noscript` whole under every allowlist. (6) Retain and document: a repeated container renders childless, so a hand-built `p` holding itself renders `<p><p></p></p>`.
- **Provenance retention.** Accept: a derived handle retains its parent chain until it is collected, and the `HTML.span` TSDoc states it.
- **Proof.** Each rewritten function keeps its bec4eac form under `tests/` as an oracle (the codec 0.0.13 precedent) and equals it over the corpus and generated inputs, apart from the inputs a defect row changes, each pinned by its own claim. The claims are the lanes' § 4 tables, mapped to these rulings; a claim tied to an arm § Design rulings refuses falls away.
- **Searches.** Each unit runs, over `src/`, `tests/`, `guides/`, and `README.md`: `logarithm`, `offsets|projectSpan|normalizeSource|HTMLSource`, `exactly why`, `opposite trade|same cap`, `cycle-checked|tracks ancestors`, `writable attribute-name`, `left exactly as written`, `empty non-void`, `except inside`, `22\.12`, `UNSAFE_ELEMENTS`, and the renamed names, and fixes each sentence its rows make false.

### Units

| Unit | Rows | Role | Owns | After | Estimate (lane hours) |
| ---- | ---- | ---- | ---- | ----- | --------------------- |
| U1 | P1, P2, D1 and D3 parser sides, `findRawClose`, D10, Q4, Q5 parser side, `METADATA_ELEMENTS`, `PREFORMATTED_ELEMENTS`, the `IMPLIED_BARRIERS` `head` row, the `#coalesce` throw | `opus`, objective lane | `HTMLParse.ts`, `parsers.ts`, `constants.ts` apart from `UNSAFE_ELEMENTS`, `types.ts` `HTMLSource`, the tokenizer region of `helpers.ts`, `parsers.test.ts`, the tokenizer region of `helpers.test.ts`, `tests/fixtures/matrices/parsers.md`, the parse oracles | none | 8 |
| U3 | P3, P5 spine side, D4, D11, the `mergeText` throw, the traversal assertions that cannot fail | `opus`, objective lane | the traversal region of `helpers.ts` (`reduceNodes`, `walkNodes`, `foldNode`, `rewriteDocument`, `pruneDocument`, the `renderHTML` traversal, `mergeText`, `collapseText`, `extractRegion`), `validators.ts`, `validators.test.ts`, the traversal region of `helpers.test.ts`, the `setup.ts` builders | none; parallel with U1 on disjoint regions | 6 |
| U2 | D1, D3, and D7 renderer sides, the literal render, Q5 renderer and `renderText`, `HTMLTextMode` | `opus`, objective lane | the `renderHTMLPart`, encoder, and `renderText` region of `helpers.ts`, `types.ts` `HTMLTextMode`, their tests | U1, U3 | 3 |
| U4 | P4, D2, Q3 in `#cleanNode`, D5, D6, D7 folding, D8, the D9 law test, audit questions 3 and 4 | `opus`, objective lane | `HTML.ts`, the `sanitizeURL`, `sanitizeAttributes`, and `resolveAttributes` region of `helpers.ts`, `UNSAFE_ELEMENTS`, `HTML.test.ts`, `integration.test.ts`, `tests/fixtures/matrices/html.md`, the `setup.ts` corpus | U1, U3; parallel with U2 | 7 |
| U5 | Q1.12 names, barrel, comments, and examples; Q2; Q6 | `opus`, subjective lane | `index.ts`, the renamed names across `src/` and `tests/`, `guides/html.md`, `README.md`, `tests/guides.test.ts`, TSDoc lines in `src/core`, `package.json` `engines` and the lockfile root | U1 to U4, U7 | 5 |
| U6 | the bar | `builder` writes the instrument; `verifier` runs it | `tmp/baseline/0.0.20` (the published 0.0.20 build, whose source equals bec4eac's), `tmp/probes/` stage probe and interleave plans | instrument: none; readings: U2, U4, U7 | 2 |
| U7 | Q1.14 (D12) | `opus`, objective lane | `findRawClose` and the `scanRawText` TSDoc in `helpers.ts`, the raw-body expression of `renderHTMLPart`, their cases in `helpers.test.ts` and `HTMLParse.test.ts`, one appended `HTML.test.ts` describe, and their guide rows | U2; parallel with U4 | 3 |

Wave 1: U1, U3, and the U6 instrument. Wave 2: U2 and U4, then U7 beside U4. Wave 3: U5 and the U6 readings. U1 and U3 run in parallel worktrees on disjoint regions of `helpers.ts` and `helpers.test.ts`, each merging `--ff-only` to the accepted main first, and the Orchestrator merges the import blocks both edit. Every unit runs format, lint, typecheck, and its project's tests on the touched scope, proves each defect red at bec4eac, and probes each load-bearing line with `mutate.ts`. The falsify round reviews on Claude Opus 5.5.

## Performance bar

Ruling 2026-12-03, at the user's direction: comparison runs against 0.0.20 stop. The readings already taken stand: U1 to U7's own, and the U6 readings on feffcfa over `newsletter`, `article`, `entities`, `attributes`, `nesting`, and `unclosed`, where every row meets its bar. Every later reading measures the latest build against itself: each stage at 4 times the input reads within its spread of 4 times its time, on all ten shapes, through `tmp/probes/growth.ts` on the release build, and each fix unit reads its own change before and after on the latest code. The following text records the bar the units met.

The bar reads each stage at the census sizes in an interleaved comparison against `tmp/baseline/0.0.20` with identical-side calibration (`orkestrel-harden` § Scripts, `interleave.ts`). Each factor sits under both lanes' removal estimates from the profiles (parse 5.0× and 5.7×, sanitize 1.8× and 1.9×, distill 2.2× and 2.3×).

| Stage | Shapes | Factor |
| ----- | ------ | ------ |
| Parse | all ten | 4× |
| Sanitize | newsletter, article, unclosed, comments | 1.5× |
| Distill | newsletter, article, unclosed, comments | 1.75× |
| Sanitize | entities, attributes, nesting, formatting, raw | no slower beyond the calibrated spread |
| Distill | entities, attributes, nesting, formatting, raw, text | no slower beyond the calibrated spread |
| `renderHTML`, `renderText` | all ten | no slower beyond the calibrated spread |

Every stage stays linear on every shape and on the D10 shape: four times the input reads within the calibrated spread of four times the time. Sanitize on `text` runs in microseconds at both census sizes and reads constant time, so process-to-process variation outruns any factor there and its growth alone carries it.

The calibrated spread of a plan is the larger of its identical-side relative change and 2 times the larger side's deviation over its median. Each plan runs 8 rounds, the count at which the identical-side change of `newsletter` sanitize stops shrinking and sits under the smallest margin between a factor and its removal estimate (sanitize, 1.5× against 1.8×). The instrument is `tmp/probes/bar/` (`stage.ts`, `plans.ts`, `run.ts`).

## Release bar

A finding outside the claims blocks the release when it:

- lets sanitized output carry script, a handler, a refused URL scheme, or an unsafe element when a browser parses it;
- changes a well-formed input's document, or a law the guide states, without a design ruling;
- lets any input throw, hang, or cost superlinear time or memory;
- makes a public type, a guide sentence, or a TSDoc block false;
- slows a stage below its performance bar.

Every other finding enters § Deferrals.

## Stops

- The design round runs once, on one brief, after the audit reports. Reopen trigger: the user's ruling.
- Each unit takes one fix round. Reopen trigger: a fix round that closes its findings without adding a mechanism.
- Cost work stops at the performance bar. Reopen trigger: a consumer reading over the bar. A stage that misses its bar after its fix round is ruled from a fresh profile, never from an added micro-optimization.
- D9 stops at the narrowed law. Reopen trigger: a falsify finding that one reparse does not settle.
- D4 stops at the level-`MAX_DEPTH` prune. Reopen trigger: a consumer reporting lost legitimate text at that level.

## Deferrals

| Deferral | Reopen trigger |
| -------- | -------------- |
| `@orkestrel/markdown`, `@orkestrel/template`, and `@orkestrel/browser` adopt html 0.0.21, renaming their calls to the renamed exports | the release publishes and the user rules the wave |
| The stronger D9 law through a second tree builder, or a conditional reparse | the D9 reopen trigger, or a ruling that widens WHATWG conformance |
| Inverse implied-close tables in place of the open-stack walk | the nesting shape misses the parse factor |
| `parseDocument` without span recording | a parse profile after U1 names span projection above the calibrated spread |
| A `Set` in place of the `WeakSet` over containers | a profile names the membership set |
| One output buffer for `renderHTML` and `renderText` | the U6 reading at four times the size grows outside the spread |
| Block padding in `sanitize` | msg reads glued words in sanitized mail |
| Distill stability through a reparse | a consumer reports a distill result that changes through a reparse |
| Raw-text parsing of `xmp`, `noembed`, `noframes`, and `plaintext` in the parser | a fidelity report on unsanitized parse output; sanitize safety does not depend on it |

## Open decisions

None recorded.

## State

- bec4eac adopts scaffold 0.0.154 and test 0.0.54; the release chain passes on that tree (`tmp/units/adopt-chain`).
- Census on the 0.0.20 build and profiles on bec4eac read 2026-12-03.
- The audit ran 2026-12-03 on `tmp/units/audit-brief.md` and confirmed 11 defects (`tmp/units/audit-report.md`): D1, D2, and D5 put a live handler or a refused scheme into sanitized or distilled output, and D10 is a quadratic parse.
- The design round ran 2026-12-03 and is reconciled in § Claims and § Design rulings. U1 and U3 run in worktrees based on ea2b817.
- Accepted: the U6 instrument, `tmp/probes/bar/`. Two smoke runs of the 0.0.20 build against itself (`tmp/probes/bar/smoke-text/report.md`, `smoke-comments/report.md`) read every factor within its spread apart from `text` sanitize (0.781 and 1.178 against 0.134), which § Performance bar moves to growth alone. The same smoke reads growth 1.936 for `renderText` and 1.671 for distill on `text` against the linear bar of 1; the wave 3 readings rule P5 and the one-buffer deferral on them, and U2 reads `renderText` growth on `text` before it changes the renderer. Process: the instrument ran `stage.ts` twice outside the lane.
- Accepted: U3 (c546f4c, from worktree commit 4a77f11 on ea2b817), with the `HTMLHandlerMap` sentence it handed back applied in 014d3aa. `reduceNodes` carries `foldNode`, `rewriteDocument`, `pruneDocument`, and `renderHTML`, each equal to its bec4eac form (handler calls included) on every document holding each container at one position; 14 tests in the three owned files fail against the 0.0.20 build and pass on c546f4c, and 20 `mutate.js` probes each fail a test. The parser's deepest element sits at level 64 with a document's child at level 1, so D4 drops the overflow text and the `visible` run the parser appends to it. A one-run census reads sanitize at 0.56 to 0.86, distill at 0.12 to 0.82, and `renderHTML` at 0.33 to 0.93 of the baseline's time; `renderHTML` on the spine reads no slower than its own counted loop (24.58 ms against 24.95 ms on `attributes`, 9 interleaved rounds). Gates on 014d3aa in a clean clone: `format:check`, `lint:check`, `check`, `build`, `test:src`, `test:setup`, `test:guides`, `test:policy`, and `test:config` exit 0 (`tmp/lane/orch-*.log`; receipts `tmp/lane/hu3-wt/`).
  - `walkNodes` keeps the baseline's descending index read, which the brief misnamed ascending; its equivalence test reads bec4eac's order.
  - Outside the equivalence contract and accepted: `rewriteDocument` passes through a shared leaf or repeated container at the cap where bec4eac called its handler, and `foldNode` calls the `doctype` handler on a primitive child where bec4eac threw.
  - For U2: `renderText` skips every repeated node, so a shared text leaf renders once and a repeated container not at all.
  - For U5: `guides/html.md` line 266 ("tracks ancestors"), line 271 (the `pruneDocument` cap bullet), and line 372 ("explicit ancestor tracking"); the `hostile` and `adversarially` terms at lines 74, 98, 266, 325, 370, and 729 to 732 and in the test title "over a hostile deep document"; and line 370, whose `walkNodes` `try` sentence U5 rereads against the source.
- Accepted: U1 (0b32a0f, from worktree commit 01ec50c on ea2b817). 15 of 203 tests in the owned files fail against the 0.0.20 build and pass on 0b32a0f, and 14 `mutate.js` probes each fail a test. D10: the 0.0.20 build grows 19.15 times at four times a quoted `>` run (101.38 ms to 1941.02 ms) and 0b32a0f grows 3.6 times (0.67 ms to 2.41 ms). A one-run census reads parse at 0.0001 (`text`) to 0.273 (`formatting`) of the baseline's time at 1,000,000 characters, every shape linear. Chromium agrees with each D1, D3, Q4, and Q5 rule, apart from a nested `<head><head>`, which Chromium ignores and this parser nests. Gates on 0b32a0f: `format:check`, `lint:check`, `check`, `build`, `test:src`, `test:setup`, `test:guides`, `test:policy`, and `test:config` exit 0 (`tmp/lane/orch-*.log`; receipts `tmp/lane/hu1-wt/`).
  - Rulings on U1's decisions: `noframes` joins `template` in the `head` row of `IMPLIED_BARRIERS`, because Chromium reads `noframes` as raw text inside `head`; a text run's leading whitespace stays in `head`; a reference that decodes to a line feed is dropped after a preformatted start tag; and the parse differential runs against the ported oracle in `tests/setup.ts`.
  - Merge: `tests/setup.ts` holds one type import and one value import from `@src/core`, and the guide's two tables merged row by row against ea2b817 (`tmp/probes/resolve-tables.ts`).
  - For U2: a `head` holding a child outside `METADATA_ELEMENTS` does not survive `parse(render(d))`. For U4: the `HTML` constructor copies its span map. For U5: `guides/html.md` line 232 credits implied closes to `IMPLIED_CLOSERS` alone, and the differential corpus repeats the roundtrip source list.
  - Process: U1 wrote one empty file through a shell redirection and deleted it.
- Accepted: U2 (d63f339, from worktree commit a91e159 on e96c75a). Red at the 0.0.20 build and green on d63f339: D1 doctype identifiers, D3 raw closes ended by `/`, D7 namespaced, non-ASCII, and no-break-space names, the literal render, Q5 line feeds and `renderText` whitespace beneath `listing` and `textarea`, and D11 shared leaves. 17 `mutate.js` probes each fail a test. Over 85,219 parsed and sanitized documents, `renderHTML` differs from 0.0.20 on 15 and `renderText` on 6, each a D1, D3, D7, Q5, or D11 input, and `parse(render(d))` equals `d` on every one. Chromium agrees with 26 of 26 D1, D3, D7, and Q5 outputs. `renderText` on `text` reads 12.8 ms against 195.6 ms at 4,000,000 characters, after a single-pass whitespace rewrite removed the whole-string copies that made 55.9% of its profile garbage collection (`tmp/lane/u2-wt/`).
  - Ruling on U2's deviation A: Chromium reads `<script><!--<script></script><p>after</p>` as one `script`, through the script data escape states the raw-close scanner does not model. Row Q1.14 (D12) and unit U7 repair it before release.
  - Ruling on U2's deviation B: the `text` growth repair is accepted. `renderText` growth on `newsletter`, `entities`, and `attributes` (1.70, 1.51, and 1.48 against spreads of 0.41, 0.19, and 0.20) and `renderHTML` growth on `newsletter` and `comments` stay with the U6 readings, which calibrate growth against the 0.0.20 build's own growth across the same sizes before P5 and the one-buffer deferral are ruled; no change lands before that reading.
  - Gates on d63f339, in a clean clone (`tmp/gates-u2`): `format:check`, `lint:check`, `check`, `build`, `test:src` (394), `test:setup` (35), `test:guides` (34), `test:policy` (188, 1 skipped), and `test:config` (667, 16 skipped) exit 0 (`tmp/gates-u2/tmp/lane/u2-gates-*.journal`).
  - For U5: `guides/html.md` line 329 (the colon is a writable attribute-name character) and line 334 ("A doctype survives untouched"), `README.md` line 66 (preformatted whitespace beneath `pre` alone), `src/core/types.ts` line 353 and `src/core/HTML.ts` line 216 (a doctype is untouched), and `src/core/helpers.ts` line 1028 (a repeated raw or literal element renders its text again).
- Accepted: U7 (b7b5145, from worktree commit cd8d49e on a5413f0). `findRawClose` reads a `script` body through the WHATWG script data states, and `renderHTMLPart` writes a raw body only when `findRawClose` finds the appended close tag at the body's end. Red at a5413f0 and green on b7b5145: 9 tests across `HTMLParse.test.ts`, `helpers.test.ts`, and the appended `script data states` describe of `HTML.test.ts`, the legacy `document.write` input sanitizing to `<p>after</p>` among them. 14 `mutate.js` probes each fail a test.
  - Equivalence: no parse, render, sanitize, or distill answer changes outside a script input over 325 corpus, audit, and census inputs; `findRawClose` differs from a5413f0 on 0 of 89,600 generated `style`, `title`, and `textarea` values and on 0 of 89,568 `script` values holding no `<!--`. A literal state machine over the 17 script data states agrees on 227,625 generated values (`tmp/probes/u7/`).
  - Chromium 153 agrees with 25 of 25 claim sources and renderings, both of U2's disagreements, and 11,110 of 11,110 generated script bodies.
  - Cost: parse on `raw` reads 259 times and on `comments` 9.52 times faster than 0.0.20 at 1,000,000 characters (spreads 0.085 and 0.0625), and growth to 4,000,000 is linear on `raw`, `comments`, and an alternating escape body. Against a5413f0 the `raw` parse reads 1.427 ms against 0.265 ms, a cost of the per-`<` name read inside script bodies; the bar holds, so it stays with the U6 readings (`tmp/lane/u7-wt/`).
  - Gates on b7b5145, in a clean clone (`tmp/gates-u7`): `format:check`, `lint:check`, `check`, `build`, `test:src` (403), `test:setup` (35), `test:guides` (34), `test:policy` (188, 1 skipped), and `test:config` (667, 16 skipped) exit 0 (`tmp/gates-u7/tmp/lane/u7-gates-*.journal`).
  - For U5: `src/core/constants.ts` lines 35 to 43 and `guides/html.md` line 55 (the `RAW_ELEMENTS` summary: the body runs to the case-insensitive matching close tag), `src/core/helpers.ts` line 1059 (the `renderHTML` remark on raw bodies holding their close tag), and `guides/html.md` line 240 (every recovery row's test sits in `parsers.test.ts`; the script data clause sits in `HTMLParse.test.ts`).
  - The falsify round rules whether the script-state oracle joins `tests/setup.ts` as a test.
  - Process: U7 wrote `tmp/u7/check.err` through a shell redirection.
- Accepted: U4 (be9e960, from worktree commit 8c191f0 on e96c75a). D2, Q3, D5, D6, D7 folding, and D8 each go red at e96c75a through a mutant that restores the claim's line and green on be9e960; audit questions 3 and 4 hold (distill pads a non-empty unwrapped block and keeps an empty `td` or `th`); the D9 law reads in its narrowed form over the roundtrip corpus and 400 implied sources. 15 of 16 `mutate.js` probes fail a test, and m03 (the span memo skipped) survives as a speed-only line whose census reads `span()` over every node at 320.8 ms against 1.6 ms on `newsletter` sanitize.
  - P4: every `span()` answer on sanitized and distilled handles equals the bec4eac eager derivation (8 and 17 inputs excluded, each a D2, Q3, D8, or padding row), and a derived handle resolves nothing before its first `span` call. The constructor reads the parsed span map without copying it, which cost 10.9% to 24.0% of parse on the heavy shapes.
  - Bar on U4's tree against 0.0.20 (8 rounds, 250,000 and 1,000,000 characters): sanitize reads 1.80 to 2.29 times on `newsletter`, `article`, `unclosed`, and `comments` (bar 1.5) and distill 2.06 to 2.58 (bar 1.75); every other sanitize and distill row reads no slower. `renderText` on `article` and `raw` and `renderHTML` on `text` read below 1 on that tree, which predates U2; the U6 readings take them on the integrated build (`tmp/lane/u4-wt/bar-post-*`).
  - Chromium reads no live handler and no refused scheme in 10 of 10 D2, Q3, and D5 outputs, where 0.0.20 holds 3 of 10.
  - Merge: `tests/setup.ts` takes the union of U2's and U4's `@src/core` value imports; every other file merged without conflict, and `npx tsc --noEmit` exits 0 on be9e960.
  - Gates on be9e960, in the main checkout: `format:check`, `lint:check`, `check`, `build`, `test:src`, `test:setup`, `test:guides`, and `test:config` exit 0. `test:policy` exits 1 on two portability cases that name only the `scripts/*.sh` files of the live U5 worktree under `.claude/worktrees/`; it reruns in the clean clone `tmp/u6r` at feffcfa.
  - For U5: `guides/html.md` lines 113, 290, 331, and 733, `README.md` line 75, `src/core/types.ts` lines 338 to 342, 366 to 371, and 404 to 407, and `src/core/helpers.ts` line 234 (the reparse law, the unwrap and empty-element wording, and the doctype sentence).
  - Process: U4 wrote under `tmp/` with `cp`.
- Wave 3 dispatched 2026-12-03: U5 from `tmp/units/u5-brief.md` in a worktree on feffcfa, and the U6 readings from `tmp/units/u6-readings-brief.md` on a clean clone of feffcfa.
  - Ruling on the readings: the 0.0.20-against-itself half is cut. The run against 0.0.20 holds its own growth calibration, because the candidate's growth over the baseline's growth equals the 250,000 factor over the 1,000,000 factor, so P5 and the one-buffer deferral rule from that ratio against the row's spread.
  - Ruling on order: the falsify round runs now on feffcfa beside U5 and the readings, from `tmp/units/falsify-brief.md` (one `reviewer` lane on Claude Opus 5.5, objective, over a clean clone). U5 changes names, TSDoc, and guide prose only, so its diff takes a `checker` pass on its acceptance criteria in place of a second round. The fresh-clone release chain and the packed-consumer smoke run on the release commit.
- U6 readings on feffcfa, cut at the user's direction to `newsletter`, `article`, `entities`, `attributes`, `nesting`, and `unclosed` (`tmp/probes/bar/u6r/`, 8 rounds, 250,000 and 1,000,000 characters): no row misses. Parse reads 3.77 to 22.18 times 0.0.20, sanitize 1.50 to 2.22, distill 1.07 to 2.51, `renderHTML` 1.22 to 1.92, and `renderText` 1.07 to 2.09. `unclosed` parse reads 3.77 and 4.04 against its 4× bar at a spread of 0.146, within spread. P5 and the one-buffer deferral close on these rows: every `renderHTML` and `renderText` row reads at least as fast as 0.0.20 at both sizes; the release growth probe reads the latest build's own growth.
- Falsify round on feffcfa (`tmp/units/falsify-brief.md`): `FAIL 3, 5, 7, 8, 9`, with findings F1 and F2 below the bar. U8 carries claims 3, 5, and 9, F1, and F2; claims 7 and 8 close by narrowed TSDoc in U8 (`tmp/units/u8-brief.md`).
- Accepted: U5 (97d391a, from worktree commit fb36416 on feffcfa). The predicates take the `matches` verb and `attributeOf` becomes `findAttribute`; the barrel exports `HTMLParse` and `HTMLStream`; the guide and README sentences U4 listed are corrected; and the engines floor reads `>=22.18.0`, matching the README. The source diff holds renamed declarations and calls, imports, TSDoc, and the two barrel lines, and no other logic line; that filter stands in for the `checker` pass.
  - Gates on 97d391a, in the clean clone `tmp/u6r`: `format:check`, `lint:check`, `check`, `build`, and `npm test` exit 0 in 30.8 s (`tmp/lane/hg5.journal`).
  - Process: U5 wrote logs through shell redirection and sent output to `/dev/null`.
- U8 dispatched 2026-12-03 from `tmp/units/u8-brief.md` in a worktree on 97d391a. The brief names the five void additions from the HTML Standard § 13.3 list (`basefont`, `bgsound`, `frame`, `keygen`, and `param`).
- Next action: integrate U8, take a closure check on its findings, then run the growth probe and the release chain on the accepted commit.
- msg's HTML layer (msg plan § HTML layer) pins `^0.0.21` and relies on the Q3 and Q4 rulings; Q3 to Q6 come from msg's design reconciliation of 2026-12-03.

## Sequence

1. Audit and census, then one design round with a subjective and an objective lane on one brief; reconcile into rulings, units, owned files, and bars.
2. Implement the units, each defect red then green and each rewrite against its shipped form, then measure.
3. Falsify round, release chain in a fresh clone, release on the user's one-time code, then msg adopts.
