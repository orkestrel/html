import type { HTMLNode } from '@src/core'
import {
	HTML,
	foldNode,
	isHTMLDocument,
	isHTMLNode,
	isTextNode,
	parseDocument,
	pruneDocument,
	reduceNodes,
	renderHTML,
	renderText,
	rewriteDocument,
	walkNodes,
} from '@src/core'
import { describe, expect, it } from 'vitest'
import { countHTMLChildren } from '../../setup.js'

// One `<p>` per entry and the document pass 2^24 containers, the `Set` size the host refuses past.
const limitCount = 16_777_216
// The rows hold several GiB and run seconds per call, so each reads one cold call.
const coldOptions = { time: 0, iterations: 1, warmup: false }
const limitTimeout = { timeout: 600_000 }
const folds = {
	document: countHTMLChildren,
	element: countHTMLChildren,
	text: countHTMLChildren,
	comment: countHTMLChildren,
	doctype: countHTMLChildren,
}

// One process reads every pass over one parsed fixture, each answer before the next pass runs.
describe('tree passes past the host `Set` limit', () => {
	// The `<b>` holding text sits inside the last `<p>`, the container the host refuses.
	const document = parseDocument(`${'<p>'.repeat(limitCount)}<b>tail</b>`)
	const page = new HTML(document)
	const last = document.children.at(-1)

	it(
		'`walkNodes` ends after it yields the container the host refuses',
		limitTimeout,
		async ({ bench }) => {
			await bench('walkNodes — the limit fixture, one cold call', {}, () => {
				const walked = walkNodes(document).toArray()
				expect(walked).toHaveLength(limitCount + 1)
				expect(walked.at(-1)).toBe(last)
			}).run(coldOptions)
		},
	)

	it(
		'`find`, `filter`, and `reduce` answer from the part walked',
		limitTimeout,
		async ({ bench }) => {
			await bench('HTML queries — the limit fixture, one cold call', {}, () => {
				expect(page.find(isTextNode)).toBeUndefined()
				expect(page.filter(isTextNode)).toEqual([])
				expect(page.reduce((count) => count + 1, 0)).toBe(limitCount + 1)
			}).run(coldOptions)
		},
	)

	it(
		'`reduceNodes`, `foldNode`, and `fold` let the host `RangeError` reach the caller',
		limitTimeout,
		async ({ bench }) => {
			await bench('folds — the limit fixture, one cold call', {}, () => {
				expect(() =>
					reduceNodes(
						document,
						0,
						(_node, level) => level + 1,
						(node, _level, children: readonly number[] | undefined) =>
							countHTMLChildren(node, children ?? []),
					),
				).toThrow(RangeError)
				expect(() => foldNode(document, folds)).toThrow(RangeError)
				expect(() => page.fold(folds)).toThrow(RangeError)
			}).run(coldOptions)
		},
	)

	it('`renderHTML` and `renderText` answer an empty string', limitTimeout, async ({ bench }) => {
		await bench('renderers — the limit fixture, one cold call', {}, () => {
			expect(renderHTML(document)).toBe('')
			expect(renderText(document)).toBe('')
		}).run(coldOptions)
	})

	it('`isHTMLNode` and `isHTMLDocument` answer false', limitTimeout, async ({ bench }) => {
		await bench('guards — the limit fixture, one cold call', {}, () => {
			expect(isHTMLNode(document)).toBe(false)
			expect(isHTMLDocument(document)).toBe(false)
		}).run(coldOptions)
	})

	it('`rewriteDocument` and `map` answer the input document', limitTimeout, async ({ bench }) => {
		await bench('rewrites — the limit fixture, one cold call', {}, () => {
			const [rewritten, derivations] = rewriteDocument(document, (node) =>
				node.category === 'text' ? { category: 'text', value: node.value.toUpperCase() } : node,
			)
			expect(rewritten).toBe(document)
			expect(derivations.size).toBe(0)
			expect(page.map((node) => (node.category === 'element' ? { ...node } : node)).document).toBe(
				document,
			)
		}).run(coldOptions)
	})

	it('`pruneDocument` answers an empty document', limitTimeout, async ({ bench }) => {
		await bench('pruneDocument — the limit fixture, one cold call', {}, () => {
			const [pruned, derivations] = pruneDocument(document, (node) => [node])
			expect(pruned.children).toHaveLength(0)
			expect(derivations.size).toBe(0)
		}).run(coldOptions)
	})

	it('`sanitize` answers an empty document', limitTimeout, async ({ bench }) => {
		await bench('HTML.sanitize — the limit fixture, one cold call', {}, () => {
			expect(page.sanitize().document.children).toHaveLength(0)
		}).run(coldOptions)
	})

	it('`distill` answers an empty document', limitTimeout, async ({ bench }) => {
		await bench('HTML.distill — the limit fixture, one cold call', {}, () => {
			expect(page.distill().document.children).toHaveLength(0)
		}).run(coldOptions)
	})
})

describe('`span` past the host `Set` limit', () => {
	it(
		'answers `undefined` for every node of a stage that holds more containers than the host holds',
		limitTimeout,
		async ({ bench }) => {
			const page = new HTML('<p>x</p>')
			const text = page.find(isTextNode)
			const grown = page.map((node) =>
				node.category === 'document'
					? {
							category: 'document',
							children: [
								...Array.from({ length: limitCount }, (): HTMLNode => ({
									category: 'element',
									name: 'i',
									attributes: [],
									children: [],
								})),
								...node.children,
							],
						}
					: node,
			)
			// A prefix answer would resolve the rebuilt document, which the walk yields before the refusal.
			expect(page.span(page.document)).toEqual({ start: 0, end: 8 })
			await bench('HTML.span — the grown stage, one cold call', {}, () => {
				expect(text).toBeDefined()
				expect(grown.span(text ?? grown.document)).toBeUndefined()
				expect(grown.span(grown.document)).toBeUndefined()
			}).run(coldOptions)
		},
	)
})
