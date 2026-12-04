import type { Guard } from '@orkestrel/contract'
import type {
	CommentNode,
	DoctypeNode,
	ElementNode,
	HTMLAttribute,
	HTMLDocument,
	HTMLNode,
	TextNode,
} from './types.js'
import {
	arrayOf,
	holds,
	isArray,
	isInteger,
	isRecord,
	isString,
	literalOf,
	recordOf,
} from '@orkestrel/contract'
import { HTML_WHITESPACE, MAX_DEPTH } from './constants.js'
import { matchesVoidElement } from './helpers.js'

/**
 * Determines whether a code point may appear in an unambiguous HTML source token.
 *
 * @remarks
 * HTML whitespace is allowed; every other C0 control, the C1 controls, the surrogates, and
 * the noncharacters are refused, so a token built from accepted code points has no
 * parse-error scalar in it.
 *
 * @param value - The value to inspect
 * @returns True if the value is a Unicode scalar outside HTML's control and noncharacter
 * parse-error ranges; false otherwise
 *
 * @example
 * ```ts
 * import { isHTMLCodePoint } from '@orkestrel/html'
 *
 * isHTMLCodePoint(0x41) // true
 * isHTMLCodePoint(0x0b) // false - a vertical tab is a control outside HTML whitespace
 * ```
 */
export function isHTMLCodePoint(value: unknown): value is number {
	if (!isInteger(value) || value < 0 || value > 0x10ffff) return false
	if (value <= 0x1f) return HTML_WHITESPACE.includes(String.fromCodePoint(value))
	return (
		!(value >= 0x7f && value <= 0x9f) &&
		!(value >= 0xd800 && value <= 0xdfff) &&
		!(value >= 0xfdd0 && value <= 0xfdef) &&
		(value & 0xffff) < 0xfffe
	)
}

/**
 * Determines whether an arbitrary value is a structurally valid HTML attribute - exactly a
 * string name, optionally a string value, and nothing else.
 *
 * @param value - The value to validate
 * @returns True if the value has exactly an attribute name and an optional string
 * value; false otherwise
 *
 * @example
 * ```ts
 * import { isHTMLAttribute } from '@orkestrel/html'
 *
 * isHTMLAttribute({ name: 'lang', value: 'en' }) // true
 * isHTMLAttribute({ name: 'lang', value: 1 }) // false
 * ```
 */
export const isHTMLAttribute: Guard<HTMLAttribute> = recordOf({ name: isString, value: isString }, [
	'value',
])

/**
 * Determines whether an arbitrary value is a structurally valid text node - a closed
 * `{ category: 'text', value: string }` record.
 *
 * @param value - The value to validate
 * @returns True if the value is a text node; false otherwise
 *
 * @example
 * ```ts
 * import { isTextNode } from '@orkestrel/html'
 *
 * isTextNode({ category: 'text', value: 'Hello' }) // true
 * isTextNode({ category: 'text', value: 'Hello', extra: true }) // false - the record is closed
 * ```
 */
export const isTextNode: Guard<TextNode> = recordOf({
	category: literalOf('text'),
	value: isString,
})

/**
 * Determines whether an arbitrary value is a structurally valid comment node - a closed
 * `{ category: 'comment', value: string }` record.
 *
 * @param value - The value to validate
 * @returns True if the value is a comment node; false otherwise
 *
 * @example
 * ```ts
 * import { isCommentNode } from '@orkestrel/html'
 *
 * isCommentNode({ category: 'comment', value: ' note ' }) // true
 * isCommentNode({ category: 'text', value: ' note ' }) // false
 * ```
 */
export const isCommentNode: Guard<CommentNode> = recordOf({
	category: literalOf('comment'),
	value: isString,
})

/**
 * Determines whether an arbitrary value is a structurally valid doctype node - a declared
 * name plus optional public and system identifiers, closed.
 *
 * @param value - The value to validate
 * @returns True if the value is a doctype node; false otherwise
 *
 * @example
 * ```ts
 * import { isDoctypeNode } from '@orkestrel/html'
 *
 * isDoctypeNode({ category: 'doctype', name: 'html' }) // true
 * isDoctypeNode({ category: 'doctype' }) // false - the name is required
 * ```
 */
export const isDoctypeNode: Guard<DoctypeNode> = recordOf(
	{
		category: literalOf('doctype'),
		name: isString,
		public: isString,
		system: isString,
	},
	['public', 'system'],
)

/**
 * Determines whether an arbitrary value is a valid HTML node - the value and every
 * descendant, walked iteratively, capped at {@link MAX_DEPTH}, and held to the void-element
 * empty-children invariant. A document or element reached a second time, through a cycle or a
 * second parent, is refused; a text, comment, or doctype leaf can sit at several positions.
 *
 * @param value - The value to validate
 * @returns True if the value is a complete node within {@link MAX_DEPTH} whose every
 * container holds one position, and whose documents and elements number no more than the
 * host holds in one collection; false otherwise
 *
 * @example
 * ```ts
 * import { isHTMLNode } from '@orkestrel/html'
 *
 * const shared = { category: 'element', name: 'b', attributes: [], children: [] }
 * isHTMLNode({ category: 'document', children: [shared, shared] }) // false
 * ```
 */
export function isHTMLNode(value: unknown): value is HTMLNode {
	return holds(() => {
		const reached = new Set<object>()
		const pending: Array<{ readonly value: unknown; readonly depth: number }> = [
			{ value, depth: 0 },
		]
		while (pending.length > 0) {
			const entry = pending.pop()
			if (entry === undefined) continue
			if (!isRecord(entry.value) || entry.depth > MAX_DEPTH + 1) return false
			if (entry.value.category === 'text') {
				if (!isTextNode(entry.value)) return false
				continue
			}
			if (entry.value.category === 'comment') {
				if (!isCommentNode(entry.value)) return false
				continue
			}
			if (entry.value.category === 'doctype') {
				if (!isDoctypeNode(entry.value)) return false
				continue
			}
			if (
				entry.depth > MAX_DEPTH ||
				(entry.value.category !== 'document' && entry.value.category !== 'element') ||
				reached.has(entry.value)
			) {
				return false
			}
			reached.add(entry.value)
			if (entry.value.category === 'document') {
				if (Object.keys(entry.value).length !== 2 || !isArray(entry.value.children)) return false
			} else if (
				Object.keys(entry.value).length !== 4 ||
				!isString(entry.value.name) ||
				!arrayOf(isHTMLAttribute)(entry.value.attributes) ||
				!isArray(entry.value.children) ||
				(matchesVoidElement(entry.value.name) && entry.value.children.length > 0)
			) {
				return false
			}
			const children = entry.value.children
			for (let index = children.length - 1; index >= 0; index -= 1) {
				pending.push({ value: children[index], depth: entry.depth + 1 })
			}
		}
		return true
	})
}

/**
 * Determines whether an arbitrary value is a valid HTML document - the whole-node check
 * narrowed to the root category, and the gate to run before adopting an untrusted document.
 *
 * @remarks
 * A document holding one document or element at two positions is refused; a shared leaf is
 * admitted.
 *
 * @param value - The value to validate
 * @returns True if the value is a document with valid descendants; false otherwise
 *
 * @example
 * ```ts
 * import { isHTMLDocument } from '@orkestrel/html'
 *
 * const shared = { category: 'text', value: 'again' }
 * isHTMLDocument({ category: 'document', children: [shared, shared] }) // true
 * ```
 */
export function isHTMLDocument(value: unknown): value is HTMLDocument {
	return isHTMLNode(value) && value.category === 'document'
}

/**
 * Determines whether an arbitrary value is a valid element node - the whole-node check
 * narrowed to an element, and the natural predicate to pass to `find` or `filter`.
 *
 * @param value - The value to validate
 * @returns True if the value is an element with valid descendants; false otherwise
 *
 * @example
 * ```ts
 * import { createHTML, isElementNode } from '@orkestrel/html'
 *
 * createHTML('<p>One <b>two</b></p>').filter(isElementNode).map((element) => element.name)
 * // ['p', 'b']
 * ```
 */
export function isElementNode(value: unknown): value is ElementNode {
	return isHTMLNode(value) && value.category === 'element'
}
