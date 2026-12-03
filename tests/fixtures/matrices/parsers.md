# Parsers

Where does the document walk place each token while a `head` element is open, and when does a preformatted element drop the newline that opens its first text?

## Reading

- Each row is one rule: every non-blank condition cell must match for the row to fire.
- Blank condition cells impose no restriction on that column.
- `holds` rows describe implemented behavior verified against `'ruled'` and `'today'`.
- `owed <unit>` rows record target behavior not yet delivered; `out` rows are retired.

## Axes

| column    | part      | from                                                                                                                                                                                                                                                                                                        |
| --------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| scope     | condition | Rule family (`head`, `feed`)                                                                                                                                                                                                                                                                                |
| from      | condition | Open-stack state before the token: `closed` (no `head` open), `open` (the deepest `head` has no `IMPLIED_BARRIERS` `head` barrier inside it), `barred` (a `template` or `noframes` element is open inside the deepest `head`)                                                                               |
| event     | condition | Next token (`metadataStart` a `METADATA_ELEMENTS` start tag outside the barrier row, `barrierStart` a `template` or `noframes` start tag, `headStart`, `otherStart`, `blankText` all `HTML_WHITESPACE`, `contentText`, `mixedText` leading whitespace then content, `comment`, `headClose`, `barrierClose`) |
| element   | condition | `PREFORMATTED_ELEMENTS` member whose start tag precedes the text (`pre`, `listing`, `textarea`)                                                                                                                                                                                                             |
| lead      | condition | Source directly after that start tag (`newline`, `reference` a reference decoding to a line feed, `crlf`, `doubled` two line feeds, `plain` a non-newline character, `markup` a comment before the line feed)                                                                                               |
| to        | outcome   | Open-stack state after the token (`closed`, `open`, `barred`)                                                                                                                                                                                                                                               |
| placement | outcome   | Where the token's node lands (`head`, `barrier`, `after` where the walk stands outside every head, `split` whitespace in `head` and the rest after it, `absent` no node)                                                                                                                                    |
| feed      | outcome   | Whether the element's first text starts after one dropped newline (`dropped`, `kept`)                                                                                                                                                                                                                       |

## Head state

| id         | scope | from   | event                                                                                           | to     | placement | why                                                                                                                         | state | today |
| ---------- | ----- | ------ | ----------------------------------------------------------------------------------------------- | ------ | --------- | --------------------------------------------------------------------------------------------------------------------------- | ----- | ----- |
| parsers-1  | head  | closed | headStart                                                                                       | open   | after     | A head start tag outside any head opens one where it stands.                                                                | holds |       |
| parsers-2  | head  | closed | metadataStart \| otherStart \| blankText \| contentText \| mixedText \| comment                 | closed | after     | Without an open head every token lands where the walk stands.                                                               | holds |       |
| parsers-3  | head  | closed | barrierStart                                                                                    | closed | after     | A template or noframes start tag with no head open is an ordinary element.                                                  | holds |       |
| parsers-4  | head  | closed | headClose \| barrierClose                                                                       | closed | absent    | A stray close tag with nothing to close is dropped.                                                                         | holds |       |
| parsers-5  | head  | open   | metadataStart \| headStart \| blankText \| comment                                              | open   | head      | Metadata, whitespace, and comments stay inside an open head, as in the browser's in-head mode.                              | holds |       |
| parsers-6  | head  | open   | barrierStart                                                                                    | barred | head      | A template or noframes element opens inside head and bars the head close beneath it.                                        | holds |       |
| parsers-7  | head  | open   | otherStart \| contentText                                                                       | closed | after     | Any other start tag or a text run with content closes head first and lands after it; Chromium 2026-12-03 places it in body. | holds |       |
| parsers-8  | head  | open   | mixedText                                                                                       | closed | split     | Leading whitespace stays in head and the content after it closes head; Chromium 2026-12-03 splits `<head> x` the same way.  | holds |       |
| parsers-9  | head  | open   | headClose                                                                                       | closed | absent    | An explicit head close tag closes the open head.                                                                            | holds |       |
| parsers-10 | head  | open   | barrierClose                                                                                    | open   | absent    | A template close tag with no template open inside head is dropped and head stays open.                                      | holds |       |
| parsers-11 | head  | barred | metadataStart \| barrierStart \| otherStart \| blankText \| contentText \| mixedText \| comment | barred | barrier   | Inside a template or noframes element in head every token stays in that element; Chromium 2026-12-03 keeps `<p>` there.     | holds |       |
| parsers-12 | head  | barred | headStart                                                                                       | open   | barrier   | A nested head start tag opens a head inside the template, which is the deepest head the next token reads.                   | holds |       |
| parsers-13 | head  | barred | headClose                                                                                       | closed | absent    | A head close tag closes the deepest head with the template inside it, because close tags match by name alone.               | holds |       |
| parsers-14 | head  | barred | barrierClose                                                                                    | open   | absent    | Closing the template or noframes element returns to the open head.                                                          | holds |       |

## Preformatted newline

| id         | scope | element                    | lead                                    | feed    | why                                                                                                  | state | today |
| ---------- | ----- | -------------------------- | --------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------- | ----- | ----- |
| parsers-15 | feed  | pre \| listing \| textarea | newline \| reference \| crlf \| doubled | dropped | One newline directly after the start tag is dropped, literal or decoded; Chromium 2026-12-03 agrees. | holds |       |
| parsers-16 | feed  | pre \| listing \| textarea | plain \| markup                         | kept    | A first text that does not open with a newline, or that follows other markup, keeps every character. | holds |       |
