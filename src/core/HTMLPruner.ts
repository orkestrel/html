import type {
	ElementNode,
	HTMLDocument,
	HTMLNode,
	HTMLPruneOptions,
	HTMLPruneResult,
	HTMLPrunerInterface,
} from './types.js'
import {
	defaultOption,
	isBoolean,
	isFiniteNumber,
	isNonNegativeInteger,
	optionalOption,
	optionFaultToError,
	resolveOptionFields,
} from '@orkestrel/contract'
import {
	HTML_PRUNE_DENSITY,
	HTML_PRUNE_ELEMENTS,
	HTML_PRUNE_LINK,
	HTML_PRUNE_MINIMUM,
	HTML_PRUNE_ROLES,
	HTML_PRUNE_TOKENS,
} from './constants.js'
import { findAttribute, matchesHiddenElement } from './helpers.js'
import { HTML } from './HTML.js'
import { parseDocument } from './parsers.js'

/**
 * Prunes boilerplate navigation chrome, cookie banners, script/style nodes, and low-density
 * link-heavy containers from an HTML AST using composite text density (CETD).
 *
 * @remarks
 * Preserves semantic headings, paragraphs, code blocks, lists, and data tables, enforces the
 * default {@link HTML.sanitize} security floor when `sanitize` is `true`, and falls back safely
 * to the sanitized document when pruning would erase a tiny snippet.
 *
 * @example
 * ```ts
 * import { HTMLPruner } from '@orkestrel/html'
 *
 * const pruner = new HTMLPruner({ density: 2, link: 0.5 })
 * const outcome = pruner.prune('<nav><a href="/">Home</a></nav><article><p>Body text.</p></article>')
 * outcome.dropped // 1
 * ```
 */
export class HTMLPruner implements HTMLPrunerInterface {
	readonly #protected: ReadonlySet<string> = new Set([
		'article',
		'blockquote',
		'body',
		'caption',
		'code',
		'dd',
		'dl',
		'dt',
		'figcaption',
		'figure',
		'h1',
		'h2',
		'h3',
		'h4',
		'h5',
		'h6',
		'html',
		'li',
		'main',
		'ol',
		'p',
		'pre',
		'table',
		'tbody',
		'td',
		'tfoot',
		'th',
		'thead',
		'tr',
		'ul',
	])
	readonly #headings: ReadonlySet<string> = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
	readonly #containers: ReadonlySet<string> = new Set(['article', 'main', 'table'])
	readonly #scripts: ReadonlySet<string> = new Set(['noscript', 'script', 'style'])
	readonly #spacePattern = /\s+/g
	readonly #tokenSplitPattern = /[\s_-]+/
	readonly #density: number
	readonly #link: number
	readonly #minimum: number
	readonly #roles: ReadonlySet<string>
	readonly #boilerplate: ReadonlySet<string>
	readonly #sanitize: boolean

	/**
	 * Validates options and builds a reusable boilerplate pruner.
	 *
	 * @param options - Optional CETD density, link ratio, minimum floor, roles, boilerplate tags, and sanitize toggle
	 */
	constructor(options?: HTMLPruneOptions) {
		const resolved = resolveOptionFields(
			options ?? {},
			{
				density: defaultOption(
					(value: unknown): value is number =>
						isFiniteNumber(value) && value >= 0 && !Object.is(value, -0),
					HTML_PRUNE_DENSITY,
				),
				link: defaultOption(
					(value: unknown): value is number =>
						isFiniteNumber(value) && value >= 0 && value <= 1 && !Object.is(value, -0),
					HTML_PRUNE_LINK,
				),
				minimum: defaultOption(
					(value: unknown): value is number => isNonNegativeInteger(value) && !Object.is(value, -0),
					HTML_PRUNE_MINIMUM,
				),
				roles: optionalOption(
					(value: unknown): value is ReadonlySet<string> | readonly string[] =>
						value instanceof Set || Array.isArray(value),
				),
				boilerplate: optionalOption(
					(value: unknown): value is ReadonlySet<string> | readonly string[] =>
						value instanceof Set || Array.isArray(value),
				),
				sanitize: defaultOption(isBoolean, true),
			},
			{
				door: 'HTMLPruner',
				refuse: (fault) => {
					throw new RangeError(optionFaultToError(fault, 'HTMLPruner').message)
				},
			},
		)
		this.#density = resolved.density
		this.#link = resolved.link
		this.#minimum = resolved.minimum
		this.#roles = new Set(
			Array.from(resolved.roles ?? HTML_PRUNE_ROLES, (role) => role.trim().toLowerCase()),
		)
		this.#boilerplate = new Set(
			Array.from(resolved.boilerplate ?? HTML_PRUNE_ELEMENTS, (tag) => tag.trim().toLowerCase()),
		)
		this.#sanitize = resolved.sanitize
	}

	/** Holds the resolved minimum composite text density threshold. */
	get density(): number {
		return this.#density
	}

	/** Holds the resolved maximum link-character ratio threshold (`0..1`). */
	get link(): number {
		return this.#link
	}

	/** Holds the resolved tiny-fragment fallback character floor. */
	get minimum(): number {
		return this.#minimum
	}

	/** Holds whether the default sanitize floor runs on pruned output. */
	get sanitize(): boolean {
		return this.#sanitize
	}

	/**
	 * Prunes boilerplate from an HTML string or parsed {@link HTMLDocument}.
	 *
	 * @param input - HTML source text or parsed AST root
	 * @returns Pruned AST root, dropped subtree count, character counts, and fallback flag
	 */
	prune(input: string | HTMLDocument): HTMLPruneResult {
		const source = typeof input === 'string' ? parseDocument(input) : input
		const metrics = this.#measure(source)
		const original = metrics.get(source)?.chars ?? 0
		const outcome = this.#filterChildren(source.children, metrics, false)
		const rawPruned: HTMLDocument = { category: 'document', children: outcome.nodes }
		const document = this.#sanitize ? new HTML(rawPruned).sanitize().document : rawPruned
		const kept = this.#measure(document).get(document)?.chars ?? 0
		if (original > 0 && (kept === 0 || (original <= this.#minimum && kept < this.#minimum))) {
			const safe = this.#sanitize ? new HTML(source).sanitize().document : source
			const safeKept = this.#measure(safe).get(safe)?.chars ?? 0
			if (safeKept > kept) {
				return {
					document: safe,
					dropped: 0,
					original,
					kept: safeKept,
					fallback: true,
				}
			}
		}
		return {
			document,
			dropped: outcome.dropped,
			original,
			kept,
			fallback: false,
		}
	}

	#measure(root: HTMLDocument): Map<
		HTMLNode,
		{
			readonly chars: number
			readonly links: number
			readonly tags: number
			readonly anchors: number
			readonly hasHead: boolean
			readonly hasContainer: boolean
		}
	> {
		const table = new Map<
			HTMLNode,
			{
				readonly chars: number
				readonly links: number
				readonly tags: number
				readonly anchors: number
				readonly hasHead: boolean
				readonly hasContainer: boolean
			}
		>()
		const stack: Array<{ readonly node: HTMLNode; readonly expanded: boolean }> = [
			{ node: root, expanded: false },
		]
		while (stack.length > 0) {
			const frame = stack.pop()
			if (frame === undefined) continue
			const node = frame.node
			if (node.category === 'text') {
				table.set(node, {
					chars: node.value.replace(this.#spacePattern, '').length,
					links: 0,
					tags: 0,
					anchors: 0,
					hasHead: false,
					hasContainer: false,
				})
				continue
			}
			if (node.category !== 'element' && node.category !== 'document') {
				table.set(node, {
					chars: 0,
					links: 0,
					tags: 0,
					anchors: 0,
					hasHead: false,
					hasContainer: false,
				})
				continue
			}
			if (!frame.expanded) {
				stack.push({ node, expanded: true })
				for (let index = node.children.length - 1; index >= 0; index -= 1) {
					const child = node.children[index]
					if (child !== undefined) stack.push({ node: child, expanded: false })
				}
				continue
			}
			if (node.category === 'element' && this.#scripts.has(node.name)) {
				table.set(node, {
					chars: 0,
					links: 0,
					tags: 1,
					anchors: 0,
					hasHead: false,
					hasContainer: false,
				})
				continue
			}
			let chars = 0
			let links = 0
			let tags = node.category === 'element' ? 1 : 0
			let anchors = node.category === 'element' && node.name === 'a' ? 1 : 0
			let hasHead = node.category === 'element' && this.#headings.has(node.name)
			let hasContainer = node.category === 'element' && this.#containers.has(node.name)
			for (let index = 0; index < node.children.length; index += 1) {
				const child = node.children[index]
				const stats = child !== undefined ? table.get(child) : undefined
				if (stats === undefined) continue
				chars += stats.chars
				links += node.category === 'element' && node.name === 'a' ? stats.chars : stats.links
				tags += stats.tags
				anchors += stats.anchors
				hasHead = hasHead || stats.hasHead
				hasContainer = hasContainer || stats.hasContainer
			}
			table.set(node, { chars, links, tags, anchors, hasHead, hasContainer })
		}
		return table
	}

	#filterChildren(
		children: readonly HTMLNode[],
		metrics: ReadonlyMap<
			HTMLNode,
			{
				readonly chars: number
				readonly links: number
				readonly tags: number
				readonly anchors: number
				readonly hasHead: boolean
				readonly hasContainer: boolean
			}
		>,
		inContent: boolean,
	): { readonly nodes: readonly HTMLNode[]; readonly dropped: number } {
		const kept: HTMLNode[] = []
		let dropped = 0
		for (let index = 0; index < children.length; index += 1) {
			const child = children[index]
			if (child === undefined) continue
			if (child.category !== 'element') {
				kept.push(child)
				continue
			}
			const outcome = this.#filterElement(child, metrics, inContent)
			dropped += outcome.dropped
			for (const node of outcome.nodes) kept.push(node)
		}
		return { nodes: kept, dropped }
	}

	#filterElement(
		node: ElementNode,
		metrics: ReadonlyMap<
			HTMLNode,
			{
				readonly chars: number
				readonly links: number
				readonly tags: number
				readonly anchors: number
				readonly hasHead: boolean
				readonly hasContainer: boolean
			}
		>,
		inContent: boolean,
	): { readonly nodes: readonly HTMLNode[]; readonly dropped: number } {
		const stats = metrics.get(node)
		if (matchesHiddenElement(node)) {
			return { nodes: [], dropped: 1 }
		}
		if (this.#boilerplate.has(node.name)) {
			const keepArticleHeader =
				node.name === 'header' && inContent && stats !== undefined && stats.hasHead
			if (!keepArticleHeader) {
				return { nodes: [], dropped: 1 }
			}
		}
		const role = findAttribute(node, 'role')?.trim().toLowerCase()
		if (role !== undefined && this.#roles.has(role)) {
			return { nodes: [], dropped: 1 }
		}
		const protectedNode = this.#protected.has(node.name)
		const holdsContainer = stats?.hasContainer === true
		if (!protectedNode && !holdsContainer && this.#matchesChrome(node)) {
			return { nodes: [], dropped: 1 }
		}
		if (!protectedNode && !holdsContainer && stats !== undefined && stats.chars > 0) {
			const nonLink = Math.max(0, stats.chars - stats.links)
			const ratio = stats.links / stats.chars
			const density = stats.chars / Math.max(1, stats.tags)
			const composite =
				nonLink === 0 ? 0 : density * Math.log(1 + nonLink / Math.max(1, stats.anchors + 1))
			if (ratio >= this.#link && !stats.hasHead) {
				return { nodes: [], dropped: 1 }
			}
			if (composite < this.#density && stats.anchors >= 2 && !stats.hasHead) {
				return { nodes: [], dropped: 1 }
			}
		}
		const nextInContent = inContent || node.name === 'article' || node.name === 'main'
		const filtered = this.#filterChildren(node.children, metrics, nextInContent)
		return {
			nodes: [
				{
					category: 'element',
					name: node.name,
					attributes: node.attributes,
					children: filtered.nodes,
				},
			],
			dropped: filtered.dropped,
		}
	}

	#matchesChrome(node: ElementNode): boolean {
		const classText = findAttribute(node, 'class') ?? ''
		const idText = findAttribute(node, 'id') ?? ''
		const combined = `${classText} ${idText}`.toLowerCase()
		if (combined.trim().length === 0) return false
		const tokens = combined.split(this.#tokenSplitPattern)
		return tokens.some((token) => HTML_PRUNE_TOKENS.includes(token))
	}
}
