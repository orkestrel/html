import type {
	CommentNode,
	DoctypeNode,
	ElementNode,
	HTMLDocument,
	HTMLNode,
	HTMLParseInterface,
	HTMLParseOptions,
	HTMLParseResult,
	HTMLScan,
	HTMLSpan,
	HTMLTag,
	HTMLOpenPosition,
	TextNode,
} from './types.js'
import { attempt, pinMembers } from '@orkestrel/contract'
import {
	BLOCK_ELEMENTS,
	HTML_WHITESPACE,
	IMPLIED_BARRIERS,
	IMPLIED_CLOSERS,
	LITERAL_ELEMENTS,
	MAX_DEPTH,
	METADATA_ELEMENTS,
	PREFORMATTED_ELEMENTS,
	RAW_ELEMENTS,
	VOID_ELEMENTS,
} from './constants.js'
import {
	decodeEntities,
	findOpenPosition,
	lowercaseASCII,
	matchesLineElement,
	matchesRefusedElement,
	normalizeSource,
	projectDepth,
	projectSpan,
	scanComment,
	scanDoctype,
	scanHTMLIndex,
	scanRawText,
	scanTag,
} from './helpers.js'

/**
 * Owns one document parse and projects its finished tree and provenance.
 *
 * @remarks
 * The constructor runs the whole walk `parseProvenance` describes, so the result is ready
 * when it returns, and malformed input recovers rather than throwing. An exhausted heap
 * ends the process, as does a run past the host's array length.
 * {@link HTMLParseOptions} says whether the walk records spans. When the walk records more
 * spans than the host holds in one collection - one for each element, comment, and doctype,
 * one for each text piece before adjacent pieces merge, and one for the document - the map
 * is empty and the document is complete. A start tag opened past {@link MAX_DEPTH} whose name
 * the host cannot index opens nothing, so its close tag matches as if it were absent. When
 * {@link matchesRefusedElement} accepts that tag, or a refused element is open around it, the
 * walk ends there and drops the rest of the input.
 *
 * @example
 * ```ts
 * import { HTMLParse } from '@orkestrel/html'
 *
 * const [document, spans] = new HTMLParse('<p>Hi</p>').result
 * document.children.length // 1
 * spans.get(document) // { start: 0, end: 9 }
 * new HTMLParse('<p>Hi</p>', { traced: false }).result[1].size // 0
 * ```
 */
export class HTMLParse implements HTMLParseInterface {
	readonly #source: string
	readonly #shifts: readonly number[]
	// Starts undefined when `traced` is false, and latches to undefined when the host refuses an entry.
	#spans: Map<HTMLNode, HTMLSpan> | undefined
	readonly #children: HTMLNode[] = []
	readonly #siblings: HTMLNode[][] = [this.#children]
	readonly #stack: Array<{
		readonly name: string
		readonly children: HTMLNode[]
		readonly element?: ElementNode
		readonly start: number
	}> = []
	readonly #stackPositions = new Map<string, number[]>()
	readonly #overflow: string[] = []
	readonly #overflowPositions = new Map<string, number[]>()
	// Lists every open name `#closes` can answer true for, so an overflow search reads no other name.
	readonly #closable: readonly string[] = [...Object.keys(IMPLIED_CLOSERS), 'head']
	readonly #result: HTMLParseResult
	#index = 0
	// Holds the overflow index of the outermost refused element open past the cap; its text is dropped.
	#refused: number | undefined
	// Holds the offset of the first word boundary past the cap that no text has followed yet.
	#apart: number | undefined
	// Latches after a tag scan before a letter fails, so no later tag scan reads to the end of input again.
	#exhausted = false

	constructor(html: string, options?: HTMLParseOptions) {
		const [source, shifts] = normalizeSource(html)
		this.#source = source
		this.#shifts = shifts
		this.#spans = options?.traced === false ? undefined : new Map()
		this.#stack.push({ name: '', children: this.#children, start: 0 })
		while (this.#index < this.#source.length) {
			const tokenStart = this.#index
			const parent = this.#stack[this.#stack.length - 1]
			if (parent === undefined) break
			if (this.#source.charCodeAt(this.#index) !== 60) {
				const next = this.#source.indexOf('<', this.#index)
				this.#text(next < 0 ? this.#source.length : next)
				continue
			}
			if (this.#source.startsWith('<!--', this.#index)) {
				const comment = scanComment(this.#source, this.#index)
				if (comment !== undefined) {
					this.#attach(comment)
					continue
				}
			}
			const marker = this.#source.charCodeAt(this.#index + 1)
			if (
				marker === 33 &&
				(this.#source.charCodeAt(this.#index + 2) | 32) === 100 &&
				lowercaseASCII(this.#source.slice(this.#index, this.#index + 9)) === '<!doctype'
			) {
				const doctype = scanDoctype(this.#source, this.#index)
				if (doctype !== undefined) {
					this.#attach(doctype)
					continue
				}
				if (this.#source.indexOf('>', this.#index + 2) < 0) {
					this.#index = this.#source.length
					continue
				}
			}
			if (marker === 33 || marker === 63) {
				const comment = scanComment(this.#source, this.#index)
				if (comment !== undefined) {
					this.#attach(comment)
					continue
				}
			}
			const named = (marker === 47 ? this.#source.charCodeAt(this.#index + 2) : marker) | 32
			const letter = (marker | 32) >= 97 && (marker | 32) <= 122
			if (!letter && marker !== 47) {
				const open = this.#stackPositions.has('head') || this.#overflowPositions.has('head')
				// Text that closes a head reads its `<` alone, because the close changes what the next text closes.
				this.#text(
					open && this.#implied('') !== undefined ? this.#index + 1 : this.#markup(this.#index + 1),
				)
				continue
			}
			const tag = this.#exhausted ? undefined : scanTag(this.#source, this.#index)
			if (tag === undefined) {
				if (named >= 97 && named <= 122) this.#exhausted = true
				const end = this.#source.indexOf('>', this.#index + 1)
				this.#index = end < 0 ? this.#source.length : end + 1
				continue
			}
			this.#index = tag.next
			if (tag.final && VOID_ELEMENTS.includes(tag.name)) continue
			const match = tag.final
				? findOpenPosition(this.#stackPositions, this.#overflowPositions, tag.name)
				: this.#implied(tag.name)
			this.#close(match, tokenStart, tag.final ? tag : undefined)
			if (tag.final) continue
			const current = this.#stack[this.#stack.length - 1]
			if (current === undefined) break
			if (PREFORMATTED_ELEMENTS.includes(tag.name)) this.#index = this.#feed(this.#index)
			if (RAW_ELEMENTS.includes(tag.name) || LITERAL_ELEMENTS.includes(tag.name)) {
				const raw = scanRawText(
					this.#source,
					this.#index,
					tag.name,
					LITERAL_ELEMENTS.includes(tag.name),
				)
				// Every raw and literal element is refused, so past the cap its body goes with it.
				if (this.#stack.length <= MAX_DEPTH) {
					const element: ElementNode = {
						category: 'element',
						name: tag.name,
						attributes: tag.attributes,
						children: [raw.node],
					}
					current.children.push(element)
					this.#record(raw.node, projectSpan(this.#shifts, raw.span.start, raw.span.end))
					this.#record(element, projectSpan(this.#shifts, tokenStart, raw.next))
				}
				this.#index = raw.next
				continue
			}
			if (VOID_ELEMENTS.includes(tag.name)) {
				const element: ElementNode = {
					category: 'element',
					name: tag.name,
					attributes: tag.attributes,
					children: [],
				}
				if (this.#stack.length <= MAX_DEPTH) {
					current.children.push(element)
					this.#record(element, projectSpan(this.#shifts, tokenStart, tag.next))
				} else if (!matchesRefusedElement(element)) {
					this.#part(tag.name, tokenStart)
				}
				continue
			}
			if (this.#stack.length > MAX_DEPTH) {
				const { name, attributes } = tag
				const refused =
					this.#refused !== undefined ||
					matchesRefusedElement({ category: 'element', name, attributes, children: [] })
				const positions = this.#overflowPositions.get(name)
				if (positions === undefined) {
					const overflow = this.#overflow.length
					// A name the host cannot index stays unopened, so every overflow entry keeps its index entry.
					// No close tag can then end a refusal, so the walk ends there.
					if (!attempt(() => this.#overflowPositions.set(name, [overflow])).success) {
						if (refused) this.#index = this.#source.length
						continue
					}
				} else {
					positions.push(this.#overflow.length)
				}
				if (!refused) this.#part(name, tokenStart)
				else this.#refused ??= this.#overflow.length
				this.#overflow.push(tag.name)
				continue
			}
			const elementChildren: HTMLNode[] = []
			const element: ElementNode = {
				category: 'element',
				name: tag.name,
				attributes: tag.attributes,
				children: elementChildren,
			}
			current.children.push(element)
			this.#siblings.push(elementChildren)
			const positions = this.#stackPositions.get(tag.name)
			if (positions === undefined) {
				this.#stackPositions.set(tag.name, [this.#stack.length])
			} else {
				positions.push(this.#stack.length)
			}
			this.#stack.push({ name: tag.name, children: elementChildren, element, start: tokenStart })
		}
		while (this.#stack.length > 1) {
			const removed = this.#stack.pop()
			if (removed?.element !== undefined) {
				this.#record(removed.element, projectSpan(this.#shifts, removed.start, this.#source.length))
			}
		}
		for (const siblings of this.#siblings) this.#coalesce(siblings)
		const document: HTMLDocument = { category: 'document', children: this.#children }
		this.#record(document, projectSpan(this.#shifts, 0, this.#source.length))
		this.#result = [document, this.#spans ?? new Map()]
	}

	/** Exposes the parsed document and its original-input node regions. */
	get result(): HTMLParseResult {
		return this.#result
	}

	#text(end: number): void {
		const start = this.#index
		this.#index = end
		const value = decodeEntities(this.#source.slice(start, end))
		if (value.length === 0) return
		const open = this.#stackPositions.has('head') || this.#overflowPositions.has('head')
		const head =
			open &&
			scanHTMLIndex(0, value.length, (index) => {
				const code = value.charCodeAt(index)
				return code === 32 || (code >= 9 && code <= 13 && code !== 11)
			}) < value.length
				? this.#implied('')
				: undefined
		if (head === undefined) {
			this.#append(value, start, end)
			return
		}
		const split = this.#blank(start, end)
		if (split > start) this.#append(decodeEntities(this.#source.slice(start, split)), start, split)
		this.#close(head, split, undefined)
		this.#append(decodeEntities(this.#source.slice(split, end)), split, end)
	}

	#append(value: string, start: number, end: number): void {
		const parent = this.#stack[this.#stack.length - 1]
		if (parent === undefined || this.#refused !== undefined || value === '') return
		const spaced =
			this.#apart === undefined ||
			HTML_WHITESPACE.includes(value.charAt(0)) ||
			(parent.children.length === 0 && matchesLineElement(parent.name)) ||
			this.#trails(parent.children)
		const node: TextNode = { category: 'text', value: spaced ? value : ` ${value}` }
		this.#apart = undefined
		parent.children.push(node)
		this.#record(node, projectSpan(this.#shifts, start, end))
	}

	#trails(children: readonly HTMLNode[]): boolean {
		const last = children[children.length - 1]
		return (
			last?.category === 'text' &&
			HTML_WHITESPACE.includes(last.value.charAt(last.value.length - 1))
		)
	}

	// Adds a comment or doctype, and drops one inside an element past the cap.
	#attach(scan: HTMLScan<CommentNode | DoctypeNode>): void {
		if (this.#overflow.length === 0) {
			this.#stack[this.#stack.length - 1]?.children.push(scan.node)
			this.#record(scan.node, projectSpan(this.#shifts, this.#index, scan.next))
		}
		this.#index = scan.next
	}

	// Marks a word boundary where a kept block or `br` past the cap starts or ends.
	#part(name: string, start: number): void {
		if (this.#refused === undefined && (name === 'br' || BLOCK_ELEMENTS.includes(name))) {
			this.#apart ??= start
		}
	}

	// Writes the pending boundary into an element that closes, unless its own edge is a line boundary.
	#settle(end: number): void {
		const parent = this.#stack[this.#stack.length - 1]
		if (this.#apart === undefined || parent === undefined) return
		if (!matchesLineElement(parent.name) && !this.#trails(parent.children)) {
			const node: TextNode = { category: 'text', value: ' ' }
			parent.children.push(node)
			this.#record(node, projectSpan(this.#shifts, this.#apart, end))
		}
		this.#apart = undefined
	}

	#blank(start: number, end: number): number {
		let next = start
		for (let index = start; index < end; index = next) {
			const code = this.#source.charCodeAt(index)
			const reference = this.#reference(index, end)
			const decoded = reference > index ? decodeEntities(this.#source.slice(index, reference)) : ''
			const blank = decoded.length === 1 ? decoded.charCodeAt(0) : code
			if (!(blank === 32 || (blank >= 9 && blank <= 13 && blank !== 11))) return index
			next = reference > index ? reference : index + 1
		}
		return end
	}

	#feed(index: number): number {
		if (this.#source.charCodeAt(index) === 10) return index + 1
		const reference = this.#reference(index, this.#source.length)
		return reference > index && decodeEntities(this.#source.slice(index, reference)) === '\n'
			? reference
			: index
	}

	#reference(index: number, end: number): number {
		if (this.#source.charCodeAt(index) !== 38) return index
		const close = scanHTMLIndex(index + 1, end, (position) => {
			const code = this.#source.charCodeAt(position)
			const folded = code | 32
			return code === 35 || (code >= 48 && code <= 57) || (folded >= 97 && folded <= 122)
		})
		return close < end && this.#source.charCodeAt(close) === 59 ? close + 1 : index
	}

	#close(match: HTMLOpenPosition | undefined, end: number, final: HTMLTag | undefined): void {
		const stackTarget = match === undefined || match.overflow ? this.#stack.length : match.position
		const overflowTarget =
			match === undefined ? this.#overflow.length : match.overflow ? match.position : 0
		while (this.#overflow.length > overflowTarget) {
			const removed = this.#overflow.pop()
			if (removed === undefined) continue
			const positions = this.#overflowPositions.get(removed)
			positions?.pop()
			if (positions?.length === 0) this.#overflowPositions.delete(removed)
			this.#part(removed, end)
			if (this.#refused === this.#overflow.length) this.#refused = undefined
		}
		if (this.#stack.length > stackTarget) this.#settle(end)
		while (this.#stack.length > stackTarget) {
			const removed = this.#stack.pop()
			if (removed === undefined) continue
			if (removed.element !== undefined) {
				const close = final !== undefined && removed.name === final.name ? final.next : end
				this.#record(removed.element, projectSpan(this.#shifts, removed.start, close))
			}
			const positions = this.#stackPositions.get(removed.name)
			positions?.pop()
			if (positions?.length === 0) this.#stackPositions.delete(removed.name)
		}
	}

	#implied(name: string): HTMLOpenPosition | undefined {
		let represented: HTMLOpenPosition | undefined = undefined
		for (let position = this.#stack.length - 1; position > 0; position -= 1) {
			const open = this.#stack[position]?.name ?? ''
			if (!this.#closes(open, name) || this.#overflowPositions.has(open)) continue
			const positions = this.#stackPositions.get(open)
			if (positions?.[positions.length - 1] !== position) continue
			if (!this.#blocked(open, position)) represented = { overflow: false, position }
		}
		if (represented !== undefined || this.#overflow.length === 0) return represented
		const names = this.#closable
		let overflow: HTMLOpenPosition | undefined = undefined
		for (let index = 0; index < names.length; index += 1) {
			const open = names[index] ?? ''
			const positions = this.#overflowPositions.get(open)
			const position = positions?.[positions.length - 1]
			if (position === undefined || !this.#closes(open, name)) continue
			if (this.#blocked(open, this.#stack.length + position)) continue
			if (overflow === undefined || position < overflow.position) {
				overflow = { overflow: true, position }
			}
		}
		return overflow
	}

	#closes(open: string, name: string): boolean {
		if (open === 'head') return name !== 'head' && !METADATA_ELEMENTS.includes(name)
		const closers = Object.hasOwn(IMPLIED_CLOSERS, open) ? IMPLIED_CLOSERS[open] : undefined
		return closers?.includes(name) ?? false
	}

	#blocked(open: string, depth: number): boolean {
		const barriers = Object.hasOwn(IMPLIED_BARRIERS, open) ? IMPLIED_BARRIERS[open] : undefined
		return (
			barriers?.some((barrier) => {
				const match = findOpenPosition(this.#stackPositions, this.#overflowPositions, barrier)
				return (
					match !== undefined &&
					projectDepth(match.overflow, match.position, this.#stack.length) > depth
				)
			}) ?? false
		)
	}

	#coalesce(siblings: HTMLNode[]): void {
		const touching = siblings.some(
			(sibling, index) => sibling.category === 'text' && siblings[index - 1]?.category === 'text',
		)
		if (!touching) return
		const merged: HTMLNode[] = []
		for (const sibling of siblings) {
			const previous = merged[merged.length - 1]
			if (sibling.category !== 'text' || previous?.category !== 'text') {
				merged.push(sibling)
				continue
			}
			const node: TextNode = { category: 'text', value: previous.value + sibling.value }
			const start = this.#spans?.get(previous)?.start
			const end = this.#spans?.get(sibling)?.end
			this.#spans?.delete(previous)
			this.#spans?.delete(sibling)
			if (start !== undefined && end !== undefined) this.#record(node, { start, end })
			merged[merged.length - 1] = node
		}
		merged.forEach((node, index) => {
			siblings[index] = node
		})
		siblings.length = merged.length
	}

	// Drops the whole store when the host refuses an entry, so the map is empty rather than partly filled.
	#record(node: HTMLNode, span: HTMLSpan): void {
		const spans = this.#spans
		if (spans !== undefined && !attempt(() => spans.set(node, span)).success) {
			this.#spans = undefined
		}
	}

	// Finds the next `<` that a letter, `/`, `!`, or `?` follows, the only `<` the walk reads as markup.
	#markup(index: number): number {
		const pattern = /<[!/?A-Za-z]/g
		pattern.lastIndex = index
		return pattern.exec(this.#source)?.index ?? this.#source.length
	}

	static {
		pinMembers(HTMLParse.prototype, 'HTMLParse')
	}
}
