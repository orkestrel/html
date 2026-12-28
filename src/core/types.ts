/**
 * Represents one attribute of an {@link ElementNode} - its `name` and, when the source wrote one,
 * its `value`.
 *
 * @remarks
 * `name` is ASCII-lowercased at parse, so `HREF` and `href` are the same attribute and a
 * duplicate keeps its first occurrence. `value` carries the only distinction HTML
 * actually makes: it is absent for a valueless attribute (`<input disabled>`) and `''`
 * for an explicitly empty one (`<input disabled="">`). Absence is `undefined` - there is
 * no sentinel value and no separate "minimized" flag, so a malformed or unterminated
 * attribute recovers to an absent value rather than to invented text.
 *
 * @example
 * ```ts
 * import type { HTMLAttribute } from '@orkestrel/html'
 *
 * const disabled: HTMLAttribute = { name: 'disabled' } // <input disabled>
 * const empty: HTMLAttribute = { name: 'disabled', value: '' } // <input disabled="">
 * ```
 */
export interface HTMLAttribute {
	/** Holds the attribute's ASCII-lowercased name. */
	readonly name: string
	/** Holds the attribute's value; absent for a valueless attribute (`<input disabled>`). */
	readonly value?: string
}

/**
 * Represents one unambiguous start tag parsed directly from source without recovery.
 *
 * @remarks
 * `name` and attribute names are ASCII-lowercased, while `next` remains an exact
 * UTF-16 source offset immediately after the closing `>`. `slashed` reports the
 * trailing solidus that was not absorbed into an attribute value; it does not claim the
 * named HTML element is semantically self-closing. The package deliberately retains its narrow
 * ASCII tag-name grammar. Malformed, ambiguous, duplicated, or incomplete source produces
 * no value through `parseStartTag`.
 *
 * @example
 * ```ts
 * import type { HTMLStartTag } from '@orkestrel/html'
 * import { parseStartTag } from '@orkestrel/html'
 *
 * const tag: HTMLStartTag | undefined = parseStartTag('<br/>', 0)
 * tag // { name: 'br', attributes: [], slashed: true, next: 5 }
 * ```
 */
export interface HTMLStartTag {
	/** Holds the tag's ASCII-lowercased name. */
	readonly name: string
	/** Holds the tag's ordered, ASCII-lowercased attributes. */
	readonly attributes: readonly HTMLAttribute[]
	/** Indicates whether the tokenizer recognized a trailing solidus outside an attribute value. */
	readonly slashed: boolean
	/** Holds the exclusive UTF-16 source offset immediately after the closing `>`. */
	readonly next: number
}

/**
 * Represents one start or close tag returned by the total, recovering `scanTag` scanner.
 *
 * @remarks
 * A recovered start tag keeps the `next` boundary recovery chose rather than an exact one,
 * and a close tag carries no attributes.
 *
 * @example
 * ```ts
 * import type { HTMLTag } from '@orkestrel/html'
 * import { scanTag } from '@orkestrel/html'
 *
 * const tag: HTMLTag | undefined = scanTag('</P>', 0)
 * tag // { name: 'p', attributes: [], final: true, next: 4 }
 * ```
 */
export interface HTMLTag {
	/** Holds the tag's ASCII-lowercased name. */
	readonly name: string
	/** Holds the start tag's attributes; always empty for a close tag. */
	readonly attributes: readonly HTMLAttribute[]
	/** Indicates whether the source token is a close tag. */
	readonly final: boolean
	/** Holds the exclusive UTF-16 source offset immediately after the recovered tag boundary. */
	readonly next: number
}

/**
 * Represents an element - `<p>`, `<table>`, `<my-widget>`, or any other tag, known or custom.
 *
 * @remarks
 * `name` is the ASCII-lowercased tag name and `attributes` are its attributes in source
 * order. `children` is empty for a void element (`<br>`, `<img>`, …): voidness is
 * derived from the tag name against `VOID_ELEMENTS`, never stored as a flag, so no
 * second fact can drift from the first. A `RAW_ELEMENTS` member holds
 * exactly one {@link TextNode} carrying its verbatim, undecoded body; a literal-text
 * element (`title`, `textarea`) holds one entity-decoded {@link TextNode}.
 *
 * @example
 * ```ts
 * import type { ElementNode } from '@orkestrel/html'
 *
 * const link: ElementNode = {
 *   category: 'element',
 *   name: 'a',
 *   attributes: [{ name: 'href', value: '/guide' }],
 *   children: [{ category: 'text', value: 'Guide' }],
 * }
 * ```
 */
export interface ElementNode {
	readonly category: 'element'
	/** Holds the element's ASCII-lowercased tag name. */
	readonly name: string
	/**
	 * Holds the element's attributes, in source order; a duplicate name keeps its first
	 * occurrence.
	 */
	readonly attributes: readonly HTMLAttribute[]
	/** Holds the element's content; empty for a void element. */
	readonly children: readonly HTMLNode[]
}

/**
 * Represents a run of character data - the leaf node, whose `value` is already-decoded text.
 *
 * @remarks
 * Numeric and semicolon-terminated WHATWG named character references are resolved on the
 * way in, and an unknown named reference stays literal. The renderer re-encodes `&`, `<`, `>`,
 * and the carriage return on the way out, so what roundtrips is the text rather than its source
 * spelling.
 *
 * @example
 * ```ts
 * import type { TextNode } from '@orkestrel/html'
 *
 * const text: TextNode = { category: 'text', value: 'Fish & Chips' } // from 'Fish &amp; Chips'
 * ```
 */
export interface TextNode {
	readonly category: 'text'
	/** Holds the decoded text content (character references resolved, not yet re-encoded). */
	readonly value: string
}

/**
 * Represents a comment - `<!-- … -->` - whose `value` is verbatim inner text, never decoded
 * and never parsed as markup.
 *
 * @remarks
 * The parser constructs only representable values: they never begin with an abrupt `>` /
 * `->` close and never contain `-->` / `--!>`, so rendering and reparsing a parser-produced
 * comment preserves it exactly. A hand-built value can violate that invariant, in which case
 * the renderer drops it rather than emit a breakout.
 *
 * A bogus comment (`<?…>`, a non-doctype `<!…>`, or a CDATA section) recovers to this same
 * node, which is why the AST needs no processing instruction or CDATA category of its own.
 *
 * @example
 * ```ts
 * import type { CommentNode } from '@orkestrel/html'
 *
 * const note: CommentNode = { category: 'comment', value: ' reviewed ' } // <!-- reviewed -->
 * ```
 */
export interface CommentNode {
	readonly category: 'comment'
	/** Holds the comment's verbatim inner text. */
	readonly value: string
}

/**
 * Represents a document type declaration - `<!DOCTYPE html>` and its legacy public/system forms.
 *
 * @remarks
 * `name` is the declared root name (`html`). `public` and `system` are the external
 * identifiers of a legacy declaration, absent when the source omitted them; they keep
 * the vocabulary of the SGML declaration they come from rather than renaming it. A
 * doctype is an ordinary child in source order, and sanitizing keeps it in the form the
 * renderer writes, or drops it when the renderer refuses it: it carries structure, not risk.
 *
 * @example
 * ```ts
 * import type { DoctypeNode } from '@orkestrel/html'
 *
 * const doctype: DoctypeNode = { category: 'doctype', name: 'html' } // <!DOCTYPE html>
 * ```
 */
export interface DoctypeNode {
	readonly category: 'doctype'
	/** Holds the declared root element name, ASCII-lowercased (`html`). */
	readonly name: string
	/** Holds the public identifier of a legacy declaration, when one was written. */
	readonly public?: string
	/** Holds the system identifier of a legacy declaration, when one was written. */
	readonly system?: string
}

/**
 * Represents the root of a parsed AST - the ordered children of the whole input, whether that
 * input was a full page or one fragment. The value {@link HTMLInterface.document} holds.
 *
 * @example
 * ```ts
 * import type { HTMLDocument } from '@orkestrel/html'
 *
 * const fragment: HTMLDocument = {
 *   category: 'document',
 *   children: [{ category: 'text', value: 'Hello' }],
 * }
 * ```
 */
export interface HTMLDocument {
	readonly category: 'document'
	/** Holds the top-level nodes, in source order. */
	readonly children: readonly HTMLNode[]
}

/**
 * Represents any node in an HTML AST - the {@link HTMLDocument} root or one of its descendants. The
 * exhaustive set every guard, traversal, fold table, and renderer covers, discriminated
 * by `category`.
 *
 * @example
 * ```ts
 * import type { HTMLNode } from '@orkestrel/html'
 *
 * const label = (node: HTMLNode): string =>
 *   node.category === 'element' ? node.name : node.category
 * label({ category: 'text', value: 'x' }) // 'text'
 * ```
 */
export type HTMLNode = HTMLDocument | ElementNode | TextNode | CommentNode | DoctypeNode

/**
 * Represents a half-open region of the original HTML input, measured in UTF-16 code units.
 *
 * @remarks
 * `start` is inclusive and `end` is exclusive. The coordinates address the string before
 * parser normalization changes CRLF, carriage returns, or null characters.
 *
 * @example
 * ```ts
 * import type { HTMLSpan } from '@orkestrel/html'
 *
 * const span: HTMLSpan = { start: 3, end: 8 }
 * '<p>Hello</p>'.slice(span.start, span.end) // 'Hello'
 * ```
 */
export interface HTMLSpan {
	/** Holds the inclusive original-input offset. */
	readonly start: number
	/** Holds the exclusive original-input offset. */
	readonly end: number
}

/**
 * Carries a normalized HTML source beside the ascending normalized indices where a CRLF lost
 * its carriage return.
 *
 * @remarks
 * Each entry of `shifts` is the normalized index of the newline a CRLF became, so a
 * normalized boundary maps back to its original offset by adding the count of entries below
 * it, which is what `projectSpan` does. The normalization is the parser's own: CRLF and a
 * lone carriage return become one newline, and `U+0000` becomes `U+FFFD`. An input without
 * CRLF has no entries.
 *
 * @example
 * ```ts
 * import type { HTMLSource } from '@orkestrel/html'
 * import { normalizeSource } from '@orkestrel/html'
 *
 * const [source, shifts]: HTMLSource = normalizeSource('a\r\nb')
 * source // 'a\nb'
 * shifts // [1]
 * ```
 */
export type HTMLSource = readonly [source: string, shifts: readonly number[]]

/**
 * Carries one decoded attribute value and its exclusive source boundary.
 *
 * @example
 * ```ts
 * import type { HTMLAttributeValue } from '@orkestrel/html'
 * import { scanHTMLAttributeValue } from '@orkestrel/html'
 *
 * const scanned: HTMLAttributeValue | undefined = scanHTMLAttributeValue('"a&amp;b">', 0)
 * scanned // ['a&b', 9]
 * ```
 */
export type HTMLAttributeValue = readonly [value: string, next: number]

/**
 * Carries one derived node and its recorded source identity.
 *
 * @example
 * ```ts
 * import type { HTMLNode, HTMLOrigin } from '@orkestrel/html'
 * import { resolveDerivations } from '@orkestrel/html'
 *
 * const source: HTMLNode = { category: 'text', value: 'draft' }
 * const derived: HTMLNode = { category: 'text', value: 'final' }
 * const origin: HTMLOrigin = [derived, source]
 * resolveDerivations([origin]).get(derived) === source // true
 * ```
 */
export type HTMLOrigin = readonly [node: HTMLNode, source: HTMLNode | undefined]

/**
 * Describes one open element occurrence located across the parser's represented and
 * depth-overflow stacks.
 *
 * @remarks
 * `position` indexes the stack `overflow` names, so the fields are read together;
 * `projectDepth` is what puts them on the single scale the represented and depth-overflow
 * stacks compare on.
 *
 * @example
 * ```ts
 * import type { HTMLOpenPosition } from '@orkestrel/html'
 * import { findOpenPosition } from '@orkestrel/html'
 *
 * const open: HTMLOpenPosition | undefined = findOpenPosition(new Map([['li', [2]]]), new Map(), 'li')
 * open // { overflow: false, position: 2 }
 * ```
 */
export interface HTMLOpenPosition {
	/** Indicates whether the depth-overflow stack recorded the occurrence. */
	readonly overflow: boolean
	/** Holds the occurrence's position within the stack that recorded it. */
	readonly position: number
}

/**
 * Describes the node and close boundary returned by a scanner that produces one leaf node.
 *
 * @remarks
 * `next` is the first offset after the construct the scanner consumed, so a caller resumes
 * there without recomputing the boundary. `TNode` is constrained to {@link HTMLNode}, so a
 * scan result can only carry a node this AST defines.
 *
 * @example
 * ```ts
 * import type { CommentNode, HTMLScan } from '@orkestrel/html'
 * import { scanComment } from '@orkestrel/html'
 *
 * const scan: HTMLScan<CommentNode> | undefined = scanComment('<!-- note -->rest', 0)
 * scan?.next // 13
 * ```
 */
export interface HTMLScan<TNode extends HTMLNode> {
	/** Holds the scanned node. */
	readonly node: TNode
	/** Holds the first offset after the scanned construct. */
	readonly next: number
}

/**
 * Describes the options for {@link HTMLParse} - what one document parse records beside its tree.
 *
 * @remarks
 * - `traced` - if `true`, the walk records each node's original-input region; if `false`, it
 *   records none and the result's map is empty. Default: `true`.
 *
 * @example
 * ```ts
 * import type { HTMLParseOptions } from '@orkestrel/html'
 * import { HTMLParse } from '@orkestrel/html'
 *
 * const options: HTMLParseOptions = { traced: false }
 * new HTMLParse('<p>Hi</p>', options).result[1].size // 0
 * ```
 */
export interface HTMLParseOptions {
	/** Records each node's original-input region. */
	readonly traced?: boolean
}

/**
 * Carries the parsed document and its original-input node regions.
 *
 * @remarks
 * The map is operation-owned. Nodes without one source have no entry. The map is empty when
 * the walk records more spans than the host holds in one collection: one for each element,
 * comment, and doctype, one for each text piece before adjacent pieces merge, and one for the
 * document. The document is complete either way.
 *
 * @example
 * ```ts
 * import type { HTMLParseResult } from '@orkestrel/html'
 * import { parseProvenance } from '@orkestrel/html'
 *
 * const [document, spans]: HTMLParseResult = parseProvenance('<b>Bold</b>')
 * spans.get(document) // { start: 0, end: 11 }
 * ```
 */
export type HTMLParseResult = readonly [
	document: HTMLDocument,
	spans: ReadonlyMap<HTMLNode, HTMLSpan>,
]

/**
 * Carries a derived value and the source of each rebuilt node.
 *
 * @remarks
 * A mapped `undefined` marks an output identity returned for separate sources. An absent
 * entry means the output retained its own identity or has no recorded derivation.
 *
 * @example
 * ```ts
 * import type { HTMLDerivation, HTMLDocument } from '@orkestrel/html'
 * import { parseDocument, pruneDocument } from '@orkestrel/html'
 *
 * const [pruned, derivations]: HTMLDerivation<HTMLDocument> = pruneDocument(
 *   parseDocument('<p>Keep<!-- drop --></p>'),
 *   (node) => (node.category === 'comment' ? [] : [node]),
 * )
 * pruned.children.length // 1
 * derivations.size // 2: the rebuilt `p` and the rebuilt document
 * ```
 */
export type HTMLDerivation<T> = readonly [
	value: T,
	derivations: ReadonlyMap<HTMLNode, HTMLNode | undefined>,
]

/**
 * Describes the text, source region, and close boundary returned by a raw-text scan.
 *
 * @example
 * ```ts
 * import type { HTMLRawText } from '@orkestrel/html'
 * import { scanRawText } from '@orkestrel/html'
 *
 * const raw: HTMLRawText = scanRawText('a < b</style>', 0, 'style')
 * raw.node.value // 'a < b'
 * raw.closed // true
 * ```
 */
export interface HTMLRawText {
	/** Holds the raw or entity-decoded text node. */
	readonly node: TextNode
	/** Holds the half-open text region in the string passed to the scanner. */
	readonly span: HTMLSpan
	/** Holds the first offset after the closing tag, or the input length when unclosed. */
	readonly next: number
	/** Indicates whether the scan found a complete matching close tag. */
	readonly closed: boolean
}

/**
 * Represents a fold handler for one node category - receives the node and its children already
 * folded to `T`, and produces the node's own `T`. The building block of an
 * {@link HTMLHandlerMap} table.
 *
 * @param node - The node being folded
 * @param children - The node's children, each already folded to `T`; empty for a leaf
 * @returns The folded value of `node`
 *
 * @example
 * ```ts
 * import type { ElementNode, HTMLHandler } from '@orkestrel/html'
 *
 * const countElements: HTMLHandler<ElementNode, number> = (_node, children) =>
 *   1 + children.reduce((total, value) => total + value, 0)
 * ```
 */
export type HTMLHandler<TNode, T> = (node: TNode, children: readonly T[]) => T

/**
 * Represents the total fold table for {@link HTMLInterface.fold} - one {@link HTMLHandler} per node
 * category, keyed by that category. Every key is required, because a fold is total over
 * the AST: there is no node it may skip. A leaf shared by several positions is folded at each
 * of them, and a container reached a second time is folded with no children.
 *
 * @example
 * ```ts
 * import type { HTMLHandlerMap } from '@orkestrel/html'
 * import { createHTML } from '@orkestrel/html'
 *
 * const words: HTMLHandlerMap<number> = {
 *   document: (_node, children) => children.reduce((total, value) => total + value, 0),
 *   element: (_node, children) => children.reduce((total, value) => total + value, 0),
 *   text: (node) => node.value.split(' ').filter(Boolean).length,
 *   comment: () => 0,
 *   doctype: () => 0,
 * }
 * createHTML('<p>Two words</p><p>and three more</p>').fold(words) // 5
 * ```
 */
export interface HTMLHandlerMap<T> {
	/** Folds the {@link HTMLDocument} root from its already-folded children. */
	readonly document: HTMLHandler<HTMLDocument, T>
	/** Folds an {@link ElementNode} from its already-folded children (empty for a void element). */
	readonly element: HTMLHandler<ElementNode, T>
	/** Folds a {@link TextNode} (a leaf - always called with an empty children list). */
	readonly text: HTMLHandler<TextNode, T>
	/** Folds a {@link CommentNode} (a leaf - always called with an empty children list). */
	readonly comment: HTMLHandler<CommentNode, T>
	/** Folds a {@link DoctypeNode} (a leaf - always called with an empty children list). */
	readonly doctype: HTMLHandler<DoctypeNode, T>
}

/**
 * Represents a copy-on-write node rewrite applied bottom-up by {@link HTMLInterface.map} - receives
 * one node whose children have already been rewritten and returns its replacement: the
 * same node unchanged, or a new one.
 *
 * @param node - The node to rewrite, with its children already rewritten
 * @returns The replacement node
 *
 * @example
 * ```ts
 * import type { HTMLRewriteHandler } from '@orkestrel/html'
 *
 * const shout: HTMLRewriteHandler = (node) =>
 *   node.category === 'text' ? { category: 'text', value: node.value.toUpperCase() } : node
 * ```
 */
export type HTMLRewriteHandler = (node: HTMLNode) => HTMLNode

/**
 * Represents a bottom-up pruning handler applied by `pruneDocument` - receives one node whose
 * children have already been pruned and returns the nodes that replace it.
 *
 * @param node - The node to prune, with its children already pruned
 * @returns No nodes to drop it, its children to unwrap it, or replacement nodes
 *
 * @example
 * ```ts
 * import type { HTMLPruneHandler } from '@orkestrel/html'
 *
 * const unwrapSpans: HTMLPruneHandler = (node) =>
 *   node.category === 'element' && node.name === 'span' ? node.children : [node]
 * ```
 */
export type HTMLPruneHandler = (node: HTMLNode) => readonly HTMLNode[]

/**
 * Names how `renderText` writes one segment of its output - `normal` text collapses its
 * whitespace and trims at a table boundary, `preserved` text keeps every character, `cell`
 * is the tab between two cells of a row, and `row` is the line feed between two rows of a table.
 *
 * @example
 * ```ts
 * import type { HTMLTextMode } from '@orkestrel/html'
 *
 * const mode: HTMLTextMode = 'preserved' // the text beneath a `pre`, `listing`, or `textarea`
 * ```
 */
export type HTMLTextMode = 'normal' | 'preserved' | 'cell' | 'row'

/**
 * Describes the options for {@link HTMLInterface.sanitize}. Each allowlist key replaces its
 * default rather than extending it, so a caller who passes one narrows or redirects that
 * one axis and leaves the others alone.
 *
 * @remarks
 * - `elements` - the allowed element names, replacing the `SAFE_ELEMENTS` default.
 * - `attributes` - the allowed attribute names, replacing `SAFE_ATTRIBUTES`.
 * - `schemes` - the URL schemes allowed on a URL attribute, replacing `SAFE_URL_SCHEMES`.
 * - `comments` - keep comment nodes; they are dropped by default.
 *
 * A wider allowlist must never become a hole, so these options sit on top of a floor
 * they cannot lower, with the checkbox of the first rule as its one exception:
 * - every `UNSAFE_ELEMENTS` subtree is removed whole, never unwrapped, so its text can
 *   never resurface as content; when `elements` names `input`, an `input` that
 *   {@link matchesCheckboxElement} accepts is replaced by an inert
 *   `<input type="checkbox" disabled>`, with `checked` when the source carries it, whatever
 *   `attributes` names;
 * - a `METADATA_ELEMENTS` member the allowlist does not name is removed whole, so a
 *   `title` never becomes body text;
 * - every case-insensitive `on*` handler attribute is removed, as are `style`, `srcdoc`,
 *   `xmlns`, and every name holding `:`;
 * - a `URL_ATTRIBUTES` value is judged entity-decoded and without ASCII white space and
 *   control characters, and `javascript:`, `data:`, `vbscript:`,
 *   `file:`, and the protocol-relative forms (`//`, `\\`, `/\`, `\/`) are refused whatever
 *   `schemes` says - only a relative URL or an allowed scheme survives, a value that
 *   does not is removed rather than emptied, and a kept value loses only the edge characters,
 *   tabs, and line breaks a URL parser drops;
 * - any other element that is merely outside the allowlist is unwrapped to its children,
 *   so wrapper soup melts while its content is kept, and a doctype is kept in the form the
 *   renderer writes, or dropped when the renderer refuses it.
 *
 * Sanitizing is a fixpoint on its own output: sanitizing an already-sanitized document
 * changes nothing. Reparsing the serialized output can move nodes once, where an unwrapped
 * element left a block the parser closes around, and that reparse is a fixpoint of both
 * sanitizing and the render-reparse roundtrip.
 *
 * @example
 * ```ts
 * import type { HTMLSanitizeOptions } from '@orkestrel/html'
 * import { createHTML, renderHTML } from '@orkestrel/html'
 *
 * const options: HTMLSanitizeOptions = { elements: ['p', 'a'], comments: true }
 * renderHTML(createHTML('<div><p>Hi<!-- kept --></p></div>').sanitize(options).document)
 * // '<p>Hi<!-- kept --></p>'
 * ```
 */
export interface HTMLSanitizeOptions {
	/** Holds the allowed element names, replacing the default safe element set. */
	readonly elements?: ReadonlySet<string> | readonly string[]
	/** Holds the allowed attribute names, replacing the default safe attribute set. */
	readonly attributes?: ReadonlySet<string> | readonly string[]
	/** Holds the URL schemes allowed on a URL attribute, replacing the default safe scheme set. */
	readonly schemes?: ReadonlySet<string> | readonly string[]
	/** Keeps comment nodes instead of dropping them. */
	readonly comments?: boolean
}

/**
 * Describes the options for {@link HTMLInterface.distill} - the content-extraction pass that
 * reduces a page to the prose a reader (or a language model) actually wants.
 *
 * @remarks
 * - `base` - the URL that relative `URL_ATTRIBUTES` values are resolved against.
 * - `elements` - the element names kept as content, replacing the `CONTENT_ELEMENTS` default.
 * - `boilerplate` - the element names whose whole region is removed, replacing
 *   `BOILERPLATE_ELEMENTS`.
 *
 * Distilling runs, in order: removes each `boilerplate` region whole and drops every hidden
 * element matched by {@link matchesHiddenElement} (`HIDDEN_ELEMENTS`, `hidden`,
 * `aria-hidden="true"`, or inline `style` `display:none` / `visibility:hidden`); sanitizes with the
 * defaults, because content
 * extraction is not a second security surface, so it keeps no `input` even when `elements`
 * names it; re-roots at the single `main` or single
 * `article` when exactly one exists; keeps the `elements` set and unwraps everything else to
 * its children, with one space at each edge of an unwrapped `BLOCK_ELEMENTS` member that has
 * children and sits beneath no `pre` or `code` element the `elements` set keeps; collapses an
 * attribute-free element whose only child is an element of the same name into that child;
 * drops an empty element other than a void element, `td`, or `th`; resolves each
 * `URL_ATTRIBUTES` value against `base`, writing the value `sanitizeURL` answers for the
 * resolved URL when that value resolves to itself, or the written value when it cannot be
 * resolved, `sanitizeURL` refuses the resolved one, or the answer resolves elsewhere; and finally
 * collapses whitespace in every text node outside a `pre` or `code` element. The hidden-element
 * prune runs before the sanitize pass by necessity - `hidden`, `aria-hidden`, and `style` are
 * outside `SAFE_ATTRIBUTES`, and non-standard hidden wrappers unwrap during `sanitize`, so
 * sanitizing first would consume the evidence that pass reads.
 * The result is a pruned {@link HTMLInterface}, never a string: rendering stays a separate,
 * downstream choice.
 *
 * @example
 * ```ts
 * import type { HTMLDistillOptions } from '@orkestrel/html'
 * import { createHTML, renderHTML } from '@orkestrel/html'
 *
 * const options: HTMLDistillOptions = { base: 'https://docs.example/guide/' }
 * renderHTML(createHTML('<p><a href="next">Next</a></p>').distill(options).document)
 * // '<p><a href="https://docs.example/guide/next">Next</a></p>'
 * ```
 */
export interface HTMLDistillOptions {
	/** Holds the URL that relative `URL_ATTRIBUTES` values are resolved against. */
	readonly base?: string
	/** Holds the element names kept as content, replacing the default content set. */
	readonly elements?: ReadonlySet<string> | readonly string[]
	/**
	 * Holds the element names whose whole region is removed, replacing the default
	 * boilerplate set.
	 */
	readonly boilerplate?: ReadonlySet<string> | readonly string[]
}

/**
 * Configures {@link extractHTMLTableGrid} — caps per-cell column and row spans to bound
 * expansion on malformed, unexpected, or untrusted tables.
 *
 * @remarks
 * - `colspan`: Maximum horizontal span honored per cell. Default: {@link HTML_MAX_COLSPAN}.
 * - `rowspan`: Maximum vertical span honored per cell. Default: {@link HTML_MAX_ROWSPAN}.
 *
 * @example
 * ```ts
 * import type { HTMLTableGridOptions } from '@orkestrel/html'
 *
 * const options: HTMLTableGridOptions = { colspan: 16, rowspan: 32 }
 * ```
 */
export interface HTMLTableGridOptions {
	/** Sets the maximum horizontal span honored per cell. Default: {@link HTML_MAX_COLSPAN}. */
	readonly colspan?: number
	/** Sets the maximum vertical span honored per cell. Default: {@link HTML_MAX_ROWSPAN}. */
	readonly rowspan?: number
}

/**
 * Represents one occupied slot inside a normalized 2D {@link HTMLTableGrid}.
 *
 * @example
 * ```ts
 * import type { HTMLTableGridCell } from '@orkestrel/html'
 *
 * const cell: HTMLTableGridCell = {
 *   node: { category: 'element', name: 'th', attributes: [], children: [] },
 *   heading: true,
 *   origin: true,
 *   rowspan: 1,
 *   colspan: 1,
 * }
 * ```
 */
export interface HTMLTableGridCell {
	/** Holds the source `th` or `td` element filling this slot. */
	readonly node: ElementNode
	/** Reports whether the cell is a `th` or sits inside a `thead` section. */
	readonly heading: boolean
	/** Reports whether this `(row, column)` slot is the anchor where the cell originates. */
	readonly origin: boolean
	/** Holds the bounded vertical span count assigned to this cell. */
	readonly rowspan: number
	/** Holds the bounded horizontal span count assigned to this cell. */
	readonly colspan: number
}

/**
 * Represents a rectangular 2D table grid projected from an HTML `table` element with
 * `colspan`, `rowspan`, hidden-node exclusion, and nested-table isolation resolved.
 *
 * @example
 * ```ts
 * import type { HTMLTableGrid } from '@orkestrel/html'
 *
 * const empty: HTMLTableGrid = { rows: [], columns: 0 }
 * ```
 */
export interface HTMLTableGrid {
	/** Holds each row padded to {@link HTMLTableGrid.columns} slots; unfilled holes stay `undefined`. */
	readonly rows: ReadonlyArray<ReadonlyArray<HTMLTableGridCell | undefined>>
	/** Holds the uniform column width across {@link HTMLTableGrid.rows}. */
	readonly columns: number
}

/**
 * Represents a parsed HTML document: the typed {@link HTMLDocument} AST plus the query
 * (`walk` / `find` / `filter` / `reduce`), rewrite (`map`), fold, streaming, and
 * document-shaping (`sanitize` / `distill`) operations over it.
 *
 * @remarks
 * - **Immutable.** No method mutates the stored AST. `map`, `sanitize`, and `distill`
 *   each return a new {@link HTMLInterface}, and the root invariant
 *   (`category: 'document'`) always holds.
 * - **Traversal order.** `walk` / `find` / `filter` / `reduce` are depth-first,
 *   pre-order, and root-inclusive; `stream` is shallow - the root's direct children only.
 * - **`stream`.** A fresh, pull-based {@link ReadableStream} per call: one node is
 *   enqueued per `pull`, so a slow consumer's backpressure is respected and no work
 *   happens ahead of demand. Cancellable through the stream's own `cancel()` and
 *   pipeable through any {@link TransformStream} / {@link WritableStream}.
 * - **Roundtrip laws.** Parsing what the renderer wrote returns the same AST, and
 *   rendering that reparse returns the same string - so the AST is a fixpoint and the
 *   canonical serialization is idempotent. Sanitizing is a fixpoint on its own output, and
 *   one reparse of its serialization is a fixpoint of both sanitizing and the roundtrip.
 *   What roundtrips is the AST, not the input bytes: canonical output lowercases names,
 *   quotes every value, re-encodes character references minimally, writes `<br/>` as
 *   `<br>`, and keeps dropped constructs dropped. A hand-built AST that violates an
 *   invariant - a void element carrying children, a raw body that does not end at the
 *   close tag written after it, an invalid tag name - is rendered for safety rather than
 *   fidelity.
 * - **The surface.** `document` (the AST root), `walk` (the deep traversal), `find` /
 *   `filter` / `reduce` (queries built on `walk`), `map` (the bottom-up rewrite), `fold`
 *   (the total catamorphism), `stream` (the shallow backpressured source), and
 *   `sanitize` / `distill` (the document-shaping engines).
 *
 * @example
 * ```ts
 * import type { HTMLInterface } from '@orkestrel/html'
 * import { createHTML } from '@orkestrel/html'
 *
 * const page: HTMLInterface = createHTML('<h1>Title</h1><p>Body</p>')
 * page.filter((node) => node.category === 'element').length // 2
 * ```
 */
export interface HTMLInterface {
	/** Exposes the stored {@link HTMLDocument} AST root. */
	readonly document: HTMLDocument
	/**
	 * Returns the original-input region that produced a node in this handle's tree.
	 *
	 * @param node - The node whose provenance to look up
	 * @returns Its half-open original-input region, or `undefined` when no provenance exists
	 */
	span(node: HTMLNode): HTMLSpan | undefined
	/**
	 * Provides the deep traversal - a lazy, depth-first, pre-order, root-inclusive
	 * {@link Generator} over every {@link HTMLNode} in the document.
	 *
	 * @remarks
	 * The sync `for (const node of html.walk())` surface is also consumable by
	 * `for await (const node of html.walk())`, so an async pipeline needs no second
	 * iterator. Contrast {@link HTMLInterface.stream}, which is shallow and
	 * backpressured. The walk ends after it yields the first document or element past the
	 * number the host holds in one collection, so `find`, `filter`, and `reduce` answer from
	 * the part walked.
	 */
	walk(): Generator<HTMLNode>
	/** Finds the first node (depth-first, pre-order) narrowed by a type guard. */
	find<T extends HTMLNode>(guard: (node: HTMLNode) => node is T): T | undefined
	/** Finds the first node (depth-first, pre-order) matching a predicate. */
	find(predicate: (node: HTMLNode) => boolean): HTMLNode | undefined
	/** Collects every node (depth-first, pre-order) narrowed by a type guard. */
	filter<T extends HTMLNode>(guard: (node: HTMLNode) => node is T): readonly T[]
	/** Collects every node (depth-first, pre-order) matching a predicate. */
	filter(predicate: (node: HTMLNode) => boolean): readonly HTMLNode[]
	/**
	 * Rewrites the AST bottom-up (copy-on-write) and returns a new
	 * {@link HTMLInterface}. A rewrite that returns its node unchanged shares that
	 * subtree instead of copying it.
	 */
	map(rewrite: HTMLRewriteHandler): HTMLInterface
	/** Reduces the AST depth-first, pre-order into one accumulated value. */
	reduce<T>(callback: (value: T, node: HTMLNode) => T, initial: T): T
	/**
	 * Runs a total catamorphism over the document using an {@link HTMLHandlerMap} table -
	 * one handler per category and no node skipped, so a structure-aware projection needs
	 * no traversal of its own.
	 *
	 * @throws {RangeError} Thrown when the fold reaches more documents and elements than the
	 * host holds in one collection
	 */
	fold<T>(handlers: HTMLHandlerMap<T>): T
	/**
	 * Returns a web-standard {@link ReadableStream} over the root's direct children (shallow,
	 * source order) - a lazy, pull-based, backpressure-respecting source. A fresh,
	 * independently replayable stream every call; never mutates the document.
	 */
	stream(): ReadableStream<HTMLNode>
	/**
	 * Removes every unsafe element, attribute, and URL and returns a new
	 * {@link HTMLInterface}. The floor documented on {@link HTMLSanitizeOptions} holds
	 * whatever the options say.
	 *
	 * @param options - The sanitize allowlists and comment policy
	 * @returns A new handle over the sanitized document; an empty document when any step
	 * throws, because the pass fails closed
	 */
	sanitize(options?: HTMLSanitizeOptions): HTMLInterface
	/**
	 * Extracts the page's content - pruning boilerplate regions and hidden chrome, then
	 * sanitizing with the defaults, then re-rooting and reducing to the content
	 * vocabulary per {@link HTMLDistillOptions} - and returns a new
	 * {@link HTMLInterface}.
	 *
	 * @param options - The base URL and the content and boilerplate element sets
	 * @returns A new handle over the distilled document; an empty document when any step
	 * throws, because the pass fails closed
	 */
	distill(options?: HTMLDistillOptions): HTMLInterface
}

/**
 * Represents one completed document parse — the parsed {@link HTMLDocument} node and its
 * original-input provenance map, exposed through the `result` property.
 */
export interface HTMLParseInterface {
	/** Exposes the parsed document and its original-input node regions. */
	readonly result: HTMLParseResult
}

/**
 * Represents one shallow, backpressured child-node stream — the pull-based
 * {@link ReadableStream} instance exposed through the `result` property.
 */
export interface HTMLStreamInterface {
	/** Exposes the stream over the children, in their order. */
	readonly result: ReadableStream<HTMLNode>
}

/**
 * Configures {@link HTMLPruner} and {@link pruneHTML} for composite text-density (CETD)
 * boilerplate removal over a parsed {@link HTMLDocument}.
 *
 * @remarks
 * - `density`: minimum composite text density score required to retain a non-protected container
 *   when its text is sparse relative to markup tags and links. Default: `HTML_PRUNE_DENSITY`.
 * - `link`: maximum link-character ratio (`0..1`) tolerated inside a candidate boilerplate container
 *   before removal. Default: `HTML_PRUNE_LINK`.
 * - `minimum`: minimum kept non-whitespace text character count below which the pruner falls back
 *   to keeping the sanitized document intact on short fragments. Default: `HTML_PRUNE_MINIMUM`.
 * - `roles`: ARIA `role` values removed whole. Default: `HTML_PRUNE_ROLES`.
 * - `boilerplate`: element tag names removed whole. Default: `BOILERPLATE_ELEMENTS` plus `script`,
 *   `style`, and `noscript`.
 * - `sanitize`: when `true`, enforces the default sanitize floor on the pruned tree. Default: `true`.
 *
 * @example
 * ```ts
 * import type { HTMLPruneOptions } from '@orkestrel/html'
 *
 * const options: HTMLPruneOptions = { density: 2, link: 0.5, minimum: 40, sanitize: true }
 * ```
 */
export interface HTMLPruneOptions {
	/** Sets the minimum composite text density for candidate container blocks. */
	readonly density?: number
	/** Sets the maximum link-character ratio (`0..1`) before a container counts as boilerplate. */
	readonly link?: number
	/** Sets the minimum kept text characters before tiny-fragment fallback engages. */
	readonly minimum?: number
	/** Holds the ARIA landmark `role` names removed whole. */
	readonly roles?: ReadonlySet<string> | readonly string[]
	/** Holds the element tag names removed whole. */
	readonly boilerplate?: ReadonlySet<string> | readonly string[]
	/** Enforces the default sanitize floor on the pruned output when `true`. */
	readonly sanitize?: boolean
}

/**
 * Reports the pruned {@link HTMLDocument} alongside character-reduction counts and fallback state.
 *
 * @example
 * ```ts
 * import { pruneHTML } from '@orkestrel/html'
 *
 * const outcome = pruneHTML('<nav><a href="/">Home</a></nav><article><p>Body text.</p></article>')
 * outcome.fallback // false
 * ```
 */
export interface HTMLPruneResult {
	/** Holds the pruned immutable AST root. */
	readonly document: HTMLDocument
	/** Holds the count of element subtrees removed whole. */
	readonly dropped: number
	/** Holds the input non-whitespace text character count. */
	readonly original: number
	/** Holds the output non-whitespace text character count. */
	readonly kept: number
	/** Reports whether tiny-fragment fallback preserved the sanitized document instead of erasing it. */
	readonly fallback: boolean
}

/**
 * Prunes navigation chrome, script/style nodes, and low-density boilerplate subtrees from an HTML
 * document while preserving headings, paragraphs, code blocks, lists, and data tables.
 *
 * @example
 * ```ts
 * import { createHTMLPruner } from '@orkestrel/html'
 *
 * const pruner = createHTMLPruner()
 * const outcome = pruner.prune('<nav>Menu</nav><main><p>Article content.</p></main>')
 * outcome.dropped // 1
 * ```
 */
export interface HTMLPrunerInterface {
	/** Holds the resolved minimum composite text density threshold. */
	readonly density: number
	/** Holds the resolved maximum link-character ratio threshold (`0..1`). */
	readonly link: number
	/** Holds the resolved tiny-fragment fallback character floor. */
	readonly minimum: number
	/** Holds whether the default sanitize floor runs on pruned output. */
	readonly sanitize: boolean
	/** Prunes boilerplate from an HTML string or parsed {@link HTMLDocument}. */
	prune(input: string | HTMLDocument): HTMLPruneResult
}
