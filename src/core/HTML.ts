import type {
	ElementNode,
	HTMLAttribute,
	HTMLDerivation,
	HTMLDistillOptions,
	HTMLDocument,
	HTMLHandlerMap,
	HTMLInterface,
	HTMLNode,
	HTMLRewriteHandler,
	HTMLSanitizeOptions,
	HTMLSpan,
} from './types.js'
import { attempt, isString } from '@orkestrel/contract'
import {
	BLOCK_ELEMENTS,
	BOILERPLATE_ELEMENTS,
	CONTENT_ELEMENTS,
	MAX_DEPTH,
	METADATA_ELEMENTS,
	REGION_ELEMENTS,
	SAFE_ATTRIBUTES,
	SAFE_ELEMENTS,
	SAFE_URL_SCHEMES,
	TABLE_CELL_ELEMENTS,
	UNSAFE_ELEMENTS,
	VOID_ELEMENTS,
} from './constants.js'
import {
	extractRegion,
	foldNode,
	lowercaseASCII,
	matchesCheckboxElement,
	matchesEmptyElement,
	matchesHiddenElement,
	mergeText,
	pruneDocument,
	reduceNodes,
	resolveAttributes,
	resolveURL,
	renderHTML,
	rewriteDocument,
	sanitizeAttributes,
	sanitizeURL,
	walkNodes,
} from './helpers.js'
import { parseDocument, parseProvenance } from './parsers.js'
import { HTMLStream } from './HTMLStream.js'

/**
 * Represents a parsed document - the typed {@link HTMLDocument} AST plus the query
 * (`walk` / `find` / `filter` / `reduce`), rewrite (`map`), fold, streaming, and
 * document-shaping (`sanitize` / `distill`) operations {@link HTMLInterface} declares.
 *
 * @remarks
 * - **Construction.** Given a `string`, the constructor runs {@link parseProvenance}, which is
 *   total: malformed markup recovers rather than throwing. An exhausted heap
 *   ends the process, as does a run past the host's array length. Given an
 *   {@link HTMLDocument}, that document is adopted as-is and is not re-validated - gate an
 *   untrusted value with `isHTMLDocument` first.
 * - **Immutable.** Nothing here mutates the stored AST. `map`, `sanitize`, and `distill`
 *   each return a new `HTML`, and the root invariant (`category: 'document'`) always holds.
 * - **Traversal order.** `walk` and the queries built on it are depth-first, pre-order, and
 *   root-inclusive; `stream` is shallow - the root's direct children only.
 * - **The engines.** `sanitize` enforces a security floor no option can lower, apart from an
 *   inert checkbox under an `elements` allowlist that names `input`; `distill` extracts
 *   content, pruning boilerplate regions and hidden chrome first, then sanitizing with the
 *   defaults, then re-rooting and reducing to the content vocabulary, because content
 *   extraction is not a second security surface. Each composes the pure leaves in
 *   `helpers.ts` over the bottom-up spines {@link pruneDocument} and {@link rewriteDocument}.
 * - **Provenance.** A derived handle records its lineage and resolves its spans on its
 *   first `span` call, so a pass whose result is never asked for a span pays no
 *   provenance cost.
 *
 * @example
 * ```ts
 * import { HTML, isElementNode, renderHTML } from '@orkestrel/html'
 *
 * const page = new HTML('<nav>skip</nav><main><h1>Title</h1><p onclick="x()">Body</p></main>')
 * const content = renderHTML(page.distill().document)
 * // '<h1>Title</h1><p>Body</p>'
 * page.find(isElementNode)?.name // 'nav' - the original document is untouched
 * ```
 */
export class HTML implements HTMLInterface {
	readonly #document: HTMLDocument
	#spans: ReadonlyMap<HTMLNode, HTMLSpan> | undefined
	#lineage:
		| readonly [
				origin: ReadonlyMap<HTMLNode, HTMLSpan>,
				stages: ReadonlyArray<HTMLDerivation<HTMLDocument>>,
		  ]
		| undefined

	constructor(input: string | HTMLDocument) {
		if (isString(input)) {
			const [document, spans] = parseProvenance(input)
			this.#document = document
			this.#spans = spans
		} else {
			this.#document = input
		}
	}

	/** Exposes the stored {@link HTMLDocument} AST root. */
	get document(): HTMLDocument {
		return this.#document
	}

	/**
	 * Returns the half-open original-input region that produced a node in this handle's tree.
	 *
	 * @remarks
	 * A handle that `map`, `sanitize`, or `distill` returns resolves the provenance of every
	 * node in its tree on its first `span` call and keeps the answers, so later calls read
	 * them back and a handle never asked for a span resolves nothing. It resolves them against
	 * its tree as that tree stands at the first `span` call; the node collections are
	 * `readonly`, so a caller that changes one after the derive is outside this contract. Until it is collected, a
	 * derived handle therefore retains its parent chain: each intermediate document and
	 * derivation map back to the nearest handle whose spans were resolved when it was derived.
	 * A handle built from a string whose spans the host cannot hold answers `undefined` for
	 * every node, as an adopted document does, and so does a handle whose stage trace
	 * reaches more documents and elements than the host holds in one collection.
	 *
	 * @param node - The node whose provenance to look up
	 * @returns A fresh span value, or `undefined` when the node has no provenance here
	 *
	 * @example
	 * ```ts
	 * import { HTML, isTextNode } from '@orkestrel/html'
	 *
	 * const clean = new HTML('<p onclick="x()">Hello</p>').sanitize()
	 * const text = clean.find(isTextNode)
	 * text === undefined ? undefined : clean.span(text) // { start: 17, end: 22 }
	 * ```
	 */
	span(node: HTMLNode): HTMLSpan | undefined {
		const span = this.#resolveSpans().get(node)
		return span === undefined ? undefined : { start: span.start, end: span.end }
	}

	/**
	 * Provides the deep traversal - a lazy, depth-first, pre-order, root-inclusive generator over
	 * every {@link HTMLNode} in the document. `find`, `filter`, and `reduce` all iterate
	 * this one traversal, so a single ordering law covers the whole query surface.
	 *
	 * @remarks
	 * The walk ends after it yields the first document or element past the number the host
	 * holds in one collection, so `find`, `filter`, and `reduce` answer from the part walked.
	 *
	 * @example
	 * ```ts
	 * for (const node of page.walk()) {
	 *   // every node, depth-first, pre-order, root first
	 * }
	 *
	 * // also consumable by for-await - JS accepts a sync iterable there
	 * for await (const node of page.walk()) {
	 * }
	 * ```
	 */
	*walk(): Generator<HTMLNode> {
		yield* walkNodes(this.#document)
	}

	// Finds the first node (depth-first, pre-order) narrowed by a type guard.
	find<T extends HTMLNode>(guard: (node: HTMLNode) => node is T): T | undefined
	// Finds the first node (depth-first, pre-order) matching a predicate.
	find(predicate: (node: HTMLNode) => boolean): HTMLNode | undefined
	find(predicate: (node: HTMLNode) => boolean): HTMLNode | undefined {
		for (const node of this.walk()) if (predicate(node)) return node
		return undefined
	}

	// Collects every node (depth-first, pre-order) narrowed by a type guard.
	filter<T extends HTMLNode>(guard: (node: HTMLNode) => node is T): readonly T[]
	// Collects every node (depth-first, pre-order) matching a predicate.
	filter(predicate: (node: HTMLNode) => boolean): readonly HTMLNode[]
	filter(predicate: (node: HTMLNode) => boolean): readonly HTMLNode[] {
		return this.walk()
			.filter((node) => predicate(node))
			.toArray()
	}

	/**
	 * Rewrites the AST bottom-up (copy-on-write) and returns a new {@link HTML}. A rewrite
	 * that returns its node unchanged shares that subtree instead of copying it, so an
	 * identity rewrite copies no node. A rewrite that returns one document or element for two
	 * positions builds a document {@link isHTMLDocument} refuses, because every container holds
	 * one position; a shared text, comment, or doctype leaf stays valid. {@link renderHTML}
	 * writes such a repeated container with no children at its later positions, apart from a
	 * raw or literal element, which writes its own text at each position. The handle holds the
	 * input document unchanged when the rewrite throws, or when the walk reaches more
	 * documents and elements, the rewrite returns more distinct nodes, or the pass derives more
	 * nodes - one for each rebuilt container and one for each distinct node the rewrite returns
	 * in place of its input - than the host holds in one collection.
	 *
	 * @param rewrite - The bottom-up node rewrite
	 * @returns A new handle over the rewritten document
	 */
	map(rewrite: HTMLRewriteHandler): HTML {
		const [document, derivations] = rewriteDocument(this.#document, rewrite)
		return this.#derive(document, derivations)
	}

	/**
	 * Reduces the AST depth-first, pre-order into one accumulated value.
	 *
	 * @param callback - The accumulator step, receiving the value so far and one node
	 * @param initial - The initial accumulated value
	 * @returns The final accumulated value
	 */
	reduce<T>(callback: (value: T, node: HTMLNode) => T, initial: T): T {
		return this.walk().reduce((value, node) => callback(value, node), initial)
	}

	/**
	 * Runs a total catamorphism over the document: every node is folded from its own
	 * already-folded children, so a fold table is a complete, structure-aware projection -
	 * a renderer, a metric, a validator - with no traversal of its own.
	 *
	 * @param handlers - One handler per node category; a fold may skip no node
	 * @returns The folded value of the document root
	 * @throws {RangeError} Thrown when the fold reaches more documents and elements than the
	 * host holds in one collection
	 */
	fold<T>(handlers: HTMLHandlerMap<T>): T {
		return foldNode(this.#document, handlers)
	}

	/**
	 * Returns a web-standard {@link ReadableStream} over the root's direct children (shallow, source
	 * order) - a fresh, pull-based source per call: exactly one node is enqueued per `pull`,
	 * so a slow consumer's backpressure is respected and no work happens ahead of demand.
	 * Cancellable, independently replayable, and pipeable through any
	 * {@link TransformStream} / {@link WritableStream}.
	 *
	 * @example
	 * ```ts
	 * // universal - works in every ReadableStream-supporting environment
	 * const reader = page.stream().getReader()
	 * for (;;) {
	 *   const result = await reader.read()
	 *   if (result.done) break
	 *   result.value // one top-level HTMLNode
	 * }
	 *
	 * // Node / Deno / Firefox iterate a ReadableStream natively
	 * for await (const node of page.stream()) {
	 * }
	 * ```
	 */
	stream(): ReadableStream<HTMLNode> {
		return new HTMLStream(this.#document.children).result
	}

	/**
	 * Removes every unsafe element, attribute, and URL and returns a new {@link HTML}.
	 *
	 * @remarks
	 * Each allowlist option replaces its default rather than extending it, and the floor
	 * documented on {@link HTMLSanitizeOptions} holds whatever the options say: an
	 * `UNSAFE_ELEMENTS` subtree goes whole, a handler / `style` / `srcdoc` / namespaced
	 * attribute always goes, and a URL survives only as a relative or allowed-scheme value.
	 * The one exception is an `input` that {@link matchesCheckboxElement} accepts: when `elements`
	 * names `input`, it becomes `<input type="checkbox" disabled>`, with `checked` when the
	 * source carries it and no other attribute.
	 * A `METADATA_ELEMENTS` member outside the allowlist goes whole, so a `title` never
	 * becomes body text; any other element outside the allowlist is unwrapped to its
	 * children rather than dropped. Unwrapping rejoins the text it splices together, so
	 * sanitizing the result returns it unchanged, and after its serialization is reparsed,
	 * that reparse is a fixpoint of both `sanitize` and the render-reparse roundtrip.
	 *
	 * @param options - The sanitize allowlists and comment policy
	 * @returns A new handle over the sanitized document; an empty document when any step
	 * throws, because the pass fails closed, and when the walk reaches more documents and
	 * elements, or the pass derives more nodes, than the host holds in one collection. The
	 * pass derives one node for each element, comment, and doctype it keeps, one for the
	 * document, one for each text it reads in place of an element past `MAX_DEPTH`, and one more
	 * for each document or element that holds a child other than text
	 *
	 * @example
	 * ```ts
	 * const clean = page.sanitize({ attributes: new Set(['href', 'onclick']) })
	 * // `href` is kept, `onclick` is still stripped - the floor is not an allowlist
	 * ```
	 */
	sanitize(options?: HTMLSanitizeOptions): HTML {
		const outcome = attempt(() => {
			const elements = new Set(options?.elements ?? SAFE_ELEMENTS)
			const attributes = new Set(options?.attributes ?? SAFE_ATTRIBUTES)
			const schemes = new Set(options?.schemes ?? SAFE_URL_SCHEMES)
			const comments = options?.comments ?? false
			const [document, derivations] = pruneDocument(this.#document, (node) =>
				this.#cleanNode(node, elements, attributes, schemes, comments),
			)
			return this.#derive(document, derivations)
		})
		return outcome.success ? outcome.value : new HTML({ category: 'document', children: [] })
	}

	/**
	 * Extracts the page's content - the prose a reader, or a language model, actually wants -
	 * and returns a new {@link HTML}.
	 *
	 * @remarks
	 * The pipeline runs in this order: every `boilerplate` region and every hidden element
	 * matched by {@link matchesHiddenElement} (`HIDDEN_ELEMENTS`, `hidden`,
	 * `aria-hidden="true"`, or inline `style` `display:none` / `visibility:hidden`) is
	 * dropped whole; the survivors are sanitized with the
	 * defaults, because distilling narrows content and never widens the security floor, so no
	 * `input` survives even when `elements` names it; the document is re-rooted at its single
	 * `main`, or failing that its single `article`, when
	 * exactly one exists; everything outside `elements` is unwrapped to its children, with one
	 * space at each edge of an unwrapped `BLOCK_ELEMENTS` member that has children and sits
	 * beneath no `pre` or `code` element that `elements` keeps, so its words stay apart; an
	 * attribute-free element wrapping only its own kind collapses, an empty element other than a
	 * void element, `td`, or `th` is dropped, and every URL attribute is resolved against `base`
	 * when one is given, writing the value `sanitizeURL` answers for the resolved URL when that
	 * value resolves to itself, or the written value otherwise; and finally whitespace collapses
	 * to single spaces in every text node outside a kept `pre` or `code` element, at any depth
	 * beneath it.
	 * The result is a pruned {@link HTMLInterface}, never a string: rendering stays a
	 * downstream choice, and distilling it again with the same options returns it unchanged.
	 *
	 * The hidden-element pass runs before the sanitize pass by necessity - `hidden`,
	 * `aria-hidden`, and `style` are outside `SAFE_ATTRIBUTES`, and non-standard hidden
	 * wrappers unwrap during `sanitize`, so sanitizing first would consume the
	 * evidence that pass reads. Pruning more before the floor is applied can never admit
	 * anything the floor would have refused.
	 *
	 * @param options - The base URL and the content and boilerplate element sets
	 * @returns A new handle over the distilled document; an empty document when any step
	 * throws, because the pass fails closed, and when the region prune or the sanitize stage
	 * passes the counts {@link HTML.sanitize} states for its own prune, each stage counting the
	 * nodes it derives, or when more nodes, text included, sit
	 * beneath kept `pre` and `code` elements than the host holds in one collection. When the
	 * content holds more nodes, text included, than that, the collapse stage leaves every
	 * whitespace run as written
	 *
	 * @example
	 * ```ts
	 * const article = page.distill({ base: 'https://example.test/docs/page' })
	 * renderHTML(article.document) // canonical HTML, links absolute
	 * ```
	 */
	distill(options?: HTMLDistillOptions): HTML {
		const outcome = attempt(() => {
			const boilerplate = new Set(options?.boilerplate ?? BOILERPLATE_ELEMENTS)
			const elements = new Set(options?.elements ?? CONTENT_ELEMENTS)
			const base = options?.base
			const [visibleDocument, visibleDerivations] = pruneDocument(this.#document, (node) =>
				this.#pruneRegion(node, boilerplate),
			)
			const clean = this.#derive(visibleDocument, visibleDerivations).sanitize()
			const [rootedDocument, regionDerivations] = extractRegion(clean.document, REGION_ELEMENTS)
			// Keys ancestry by attribute list: `sanitize` writes one per element, and a rebuilt candidate keeps it.
			const beneath = new Set(
				Iterator.from(this.#findLiteralNodes(rootedDocument, elements)).flatMap((node) =>
					node.category === 'element' ? [node.attributes] : [],
				),
			)
			const [contentDocument, contentDerivations] = pruneDocument(rootedDocument, (node) =>
				this.#keepContent(node, elements, base, beneath),
			)
			const literal = this.#findLiteralNodes(contentDocument, elements)
			const [collapsedDocument, collapseDerivations] = rewriteDocument(contentDocument, (node) =>
				node.category === 'text' && !literal.has(node) && /[^\S ]|\s\s/.test(node.value)
					? { category: 'text', value: node.value.replace(/\s+/g, ' ') }
					: node,
			)
			return clean
				.#derive(rootedDocument, regionDerivations)
				.#derive(contentDocument, contentDerivations)
				.#derive(collapsedDocument, collapseDerivations)
		})
		return outcome.success ? outcome.value : new HTML({ category: 'document', children: [] })
	}

	// Records the stage on a fresh handle and resolves nothing until its first `span` call.
	#derive(document: HTMLDocument, derivations: ReadonlyMap<HTMLNode, HTMLNode | undefined>): HTML {
		const derived = new HTML(document)
		const stage: HTMLDerivation<HTMLDocument> = [document, derivations]
		derived.#lineage =
			this.#spans !== undefined || this.#lineage === undefined
				? [this.#spans ?? new Map(), [stage]]
				: [this.#lineage[0], [...this.#lineage[1], stage]]
		return derived
	}

	#resolveSpans(): ReadonlyMap<HTMLNode, HTMLSpan> {
		if (this.#spans !== undefined) return this.#spans
		const lineage = this.#lineage
		const outcome = attempt(() =>
			lineage === undefined
				? new Map<HTMLNode, HTMLSpan>()
				: lineage[1].reduce(
						(spans, [document, derivations]) => this.#traceStage(spans, document, derivations),
						lineage[0],
					),
		)
		const spans = outcome.success ? outcome.value : new Map<HTMLNode, HTMLSpan>()
		this.#spans = spans
		return spans
	}

	// Reads the entry only for the resolved node, so a reused original ends its chain on its own region.
	#traceStage(
		spans: ReadonlyMap<HTMLNode, HTMLSpan>,
		document: HTMLDocument,
		derivations: ReadonlyMap<HTMLNode, HTMLNode | undefined>,
	): ReadonlyMap<HTMLNode, HTMLSpan> {
		return new Map(
			reduceNodes<number, readonly HTMLNode[]>(
				document,
				-1,
				(_current, depth) => (depth < MAX_DEPTH ? depth + 1 : undefined),
				(current, _depth, found) => [current, ...(found ?? []).flat()],
			).flatMap((node): ReadonlyArray<readonly [HTMLNode, HTMLSpan]> => {
				const source = derivations.has(node) ? derivations.get(node) : node
				const span = this.#traceSpan(source, spans, derivations)
				return span === undefined ? [] : [[node, span]]
			}),
		)
	}

	// Iterates the set it extends, so a visited node adds nothing and ends the walk.
	#traceSpan(
		source: HTMLNode | undefined,
		spans: ReadonlyMap<HTMLNode, HTMLSpan>,
		derivations: ReadonlyMap<HTMLNode, HTMLNode | undefined>,
	): HTMLSpan | undefined {
		const visited = new Set([source])
		for (const node of visited) {
			if (node === undefined) return undefined
			const span = spans.get(node)
			if (span !== undefined) return span
			visited.add(derivations.get(node))
		}
		return undefined
	}

	// Collects every node beneath a `pre` or `code` element that `elements` keeps; a nested one is already a member.
	#findLiteralNodes(document: HTMLDocument, elements: ReadonlySet<string>): ReadonlySet<HTMLNode> {
		const literal = new Set<HTMLNode>()
		for (const node of walkNodes(document)) {
			if (node.category !== 'element' || literal.has(node) || !elements.has(node.name)) continue
			if (node.name !== 'pre' && node.name !== 'code') continue
			for (const inner of walkNodes(node)) if (inner !== node) literal.add(inner)
		}
		return literal
	}

	// Applies the floor, then the allowlist, then the attribute filter to one bottom-up node. A checkbox
	// is built from fixed attributes, so nothing but its checked state crosses the floor.
	#cleanNode(
		node: HTMLNode,
		elements: ReadonlySet<string>,
		attributes: ReadonlySet<string>,
		schemes: ReadonlySet<string>,
		comments: boolean,
	): readonly HTMLNode[] {
		if (node.category === 'document') {
			return [{ category: 'document', children: mergeText(node.children) }]
		}
		if (node.category === 'comment') {
			if (!comments) return []
			const normalized = parseDocument(renderHTML(node)).children[0]
			return normalized?.category === 'comment' ? [normalized] : []
		}
		if (node.category === 'doctype') {
			const normalized = parseDocument(renderHTML(node)).children[0]
			return normalized?.category === 'doctype' ? [normalized] : []
		}
		if (node.category !== 'element') return [node]
		const name = node.name.toLowerCase()
		if (UNSAFE_ELEMENTS.includes(name)) {
			if (!elements.has('input') || !matchesCheckboxElement(node)) return []
			const checked = attempt(() =>
				node.attributes.some((attribute) => lowercaseASCII(attribute.name) === 'checked'),
			)
			return [
				{
					category: 'element',
					name: 'input',
					attributes: [
						{ name: 'type', value: 'checkbox' },
						...(checked.success && checked.value ? [{ name: 'checked' }] : []),
						{ name: 'disabled' },
					],
					children: [],
				},
			]
		}
		if (!elements.has(name)) return METADATA_ELEMENTS.includes(name) ? [] : node.children
		return [
			{
				category: 'element',
				name,
				attributes: sanitizeAttributes(node, attributes, schemes),
				children: VOID_ELEMENTS.includes(name) ? [] : mergeText(node.children),
			},
		]
	}

	// Drops a boilerplate region and an author-hidden element with their children.
	#pruneRegion(node: HTMLNode, boilerplate: ReadonlySet<string>): readonly HTMLNode[] {
		if (node.category === 'document') {
			return [{ category: 'document', children: mergeText(node.children) }]
		}
		if (node.category !== 'element') return [node]
		if (boilerplate.has(node.name.toLowerCase())) return []
		if (matchesHiddenElement(node)) return []
		return [
			{
				category: 'element',
				name: node.name,
				attributes: node.attributes,
				children: mergeText(node.children),
			},
		]
	}

	// Keeps the content vocabulary and melts everything else into it; comments and doctypes end here.
	#keepContent(
		node: HTMLNode,
		elements: ReadonlySet<string>,
		base: string | undefined,
		beneath: ReadonlySet<readonly HTMLAttribute[]>,
	): readonly HTMLNode[] {
		if (node.category === 'document') {
			return [{ category: 'document', children: mergeText(node.children) }]
		}
		if (node.category === 'text') return [node]
		if (node.category !== 'element') return []
		const name = node.name.toLowerCase()
		if (!elements.has(name)) {
			return BLOCK_ELEMENTS.includes(name) &&
				node.children.length > 0 &&
				!beneath.has(node.attributes)
				? [{ category: 'text', value: ' ' }, ...node.children, { category: 'text', value: ' ' }]
				: node.children
		}
		const childless = VOID_ELEMENTS.includes(name)
		const content = childless ? [] : mergeText(node.children)
		const kept: ElementNode = {
			category: 'element',
			name,
			attributes: base === undefined ? node.attributes : this.#resolveContentURLs(node, base),
			children: content,
		}
		if (!childless && matchesEmptyElement(kept) && !TABLE_CELL_ELEMENTS.includes(name)) return []
		const only = content[0]
		if (
			content.length === 1 &&
			node.attributes.length === 0 &&
			only !== undefined &&
			only.category === 'element' &&
			only.name === name
		) {
			return [only]
		}
		return [kept]
	}

	// Writes the floor's answer for each resolved URL attribute when it resolves to itself, else the written value.
	#resolveContentURLs(node: ElementNode, base: string): readonly HTMLAttribute[] {
		return resolveAttributes(node, base).map((attribute, index) => {
			const written = node.attributes[index]?.value
			if (written === undefined || attribute.value === written) return attribute
			const value = sanitizeURL(attribute.value ?? '', SAFE_URL_SCHEMES)
			return {
				name: attribute.name,
				value: value !== '' && resolveURL(value, base) === value ? value : written,
			}
		})
	}
}
