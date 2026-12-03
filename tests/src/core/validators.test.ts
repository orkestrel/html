import {
	MAX_DEPTH,
	createHTML,
	isCommentNode,
	isDoctypeNode,
	isElementNode,
	isHTMLAttribute,
	isHTMLCodePoint,
	isHTMLDocument,
	isHTMLNode,
	isTextNode,
	parseDocument,
	renderHTML,
} from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	buildCyclicHTMLNode,
	buildDeepHTMLNode,
	buildDiamondHTMLDocument,
	buildHostileHTMLNode,
	buildHostileHTMLPrototype,
	buildRevokedHTMLNode,
	buildSharedHTMLDocument,
} from '../../setup.js'

describe('from-unknown leaf guards', () => {
	it('accepts HTML source code points and refuses parse-error ranges', () => {
		for (const point of [0x09, 0x0a, 0x0c, 0x0d, 0x20, 0x7e, 0xa0, 0x1f600]) {
			expect(isHTMLCodePoint(point)).toBe(true)
		}
		for (const point of [-1, 0, 0x0b, 0x1f, 0x7f, 0x9f, 0xd800, 0xdfff, 0xfdd0, 0x1fffe]) {
			expect(isHTMLCodePoint(point)).toBe(false)
		}
		expect(isHTMLCodePoint('32')).toBe(false)
	})

	it('accepts exact attributes and preserves absent versus empty values', () => {
		expect(isHTMLAttribute({ name: 'disabled' })).toBe(true)
		expect(isHTMLAttribute({ name: 'title', value: '' })).toBe(true)
		expect(isHTMLAttribute({ name: 'title', value: 1 })).toBe(false)
		expect(isHTMLAttribute({ name: 'title', extra: true })).toBe(false)
	})

	it('accepts exact text and comment nodes', () => {
		expect(isTextNode({ category: 'text', value: 'hello' })).toBe(true)
		expect(isCommentNode({ category: 'comment', value: 'hello' })).toBe(true)
		expect(isTextNode({ category: 'text' })).toBe(false)
		expect(isCommentNode({ category: 'comment', value: 'x', extra: true })).toBe(false)
	})

	it('accepts doctype nodes with optional public and system identifiers', () => {
		expect(isDoctypeNode({ category: 'doctype', name: 'html' })).toBe(true)
		expect(
			isDoctypeNode({
				category: 'doctype',
				name: 'html',
				public: '-//W3C//DTD HTML 4.01//EN',
				system: 'about:legacy-compat',
			}),
		).toBe(true)
		expect(isDoctypeNode({ category: 'doctype', name: 'html', public: 1 })).toBe(false)
	})
})

describe('recursive HTML guards', () => {
	it('accepts every real parser result as an HTMLDocument and HTMLNode', () => {
		const sources = [
			'',
			'plain',
			'<!doctype html><main><p>hello &amp; goodbye</p></main>',
			'<script>if (a < b) x()</script><textarea>&lt;x&gt;</textarea>',
			'<ul><li>one<li>two</ul>',
		]
		for (const source of sources) {
			const document = parseDocument(source)
			expect(isHTMLDocument(document)).toBe(true)
			expect(isHTMLNode(document)).toBe(true)
		}
	})

	it('narrows a valid element and rejects cross-category values', () => {
		const candidate: unknown = {
			category: 'element',
			name: 'p',
			attributes: [{ name: 'class', value: 'lead' }],
			children: [{ category: 'text', value: 'hello' }],
		}
		if (!isElementNode(candidate)) throw new Error('expected element narrowing')
		expect(candidate.name).toBe('p')
		expect(isHTMLNode(candidate)).toBe(true)
		expect(isHTMLDocument(candidate)).toBe(false)
	})

	it('rejects malformed descendants and non-node values', () => {
		expect(
			isHTMLDocument({
				category: 'document',
				children: [{ category: 'element', name: 'p', attributes: [], children: [{}] }],
			}),
		).toBe(false)
		for (const value of [undefined, null, 0, '', true, [], {}, Symbol('node')]) {
			expect(isHTMLNode(value)).toBe(false)
			expect(isHTMLDocument(value)).toBe(false)
			expect(isElementNode(value)).toBe(false)
		}
	})

	it('enforces the void-element empty-children invariant', () => {
		expect(isElementNode({ category: 'element', name: 'br', attributes: [], children: [] })).toBe(
			true,
		)
		expect(
			isElementNode({
				category: 'element',
				name: 'br',
				attributes: [],
				children: [{ category: 'text', value: 'invalid' }],
			}),
		).toBe(false)
	})

	it('returns false without throwing for cycles and excessive depth', () => {
		const cyclic = buildCyclicHTMLNode()
		const deep = buildDeepHTMLNode(MAX_DEPTH + 1)
		expect(() => isHTMLNode(cyclic)).not.toThrow()
		expect(isHTMLNode(cyclic)).toBe(false)
		expect(() => isHTMLDocument(deep)).not.toThrow()
		expect(isHTMLDocument(deep)).toBe(false)
	})

	it('refuses a container reached a second time and admits a leaf at several positions', () => {
		const text = { category: 'text', value: 'again' }
		const comment = { category: 'comment', value: 'note' }
		const element = { category: 'element', name: 'b', attributes: [], children: [text] }
		const leaves = { category: 'document', children: [text, comment, text, comment] }
		expect(isHTMLDocument(leaves)).toBe(true)
		expect(isHTMLNode(leaves)).toBe(true)
		const twice = { category: 'document', children: [element, element] }
		expect(isHTMLDocument(twice)).toBe(false)
		expect(isHTMLNode(twice)).toBe(false)
		const parents = {
			category: 'document',
			children: [
				{ category: 'element', name: 'p', attributes: [], children: [element] },
				{ category: 'element', name: 'p', attributes: [], children: [element] },
			],
		}
		expect(isHTMLDocument(parents)).toBe(false)
		const nested = { category: 'document', children: [] }
		expect(
			isHTMLNode({
				category: 'element',
				name: 'div',
				attributes: [],
				children: [nested, nested],
			}),
		).toBe(false)
		expect(isHTMLDocument(buildSharedHTMLDocument())).toBe(false)
		expect(isHTMLDocument(buildDiamondHTMLDocument(MAX_DEPTH))).toBe(false)
		expect(isHTMLDocument(buildDiamondHTMLDocument(1))).toBe(true)
	})

	it('refuses the document a rewrite builds by returning one element for two positions', () => {
		const shared = {
			category: 'element',
			name: 'i',
			attributes: [],
			children: [{ category: 'text', value: 'mark' }],
		} as const
		const text = { category: 'text', value: 'DONE' } as const
		const page = createHTML('<p>TODO one</p><p>TODO two</p><b>x</b><b>y</b>')
		const leaves = page.map((node) =>
			node.category === 'text' && node.value.startsWith('TODO') ? text : node,
		)
		expect(isHTMLDocument(leaves.document)).toBe(true)
		const mapped = page.map((node) => {
			if (node.category === 'text' && node.value.startsWith('TODO')) return text
			if (node.category === 'element' && node.name === 'b') return shared
			return node
		})
		expect(isHTMLDocument(mapped.document)).toBe(false)
		expect(renderHTML(mapped.document)).toBe('<p>DONE</p><p>DONE</p><i>mark</i><i></i>')
	})

	it('returns false without throwing for throwing getters and revoked proxies', () => {
		for (const hostile of [buildHostileHTMLNode(), buildRevokedHTMLNode()]) {
			expect(() => isHTMLNode(hostile)).not.toThrow()
			expect(isHTMLNode(hostile)).toBe(false)
			expect(() => isHTMLDocument(hostile)).not.toThrow()
			expect(isHTMLDocument(hostile)).toBe(false)
		}
	})

	it('rejects a trapped custom prototype without reading its inherited getter', () => {
		const node = {
			category: 'element',
			name: 'div',
			attributes: [],
			children: [],
		}
		Object.setPrototypeOf(node, buildHostileHTMLPrototype())
		expect(() => isElementNode(node)).not.toThrow()
		expect(isElementNode(node)).toBe(false)
	})
})
