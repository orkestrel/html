# HTML

How do `sanitize`, `distill`, and `HTMLStream` classify nodes, enforce security and region boundaries, and advance shallow document streams?

## Reading

- Each row is one rule: every non-blank condition cell must match for the row to fire.
- Blank condition cells impose no restriction on that column.
- `holds` rows describe implemented behavior verified against `'ruled'` and `'today'`.
- `owed <unit>` rows record target behavior not yet delivered; `out` rows are retired.

## Axes

| column      | part      | from                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| surface     | condition | Entry surface (`sanitize`, `distill`, `stream`)                                                                                                                                                                                                                                                                                                                                           |
| node        | condition | AST node class in sanitize (`document`, `comment`, `doctype`, `unsafeElement`, `metadataElement`, `disallowedElement`, `voidElement`, `safeElement`)                                                                                                                                                                                                                                      |
| comments    | condition | `HTMLSanitizeOptions.comments` policy (`drop`, `keep`)                                                                                                                                                                                                                                                                                                                                    |
| syntax      | condition | Comment lexical roundtrip safety (`clean`, `hostile`)                                                                                                                                                                                                                                                                                                                                     |
| allowlist   | condition | Sanitize allowlist mode (`default`, `widened`, `hostileOption`)                                                                                                                                                                                                                                                                                                                           |
| attrPolicy  | condition | Attribute and URL class (`safeAttr`, `bannedAttr`)                                                                                                                                                                                                                                                                                                                                        |
| region      | condition | Distill input or option regime (`boilerplate`, `hiddenAttr`, `ariaHidden`, `soleMain`, `soleArticle`, `ambiguousRegions`, `duplicateWrapper`, `emptyElement`, `emptyCell`, `unwrappedBlock`, `preformatted`, `inlinePreformatted`, `linkWithBase`, `refusedBase`, `hostileOption`)                                                                                                        |
| from        | condition | Stream source state (`open`, `closed`)                                                                                                                                                                                                                                                                                                                                                    |
| event       | condition | Stream operation (`pullMore`, `pullEnd`, `cancel`)                                                                                                                                                                                                                                                                                                                                        |
| to          | outcome   | Resulting stream state (`open`, `closed`)                                                                                                                                                                                                                                                                                                                                                 |
| disposition | outcome   | Shaping disposition (`merged`, `dropped`, `retained`, `unwrapped`, `childless`, `strippedAttrs`, `emptyFallback`, `rerooted`, `wholeKept`, `collapsed`, `literalKept`, `urlResolved`, `padded`)                                                                                                                                                                                           |
| rendered    | outcome   | Verified canonical HTML output token (`coalescedAb`, `empty`, `noteComment`, `htmlDoctype`, `voidBr`, `safeAnchor`, `strippedAnchor`, `bodyParagraph`, `keepParagraph`, `focusParagraph`, `storyParagraph`, `twoParagraphs`, `collapsedStrong`, `keepBrParagraph`, `verbatimPreCode`, `resolvedAnchor`, `titledBody`, `verbatimPreBold`, `emptyCellRow`, `paddedWords`, `relativeAnchor`) |

## Sanitize floor and node rules

| id      | surface  | node              | comments | syntax  | allowlist     | attrPolicy | disposition   | rendered       | why                                                                                                          | state | today |
| ------- | -------- | ----------------- | -------- | ------- | ------------- | ---------- | ------------- | -------------- | ------------------------------------------------------------------------------------------------------------ | ----- | ----- |
| html-1  | sanitize | document          |          |         |               |            | merged        | coalescedAb    | Sanitizing a document node coalesces adjacent text siblings at the root.                                     | holds |       |
| html-2  | sanitize | comment           | drop     |         |               |            | dropped       | empty          | Comments are removed by default when comments option is false or omitted.                                    | holds |       |
| html-3  | sanitize | comment           | keep     | clean   |               |            | retained      | noteComment    | Keeping comments preserves a lexically clean comment through canonical normalization.                        | holds |       |
| html-4  | sanitize | comment           | keep     | hostile |               |            | dropped       | empty          | Keeping comments still drops a hand-built comment whose value breaks roundtrip syntax.                       | holds |       |
| html-5  | sanitize | doctype           |          |         |               |            | retained      | htmlDoctype    | Doctype declarations carry no executable payload and survive canonical normalization.                        | holds |       |
| html-6  | sanitize | unsafeElement     |          |         | widened       |            | dropped       | empty          | An unsafeElement subtree is removed whole even under a widened allowlist.                                    | holds |       |
| html-7  | sanitize | disallowedElement |          |         | default       |            | unwrapped     | coalescedAb    | Safe elements outside the element allowlist unwrap into children while coalescing spliced text.              | holds |       |
| html-8  | sanitize | voidElement       |          |         | default       |            | childless     | voidBr         | Void elements strip any hand-built children while remaining intact.                                          | holds |       |
| html-9  | sanitize | safeElement       |          |         | default       | safeAttr   | retained      | safeAnchor     | Elements on the allowlist retain their safeAttr attributes and merged children.                              | holds |       |
| html-10 | sanitize | safeElement       |          |         | widened       | bannedAttr | strippedAttrs | strippedAnchor | Handler, style, namespaced, misaligned, and unsafe-URL bannedAttr entries are stripped despite widened sets. | holds |       |
| html-11 | sanitize | safeElement       |          |         | hostileOption |            | emptyFallback | empty          | Throwing allowlist collections under hostileOption fail closed to an empty document.                         | holds |       |
| html-28 | sanitize | metadataElement   |          |         | default       |            | dropped       | bodyParagraph  | A metadata element outside the allowlist goes whole, so its body never becomes page text.                    | holds |       |
| html-29 | sanitize | metadataElement   |          |         | widened       |            | retained      | titledBody     | A widened allowlist naming the metadata element keeps it with its text.                                      | holds |       |

## Distill pruning, region extraction, and content reduction

| id      | surface | region             | disposition   | rendered        | why                                                                                                   | state | today |
| ------- | ------- | ------------------ | ------------- | --------------- | ----------------------------------------------------------------------------------------------------- | ----- | ----- |
| html-12 | distill | boilerplate        | dropped       | bodyParagraph   | Boilerplate containers such as nav are removed with their descendants before extraction.              | holds |       |
| html-13 | distill | hiddenAttr         | dropped       | bodyParagraph   | Elements marked with the hidden attribute are dropped whole before sanitize strips hidden attributes. | holds |       |
| html-14 | distill | ariaHidden         | dropped       | keepParagraph   | Elements marked with aria-hidden="true" are removed case-insensitively before content sanitization.   | holds |       |
| html-15 | distill | soleMain           | rerooted      | focusParagraph  | A single main region takes priority over nested article regions and re-roots the document.            | holds |       |
| html-16 | distill | soleArticle        | rerooted      | storyParagraph  | Without a unique main element, a single article element becomes the re-rooted content subtree.        | holds |       |
| html-17 | distill | ambiguousRegions   | wholeKept     | twoParagraphs   | Multiple matching main regions leave the document un-rerooted instead of guessing between candidates. | holds |       |
| html-18 | distill | duplicateWrapper   | collapsed     | collapsedStrong | An attribute-free element wrapping a single same-name child collapses while collapsing inner spaces.  | holds |       |
| html-19 | distill | emptyElement       | dropped       | keepBrParagraph | Empty content elements other than void elements and table cells are removed.                          | holds |       |
| html-20 | distill | preformatted       | literalKept   | verbatimPreCode | Whitespace inside pre and code remains verbatim without collapsing newlines or indentation.           | holds |       |
| html-21 | distill | linkWithBase       | urlResolved   | resolvedAnchor  | When base is supplied, surviving URL attributes resolve against that base URL cleanly.                | holds |       |
| html-22 | distill | hostileOption      | emptyFallback | empty           | Throwing distill option collections under hostileOption fail closed to an empty document.             | holds |       |
| html-30 | distill | inlinePreformatted | literalKept   | verbatimPreBold | Text beneath an inline element nested in pre or code keeps its whitespace too.                        | holds |       |
| html-31 | distill | emptyCell          | retained      | emptyCellRow    | An empty td or th survives, because it holds a table column's position.                               | holds |       |
| html-32 | distill | unwrappedBlock     | padded        | paddedWords     | An unwrapped block with children leaves one space at each edge, so its words stay apart.              | holds |       |
| html-33 | distill | refusedBase        | retained      | relativeAnchor  | A URL whose resolution against the base sanitize refuses keeps its written value.                     | holds |       |

## HTMLStream lifecycle

| id      | surface | from   | event               | to     | disposition | why                                                                                        | state | today |
| ------- | ------- | ------ | ------------------- | ------ | ----------- | ------------------------------------------------------------------------------------------ | ----- | ----- |
| html-23 | stream  | open   | pullMore            | open   | retained    | Pulling from open while root children remain enqueues the next child and stays open.       | holds |       |
| html-24 | stream  | open   | pullEnd             | closed | dropped     | Pulling from open past the final root child closes the underlying controller cleanly.      | holds |       |
| html-25 | stream  | open   | cancel              | closed | dropped     | Canceling from open closes the stream cleanly without pulling remaining children.          | holds |       |
| html-26 | stream  | closed | pullMore \| pullEnd | closed | dropped     | Further reads from closed return EOF cleanly without throwing or revisiting root children. | holds |       |
| html-27 | stream  | closed | cancel              | closed | dropped     | Canceling from closed resolves immediately with state unchanged.                           | holds |       |
