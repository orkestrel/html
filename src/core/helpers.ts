import type {
	CommentNode,
	DoctypeNode,
	ElementNode,
	HTMLAttribute,
	HTMLAttributeValue,
	HTMLDerivation,
	HTMLDocument,
	HTMLHandlerMap,
	HTMLNode,
	HTMLOrigin,
	HTMLOpenPosition,
	HTMLPruneHandler,
	HTMLPruneOptions,
	HTMLPruneResult,
	HTMLRawText,
	HTMLRewriteHandler,
	HTMLScan,
	HTMLSource,
	HTMLSpan,
	HTMLStartTag,
	HTMLTableGrid,
	HTMLTableGridCell,
	HTMLTableGridOptions,
	HTMLTag,
	HTMLTextMode,
	TextNode,
} from './types.js'
import {
	attempt,
	defaultOption,
	isFiniteNumber,
	isFunction,
	isInteger,
	isString,
	parseInteger,
	resolveOptions,
} from '@orkestrel/contract'
import { HTMLPruner } from './HTMLPruner.js'
import {
	BLOCK_ELEMENTS,
	HIDDEN_ELEMENTS,
	HTML_MAX_COLSPAN,
	HTML_MAX_ROWSPAN,
	HTML_STANDARD_ELEMENTS,
	LITERAL_ELEMENTS,
	MAX_DEPTH,
	METADATA_ELEMENTS,
	NAMED_ENTITIES,
	PREFORMATTED_ELEMENTS,
	RAW_ELEMENTS,
	SAFE_URL_SCHEMES,
	TABLE_ALIGNMENTS,
	TABLE_CELL_ELEMENTS,
	UNSAFE_ELEMENTS,
	URL_ATTRIBUTES,
	VOID_ELEMENTS,
} from './constants.js'
import { parseDocument } from './parsers.js'
import { isHTMLCodePoint } from './validators.js'

/**
 * Normalizes an HTML input - CRLF and a lone carriage return to one newline, `U+0000` to
 * `U+FFFD` - and records the normalized index of each newline a CRLF became.
 *
 * @remarks
 * An input with no carriage return and no `U+0000` comes back as the same string with no
 * shifts. Otherwise one replacement pass builds the normalized source.
 *
 * @param html - The original HTML input
 * @returns The normalized source and its ascending CRLF shifts
 *
 * @example
 * ```ts
 * import { normalizeSource } from '@orkestrel/html'
 *
 * normalizeSource('a\r\nb\rc') // ['a\nb\nc', [1]]
 * normalizeSource('plain') // ['plain', []]
 * ```
 */
export function normalizeSource(html: string): HTMLSource {
	if (!html.includes('\r') && !html.includes('\0')) return [html, []]
	const shifts: number[] = []
	for (let index = html.indexOf('\r\n'); index >= 0; index = html.indexOf('\r\n', index + 2)) {
		shifts.push(index - shifts.length)
	}
	return [html.replace(/\r\n?|\0/g, (match) => (match === '\0' ? '\uFFFD' : '\n')), shifts]
}

/**
 * Projects a normalized half-open region back to the original input through the CRLF shifts.
 *
 * @remarks
 * Each boundary moves forward by the count of shifts strictly below it, found by a binary
 * search, so every normalized boundary has an original offset.
 *
 * @param shifts - The ascending CRLF shifts returned by {@link normalizeSource}
 * @param start - The inclusive normalized-source offset
 * @param end - The exclusive normalized-source offset
 * @returns The matching original-input region
 *
 * @example
 * ```ts
 * import { projectSpan } from '@orkestrel/html'
 *
 * projectSpan([1], 0, 3) // { start: 0, end: 4 } - 'a\nb' came from 'a\r\nb'
 * projectSpan([], 2, 5) // { start: 2, end: 5 }
 * ```
 */
export function projectSpan(shifts: readonly number[], start: number, end: number): HTMLSpan {
	let startBelow = 0
	let endBelow = 0
	for (
		let step = shifts.length === 0 ? 0 : 2 ** Math.floor(Math.log2(shifts.length));
		step >= 1;
		step = Math.floor(step / 2)
	) {
		const startShift = shifts[startBelow + step - 1]
		if (startShift !== undefined && startShift < start) startBelow += step
		const endShift = shifts[endBelow + step - 1]
		if (endShift !== undefined && endShift < end) endBelow += step
	}
	return { start: start + startBelow, end: end + endBelow }
}

/**
 * Finds the deepest open occurrence of an element name across the parser's represented and
 * depth-overflow stacks.
 *
 * @remarks
 * The overflow stack holds the elements the depth cap did not represent, so every
 * position recorded there sits deeper than every represented position. An occurrence in
 * overflow therefore wins outright, and only its absence makes the represented stack the
 * answer.
 *
 * @param represented - Each name's recorded positions on the represented element stack
 * @param overflow - Each name's recorded positions on the depth-overflow stack
 * @param name - The lowercased element name
 * @returns The deepest occurrence and the stack that recorded it, or `undefined` when the
 * name has no open occurrence
 *
 * @example
 * ```ts
 * import { findOpenPosition } from '@orkestrel/html'
 *
 * const represented = new Map([['p', [1]]])
 * findOpenPosition(represented, new Map(), 'p') // { overflow: false, position: 1 }
 * findOpenPosition(represented, new Map([['p', [0, 3]]]), 'p') // { overflow: true, position: 3 }
 * findOpenPosition(represented, new Map(), 'div') // undefined
 * ```
 */
export function findOpenPosition(
	represented: ReadonlyMap<string, readonly number[]>,
	overflow: ReadonlyMap<string, readonly number[]>,
	name: string,
): HTMLOpenPosition | undefined {
	const overflowPositions = overflow.get(name)
	const overflowPosition = overflowPositions?.[overflowPositions.length - 1]
	if (overflowPosition !== undefined) return { overflow: true, position: overflowPosition }
	const representedPositions = represented.get(name)
	const representedPosition = representedPositions?.[representedPositions.length - 1]
	return representedPosition === undefined
		? undefined
		: { overflow: false, position: representedPosition }
}

/**
 * Projects one stack position onto the single depth scale the represented and depth-overflow
 * stacks compare on, so an overflow position ranks below every represented one.
 *
 * @param overflow - If `true`, the position indexes the overflow stack and is measured from
 * the represented stack's height; if `false`, it indexes the represented stack directly
 * @param position - The recorded position within its own stack
 * @param height - The represented element stack's height
 * @returns The comparable depth
 *
 * @example
 * ```ts
 * import { projectDepth } from '@orkestrel/html'
 *
 * projectDepth(false, 2, 5) // 2 - a represented position is already comparable
 * projectDepth(true, 2, 5) // 7 - every overflow position sits below the whole stack
 * ```
 */
export function projectDepth(overflow: boolean, position: number, height: number): number {
	return overflow ? height + position : position
}

/**
 * Lowercases only ASCII uppercase characters, preserving every other code point exactly.
 *
 * @remarks
 * The strict and the recovering scanners share this one fold, so a later syntax error can
 * never change how a name was normalized.
 *
 * A value with no `A` through `Z` comes back as the same string, and otherwise only its
 * uppercase ASCII runs are rewritten.
 *
 * @param value - The source value
 * @returns The value with `A` through `Z` lowercased
 *
 * @example
 * ```ts
 * import { lowercaseASCII } from '@orkestrel/html'
 *
 * lowercaseASCII('DIV-Ä') // 'div-Ä'
 * ```
 */
export function lowercaseASCII(value: string): string {
	return /[A-Z]/.test(value) ? value.replace(/[A-Z]+/g, (run) => run.toLowerCase()) : value
}

/**
 * Determines whether an element name is void, matching `VOID_ELEMENTS` without case
 * sensitivity.
 *
 * @param name - The element name
 * @returns True if the canonical element set declares the name void; false otherwise
 *
 * @example
 * ```ts
 * import { matchesVoidElement } from '@orkestrel/html'
 *
 * matchesVoidElement('BR') // true
 * matchesVoidElement('p') // false
 * ```
 */
export function matchesVoidElement(name: string): boolean {
	return VOID_ELEMENTS.includes(name.toLowerCase())
}

/**
 * Determines whether an element name contains verbatim raw text - a `RAW_ELEMENTS` member, the
 * parser's no-scanning boundary and the renderer's refusal boundary.
 *
 * @param name - The element name
 * @returns True if the name is in `RAW_ELEMENTS`; false otherwise
 *
 * @example
 * ```ts
 * import { matchesRawElement } from '@orkestrel/html'
 *
 * matchesRawElement('STYLE') // true
 * matchesRawElement('title') // false
 * ```
 */
export function matchesRawElement(name: string): boolean {
	return RAW_ELEMENTS.includes(name.toLowerCase())
}

/**
 * Determines whether an element name contains decoded literal text - `title` or `textarea`,
 * whose body is one text node with character references resolved.
 *
 * @param name - The element name
 * @returns True if the name is `title` or `textarea`; false otherwise
 *
 * @example
 * ```ts
 * import { matchesLiteralElement } from '@orkestrel/html'
 *
 * matchesLiteralElement('textarea') // true
 * matchesLiteralElement('script') // false
 * ```
 */
export function matchesLiteralElement(name: string): boolean {
	return LITERAL_ELEMENTS.includes(name.toLowerCase())
}

/**
 * Determines whether an element name is a block boundary, matching `BLOCK_ELEMENTS`.
 *
 * @param name - The element name
 * @returns True if the canonical block set contains the name; false otherwise
 *
 * @example
 * ```ts
 * import { matchesBlockElement } from '@orkestrel/html'
 *
 * matchesBlockElement('section') // true
 * matchesBlockElement('span') // false
 * ```
 */
export function matchesBlockElement(name: string): boolean {
	return BLOCK_ELEMENTS.includes(name.toLowerCase())
}

/**
 * Determines whether an element name puts a line boundary at both of its edges - `br`, or a
 * `BLOCK_ELEMENTS` member other than `tr`, `td`, and `th`.
 *
 * @param name - The element name
 * @returns True if {@link renderText} writes a line break at the element's edges; false otherwise
 *
 * @example
 * ```ts
 * import { matchesLineElement } from '@orkestrel/html'
 *
 * matchesLineElement('p') // true
 * matchesLineElement('td') // false
 * ```
 */
export function matchesLineElement(name: string): boolean {
	const folded = name.toLowerCase()
	return (
		folded === 'br' ||
		(folded !== 'tr' && !TABLE_CELL_ELEMENTS.includes(folded) && BLOCK_ELEMENTS.includes(folded))
	)
}

/**
 * Checks whether an element has no child nodes - the predicate the distill pass consults
 * before dropping an empty element that is not void, `td`, or `th`.
 *
 * @param element - The element to inspect
 * @returns True if `children` is empty; false otherwise
 *
 * @example
 * ```ts
 * import { matchesEmptyElement } from '@orkestrel/html'
 *
 * matchesEmptyElement({ category: 'element', name: 'p', attributes: [], children: [] }) // true
 * ```
 */
export function matchesEmptyElement(element: ElementNode): boolean {
	return element.children.length === 0
}

/**
 * Determines whether an element is hidden by tag (`HIDDEN_ELEMENTS`), `hidden` attribute,
 * `aria-hidden="true"`, or inline `style` (`display:none` / `visibility:hidden`).
 *
 * @param element - The HTML element to inspect
 * @returns True if the element is non-visible chrome or hidden metadata; false otherwise
 *
 * @example
 * ```ts
 * import { matchesHiddenElement, parseDocument } from '@orkestrel/html'
 *
 * const node = parseDocument('<div style="display: none">secret</div>').children[0]
 * node?.category === 'element' ? matchesHiddenElement(node) : false // true
 * ```
 */
export function matchesHiddenElement(element: ElementNode): boolean {
	const outcome = attempt(() => {
		if (HIDDEN_ELEMENTS.includes(lowercaseASCII(element.name))) return true
		if (findAttribute(element, 'hidden') !== undefined) return true
		if (findAttribute(element, 'aria-hidden')?.trim().toLowerCase() === 'true') return true
		const style = findAttribute(element, 'style')
		return (
			style !== undefined &&
			/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)(?=\s*(?:;|!|$))/i.test(style)
		)
	})
	return outcome.success ? outcome.value : false
}

/**
 * Determines whether an element is a checkbox - an `input` whose first `type` attribute is
 * `checkbox`, folded through {@link lowercaseASCII} and compared with no trim.
 *
 * @remarks
 * The predicate behind the one exception of `UNSAFE_ELEMENTS`: `sanitize` writes an accepted
 * element as an inert checkbox when the `elements` allowlist names `input`.
 *
 * @param element - The element to inspect; its children are not read
 * @returns True if a browser reads the element as a checkbox; false otherwise
 *
 * @example
 * ```ts
 * import { matchesCheckboxElement, parseDocument } from '@orkestrel/html'
 *
 * const node = parseDocument('<input type="CheckBox" name="agree">').children[0]
 * node?.category === 'element' ? matchesCheckboxElement(node) : false // true
 * ```
 */
export function matchesCheckboxElement(element: ElementNode): boolean {
	const outcome = attempt(
		() =>
			lowercaseASCII(element.name) === 'input' &&
			lowercaseASCII(findAttribute(element, 'type') ?? '') === 'checkbox',
	)
	return outcome.success ? outcome.value : false
}

/**
 * Determines whether an element past {@link MAX_DEPTH} goes whole - its name is in
 * `UNSAFE_ELEMENTS` or `METADATA_ELEMENTS`, or {@link matchesHiddenElement} accepts it.
 *
 * @param element - The element to inspect; its children are not read
 * @returns True if no reading past the cap keeps the element's words; false otherwise
 *
 * @example
 * ```ts
 * import { matchesRefusedElement } from '@orkestrel/html'
 *
 * matchesRefusedElement({ category: 'element', name: 'title', attributes: [], children: [] }) // true
 * matchesRefusedElement({ category: 'element', name: 'nav', attributes: [], children: [] }) // false
 * ```
 */
export function matchesRefusedElement(element: ElementNode): boolean {
	const name = element.name.toLowerCase()
	return (
		UNSAFE_ELEMENTS.includes(name) ||
		METADATA_ELEMENTS.includes(name) ||
		matchesHiddenElement(element)
	)
}

/**
 * Extracts a rectangular 2D table grid from an HTML `table` element with bounded spans,
 * hidden-element exclusion, and nested-table isolation.
 *
 * @remarks
 * Supported `options`:
 * - `colspan`: Maximum horizontal span honored per cell. Default: {@link HTML_MAX_COLSPAN}.
 * - `rowspan`: Maximum vertical span honored per cell. Default: {@link HTML_MAX_ROWSPAN}.
 *
 * @param table - The HTML `table` element to project
 * @param options - Optional span-bounding configuration
 * @returns The rectangular 2D grid and its uniform column width; empty on non-table, hidden, or malformed input
 *
 * @example
 * ```ts
 * import { extractHTMLTableGrid, parseDocument } from '@orkestrel/html'
 *
 * const table = parseDocument('<table><tr><th colspan="2">Total</th></tr><tr><td>A</td><td>1</td></tr></table>').children[0]
 * table?.category === 'element' ? extractHTMLTableGrid(table).columns : 0 // 2
 * ```
 */
export function extractHTMLTableGrid(
	table: ElementNode,
	options?: HTMLTableGridOptions,
): HTMLTableGrid {
	const outcome = attempt((): HTMLTableGrid => {
		const bounds = resolveOptions(options, {
			colspan: defaultOption(isInteger, HTML_MAX_COLSPAN),
			rowspan: defaultOption(isInteger, HTML_MAX_ROWSPAN),
		})
		if (bounds.colspan < 1 || bounds.rowspan < 1) return { rows: [], columns: 0 }
		if (lowercaseASCII(table.name) !== 'table' || matchesHiddenElement(table)) {
			return { rows: [], columns: 0 }
		}

		const visited = new Set<ElementNode>([table])
		const stack: Array<{
			readonly node: ElementNode
			readonly depth: number
			readonly head: boolean
		}> = []
		for (let index = table.children.length - 1; index >= 0; index -= 1) {
			const child = table.children[index]
			if (child?.category === 'element') stack.push({ node: child, depth: 1, head: false })
		}

		const rowGroups: Array<{ readonly cells: readonly ElementNode[]; readonly head: boolean }> = []
		const directCells: ElementNode[] = []
		while (stack.length > 0) {
			const current = stack.pop()
			if (current === undefined) continue
			const { node, depth, head } = current
			if (visited.has(node) || matchesHiddenElement(node)) continue
			visited.add(node)
			const name = lowercaseASCII(node.name)
			if (name === 'table' || name === 'caption') continue
			if (name === 'th' || name === 'td') {
				directCells.push(node)
				continue
			}
			if (name === 'tr') {
				const trStack: Array<{ readonly element: ElementNode; readonly trDepth: number }> = []
				for (let index = node.children.length - 1; index >= 0; index -= 1) {
					const child = node.children[index]
					if (child?.category === 'element') trStack.push({ element: child, trDepth: depth + 1 })
				}
				const cells: ElementNode[] = []
				while (trStack.length > 0) {
					const trFrame = trStack.pop()
					if (trFrame === undefined) continue
					const { element, trDepth } = trFrame
					if (visited.has(element) || matchesHiddenElement(element)) continue
					visited.add(element)
					const cellName = lowercaseASCII(element.name)
					if (cellName === 'table') continue
					if (cellName === 'th' || cellName === 'td') {
						cells.push(element)
						continue
					}
					if (trDepth >= MAX_DEPTH) continue
					for (let index = element.children.length - 1; index >= 0; index -= 1) {
						const child = element.children[index]
						if (child?.category === 'element') {
							trStack.push({ element: child, trDepth: trDepth + 1 })
						}
					}
				}
				if (cells.length > 0) rowGroups.push({ cells, head })
				continue
			}
			if (depth >= MAX_DEPTH) continue
			const nextHead = head || name === 'thead'
			for (let index = node.children.length - 1; index >= 0; index -= 1) {
				const child = node.children[index]
				if (child?.category === 'element') {
					stack.push({ node: child, depth: depth + 1, head: nextHead })
				}
			}
		}
		if (directCells.length > 0) rowGroups.push({ cells: directCells, head: false })
		if (rowGroups.length === 0) return { rows: [], columns: 0 }

		const grid: Array<Array<HTMLTableGridCell | undefined>> = []
		for (let rowIndex = 0; rowIndex < rowGroups.length; rowIndex += 1) {
			const rowGroup = rowGroups[rowIndex]
			if (rowGroup === undefined) continue
			const existingRow = grid[rowIndex]
			const rowSlots = existingRow ?? []
			if (existingRow === undefined) grid[rowIndex] = rowSlots
			let cursor = 0
			for (let cellIndex = 0; cellIndex < rowGroup.cells.length; cellIndex += 1) {
				const cellNode = rowGroup.cells[cellIndex]
				if (cellNode === undefined) continue
				const freeColumn = scanHTMLIndex(
					cursor,
					rowSlots.length,
					(position) => rowSlots[position] !== undefined,
				)
				const parsedColspan = parseInteger(findAttribute(cellNode, 'colspan'))
				const parsedRowspan = parseInteger(findAttribute(cellNode, 'rowspan'))
				const colspan =
					parsedColspan !== undefined && parsedColspan >= 1
						? Math.min(parsedColspan, bounds.colspan)
						: 1
				const rowspan =
					parsedRowspan !== undefined && parsedRowspan >= 1
						? Math.min(parsedRowspan, bounds.rowspan)
						: 1
				const heading = rowGroup.head || lowercaseASCII(cellNode.name) === 'th'
				for (let r = rowIndex; r < rowIndex + rowspan; r += 1) {
					const existingTarget = grid[r]
					const targetRow = existingTarget ?? []
					if (existingTarget === undefined) grid[r] = targetRow
					for (let c = freeColumn; c < freeColumn + colspan; c += 1) {
						if (targetRow[c] !== undefined) continue
						targetRow[c] = {
							node: cellNode,
							heading,
							origin: r === rowIndex && c === freeColumn,
							rowspan,
							colspan,
						}
					}
				}
				cursor = freeColumn + colspan
			}
		}

		const columns = grid.reduce((max, row) => Math.max(max, row.length), 0)
		const rows = grid.map((row) => Array.from({ length: columns }, (_, column) => row[column]))
		return { rows, columns }
	})
	return outcome.success ? outcome.value : { rows: [], columns: 0 }
}

/**
 * Determines whether a string is a complete HTML document or standard-element fragment rather
 * than prose, code generics, or non-HTML markup.
 *
 * @remarks
 * Requires whole-payload `<` ... `>` enclosure after trimming whitespace and optional leading
 * HTML comments, rejects XML processing instructions (`<?...`), standalone comments, custom
 * or non-HTML tags (`<foo>`, `<think>`, `<T>`), unclosed elements, and payloads with
 * non-whitespace top-level text outside the matched element or doctype structure.
 *
 * @param text - The candidate string to inspect
 * @returns True if the trimmed payload is a complete HTML document or standard-element
 * fragment; false otherwise
 *
 * @example
 * ```ts
 * import { matchesHTML } from '@orkestrel/html'
 *
 * matchesHTML('<div><p>Hello</p></div>') // true
 * matchesHTML('List<T>') // false
 * ```
 */
export function matchesHTML(text: string): boolean {
	if (!isString(text)) return false
	const trimmed = text.trim()
	if (!trimmed.startsWith('<') || !trimmed.endsWith('>') || trimmed.startsWith('<?')) return false
	let offset = 0
	for (let index = 0; index < trimmed.length; index = offset) {
		if (!trimmed.startsWith('<!--', index)) break
		const comment = scanComment(trimmed, index)
		if (comment === undefined || comment.next >= trimmed.length) return false
		offset = scanHTMLIndex(comment.next, trimmed.length, (position) => {
			const code = trimmed.charCodeAt(position)
			return code === 32 || (code >= 9 && code <= 13 && code !== 11)
		})
	}
	const body = trimmed.slice(offset)
	if (!body.startsWith('<') || body.startsWith('<?')) return false
	if (/^<!doctype\s+html(?:\s|>)/iu.test(body)) {
		const doctype = scanDoctype(body, 0)
		if (doctype === undefined || doctype.node.name !== 'html') return false
		const document = parseDocument(trimmed)
		return (
			document.children.some(
				(node) => node.category === 'doctype' || node.category === 'element',
			) &&
			!document.children.some((node) => node.category === 'text' && node.value.trim().length > 0)
		)
	}
	const startTag = parseStartTag(body, 0)
	if (startTag === undefined) return false
	const tag = startTag.name
	if (!HTML_STANDARD_ELEMENTS.includes(tag)) return false
	if (matchesVoidElement(tag)) return startTag.next === body.length
	const closeIndex = body.lastIndexOf('</')
	if (closeIndex < startTag.next) return false
	const nameEnd = closeIndex + 2 + tag.length
	if (
		nameEnd >= body.length ||
		lowercaseASCII(body.slice(closeIndex + 2, nameEnd)) !== tag ||
		body.charCodeAt(body.length - 1) !== 62
	) {
		return false
	}
	const trailing = body.slice(nameEnd, -1)
	if (
		scanHTMLIndex(0, trailing.length, (position) => {
			const code = trailing.charCodeAt(position)
			return code === 32 || (code >= 9 && code <= 13 && code !== 11)
		}) < trailing.length
	) {
		return false
	}
	const document = parseDocument(trimmed)
	return (
		document.children.some((node) => node.category === 'element' && node.name === tag) &&
		!document.children.some((node) => node.category === 'text' && node.value.trim().length > 0)
	)
}

/**
 * Decodes numeric and semicolon-terminated WHATWG named character references in a string.
 *
 * @remarks
 * A numeric reference naming an invalid scalar decodes to `U+FFFD`. An unknown named
 * reference stays literal, exactly as the source wrote it. A value with no `&` comes back as
 * the same string, and otherwise one replacement pass rewrites each reference.
 *
 * @param value - The source text or attribute value
 * @returns The decoded value, retaining unknown named references literally
 *
 * @example
 * ```ts
 * import { decodeEntities } from '@orkestrel/html'
 *
 * decodeEntities('a &amp; b &#x41; &unknown;') // 'a & b A &unknown;'
 * ```
 */
export function decodeEntities(value: string): string {
	if (!value.includes('&')) return value
	return value.replace(
		/&#[xX]([0-9A-Fa-f]*);?|&#([0-9]*);?|&([A-Za-z0-9]*);?/g,
		(
			reference: string,
			hexadecimal: string | undefined,
			decimal: string | undefined,
			name: string | undefined,
		) => {
			const digits = hexadecimal ?? decimal
			const closed = reference.endsWith(';')
			if (digits === undefined) {
				const key = name ?? ''
				if (!closed || key.length === 0) return reference
				return (Object.hasOwn(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : undefined) ?? reference
			}
			if (!closed || digits.length === 0) return reference
			const scalar = Number.parseInt(digits, hexadecimal === undefined ? 10 : 16)
			return isFiniteNumber(scalar) &&
				scalar > 0 &&
				scalar <= 0x10ffff &&
				!(scalar >= 0xd800 && scalar <= 0xdfff)
				? String.fromCodePoint(scalar)
				: '\uFFFD'
		},
	)
}

/**
 * Scans an attribute source segment into ordered, ASCII-lowercased, first-wins attributes
 * with decoded values.
 *
 * @remarks
 * An unterminated quoted value minimizes to an absent value rather than to invented text, and
 * a solidus between attributes separates them. An attribute whose name starts with `=` or holds a
 * quotation mark or `<` is dropped with its value.
 * When the segment holds more distinct names than the host holds in one collection, the scan
 * ends at the first name the host refuses, so the list keeps the attributes read before it.
 *
 * @param source - The part of a start tag after its name and before `>`
 * @returns Parsed attributes with ASCII-lowercased names and decoded values
 *
 * @example
 * ```ts
 * import { scanAttributes } from '@orkestrel/html'
 *
 * scanAttributes(' HREF="/a" hidden href=b') // [{ name: 'href', value: '/a' }, { name: 'hidden' }]
 * ```
 */
export function scanAttributes(source: string): readonly HTMLAttribute[] {
	const attributes: HTMLAttribute[] = []
	const names = new Set<string>()
	let next = 0
	for (let index = 0; index < source.length; index = next) {
		const start = scanHTMLIndex(index, source.length, (position) => {
			const code = source.charCodeAt(position)
			return code === 32 || (code >= 9 && code <= 13 && code !== 11)
		})
		if (start >= source.length) break
		const initial = source.charCodeAt(start)
		if (initial === 47 || initial === 62) {
			next = start + 1
			continue
		}
		// The first character always belongs to the name, so a `=` there starts one.
		const end = scanHTMLIndex(start + 1, source.length, (position) => {
			const code = source.charCodeAt(position)
			return !(
				code === 32 ||
				(code >= 9 && code <= 13 && code !== 11) ||
				code === 47 ||
				code === 61 ||
				code === 62
			)
		})
		const name = lowercaseASCII(source.slice(start, end))
		const boundary = scanHTMLIndex(end, source.length, (position) => {
			const code = source.charCodeAt(position)
			return code === 32 || (code >= 9 && code <= 13 && code !== 11)
		})
		const assigned = source.charCodeAt(boundary) === 61
		const valueStart = assigned
			? scanHTMLIndex(boundary + 1, source.length, (position) => {
					const code = source.charCodeAt(position)
					return code === 32 || (code >= 9 && code <= 13 && code !== 11)
				})
			: boundary
		const quote = source.charCodeAt(valueStart)
		const quoted = assigned && (quote === 34 || quote === 39)
		const content = valueStart + (quoted ? 1 : 0)
		const finish = !assigned
			? boundary
			: quoted
				? scanHTMLIndex(content, source.length, (position) => source.charCodeAt(position) !== quote)
				: scanHTMLIndex(content, source.length, (position) => {
						const code = source.charCodeAt(position)
						return !(code === 32 || (code >= 9 && code <= 13 && code !== 11))
					})
		const value =
			assigned && (quoted ? finish < source.length : finish > content)
				? decodeEntities(source.slice(content, finish))
				: undefined
		if (!/["'<=]/.test(name) && !names.has(name)) {
			if (!attempt(() => names.add(name)).success) break
			attributes.push(value === undefined ? { name } : { name, value })
		}
		next = finish + (quoted && finish < source.length ? 1 : 0)
	}
	return attributes
}

/**
 * Parses one unambiguous start tag without recovery under the package's ASCII tag-name grammar.
 *
 * @remarks
 * Duplicate or malformed attributes, ambiguous delimiters, an invalid offset, a close tag,
 * incomplete input, and more distinct attribute names than the host holds in one collection
 * each produce no value: this is the fail-closed source boundary, and it never recovers the
 * way the document walk does.
 *
 * @param html - The exact HTML source
 * @param offset - The UTF-16 offset of the opening `<`
 * @returns The start tag and exact next offset, or `undefined` for malformed or incomplete source
 *
 * @example
 * ```ts
 * import { parseStartTag } from '@orkestrel/html'
 *
 * parseStartTag('<A href="/x">', 0) // { name: 'a', attributes: [{ name: 'href', value: '/x' }], slashed: false, next: 13 }
 * parseStartTag('<a b b>', 0) // undefined - a duplicate attribute is refused
 * ```
 */
export function parseStartTag(html: string, offset: number): HTMLStartTag | undefined {
	if (!isInteger(offset) || offset < 0 || html.charCodeAt(offset) !== 60) return undefined
	const nameStart = offset + 1
	const initial = html.charCodeAt(nameStart) | 32
	if (!(initial >= 97 && initial <= 122)) return undefined
	const nameEnd = scanHTMLIndex(nameStart, html.length, (position) => {
		const code = html.charCodeAt(position)
		const folded = code | 32
		return (folded >= 97 && folded <= 122) || (code >= 48 && code <= 58) || code === 45
	})
	const name = lowercaseASCII(html.slice(nameStart, nameEnd))
	const attributes: HTMLAttribute[] = []
	const names = new Set<string>()
	let next = nameEnd
	let separated = false
	for (let state = nameEnd; ; state = next) {
		const boundary = html.charCodeAt(state)
		const joined =
			boundary !== 62 &&
			boundary !== 47 &&
			!separated &&
			!(boundary === 32 || (boundary >= 9 && boundary <= 13 && boundary !== 11))
		if (joined) return undefined
		const index: number =
			boundary !== 62 && boundary !== 47 && !separated
				? scanHTMLIndex(state, html.length, (position) => {
						const code = html.charCodeAt(position)
						return code === 32 || (code >= 9 && code <= 13 && code !== 11)
					})
				: state
		const following = html.charCodeAt(index)
		if (following === 62 || following === 47) {
			if (following === 47 && html.charCodeAt(index + 1) !== 62) return undefined
			return {
				name,
				attributes,
				slashed: following === 47,
				next: index + (following === 47 ? 2 : 1),
			}
		}
		if (!(index < html.length)) return undefined
		const end = scanHTMLIndex(index, html.length, (position) => {
			const code = html.charCodeAt(position)
			if (
				code === 32 ||
				(code >= 9 && code <= 13 && code !== 11) ||
				code === 34 ||
				code === 39 ||
				code === 47 ||
				(code >= 60 && code <= 62)
			) {
				return false
			}
			return (
				isHTMLCodePoint(html.codePointAt(position)) ||
				(position > index && (html.codePointAt(position - 1) ?? 0) > 0xffff)
			)
		})
		const delimiter = html.charCodeAt(end)
		if (
			end === index ||
			(end < html.length &&
				!(delimiter === 32 || (delimiter >= 9 && delimiter <= 13 && delimiter !== 11)) &&
				delimiter !== 61 &&
				delimiter !== 47 &&
				delimiter !== 62)
		) {
			return undefined
		}
		const attributeName = lowercaseASCII(html.slice(index, end))
		if (names.has(attributeName) || !attempt(() => names.add(attributeName)).success) {
			return undefined
		}
		const valueStart = scanHTMLIndex(end, html.length, (position) => {
			const code = html.charCodeAt(position)
			return code === 32 || (code >= 9 && code <= 13 && code !== 11)
		})
		if (html.charCodeAt(valueStart) !== 61) {
			attributes.push({ name: attributeName })
			next = valueStart
			separated = valueStart > end
			continue
		}
		const content = scanHTMLIndex(valueStart + 1, html.length, (position) => {
			const code = html.charCodeAt(position)
			return code === 32 || (code >= 9 && code <= 13 && code !== 11)
		})
		const scanned = scanHTMLAttributeValue(html, content)
		if (scanned === undefined) return undefined
		attributes.push({ name: attributeName, value: scanned[0] })
		next = scanned[1]
		separated = false
	}
}

/**
 * Scans one complete start or close tag.
 *
 * @remarks
 * A trailing solidus is dropped rather than recorded. The tag ends at the first `>` outside a
 * quoted value. A quoted value closes at the next mark of its kind, whatever follows that mark,
 * unless the value holds both `<` and `>` and no white space, `/`, or `>` follows the mark. A
 * value that never closes ends the tag at the first `>` after its opening mark.
 *
 * @param html - The normalized HTML source
 * @param offset - The offset of the opening `<`
 * @returns The tag and next offset, or `undefined` for an invalid or incomplete tag
 *
 * @example
 * ```ts
 * import { scanTag } from '@orkestrel/html'
 *
 * scanTag('<a title="x>y">', 0) // { name: 'a', attributes: [{ name: 'title', value: 'x>y' }], final: false, next: 15 }
 * scanTag('</B >', 0) // { name: 'b', attributes: [], final: true, next: 5 }
 * scanTag('<a title="x', 0) // undefined - no `>` follows
 * ```
 */
export function scanTag(html: string, offset: number): HTMLTag | undefined {
	if (html.charCodeAt(offset) !== 60) return undefined
	const final = html.charCodeAt(offset + 1) === 47
	if (!final) {
		const parsed = parseStartTag(html, offset)
		if (parsed !== undefined) {
			return { name: parsed.name, attributes: parsed.attributes, final: false, next: parsed.next }
		}
	}
	const start = offset + (final ? 2 : 1)
	const initial = html.charCodeAt(start) | 32
	if (!(initial >= 97 && initial <= 122)) return undefined
	const attributesStart = scanHTMLIndex(start, html.length, (position) => {
		const code = html.charCodeAt(position)
		const folded = code | 32
		return (folded >= 97 && folded <= 122) || (code >= 48 && code <= 58) || code === 45
	})
	const name = lowercaseASCII(html.slice(start, attributesStart))
	// Names the place outside a quoted value: between attributes, in or after a name, before or in a bare value.
	let place: 'between' | 'name' | 'after' | 'value' | 'bare' = 'between'
	let next = attributesStart
	for (let index = attributesStart; index < html.length; index = next) {
		const code = html.charCodeAt(index)
		next = index + 1
		if (code === 62) {
			if (final) return { name, attributes: [], final, next: index + 1 }
			const source = html.slice(attributesStart, index)
			const trailing = scanHTMLIndex(0, source.length, (position) => {
				const character = source.charCodeAt(source.length - position - 1)
				return character === 32 || (character >= 9 && character <= 13 && character !== 11)
			})
			const trimmed = source.slice(0, source.length - trailing)
			const before = trimmed.charCodeAt(trimmed.length - 2)
			const attributes =
				trimmed.endsWith('/') &&
				(trimmed.length === 1 || before === 32 || (before >= 9 && before <= 13 && before !== 11))
					? trimmed.slice(0, -1)
					: source
			return { name, attributes: scanAttributes(attributes), final, next: index + 1 }
		}
		if (place === 'value' && (code === 34 || code === 39)) {
			const mark = html.indexOf(code === 34 ? '"' : "'", index + 1)
			const delimiter = html.charCodeAt(mark + 1)
			const separated =
				delimiter === 62 ||
				delimiter === 47 ||
				delimiter === 32 ||
				(delimiter >= 9 && delimiter <= 13 && delimiter !== 11)
			if (
				mark < 0 ||
				(!separated &&
					scanHTMLIndex(index + 1, mark, (position) => html.charCodeAt(position) !== 62) < mark &&
					scanHTMLIndex(index + 1, mark, (position) => html.charCodeAt(position) !== 60) < mark)
			) {
				const recovery = html.indexOf('>', index + 1)
				if (recovery < 0) return undefined
				return {
					name,
					attributes: final ? [] : scanAttributes(html.slice(attributesStart, recovery)),
					final,
					next: recovery + 1,
				}
			}
			next = mark + 1
			place = 'between'
		} else if (code === 32 || (code >= 9 && code <= 13 && code !== 11)) {
			if (place === 'name') place = 'after'
			else if (place === 'bare') place = 'between'
		} else if (place === 'value' || place === 'bare') {
			place = 'bare'
		} else if (code === 47) {
			place = 'between'
		} else {
			place = code === 61 && place !== 'between' ? 'value' : 'name'
		}
	}
	return undefined
}

/**
 * Scans a standard or bogus HTML comment.
 *
 * @remarks
 * The bogus forms - `<?…>`, a non-doctype `<!…>`, and a CDATA section - recover to the same
 * comment node, and an unterminated comment runs to the end of input. Every value produced
 * here is representable: it never begins with an abrupt close and never contains one.
 *
 * @param html - The normalized HTML source
 * @param offset - The offset of the opening `<`
 * @returns The comment node and next offset, or `undefined` when no comment starts here
 *
 * @example
 * ```ts
 * import { scanComment } from '@orkestrel/html'
 *
 * scanComment('<!-- note -->', 0) // { node: { category: 'comment', value: ' note ' }, next: 13 }
 * scanComment('<?xml version="1.0"?>', 0) // { node: { category: 'comment', value: 'xml version="1.0"?' }, next: 21 }
 * ```
 */
export function scanComment(html: string, offset: number): HTMLScan<CommentNode> | undefined {
	if (html.startsWith('<!--', offset)) {
		const start = offset + 4
		if (html[start] === '>') {
			return { node: { category: 'comment', value: '' }, next: start + 1 }
		}
		if (html[start] === '-' && html[start + 1] === '>') {
			return { node: { category: 'comment', value: '' }, next: start + 2 }
		}
		const index = scanHTMLIndex(start, html.length, (position) => {
			return !html.startsWith('-->', position) && !html.startsWith('--!>', position)
		})
		if (index < html.length) {
			return {
				node: { category: 'comment', value: html.slice(start, index) },
				next: index + (html.startsWith('-->', index) ? 3 : 4),
			}
		}
		return { node: { category: 'comment', value: html.slice(start) }, next: html.length }
	}
	if (!html.startsWith('<!', offset) && !html.startsWith('<?', offset)) return undefined
	const end = scanHTMLIndex(offset + 2, html.length, (index) => html[index] !== '>')
	return end >= html.length
		? { node: { category: 'comment', value: html.slice(offset + 2) }, next: html.length }
		: {
				node: { category: 'comment', value: html.slice(offset + 2, end) },
				next: end + 1,
			}
}

/**
 * Scans an HTML doctype with optional public and system identifiers.
 *
 * @remarks
 * The doctype ends at its first `>`, quoted or not, as browser tokenization ends it, so a
 * `>` inside an identifier cuts the identifier and the characters read before the `>` stay
 * in it. An unterminated doctype produces no value.
 *
 * @param html - The normalized HTML source
 * @param offset - The offset of the opening `<`
 * @returns The doctype node and next offset, or `undefined` for a non-doctype or incomplete input
 *
 * @example
 * ```ts
 * import { scanDoctype } from '@orkestrel/html'
 *
 * scanDoctype('<!DOCTYPE html>', 0) // { node: { category: 'doctype', name: 'html' }, next: 15 }
 * scanDoctype('<!doctype html PUBLIC "a>b">', 0) // { node: { category: 'doctype', name: 'html', public: 'a' }, next: 25 }
 * ```
 */
export function scanDoctype(html: string, offset: number): HTMLScan<DoctypeNode> | undefined {
	if (!isInteger(offset) || lowercaseASCII(html.slice(offset, offset + 9)) !== '<!doctype') {
		return undefined
	}
	const boundary = html.charCodeAt(offset + 9)
	if (
		offset + 9 < html.length &&
		boundary !== 62 &&
		!(boundary === 32 || (boundary >= 9 && boundary <= 13 && boundary !== 11))
	) {
		return undefined
	}
	const end = html.indexOf('>', offset + 9)
	if (end < 0) return undefined
	const body = html.slice(offset + 9, end)
	const nameStart = scanHTMLIndex(0, body.length, (index) => {
		const code = body.charCodeAt(index)
		return code === 32 || (code >= 9 && code <= 13 && code !== 11)
	})
	const nameEnd = scanHTMLIndex(nameStart, body.length, (index) => {
		const code = body.charCodeAt(index)
		return !(code === 32 || (code >= 9 && code <= 13 && code !== 11))
	})
	const name = lowercaseASCII(body.slice(nameStart, nameEnd))
	if (name.length === 0) return undefined
	const keywordStart = scanHTMLIndex(nameEnd, body.length, (index) => {
		const code = body.charCodeAt(index)
		return code === 32 || (code >= 9 && code <= 13 && code !== 11)
	})
	const keywordEnd = scanHTMLIndex(keywordStart, body.length, (index) => {
		const folded = body.charCodeAt(index) | 32
		return folded >= 97 && folded <= 122
	})
	const keyword = lowercaseASCII(body.slice(keywordStart, keywordEnd))
	const start = scanHTMLIndex(keywordEnd, body.length, (index) => {
		const code = body.charCodeAt(index)
		return code === 32 || (code >= 9 && code <= 13 && code !== 11)
	})
	const quote = body.charCodeAt(start)
	const quoted = quote === 34 || quote === 39
	const identifierEnd = quoted
		? scanHTMLIndex(start + 1, body.length, (index) => body.charCodeAt(index) !== quote)
		: start
	const identifier = quoted ? body.slice(start + 1, identifierEnd) : undefined
	const publicIdentifier = keyword === 'public' ? identifier : undefined
	const systemStart =
		publicIdentifier === undefined
			? start
			: scanHTMLIndex(identifierEnd + 1, body.length, (index) => {
					const code = body.charCodeAt(index)
					return code === 32 || (code >= 9 && code <= 13 && code !== 11)
				})
	const systemQuote = body.charCodeAt(systemStart)
	const systemQuoted = systemQuote === 34 || systemQuote === 39
	const systemEnd = systemQuoted
		? scanHTMLIndex(systemStart + 1, body.length, (index) => body.charCodeAt(index) !== systemQuote)
		: systemStart
	const systemIdentifier =
		keyword === 'system'
			? identifier
			: publicIdentifier !== undefined && systemQuoted
				? body.slice(systemStart + 1, systemEnd)
				: undefined
	const node: DoctypeNode = {
		category: 'doctype',
		name,
		...(publicIdentifier === undefined ? {} : { public: publicIdentifier }),
		...(systemIdentifier === undefined ? {} : { system: systemIdentifier }),
	}
	return { node, next: end + 1 }
}

/**
 * Finds the close tag that ends a raw or literal element's body at or after an offset - `</`,
 * the name under ASCII case folding, then tab, line feed, form feed, carriage return, space,
 * `/`, or `>`, read through the WHATWG script data states when the name is `script`.
 *
 * @remarks
 * This is the sequence a browser's tokenizer ends a body at, so the parser stops there and the
 * renderer writes a body only when the close tag it appends ends it. `U+00A0` and every other
 * non-ASCII character after the name leave the body open, and so does a name that only
 * matches under Unicode case mapping. For `script`, the scan starts in the script data state
 * at `offset`, which must be the start of the body: `<!--` enters the escaped state; there,
 * `<script` and one of those boundary characters enter the double escaped state, where a
 * `script` close tag returns to the escaped state instead of ending the body; and `-->`
 * returns either state to the script data state.
 *
 * @param value - The text to search
 * @param name - The element name
 * @param offset - The first index a match can start at
 * @returns The index of the close tag's `<`, or `undefined` when none follows
 *
 * @example
 * ```ts
 * import { findRawClose } from '@orkestrel/html'
 *
 * findRawClose('a</SCRIPT/b>', 'script', 0) // 1
 * findRawClose('a</scripts>', 'script', 0) // undefined
 * findRawClose('<!--<script></script>--></script>', 'script', 0) // 24
 * ```
 */
export function findRawClose(value: string, name: string, offset: number): number | undefined {
	if (lowercaseASCII(name) === 'script') {
		// The escape level: 0 is script data, 1 escaped, and 2 double escaped.
		let level = 0
		for (
			let index = value.indexOf('<', offset);
			index >= 0 && index < value.length;
			index = level === 0 ? value.indexOf('<', index + 1) : index + 1
		) {
			const code = value.charCodeAt(index)
			if (code === 45 && value.startsWith('-->', index)) level = 0
			if (code !== 60) continue
			const slash = value.charCodeAt(index + 1) === 47
			const start = index + (slash ? 2 : 1)
			const boundary = value.charCodeAt(start + 6)
			const named =
				lowercaseASCII(value.slice(start, start + 6)) === 'script' &&
				(boundary === 32 ||
					boundary === 47 ||
					boundary === 62 ||
					(boundary >= 9 && boundary <= 13 && boundary !== 11))
			if (slash && named && level < 2) return index
			if (slash && named) level = 1
			else if (named && level === 1) level = 2
			else if (level === 0 && value.startsWith('<!--', index)) level = 1
		}
		return undefined
	}
	for (
		let index = value.indexOf('</', offset);
		index >= 0;
		index = value.indexOf('</', index + 1)
	) {
		for (let position = 0; ; position += 1) {
			const code = value.charCodeAt(index + 2 + position)
			if (position === name.length) {
				if (code === 32 || code === 47 || code === 62 || (code >= 9 && code <= 13 && code !== 11)) {
					return index
				}
				break
			}
			const expected = name.charCodeAt(position)
			const folded = code >= 65 && code <= 90 ? code + 32 : code
			if (folded !== (expected >= 65 && expected <= 90 ? expected + 32 : expected)) break
		}
	}
	return undefined
}

/**
 * Scans text through the case-insensitive matching close tag of a raw or literal element.
 *
 * @remarks
 * The body ends at {@link findRawClose}'s match, which reads a `script` body through the WHATWG
 * script data states from `offset`. The close tag ends where {@link scanTag} ends it. When that
 * scan finds no end, the close tag runs to the end of input and the body still ends at the match.
 *
 * @param html - The normalized HTML source
 * @param offset - The first content offset after the start tag
 * @param name - The lowercased element name
 * @param entities - If `true`, decodes character references in the scanned text; if `false`,
 * keeps the text verbatim. Default: `false`
 * @returns The text child, its source region, next offset, and whether a complete close was found
 *
 * @example
 * ```ts
 * import { scanRawText } from '@orkestrel/html'
 *
 * scanRawText('a</script/b>c', 0, 'script') // { node: { category: 'text', value: 'a' }, span: { start: 0, end: 1 }, next: 12, closed: true }
 * ```
 */
export function scanRawText(
	html: string,
	offset: number,
	name: string,
	entities = false,
): HTMLRawText {
	const candidate =
		offset < html.length ? findRawClose(html, name, Math.max(0, Math.trunc(offset))) : undefined
	const close = candidate === undefined ? undefined : scanTag(html, candidate)
	const end = candidate ?? html.length
	const value = html.slice(offset, end)
	return {
		node: { category: 'text', value: entities ? decodeEntities(value) : value },
		span: { start: offset, end },
		next: close?.next ?? html.length,
		closed: close !== undefined,
	}
}

/**
 * Encodes `&`, `<`, and `>` as named references and the carriage return as `&#13;`, and nothing
 * else.
 *
 * @remarks
 * A parse reads a literal carriage return as a line feed and `&#13;` as the carriage return.
 *
 * @param value - The literal text
 * @returns The minimally encoded HTML text
 *
 * @example
 * ```ts
 * import { encodeText } from '@orkestrel/html'
 *
 * encodeText('Fish & "Chips" <3') // 'Fish &amp; "Chips" &lt;3'
 * ```
 */
export function encodeText(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('\r', '&#13;')
}

/**
 * Encodes `&` and `"` as named references and the carriage return as `&#13;` for a double-quoted
 * HTML attribute, and nothing else.
 *
 * @remarks
 * A parse reads a literal carriage return as a line feed and `&#13;` as the carriage return.
 *
 * @param value - The literal attribute value
 * @returns The minimally encoded attribute value
 *
 * @example
 * ```ts
 * import { encodeAttribute } from '@orkestrel/html'
 *
 * encodeAttribute('Fish & "Chips" <3') // 'Fish &amp; &quot;Chips&quot; <3'
 * ```
 */
export function encodeAttribute(value: string): string {
	return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('\r', '&#13;')
}

/**
 * Judges a URL against an explicit scheme allowlist and a fixed dangerous floor, and removes
 * only the edge characters, tabs, and line breaks a URL parser drops. A consumer that writes the
 * kept value into HTML must encode `&`.
 *
 * @remarks
 * The judgement reads a copy. Each pass decodes character references and then strips every
 * code point up to U+0020 and from U+007F to U+009F, and the passes repeat until a pass changes
 * nothing, at most 8 times, because a control can split a reference that the strip then joins.
 * A value that a ninth pass would still change fails closed, so neither a hand-built AST nor a
 * sanitized value can defer a dangerous scheme to a later pass. A kept value keeps its
 * references, inner spaces, and other controls. The argument is one URL, never a list. This is
 * the transform half of the URL floor {@link matchesSafeURL} shares, and either shape of
 * allowlist works: the frozen constant array, or the `ReadonlySet` a caller passes through
 * `HTMLSanitizeOptions`.
 *
 * @param value - The source URL, possibly containing HTML entities or obfuscating controls
 * @param schemes - The allowed lowercase absolute schemes
 * @returns The URL without its leading and trailing C0 controls and spaces and without tabs
 * and line breaks, otherwise as given, or `''` when it is unsafe
 *
 * @example
 * ```ts
 * import { SAFE_URL_SCHEMES, sanitizeURL } from '@orkestrel/html'
 *
 * sanitizeURL('x?b&amp;c', SAFE_URL_SCHEMES) // 'x?b&amp;c'
 * sanitizeURL('&am\tp;x', SAFE_URL_SCHEMES) // '&amp;x'
 * sanitizeURL('javascript&\tcolon;alert(1)', SAFE_URL_SCHEMES) // ''
 * ```
 */
export function sanitizeURL(
	value: string,
	schemes: ReadonlySet<string> | readonly string[],
): string {
	const outcome = attempt(() => {
		const initial = { value, stable: false }
		// The ninth pass only confirms that the eighth settled the value.
		const passes = Array.from({ length: 9 }).reduce<typeof initial>((state) => {
			if (state.stable) return state
			const next = decodeEntities(state.value).replace(/[\p{Cc} ]+/gu, '')
			return { value: next, stable: next === state.value }
		}, initial)
		if (!passes.stable) return ''
		const normalized = passes.value
		if (normalized === '') return ''
		const first = normalized[0]
		const second = normalized[1]
		if ((first === '/' || first === '\\') && (second === '/' || second === '\\')) return ''
		const match = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(normalized)
		if (match !== null) {
			const scheme = (match[1] ?? '').toLowerCase()
			const has = Reflect.get(schemes, 'has')
			const allowed = isFunction(has)
				? Reflect.apply(has, schemes, [scheme]) === true
				: Reflect.apply(Array.prototype.includes, schemes, [scheme]) === true
			if (
				scheme === 'javascript' ||
				scheme === 'data' ||
				scheme === 'vbscript' ||
				scheme === 'file' ||
				!allowed
			) {
				return ''
			}
		}
		// Trimmed by index, because an end-anchored pattern is quadratic on a long inner run.
		const start = scanHTMLIndex(0, value.length, (index) => value.charCodeAt(index) <= 32)
		const trailing = scanHTMLIndex(
			0,
			value.length - start,
			(index) => value.charCodeAt(value.length - 1 - index) <= 32,
		)
		return value.slice(start, value.length - trailing).replace(/[\t\n\r]+/g, '')
	})
	return outcome.success ? outcome.value : ''
}

/**
 * Determines whether a URL is relative or uses an allowed non-dangerous scheme.
 *
 * @remarks
 * The predicate half of the URL floor, true exactly when {@link sanitizeURL} keeps a
 * non-empty value. A relative URL is allowed; a protocol-relative one (`//`, `\\`, `/\`,
 * `\/`) is not; and `javascript:`, `data:`, `vbscript:`, and `file:` are refused whatever
 * the allowlist says.
 *
 * @param value - The URL value; its character references are decoded before it is judged
 * @param schemes - The allowed absolute schemes. Default: `SAFE_URL_SCHEMES`
 * @returns True if the URL passes the sanitizer's protocol floor; false otherwise
 *
 * @example
 * ```ts
 * import { matchesSafeURL } from '@orkestrel/html'
 *
 * matchesSafeURL('/docs/page') // true
 * matchesSafeURL('javascript:alert(1)', ['javascript']) // false
 * ```
 */
export function matchesSafeURL(
	value: string,
	schemes: ReadonlySet<string> | readonly string[] = SAFE_URL_SCHEMES,
): boolean {
	return sanitizeURL(value, schemes) !== ''
}

/**
 * Resolves a URL through the platform WHATWG URL implementation.
 *
 * @param value - The relative or absolute URL
 * @param base - The absolute base URL
 * @returns The resolved URL, or the original value when resolution fails
 *
 * @example
 * ```ts
 * import { resolveURL } from '@orkestrel/html'
 *
 * resolveURL('../faq', 'https://docs.example/guide/start') // 'https://docs.example/faq'
 * resolveURL('faq', 'not a base') // 'faq'
 * ```
 */
export function resolveURL(value: string, base: string): string {
	const outcome = attempt(() => new URL(value, base).href)
	return outcome.success ? outcome.value : value
}

/**
 * Finds an element attribute without case sensitivity.
 *
 * @remarks
 * A valueless attribute returns `''`, preserving the observable distinction between
 * presence and absence for callers.
 *
 * @param node - The element to inspect
 * @param name - The attribute name
 * @returns Its value, `''` for a present valueless attribute, or `undefined` when absent
 *
 * @example
 * ```ts
 * import type { ElementNode } from '@orkestrel/html'
 * import { findAttribute } from '@orkestrel/html'
 *
 * const link: ElementNode = {
 *   category: 'element',
 *   name: 'a',
 *   attributes: [{ name: 'href', value: '/guide' }, { name: 'download' }],
 *   children: [],
 * }
 * findAttribute(link, 'HREF') // '/guide'
 * findAttribute(link, 'download') // ''
 * findAttribute(link, 'title') // undefined
 * ```
 */
export function findAttribute(node: ElementNode, name: string): string | undefined {
	const outcome = attempt((): string | undefined => {
		const expected = name.toLowerCase()
		for (const attribute of node.attributes) {
			if (attribute.name.toLowerCase() === expected) return attribute.value ?? ''
		}
		return undefined
	})
	return outcome.success ? outcome.value : undefined
}

/**
 * Filters an element's attributes down to the ones a sanitized document may carry.
 *
 * @remarks
 * The allowlist narrows what is kept, but fixed refusals hold whatever it contains: a
 * handler attribute (any case-insensitive `on*` name), a scripting or styling channel
 * (`style`, `srcdoc`), a namespaced or `xmlns` name, and a structurally unwritable name are
 * always removed. An `align` value is narrowed to {@link TABLE_ALIGNMENTS} on
 * {@link TABLE_CELL_ELEMENTS}, and a {@link URL_ATTRIBUTES} value is passed through
 * {@link sanitizeURL}; either attribute is removed - not emptied - when its extra rule
 * fails. Names fold through {@link lowercaseASCII}, so a non-ASCII letter stays as written
 * and the name matches no allowlist entry; a duplicate keeps its first occurrence, source
 * order is preserved, and a valueless attribute stays valueless. A name holding `:` is
 * refused by its own rule, whatever the renderer can write.
 *
 * @param node - The element whose attributes are being filtered
 * @param attributes - The allowed lowercase attribute names
 * @param schemes - The allowed lowercase absolute URL schemes
 * @returns The attributes a sanitized element keeps, in source order
 *
 * @example
 * ```ts
 * import { SAFE_URL_SCHEMES, sanitizeAttributes } from '@orkestrel/html'
 *
 * sanitizeAttributes(
 *   {
 *     category: 'element',
 *     name: 'a',
 *     attributes: [
 *       { name: 'HREF', value: '/next' },
 *       { name: 'onclick', value: 'go()' },
 *       { name: 'xlink:href', value: '/x' },
 *     ],
 *     children: [],
 *   },
 *   ['href', 'xlink:href'],
 *   SAFE_URL_SCHEMES,
 * ) // [{ name: 'href', value: '/next' }]
 * ```
 */
export function sanitizeAttributes(
	node: ElementNode,
	attributes: ReadonlySet<string> | readonly string[],
	schemes: ReadonlySet<string> | readonly string[],
): readonly HTMLAttribute[] {
	const outcome = attempt((): readonly HTMLAttribute[] => {
		const kept: HTMLAttribute[] = []
		const names = new Map<string, number>()
		const has = Reflect.get(attributes, 'has')
		for (const [index, attribute] of Iterator.from(node.attributes).map(
			(entry, position): readonly [number, HTMLAttribute] => [position, entry],
		)) {
			const name = lowercaseASCII(attribute.name)
			if (names.has(name)) continue
			names.set(name, index)
			if (
				name.length === 0 ||
				/[\s"'/:<=>]/.test(name) ||
				name.startsWith('on') ||
				name === 'style' ||
				name === 'srcdoc' ||
				name === 'xmlns' ||
				!(isFunction(has)
					? Reflect.apply(has, attributes, [name]) === true
					: Reflect.apply(Array.prototype.includes, attributes, [name]) === true)
			) {
				continue
			}
			if (name === 'align') {
				const value = attribute.value?.trim().toLowerCase()
				if (
					value !== undefined &&
					TABLE_CELL_ELEMENTS.includes(node.name.toLowerCase()) &&
					TABLE_ALIGNMENTS.includes(value)
				) {
					kept.push({ name, value })
				}
				continue
			}
			if (!URL_ATTRIBUTES.includes(name)) {
				kept.push(attribute.value === undefined ? { name } : { name, value: attribute.value })
				continue
			}
			const url = sanitizeURL(attribute.value ?? '', schemes)
			if (url.length > 0) kept.push({ name, value: url })
		}
		return kept
	})
	return outcome.success ? outcome.value : []
}

/**
 * Resolves an element's URL attributes against a base URL.
 *
 * @remarks
 * Every {@link URL_ATTRIBUTES} value is resolved through {@link resolveURL}, so an absolute
 * value comes back in its serialized `href` form and an unresolvable one keeps its written
 * text. Every other value passes through, and every name is lowercased.
 *
 * @param node - The element whose URL attributes are being resolved
 * @param base - The absolute base URL
 * @returns The element's attributes with every URL value resolved, in source order
 *
 * @example
 * ```ts
 * import { resolveAttributes } from '@orkestrel/html'
 *
 * resolveAttributes(
 *   {
 *     category: 'element',
 *     name: 'a',
 *     attributes: [{ name: 'HREF', value: 'faq' }, { name: 'title', value: 'FAQ' }],
 *     children: [],
 *   },
 *   'https://docs.example/guide/',
 * ) // [{ name: 'href', value: 'https://docs.example/guide/faq' }, { name: 'title', value: 'FAQ' }]
 * ```
 */
export function resolveAttributes(node: ElementNode, base: string): readonly HTMLAttribute[] {
	const outcome = attempt((): readonly HTMLAttribute[] =>
		Iterator.from(node.attributes)
			.map((attribute): HTMLAttribute => {
				const name = attribute.name.toLowerCase()
				if (URL_ATTRIBUTES.includes(name) && attribute.value !== undefined) {
					return { name, value: resolveURL(attribute.value, base) }
				}
				return attribute.value === undefined ? { name } : { name, value: attribute.value }
			})
			.toArray(),
	)
	return outcome.success ? outcome.value : node.attributes
}

/**
 * Collapses a run of whitespace to one inter-word space and removes edge whitespace.
 *
 * @param value - Text containing arbitrary whitespace
 * @returns The collapsed text
 *
 * @example
 * ```ts
 * import { collapseSpace } from '@orkestrel/html'
 *
 * collapseSpace('  Weekly\n\tnews  ') // 'Weekly news'
 * ```
 */
export function collapseSpace(value: string): string {
	return value.replace(/\s+/g, ' ').trim()
}

/**
 * Renders the words beneath a node past {@link MAX_DEPTH} as one string, in document order.
 *
 * @remarks
 * Text is verbatim. A `BLOCK_ELEMENTS` member writes one space at each edge and a `br` writes
 * one, and boundaries that touch share one space. A comment, a doctype, and an element
 * {@link matchesRefusedElement} accepts write nothing. Each container expands once, so a cycle
 * ends, and a block met again writes its boundary alone. The walk catches nothing: a malformed
 * node's error reaches the caller.
 *
 * @param node - The node to read
 * @param reached - The containers the pass has already expanded; the children of each are skipped
 * @returns The text, and the containers this call expanded
 *
 * @example
 * ```ts
 * import { parseDocument, renderOverflow } from '@orkestrel/html'
 *
 * renderOverflow(parseDocument('one<p>two</p><script>x()</script>'), new Set())[0] // 'one two '
 * ```
 */
export function renderOverflow(
	node: HTMLNode,
	reached: ReadonlySet<HTMLNode>,
): readonly [text: string, reached: ReadonlySet<HTMLNode>] {
	const pieces: string[] = []
	const expanded = new Set<HTMLNode>()
	const stack: Array<{ readonly node: HTMLNode; readonly final: boolean }> = [
		{ node, final: false },
	]
	while (stack.length > 0) {
		const frame = stack.pop()
		if (frame === undefined) continue
		const current = frame.node
		if (current.category === 'text' && current.value !== '') pieces.push(current.value)
		if (current.category !== 'document' && current.category !== 'element') continue
		if (!frame.final && current.category === 'element' && matchesRefusedElement(current)) continue
		const name = current.category === 'element' ? current.name.toLowerCase() : ''
		const boundary = name === 'br' || BLOCK_ELEMENTS.includes(name)
		if (boundary && pieces[pieces.length - 1] !== ' ') pieces.push(' ')
		if (frame.final || VOID_ELEMENTS.includes(name)) continue
		if (reached.has(current) || expanded.has(current)) continue
		expanded.add(current)
		if (boundary) stack.push({ node: current, final: true })
		const children = [...Iterator.from(current.children)]
		for (let index = children.length - 1; index >= 0; index -= 1) {
			const child = children[index]
			if (child !== undefined) stack.push({ node: child, final: false })
		}
	}
	return [pieces.join(''), expanded]
}

/**
 * Serializes an HTML node to canonical, safety-bounded HTML.
 *
 * @remarks
 * Never throws: it refuses a construct rather than emit an unsafe one. Invalid element
 * names unwrap to their children. A raw body that {@link findRawClose} does not end at the
 * close tag written after it is dropped. A document or element past {@link MAX_DEPTH} writes
 * the encoded text {@link renderOverflow} answers. A container reached a second time renders
 * with no children, or as a block's boundary alone past the cap, so a hand-built cycle ends; a
 * raw or literal element down to the cap reads its text children from the node itself, so it
 * writes its own text at each position.
 *
 * @param node - The node or document to serialize
 * @returns Canonical HTML, or `''` if a malformed value prevents serialization, the output
 * passes the host's string length, or the walk expands more documents and elements than the
 * host holds in one collection, where `RAW_ELEMENTS` members are never expanded
 *
 * @example
 * ```ts
 * import { parseDocument, renderHTML } from '@orkestrel/html'
 *
 * renderHTML(parseDocument('<P CLASS=a>x<BR/></P>')) // '<p class="a">x<br></p>'
 * ```
 */
export function renderHTML(node: HTMLNode): string {
	const outcome = attempt(() => {
		const reached = new Set<HTMLNode>()
		return reduceNodes<number, string>(
			node,
			-1,
			(current, depth) => {
				if (depth >= MAX_DEPTH || reached.has(current)) return undefined
				if (current.category === 'element' && RAW_ELEMENTS.includes(current.name.toLowerCase())) {
					return undefined
				}
				reached.add(current)
				return depth + 1
			},
			(current, depth, parts) => {
				if (
					depth < MAX_DEPTH ||
					(current.category !== 'document' && current.category !== 'element')
				) {
					return renderHTMLPart(current, parts ?? [])
				}
				const [text, overflow] = renderOverflow(current, reached)
				for (const container of overflow) reached.add(container)
				return encodeText(text)
			},
		)
	})
	return outcome.success ? outcome.value : ''
}

/**
 * Projects an HTML node to structural plain text.
 *
 * @remarks
 * Block and line-break elements contribute newline boundaries, adjacent table cells use
 * tabs, and adjacent table rows use newlines. Whitespace collapses outside `pre`, `listing`,
 * and `textarea` elements and remains verbatim inside them, where each `br` is one newline. The bodies of `RAW_ELEMENTS` members
 * are excluded; title and textarea text remains. A text node shared by several positions renders
 * at each of them, and a container reached a second time renders its boundaries with no
 * children. A document or element past {@link MAX_DEPTH} renders the text
 * {@link renderOverflow} answers and nothing else. Heading level, link destination, list
 * marker, nesting depth, image attributes, code fence, and code language are all lossy: this
 * is the projection that keeps the reading order and drops the rest.
 *
 * @param node - The node or document to project
 * @returns Structural plain text, or `''` if a malformed value prevents the projection or the
 * walk expands more documents and elements than the host holds in one collection, where
 * `RAW_ELEMENTS` members are never expanded
 *
 * @example
 * ```ts
 * import { parseDocument, renderText } from '@orkestrel/html'
 *
 * renderText(parseDocument('<p>a  b</p><pre>a  b</pre>')) // 'a b\na  b'
 * ```
 */
export function renderText(node: HTMLNode): string {
	const outcome = attempt(() => {
		const stack: Array<{
			readonly node: HTMLNode
			readonly depth: number
			readonly final: boolean
			readonly parent: ElementNode | undefined
			readonly table: ElementNode | undefined
			readonly preserved: boolean
		}> = [
			{
				node,
				depth: -1,
				final: false,
				parent: undefined,
				table: undefined,
				preserved: false,
			},
		]
		const segments: Array<{ readonly value: string; readonly mode: HTMLTextMode }> = []
		const expanded = new Set<HTMLNode>()
		const tables = new Set<object>()
		const rows = new Set<object>()
		while (stack.length > 0) {
			const frame = stack.pop()
			if (frame === undefined) continue
			const current = frame.node
			if (frame.final) {
				if (
					current.category === 'element' &&
					matchesLineElement(current.name) &&
					!(frame.preserved && current.name.toLowerCase() === 'br')
				) {
					segments.push({ value: '\n', mode: 'normal' })
				}
				continue
			}
			if (current.category === 'text') {
				// A lone space already reads as one space, so only a longer or other run is rewritten.
				const value = frame.preserved ? current.value : current.value.replace(/\s{2,}|[^\S ]/g, ' ')
				if (frame.preserved || value !== '') {
					segments.push({ value, mode: frame.preserved ? 'preserved' : 'normal' })
				}
				continue
			}
			if (current.category !== 'document' && current.category !== 'element') continue
			if (frame.depth >= MAX_DEPTH) {
				const [value, overflow] = renderOverflow(current, expanded)
				for (const container of overflow) expanded.add(container)
				if (value !== '') stack.push({ ...frame, node: { category: 'text', value } })
				continue
			}
			const name = current.category === 'element' ? current.name.toLowerCase() : undefined
			if (name !== undefined && RAW_ELEMENTS.includes(name)) continue
			const table = current.category === 'element' && name === 'table' ? current : frame.table
			const preserved =
				frame.preserved || (name !== undefined && PREFORMATTED_ELEMENTS.includes(name))
			if (name === 'tr' && table !== undefined) {
				if (tables.has(table)) segments.push({ value: '\n', mode: 'row' })
				else tables.add(table)
			}
			if (
				name !== undefined &&
				TABLE_CELL_ELEMENTS.includes(name) &&
				frame.parent !== undefined &&
				frame.parent.name.toLowerCase() === 'tr'
			) {
				if (rows.has(frame.parent)) segments.push({ value: '\t', mode: 'cell' })
				else rows.add(frame.parent)
			}
			if (name !== undefined && matchesLineElement(name))
				segments.push({
					value: '\n',
					mode: name === 'br' && frame.preserved ? 'preserved' : 'normal',
				})
			stack.push({
				node: current,
				depth: frame.depth,
				final: true,
				parent: frame.parent,
				table,
				preserved: frame.preserved,
			})
			if (expanded.has(current)) continue
			expanded.add(current)
			const depth = frame.depth + 1
			const length = current.children.length
			for (const offset of Array.from({ length }).keys()) {
				const index = length - offset - 1
				const child = current.children[index]
				if (child !== undefined) {
					stack.push({
						node: child,
						depth,
						final: false,
						parent: current.category === 'element' ? current : undefined,
						table,
						preserved,
					})
				}
			}
		}
		const starts = segments.flatMap((segment, index) =>
			segment.mode === 'normal' && segments[index - 1]?.mode === 'normal' ? [] : [index],
		)
		const grouped = starts.flatMap((start, index) => {
			const first = segments[start]
			if (first === undefined) return []
			const value = segments
				.slice(start, starts[index + 1])
				.map((segment) => segment.value)
				.join('')
			return [{ value, mode: first.mode }]
		})
		return grouped
			.map((segment, index) => {
				if (segment.mode !== 'normal') return segment.value
				// Normal text holds only spaces and line feeds as whitespace, the two runs this rewrites.
				const normalized = segment.value.replace(/ +\n[ \n]*|\n[ \n]+| {2,}/g, (run) =>
					run.includes('\n') ? '\n' : ' ',
				)
				const previous = grouped[index - 1]
				const following = grouped[index + 1]
				const text =
					index === 0 || previous?.mode === 'cell' || previous?.mode === 'row'
						? normalized.trimStart()
						: normalized
				return index === grouped.length - 1 ||
					following?.mode === 'cell' ||
					following?.mode === 'row'
					? text.trimEnd()
					: text
			})
			.join('')
	})
	return outcome.success ? outcome.value : ''
}

/**
 * Reduces an HTML node bottom-up over an iterative post-order walk, the one spine every
 * tree pass folds on.
 *
 * @remarks
 * Each container's children are read once through their iterator, and a hole is skipped.
 * `descend` answers the context a container hands its children, or `undefined` to stop
 * there; `step` then receives that container with `undefined` in place of its results. An
 * expanded container is never expanded again: `step` receives it with `undefined` at each
 * later position, so each container expands once and a cycle ends. A leaf receives `[]`. The
 * walk catches nothing: an error from `descend`, `step`, or a malformed node reaches the
 * caller.
 *
 * @param node - The root node
 * @param context - The root's context
 * @param descend - Answers a container's child context, or `undefined` to leave it unexpanded
 * @param step - Combines a node with its children's results; `undefined` for an unexpanded
 * container
 * @returns The root's step result
 * @throws {RangeError} Thrown when the walk expands more documents and elements than the
 * host holds in one collection
 *
 * @example
 * ```ts
 * import { parseDocument, reduceNodes } from '@orkestrel/html'
 *
 * const count = reduceNodes(
 *   parseDocument('<p>one <b>two</b></p>'),
 *   0,
 *   (_node, depth) => depth + 1,
 *   (_node, _depth, children: readonly number[] | undefined) =>
 *     (children ?? []).reduce((sum, child) => sum + child, 1),
 * )
 * count // 5: the document, `p`, `b`, and two text nodes
 * ```
 */
export function reduceNodes<C, R>(
	node: HTMLNode,
	context: C,
	descend: (node: HTMLNode, context: C) => C | undefined,
	step: (node: HTMLNode, context: C, children: readonly R[] | undefined) => R,
): R {
	const pending: Array<{
		readonly node: HTMLNode
		readonly context: C
		readonly mark: number | undefined
	}> = [{ node, context, mark: undefined }]
	const values: R[] = []
	const reached = new Set<HTMLNode>()
	while (pending.length > 0) {
		const frame = pending.pop()
		if (frame === undefined) continue
		const current = frame.node
		const container = current.category === 'document' || current.category === 'element'
		if (frame.mark === undefined && container && !reached.has(current)) {
			const inner = descend(current, frame.context)
			if (inner !== undefined) {
				reached.add(current)
				const children = [...Iterator.from(current.children)]
				pending.push({ node: current, context: frame.context, mark: values.length })
				for (let index = children.length - 1; index >= 0; index -= 1) {
					const child = children[index]
					if (child !== undefined) pending.push({ node: child, context: inner, mark: undefined })
				}
				continue
			}
		}
		const children =
			frame.mark !== undefined ? values.splice(frame.mark) : container ? undefined : []
		const value = step(current, frame.context, children)
		if (pending.length === 0) return value
		values.push(value)
	}
	// Unreachable: the root's own frame returns from inside the loop.
	return step(node, context, undefined)
}

/**
 * Walks an HTML node depth-first in pre-order, lazily and depth-bounded, including the
 * supplied root.
 *
 * @remarks
 * The deep traversal: `walk`, `find`, `filter`, and `reduce` all iterate this one generator,
 * so one ordering law covers the whole query surface. A leaf is yielded at every position
 * it holds; a container reached a second time is yielded and not expanded again. The walk
 * ends at an unreadable node, and when it expands more documents and elements than the host
 * holds in one collection, after it yields the container the host refuses.
 *
 * @param node - The root node
 * @returns A depth-bounded generator of visited nodes
 *
 * @example
 * ```ts
 * import { parseDocument, walkNodes } from '@orkestrel/html'
 *
 * walkNodes(parseDocument('<p>x</p>'))
 *   .map((node) => node.category)
 *   .toArray() // ['document', 'element', 'text']
 * ```
 */
export function* walkNodes(node: HTMLNode): Generator<HTMLNode> {
	// `attempt` returns a value and cannot resume a suspended generator, so this body catches.
	try {
		const stack: Array<{ readonly node: HTMLNode; readonly depth: number }> = [{ node, depth: -1 }]
		const reached = new Set<HTMLNode>()
		while (stack.length > 0) {
			const frame = stack.pop()
			if (frame === undefined) continue
			const current = frame.node
			yield current
			if (current.category !== 'document' && current.category !== 'element') continue
			if (frame.depth >= MAX_DEPTH || reached.has(current)) continue
			reached.add(current)
			const depth = frame.depth + 1
			const length = current.children.length
			for (let index = length - 1; index >= 0; index -= 1) {
				const child = current.children[index]
				if (child !== undefined) stack.push({ node: child, depth })
			}
		}
	} catch {
		return
	}
}

/**
 * Folds an HTML node bottom-up through a total handler table - each node's children fold
 * first, then its own handler runs with those already-folded results.
 *
 * @remarks
 * An element past {@link MAX_DEPTH}, and a container reached a second time, is folded with an
 * empty child result list. A handler's error reaches the caller.
 *
 * @param node - The root node
 * @param handlers - One handler for every HTML node category
 * @returns The folded value
 * @throws {RangeError} Thrown when the fold reaches more documents and elements than the
 * host holds in one collection
 *
 * @example
 * ```ts
 * import { foldNode, parseDocument } from '@orkestrel/html'
 *
 * const sum = (_: unknown, children: readonly number[]) =>
 *   children.reduce((total, value) => total + value, 0)
 * foldNode(parseDocument('<p>a<b>b</b></p>'), {
 *   document: sum,
 *   element: sum,
 *   text: () => 1,
 *   comment: () => 0,
 *   doctype: () => 0,
 * }) // 2
 * ```
 */
export function foldNode<T>(node: HTMLNode, handlers: HTMLHandlerMap<T>): T {
	return reduceNodes<number, T>(
		node,
		-1,
		(_current, depth) => (depth < MAX_DEPTH ? depth + 1 : undefined),
		(current, _depth, folded) => {
			const children = folded ?? []
			return current.category === 'document'
				? handlers.document(current, children)
				: current.category === 'element'
					? handlers.element(current, children)
					: current.category === 'text'
						? handlers.text(current, children)
						: current.category === 'comment'
							? handlers.comment(current, children)
							: handlers.doctype(current, children)
		},
	)
}

/**
 * Rewrites a document bottom-up with copy-on-write identity preservation.
 *
 * @remarks
 * The handler receives children after their rewrites. A subtree whose descendants and
 * own handler result are unchanged retains its original reference. A document or element past
 * {@link MAX_DEPTH} passes through unchanged and never reaches the handler. A container
 * reached a second time is handed to the handler with no children.
 *
 * @param document - The document to rewrite
 * @param rewrite - The bottom-up rewrite handler
 * @returns The rewritten document and its operation-owned derivations; the input document
 * and an empty map if rewriting throws, or if the walk reaches more documents and
 * elements, the rewrite returns more distinct nodes, or the pass derives more nodes than the
 * host holds in one collection
 *
 * @example
 * ```ts
 * import { parseDocument, renderHTML, rewriteDocument } from '@orkestrel/html'
 *
 * const [shouted] = rewriteDocument(parseDocument('<p>hi</p>'), (node) =>
 *   node.category === 'text' ? { category: 'text', value: node.value.toUpperCase() } : node,
 * )
 * renderHTML(shouted) // '<p>HI</p>'
 * ```
 */
export function rewriteDocument(
	document: HTMLDocument,
	rewrite: HTMLRewriteHandler,
): HTMLDerivation<HTMLDocument> {
	const origins: HTMLOrigin[] = []
	const outputs = new Map<HTMLNode, HTMLNode>()
	const outcome = attempt((): HTMLDerivation<HTMLDocument> => {
		const root = reduceNodes<number, HTMLNode>(
			document,
			-1,
			(_current, depth) => (depth < MAX_DEPTH ? depth + 1 : undefined),
			(current, depth, rebuilt) => {
				if (
					depth >= MAX_DEPTH &&
					(current.category === 'document' || current.category === 'element')
				) {
					return current
				}
				const children = rebuilt ?? []
				const changed =
					(current.category === 'document' || current.category === 'element') &&
					(children.length !== current.children.length ||
						children.some((child, index) => child !== current.children[index]))
				const candidate: HTMLNode =
					changed && current.category === 'document'
						? { category: 'document', children }
						: changed && current.category === 'element'
							? {
									category: 'element',
									name: current.name,
									attributes: current.attributes,
									children,
								}
							: current
				if (candidate !== current) origins.push([candidate, current])
				const rewritten = rewrite(candidate)
				const source = outputs.get(rewritten)
				if (source === undefined) outputs.set(rewritten, current)
				else if (source !== current) origins.push([rewritten, undefined])
				if (rewritten !== candidate) origins.push([rewritten, current])
				return depth === -1 && rewritten.category !== 'document' ? candidate : rewritten
			},
		)
		return [root.category === 'document' ? root : document, resolveDerivations(origins)]
	})
	return outcome.success ? outcome.value : [document, new Map()]
}

/**
 * Restores the no-adjacent-text invariant in a rebuilt list of siblings.
 *
 * @remarks
 * Unwrapping an element splices its children into its parent's list, which can leave two
 * text nodes side by side - a shape the parser never produces, and one that would make a
 * document disagree with its own reparsed serialization. Adjacent text nodes are joined
 * into one and an empty text node is dropped; every other node passes through untouched.
 * A list with nothing to join or drop is returned as it was passed.
 *
 * @param children - The rebuilt sibling list
 * @returns The list with adjacent text joined and empty text removed; the list as passed if
 * reading it throws, or if it holds more runs - each node other than text, and each run of
 * adjacent non-empty text - than the host holds in one collection
 *
 * @example
 * ```ts
 * import { mergeText } from '@orkestrel/html'
 *
 * mergeText([
 *   { category: 'text', value: 'one ' },
 *   { category: 'text', value: '' },
 *   { category: 'text', value: 'two' },
 * ]) // [{ category: 'text', value: 'one two' }]
 * ```
 */
export function mergeText(children: readonly HTMLNode[]): readonly HTMLNode[] {
	const outcome = attempt((): readonly HTMLNode[] => {
		const read = [...Iterator.from(children)]
		const nodes = read.filter(
			(child) => child !== undefined && (child.category !== 'text' || child.value.length > 0),
		)
		const starts = nodes.flatMap((node, index) =>
			node.category === 'text' && nodes[index - 1]?.category === 'text' ? [] : [index],
		)
		const settled =
			starts.length === read.length &&
			read.length === children.length &&
			children[Symbol.iterator] === Array.prototype[Symbol.iterator]
		if (settled) return children
		const ends = new Map(starts.map((start, index) => [start, starts[index + 1] ?? nodes.length]))
		return nodes.flatMap((node, index): readonly HTMLNode[] => {
			const end = ends.get(index)
			if (end === undefined) return []
			if (node.category !== 'text' || end - index === 1) return [node]
			const run = nodes.slice(index, end)
			return [
				{
					category: 'text',
					value: run.map((text) => (text.category === 'text' ? text.value : '')).join(''),
				},
			]
		})
	})
	return outcome.success ? outcome.value : children
}

/**
 * Collapses the whitespace runs inside each direct text child of a sibling list.
 *
 * @remarks
 * Every run of whitespace becomes one space and edge whitespace is kept, because the space
 * between `<b>one</b>` and `<i>two</i>` is a word boundary rather than decoration. It reads
 * the direct children alone and never descends, so the caller decides which lists stay
 * literal. A list with no run to collapse is returned as it was passed, with an empty
 * derivation map.
 *
 * @param children - The sibling list whose text children are collapsed
 * @returns The collapsed list and its operation-owned derivations; the list as passed and an
 * empty map if reading it throws, or if it holds more text children than the host holds in
 * one collection
 *
 * @example
 * ```ts
 * import { collapseText } from '@orkestrel/html'
 *
 * const [children] = collapseText([{ category: 'text', value: ' one \n two ' }])
 * children // [{ category: 'text', value: ' one two ' }]
 * ```
 */
export function collapseText(children: readonly HTMLNode[]): HTMLDerivation<readonly HTMLNode[]> {
	const outcome = attempt((): HTMLDerivation<readonly HTMLNode[]> => {
		const read = [...Iterator.from(children)]
		const settled =
			read.length === children.length &&
			children[Symbol.iterator] === Array.prototype[Symbol.iterator] &&
			read.every(
				(child) =>
					child !== undefined && (child.category !== 'text' || !/[^\S ]|\s\s/.test(child.value)),
			)
		if (settled) return [children, new Map()]
		const entries = read
			.filter((child) => child !== undefined)
			.map((child): readonly [HTMLNode, HTMLNode | undefined] =>
				child.category === 'text'
					? [{ category: 'text', value: child.value.replace(/\s+/g, ' ') }, child]
					: [child, undefined],
			)
		return [
			entries.map(([node]) => node),
			new Map(entries.filter(([, source]) => source !== undefined)),
		]
	})
	return outcome.success ? outcome.value : [children, new Map()]
}

/**
 * Re-roots a document at the sole occurrence of one of the named region elements.
 *
 * @remarks
 * The names are tried in order and the first one occurring exactly once in the document
 * wins - its children become the new root's children, so everything outside the region is
 * discarded. A name that is absent, or that occurs more than once, is ambiguous evidence
 * and is skipped; when no name qualifies the document is returned unchanged.
 *
 * @param document - The document to re-root
 * @param names - The candidate region element names, most specific first
 * @returns The re-rooted document and its operation-owned derivations; the document and an
 * empty map if reading it throws, or if the walk reaches more documents and elements than the
 * host holds in one collection
 *
 * @example
 * ```ts
 * import { extractRegion, parseDocument, renderHTML } from '@orkestrel/html'
 *
 * const [region] = extractRegion(parseDocument('<nav>x</nav><main><p>Keep</p></main>'), ['main'])
 * renderHTML(region) // '<p>Keep</p>'
 * ```
 */
export function extractRegion(
	document: HTMLDocument,
	names: readonly string[],
): HTMLDerivation<HTMLDocument> {
	const outcome = attempt((): HTMLDerivation<HTMLDocument> => {
		const elements = reduceNodes<number, readonly ElementNode[]>(
			document,
			-1,
			(_current, depth) => (depth < MAX_DEPTH ? depth + 1 : undefined),
			(current, _depth, found) => [
				...(current.category === 'element' ? [current] : []),
				...(found ?? []).flat(),
			],
		)
		for (const name of names) {
			const expected = name.toLowerCase()
			const matches = elements.filter((element) => element.name.toLowerCase() === expected)
			const region = matches[0]
			if (matches.length === 1 && region !== undefined) {
				const rooted: HTMLDocument = { category: 'document', children: region.children }
				return [rooted, new Map([[rooted, region]])]
			}
		}
		return [document, new Map()]
	})
	return outcome.success ? outcome.value : [document, new Map()]
}

/**
 * Rebuilds a document bottom-up, letting each node become any number of nodes - the
 * one-to-many spine the sanitize and distill engines share.
 *
 * @remarks
 * The dual of {@link rewriteDocument}: a rewrite maps one node to one node, while a prune
 * maps one node to a list - `[]` to drop it, `node.children` to unwrap it, `[node]` to keep
 * it, or any other list to replace it - which is the shape every allowlist, region drop, and
 * wrapper melt needs. As in {@link rewriteDocument} the handler receives each node with its
 * children already pruned and flattened, so keeping a node needs no reconstruction and a
 * subtree nothing changed keeps its reference. The root is handled last and its handler is
 * expected to return the rebuilt document; a result that is not one is treated as the new
 * root's children. A nested document counts as a level. In place of a document or element past
 * {@link MAX_DEPTH} the handler receives one text node holding what {@link renderOverflow}
 * answers, and nothing when that is empty. A container reached a second time is handed no
 * children.
 *
 * @param document - The document to rebuild
 * @param prune - The bottom-up handler mapping one node to the nodes that replace it
 * @returns The rebuilt document and its operation-owned derivations, or an empty document
 * and empty map if pruning throws, or if the walk reaches more documents and elements, or
 * the pass derives more nodes, than the host holds in one collection
 *
 * @example
 * ```ts
 * import { parseDocument, pruneDocument, renderHTML } from '@orkestrel/html'
 *
 * const [pruned] = pruneDocument(parseDocument('<p>Keep<!-- drop --></p>'), (node) =>
 *   node.category === 'comment' ? [] : [node],
 * )
 * renderHTML(pruned) // '<p>Keep</p>'
 * ```
 */
export function pruneDocument(
	document: HTMLDocument,
	prune: HTMLPruneHandler,
): HTMLDerivation<HTMLDocument> {
	const origins: HTMLOrigin[] = []
	const outcome = attempt((): HTMLDerivation<HTMLDocument> => {
		const reached = new Set<HTMLNode>()
		const replacements = reduceNodes<number, readonly HTMLNode[]>(
			document,
			0,
			(current, level) => {
				if (level > MAX_DEPTH || reached.has(current)) return undefined
				reached.add(current)
				return level + 1
			},
			(current, level, groups) => {
				const container = current.category === 'document' || current.category === 'element'
				const [value, overflow] =
					container && level > MAX_DEPTH ? renderOverflow(current, reached) : []
				for (const node of overflow ?? []) reached.add(node)
				if (value === '') return []
				const children = (groups ?? []).flatMap((group) => [...Iterator.from(group)])
				const changed =
					container &&
					(children.length !== current.children.length ||
						children.some((child, index) => child !== current.children[index]))
				const candidate: HTMLNode =
					value !== undefined
						? { category: 'text', value }
						: changed && current.category === 'document'
							? { category: 'document', children }
							: changed && current.category === 'element'
								? {
										category: 'element',
										name: current.name,
										attributes: current.attributes,
										children,
									}
								: current
				if (candidate !== current) origins.push([candidate, current])
				const replaced = prune(candidate)
				if (replaced.length === 1) {
					const replacement = replaced[0]
					const child =
						replacement !== undefined &&
						(candidate.category === 'document' || candidate.category === 'element') &&
						candidate.children.includes(replacement)
					if (replacement !== undefined && replacement !== candidate && !child) {
						origins.push([replacement, current])
					}
				}
				return replaced
			},
		)
		const root = replacements[0]
		if (root !== undefined && root.category === 'document') {
			return [root, resolveDerivations(origins)]
		}
		const rest = Iterator.from(replacements)
			.filter((node) => node.category !== 'document')
			.toArray()
		return [{ category: 'document', children: rest }, resolveDerivations(origins)]
	})
	return outcome.success ? outcome.value : [{ category: 'document', children: [] }, new Map()]
}

/**
 * Finds the first refused index in a numeric span with one counted pass.
 *
 * @remarks
 * The predicate runs on `start`, `start + 1`, and onward in ascending order and stops at the
 * first refusal, so every index it sees was accepted except possibly the last.
 *
 * @param start - The inclusive first index
 * @param end - The exclusive limit
 * @param accept - The predicate evaluated in ascending index order
 * @returns The first refused index, or the boundary reached after accepting the span
 *
 * @example
 * ```ts
 * import { scanHTMLIndex } from '@orkestrel/html'
 *
 * scanHTMLIndex(0, 4, (index) => index < 2) // 2
 * ```
 */
export function scanHTMLIndex(
	start: number,
	end: number,
	accept: (index: number) => boolean,
): number {
	for (let index = start; ; index += 1) {
		if (!(index < end) || !accept(index)) return index
	}
}

/**
 * Scans one complete quoted or unquoted attribute value under the strict token grammar.
 *
 * @param html - The source token
 * @param start - The value's first source offset, including its quote when quoted
 * @returns The decoded value and next offset, or undefined for an invalid value or delimiter
 *
 * @example
 * ```ts
 * import { scanHTMLAttributeValue } from '@orkestrel/html'
 *
 * scanHTMLAttributeValue('"a&amp;b">', 0) // ['a&b', 9]
 * ```
 */
export function scanHTMLAttributeValue(
	html: string,
	start: number,
): HTMLAttributeValue | undefined {
	const quote = html.charCodeAt(start)
	const quoted = quote === 34 || quote === 39
	const content = start + (quoted ? 1 : 0)
	const end = scanHTMLIndex(content, html.length, (index) => {
		const code = html.charCodeAt(index)
		if (
			quoted
				? code === quote
				: code === 62 || code === 32 || (code >= 9 && code <= 13 && code !== 11)
		) {
			return false
		}
		if (!quoted && (code === 34 || code === 39 || code === 60 || code === 61 || code === 96)) {
			return false
		}
		return (
			isHTMLCodePoint(html.codePointAt(index)) ||
			(index > content && (html.codePointAt(index - 1) ?? 0) > 0xffff)
		)
	})
	if (end >= html.length) return undefined
	const delimiter = html.charCodeAt(quoted ? end + 1 : end)
	const separated =
		delimiter === 62 || delimiter === 32 || (delimiter >= 9 && delimiter <= 13 && delimiter !== 11)
	if (quoted) {
		if (html.charCodeAt(end) !== quote || !(separated || delimiter === 47)) return undefined
		return [decodeEntities(html.slice(content, end)), end + 1]
	}
	if (end === content || !separated) return undefined
	return [decodeEntities(html.slice(content, end)), end]
}

/**
 * Renders one HTML node from its already-rendered children.
 *
 * @remarks
 * Every element, attribute, and doctype name folds through {@link lowercaseASCII}. An element
 * name outside `[a-z][a-z0-9:-]*` unwraps to its children. An attribute name that is empty or
 * holds tab, line feed, form feed, carriage return, space, `"`, `'`, `/`, `<`, `=`, or `>` is
 * omitted. A doctype whose name is empty or holds one of those whitespace characters or `>`
 * renders nothing, and a public or system identifier holding `>` or both quote characters is
 * omitted. A raw element writes its text children verbatim when {@link findRawClose} finds the
 * close tag written after them at their end, and nothing between its tags otherwise. A
 * literal element writes its encoded text children and nothing else. A `pre`, `listing`, or
 * `textarea` whose content starts with a line feed gains one more after its start tag, the
 * one the parser drops.
 *
 * @param node - The node whose own markup to render
 * @param children - The rendered child values
 * @returns Canonical markup, with unsafe raw text and invalid leaf markup refused
 *
 * @example
 * ```ts
 * import { renderHTMLPart } from '@orkestrel/html'
 *
 * renderHTMLPart({ category: 'text', value: '<' }, []) // '&lt;'
 * renderHTMLPart({ category: 'element', name: 'pre', attributes: [], children: [] }, ['\nx'])
 * // '<pre>\n\nx</pre>'
 * ```
 */
export function renderHTMLPart(node: HTMLNode, children: readonly string[]): string {
	switch (node.category) {
		case 'document':
			return children.join('')
		case 'text':
			return encodeText(node.value)
		case 'comment':
			return node.value.includes('-->') ||
				node.value.includes('--!>') ||
				node.value.startsWith('>') ||
				node.value.startsWith('->')
				? ''
				: `<!--${node.value}-->`
		case 'doctype': {
			const name = lowercaseASCII(node.name)
			if (name.length === 0 || /[\t\n\f\r >]/.test(name)) return ''
			const publicValue =
				node.public === undefined ||
				node.public.includes('>') ||
				(node.public.includes('"') && node.public.includes("'"))
					? undefined
					: node.public
			const systemValue =
				node.system === undefined ||
				node.system.includes('>') ||
				(node.system.includes('"') && node.system.includes("'"))
					? undefined
					: node.system
			const publicQuote = publicValue?.includes('"') ? "'" : '"'
			const systemQuote = systemValue?.includes('"') ? "'" : '"'
			const system = systemValue === undefined ? '' : `${systemQuote}${systemValue}${systemQuote}`
			const identifiers =
				publicValue !== undefined
					? ` PUBLIC ${publicQuote}${publicValue}${publicQuote}${system === '' ? '' : ` ${system}`}`
					: system === ''
						? ''
						: ` SYSTEM ${system}`
			return `<!DOCTYPE ${name}${identifiers}>`
		}
		case 'element': {
			const name = lowercaseASCII(node.name)
			if (!/^[a-z][a-z0-9:-]*$/.test(name)) return children.join('')
			const attributes = Iterator.from(node.attributes)
				.map((attribute) => {
					const key = lowercaseASCII(attribute.name)
					if (key.length === 0 || /[\t\n\f\r "'/<=>]/.test(key)) return ''
					return attribute.value === undefined
						? ` ${key}`
						: ` ${key}="${encodeAttribute(attribute.value)}"`
				})
				.toArray()
				.join('')
			if (VOID_ELEMENTS.includes(name)) return `<${name}${attributes}>`
			const raw = RAW_ELEMENTS.includes(name)
			const text =
				raw || LITERAL_ELEMENTS.includes(name)
					? Iterator.from(node.children)
							.filter((child): child is TextNode => child.category === 'text')
							.map((child) => child.value)
							.toArray()
							.join('')
					: undefined
			const content =
				text === undefined
					? children.join('')
					: !raw
						? encodeText(text)
						: findRawClose(`${text}</${name}>`, name, 0) === text.length
							? text
							: ''
			const feed = PREFORMATTED_ELEMENTS.includes(name) && content.startsWith('\n') ? '\n' : ''
			return `<${name}${attributes}>${feed}${content}</${name}>`
		}
	}
}

/**
 * Resolves recorded source identities, refusing a node with conflicting origins.
 *
 * @remarks
 * Past the host's limit on one collection it throws the host's `RangeError`, which
 * `rewriteDocument` and `pruneDocument` contain.
 *
 * @param origins - Source records in operation order
 * @returns Each derived node's sole source, or undefined for an ambiguous source
 *
 * @example
 * ```ts
 * import type { HTMLNode } from '@orkestrel/html'
 * import { resolveDerivations } from '@orkestrel/html'
 *
 * const node: HTMLNode = { category: 'text', value: 'x' }
 * resolveDerivations([[node, node]]).get(node) // node
 * ```
 */
export function resolveDerivations(
	origins: Iterable<HTMLOrigin>,
): ReadonlyMap<HTMLNode, HTMLNode | undefined> {
	const records = Array.from(origins)
	// `new Map` adds through `set`, which throws the host's `RangeError` past its size limit, where `Map.groupBy` ends the process.
	const firsts = new Map(records.map(([node], index) => [node, index] as const).toReversed())
	const conflicted = new Set(
		records.flatMap(([node, source]) => {
			const first = firsts.get(node)
			return first !== undefined && records[first]?.[1] !== source ? [node] : []
		}),
	)
	return new Map(
		records.flatMap(([node, source], index) =>
			firsts.get(node) === index
				? [[node, conflicted.has(node) ? undefined : source] as const]
				: [],
		),
	)
}

/**
 * Prunes navigation chrome, script/style nodes, cookie banners, and low-density boilerplate blocks
 * from an HTML string or parsed {@link HTMLDocument} using composite text density (CETD).
 *
 * @param input - HTML source text or parsed AST root
 * @param options - Optional CETD density, link ratio, minimum floor, roles, boilerplate tags, and sanitize toggle
 * @returns Pruned AST root, dropped subtree count, character counts, and fallback flag
 *
 * @example
 * ```ts
 * import { pruneHTML } from '@orkestrel/html'
 *
 * const outcome = pruneHTML('<nav><a href="/">Home</a></nav><article><p>Body text.</p></article>')
 * outcome.dropped // 1
 * ```
 */
export function pruneHTML(
	input: string | HTMLDocument,
	options?: HTMLPruneOptions,
): HTMLPruneResult {
	return new HTMLPruner(options).prune(input)
}
