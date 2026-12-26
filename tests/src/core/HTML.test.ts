import type {
	ElementNode,
	HTMLDistillOptions,
	HTMLDocument,
	HTMLHandlerMap,
	HTMLNode,
	HTMLSanitizeOptions,
	TextNode,
} from '@src/core'
import { isDeepStrictEqual } from 'node:util'
import {
	BLOCK_ELEMENTS,
	BOILERPLATE_ELEMENTS,
	CONTENT_ELEMENTS,
	HTML,
	MAX_DEPTH,
	METADATA_ELEMENTS,
	SAFE_ATTRIBUTES,
	SAFE_ELEMENTS,
	SAFE_URL_SCHEMES,
	UNSAFE_ELEMENTS,
	URL_ATTRIBUTES,
	isElementNode,
	isHTMLDocument,
	isTextNode,
	matchesEmptyElement,
	normalizeSource,
	parseDocument,
	renderHTML,
	renderText,
} from '@src/core'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { collectStream } from '@orkestrel/test'
import {
	buildCountedHTMLDocument,
	buildDeepHTMLDocument,
	buildEncodedHTMLSchemeCorpus,
	buildHTMLCensusSources,
	buildHTMLEntityURLCorpus,
	buildHTMLImpliedSources,
	buildHTMLPageInput,
	buildHTMLRoundtripCorpus,
	buildHTMLSanitizerCorpus,
	buildHostileHTMLAllowlists,
	buildShadowedHTMLAllowlist,
	buildNestedHTMLDocument,
	buildNestedHTMLSource,
	defineShiftingHTMLValue,
	distillBaselineHTML,
	hasAdjacentHTMLText,
	mutateHTMLPolicyCollections,
	parseBaselineHandle,
	readHTMLSpans,
	restoreHTMLPolicyCollections,
	sanitizeBaselineHTML,
	TEST_SEED,
	throwHostileHTMLAccess,
} from '../../setup.js'

// The HTML CLASS - the handle around a parsed HTMLDocument: construction, the one traversal
// its queries share, the copy-on-write rewrite, the total fold, the backpressured stream, and
// the two document-shaping engines. Parser recovery and renderer output have their own
// mirrored suites (parsers.test.ts / helpers.test.ts); the parses here are vehicles.

const COUNT_HANDLERS = Object.freeze<HTMLHandlerMap<number>>({
	document: (_node, children) => 1 + children.reduce((total, count) => total + count, 0),
	element: (_node, children) => 1 + children.reduce((total, count) => total + count, 0),
	text: () => 1,
	comment: () => 1,
	doctype: () => 1,
})

const RENDER_HANDLERS = Object.freeze<HTMLHandlerMap<string>>({
	document: (_node, children) => children.join(''),
	element: (node, children) => `<${node.name}>${children.join('')}</${node.name}>`,
	text: (node) => node.value,
	comment: () => '',
	doctype: () => '',
})

describe('HTML - construction', () => {
	it('parses an HTML string into the document tree', () => {
		const page = new HTML('<h1>Title</h1><p>Body</p>')
		expect(page.document.category).toBe('document')
		expect(
			page.document.children.map((node) => (node.category === 'element' ? node.name : '')),
		).toEqual(['h1', 'p'])
	})

	it('adopts an existing document by reference', () => {
		const document: HTMLDocument = { category: 'document', children: [] }
		expect(new HTML(document).document).toBe(document)
	})

	it('produces an empty root for an empty string', () => {
		expect(new HTML('').document).toEqual({ category: 'document', children: [] })
	})

	it('recovers from malformed markup without throwing', () => {
		expect(() => new HTML('<p>a<<b</p></unknown>')).not.toThrow()
	})
})

describe('HTML - document', () => {
	it('returns the stored root, stable across repeated access', () => {
		const page = new HTML('<p>Body</p>')
		expect(page.document).toBe(page.document)
		expect(isHTMLDocument(page.document)).toBe(true)
	})
})

describe('HTML - span', () => {
	it('reports original-input slices for every parsed node category', () => {
		const source = '<!DOCTYPE html>\r\n𝕏<p>A\r\nB</p><!--note-->'
		const page = new HTML(source)
		const slices = [...page.walk()].map((node) => {
			const span = page.span(node)
			if (span === undefined) throw new Error('expected parsed provenance')
			return normalizeSource(source.slice(span.start, span.end))[0]
		})
		expect(slices).toEqual([
			'<!DOCTYPE html>\n𝕏<p>A\nB</p><!--note-->',
			'<!DOCTYPE html>',
			'\n𝕏',
			'<p>A\nB</p>',
			'A\nB',
			'<!--note-->',
		])
	})

	it('reports original offsets after collapsed CRLF pairs and astral code units', () => {
		const source = '𝕏\r\n<p>x</p>'
		const page = new HTML(source)
		const paragraph = page.find((node) => node.category === 'element' && node.name === 'p')
		if (paragraph === undefined) throw new Error('expected paragraph')
		expect(page.span(paragraph)).toEqual({ start: 4, end: 12 })
		expect(page.span(paragraph)?.start).not.toBe(3)
	})

	it('ends unclosed elements at EOF or the implied closer boundary', () => {
		const unfinished = new HTML('<div><p>x')
		expect(unfinished.filter(isElementNode).map((node) => unfinished.span(node))).toEqual([
			{ start: 0, end: 9 },
			{ start: 5, end: 9 },
		])

		const implied = new HTML('<p>x<div>y</div>')
		expect(implied.filter(isElementNode).map((node) => implied.span(node))).toEqual([
			{ start: 0, end: 4 },
			{ start: 4, end: 16 },
		])
	})

	it('ends every element implicitly closed through an inline element at the trigger', () => {
		const page = new HTML('<p><b>x<div>y')
		const elements = page.filter(isElementNode)
		expect(elements.map((node) => node.name)).toEqual(['p', 'b', 'div'])
		expect(elements.map((node) => page.span(node))).toEqual([
			{ start: 0, end: 7 },
			{ start: 3, end: 7 },
			{ start: 7, end: 13 },
		])
	})

	it('returns undefined for adopted, foreign, and synthesized nodes', () => {
		const adoptedDocument: HTMLDocument = {
			category: 'document',
			children: [{ category: 'text', value: 'adopted' }],
		}
		const adopted = new HTML(adoptedDocument)
		expect([...adopted.walk()].map((node) => adopted.span(node))).toEqual([undefined, undefined])

		const first = new HTML('<p>first</p>')
		const second = new HTML('<p>second</p>')
		expect(first.span(second.document)).toBeUndefined()

		const joined = new HTML('<p>A<span>B</span>C</p>').sanitize({ elements: ['p'] })
		const text = joined.find(isTextNode)
		if (text === undefined) throw new Error('expected joined text')
		expect(text.value).toBe('ABC')
		expect(joined.span(text)).toBeUndefined()
	})

	it('propagates shared, rebuilt, reparsed, and re-rooted provenance', () => {
		const source = '<!DOCTYPE html><main><pre> raw </pre><p class="x">A</p><!--note--></main>'
		const page = new HTML(source)
		const clean = page.sanitize({ comments: true })
		const cleanSlices = [...clean.walk()].map((node) => {
			const span = clean.span(node)
			if (span === undefined) throw new Error('expected sanitized provenance')
			return source.slice(span.start, span.end)
		})
		expect(cleanSlices).toEqual([
			source,
			'<!DOCTYPE html>',
			'<main><pre> raw </pre><p class="x">A</p><!--note--></main>',
			'<pre> raw </pre>',
			' raw ',
			'<p class="x">A</p>',
			'A',
			'<!--note-->',
		])
		const originalComment = page.find((node) => node.category === 'comment')
		const cleanComment = clean.find((node) => node.category === 'comment')
		if (originalComment === undefined || cleanComment === undefined) {
			throw new Error('expected comments')
		}
		expect(cleanComment).not.toBe(originalComment)
		expect(clean.span(cleanComment)).toEqual(page.span(originalComment))

		const distilled = page.distill()
		const distilledSlices = [...distilled.walk()].flatMap((node) => {
			const span = distilled.span(node)
			return span === undefined ? [] : [source.slice(span.start, span.end)]
		})
		expect(distilledSlices).toEqual([
			'<main><pre> raw </pre><p class="x">A</p><!--note--></main>',
			'<pre> raw </pre>',
			' raw ',
			'<p class="x">A</p>',
			'A',
		])
	})

	it('carries root provenance through an identity map', () => {
		const page = new HTML('<div><p>x</p></div>')
		const rewritten = page.map((node) => node)
		expect(rewritten.document).toBe(page.document)
		expect(rewritten.span(rewritten.document)).toEqual(page.span(page.document))
	})

	it('leaves a node returned for separate sources unprovenanced', () => {
		const shared: TextNode = { category: 'text', value: 'z' }
		const page = new HTML('<i>a</i><b>b</b>')
		const mapped = page.map((node) => (node.category === 'text' ? shared : node))
		expect(mapped.span(shared)).toBeUndefined()

		const existing = page.find(isTextNode)
		if (existing === undefined) throw new Error('expected text')
		const reused = page.map((node) => (node.category === 'text' ? existing : node))
		expect(reused.span(existing)).toBeUndefined()
	})

	it('keeps a rebuilt node on its own region while its sibling source is reused elsewhere', () => {
		const page = new HTML('<i>a</i><b>b</b>')
		const [first, second] = page.filter(isTextNode)
		if (first === undefined || second === undefined) throw new Error('expected two texts')
		expect(page.span(first)).toEqual({ start: 3, end: 4 })
		const replacement: TextNode = { category: 'text', value: 'A' }
		const mapped = page.map((node) =>
			node === first ? replacement : node === second ? first : node,
		)
		const rebuilt = mapped.find((node) => node.category === 'text' && node.value === 'A')
		if (rebuilt === undefined) throw new Error('expected the rebuilt node')
		expect(mapped.span(rebuilt)).toEqual({ start: 3, end: 4 })
	})
})

// P4. A derived handle records its lineage and resolves every node on its first `span` call.
describe('HTML - lazy provenance', () => {
	const sources = [
		...buildHTMLSanitizerCorpus().map((threat): readonly [string, string] => [
			`${threat.group}/${threat.name}`,
			threat.source,
		]),
		...buildHTMLCensusSources(4000),
		['page', buildHTMLPageInput()] as const,
	]
	const wide: HTMLDistillOptions = { elements: [...CONTENT_ELEMENTS, ...BLOCK_ELEMENTS, 'span'] }

	it('answers every span as the bec4eac eager derivation does on sanitized handles', () => {
		const changed = sources.flatMap(([name, source]) => {
			const handle = new HTML(source).sanitize()
			const oracle = sanitizeBaselineHTML(parseBaselineHandle(source))
			if (!isDeepStrictEqual(handle.document, oracle.document)) return [name]
			expect({ name, spans: readHTMLSpans(handle.document, (node) => handle.span(node)) }).toEqual({
				name,
				spans: readHTMLSpans(oracle.document, (node) => oracle.spans.get(node)),
			})
			return []
		})
		expect(changed).toEqual([
			'urls/control splitting a scheme reference',
			'elements/noembed body read as raw text',
			'elements/noframes body read as raw text',
			'elements/plaintext body read as raw text',
			'elements/xmp body read as raw text',
			'elements/title outside the allowlist',
			'page',
		])
	})

	it('answers every span as the bec4eac eager derivation does on distilled handles', () => {
		const changed = sources.flatMap(([name, source]) =>
			[undefined, wide].flatMap((options) => {
				const handle = new HTML(source).distill(options)
				const oracle = distillBaselineHTML(parseBaselineHandle(source), options)
				const label = `${name}${options === undefined ? '' : ' (wide)'}`
				const spans = readHTMLSpans(handle.document, (node) => handle.span(node))
				const traced = readHTMLSpans(oracle.document, (node) => oracle.spans.get(node))
				return isDeepStrictEqual([handle.document, spans], [oracle.document, traced]) ? [] : [label]
			}),
		)
		// A wide allowlist unwraps no block, so only the default pass pads the article, nesting, page, and marquee inputs.
		// The padded nesting text equals the oracle's and has no one source, so its span alone differs.
		expect(changed).toEqual([
			'urls/control splitting a scheme reference',
			'urls/control splitting a scheme reference (wide)',
			'elements/noembed body read as raw text',
			'elements/noembed body read as raw text (wide)',
			'elements/noframes body read as raw text',
			'elements/noframes body read as raw text (wide)',
			'elements/plaintext body read as raw text',
			'elements/plaintext body read as raw text (wide)',
			'elements/xmp body read as raw text',
			'elements/xmp body read as raw text (wide)',
			'elements/title outside the allowlist',
			'elements/title outside the allowlist (wide)',
			'recovery/unwrapped marquee exposing a block in a paragraph',
			'article',
			'nesting',
			'page',
		])
	})

	it('resolves no node until the first span call on a mapped, sanitized, or distilled handle', () => {
		const reads = ['map', 'sanitize', 'distill'].map((pass) => {
			const { document, reads: log } = buildCountedHTMLDocument('<p>alpha</p><p>beta</p>')
			const page = new HTML(document)
			const derived =
				pass === 'map'
					? page.map((node) => node)
					: pass === 'sanitize'
						? page.sanitize()
						: page.distill()
			const before = log.length
			derived.span(derived.document)
			return log.length - before
		})
		// One stage reads each of the two texts' categories twice; distill records five stages.
		expect(reads).toEqual([4, 4, 20])
	})
})

describe('HTML - walk', () => {
	it('yields the root first, then depth-first pre-order', () => {
		const page = new HTML('<div><p>x<strong>y</strong></p><br></div>')
		expect(
			[...page.walk()].map((node) => (node.category === 'element' ? node.name : node.category)),
		).toEqual(['document', 'div', 'p', 'text', 'strong', 'text', 'br'])
	})

	it('yields the stored root instance itself', () => {
		const page = new HTML('<p>x</p>')
		expect([...page.walk()][0]).toBe(page.document)
	})

	it('is lazy - one pull does not force the rest', () => {
		const page = new HTML('<p>x</p><p>y</p>')
		const iterator = page.walk()
		const first = iterator.next()
		expect(first.done).toBe(false)
		expect(first.value).toBe(page.document)
	})

	it('terminates cleanly on an early break', () => {
		const page = new HTML('<div><p>x</p></div>')
		const seen: string[] = []
		expect(() => {
			for (const node of page.walk()) {
				seen.push(node.category)
				if (node.category === 'element') break
			}
		}).not.toThrow()
		expect(seen).toEqual(['document', 'element'])
	})

	it('is consumable by for await, yielding the same sequence', async () => {
		const page = new HTML('<div><p>x</p></div>')
		const collected: HTMLNode[] = []
		for await (const node of page.walk()) collected.push(node)
		expect(collected).toEqual([...page.walk()])
	})
})

describe('HTML - find', () => {
	it('narrows through the type-guard overload', () => {
		const page = new HTML('<div><p>x</p></div>')
		const element = page.find(isElementNode)
		if (element === undefined) throw new Error('expected an element')
		expect(element.name).toBe('div')
		expectTypeOf(page.find(isElementNode)).toEqualTypeOf<ElementNode | undefined>()
	})

	it('accepts the boolean-predicate overload', () => {
		const page = new HTML('<div><p>x</p></div>')
		const found = page.find((node) => node.category === 'element' && node.name === 'p')
		expect(found?.category).toBe('element')
		expectTypeOf(page.find(() => true)).toEqualTypeOf<HTMLNode | undefined>()
	})

	it('returns the FIRST match in depth-first pre-order', () => {
		const page = new HTML('<div><span>nested</span></div><span>later</span>')
		const span = page.find((node) => node.category === 'element' && node.name === 'span')
		if (span?.category !== 'element') throw new Error('expected a span')
		expect(span.children[0]).toEqual({ category: 'text', value: 'nested' })
	})

	it('returns undefined when nothing matches, and can find the root itself', () => {
		const page = new HTML('plain text')
		expect(page.find(isElementNode)).toBeUndefined()
		expect(page.find(isHTMLDocument)).toBe(page.document)
	})
})

describe('HTML - filter', () => {
	it('collects every narrowed match in walk order', () => {
		const page = new HTML('<p>one</p><p>two</p>')
		expect(page.filter(isTextNode).map((node) => node.value)).toEqual(['one', 'two'])
		expectTypeOf(page.filter(isTextNode)).toEqualTypeOf<readonly TextNode[]>()
	})

	it('accepts the boolean-predicate overload and returns a fresh array per call', () => {
		const page = new HTML('<p>one</p>')
		expect(page.filter((node) => node.category === 'element')).toHaveLength(1)
		expect(page.filter(isTextNode)).not.toBe(page.filter(isTextNode))
		expectTypeOf(page.filter(() => true)).toEqualTypeOf<readonly HTMLNode[]>()
	})

	it('returns an empty array when nothing matches', () => {
		expect(new HTML('plain text').filter(isElementNode)).toEqual([])
	})
})

describe('HTML - map', () => {
	it('returns a NEW instance and leaves the original document untouched', () => {
		const page = new HTML('<p>lower</p>')
		const shouted = page.map((node) =>
			isTextNode(node) ? { category: 'text', value: node.value.toUpperCase() } : node,
		)
		expect(shouted).not.toBe(page)
		expect(page.filter(isTextNode)[0]?.value).toBe('lower')
		expect(shouted.filter(isTextNode)[0]?.value).toBe('LOWER')
	})

	it('shares the whole tree for an identity rewrite', () => {
		const page = new HTML('<div><p>x</p></div>')
		const rewritten = page.map((node) => node)
		expect(rewritten.document).toBe(page.document)
	})

	it('rewrites bottom-up - a parent sees its children already rewritten', () => {
		const page = new HTML('<p>x</p>')
		const seen: string[] = []
		page.map((node) => {
			if (node.category === 'element') {
				const child = node.children[0]
				if (child?.category === 'text') seen.push(child.value)
			}
			return node
		})
		expect(seen).toEqual(['x'])
	})

	it('chains - each rewrite applies in turn', () => {
		const page = new HTML('<p>hi</p>')
		const chained = page
			.map((node) =>
				isTextNode(node) ? { category: 'text', value: node.value.toUpperCase() } : node,
			)
			.map((node) => (isTextNode(node) ? { category: 'text', value: `${node.value}!` } : node))
		expect(chained.filter(isTextNode)[0]?.value).toBe('HI!')
	})
})

describe('HTML - reduce', () => {
	it('accumulates in depth-first pre-order', () => {
		const page = new HTML('<p>x</p>')
		expect(
			page.reduce<string[]>((categories, node) => {
				categories.push(node.category)
				return categories
			}, []),
		).toEqual(['document', 'element', 'text'])
	})

	it('counts exactly the nodes walk yields', () => {
		const page = new HTML('<div><p>x<em>y</em></p><!--c--></div>')
		expect(page.reduce((count) => count + 1, 0)).toBe([...page.walk()].length)
	})
})

describe('HTML - fold', () => {
	it('is total over every category and agrees with reduce', () => {
		const page = new HTML('<!DOCTYPE html><p>x</p><!--note-->')
		const categories = new Set(page.reduce<string[]>((seen, node) => [...seen, node.category], []))
		expect([...categories].sort()).toEqual(['comment', 'doctype', 'document', 'element', 'text'])
		expect(page.fold(COUNT_HANDLERS)).toBe(page.reduce((count) => count + 1, 0))
	})

	it('folds children before their parent, so a table can rebuild a rendering', () => {
		const page = new HTML('<h1>Hi <em>there</em></h1>')
		expect(page.fold(RENDER_HANDLERS)).toBe('<h1>Hi <em>there</em></h1>')
	})

	it('hands the innermost handler an empty child list at the depth cap', () => {
		const page = new HTML(buildDeepHTMLDocument(MAX_DEPTH + 20))
		const empties: boolean[] = []
		expect(() =>
			page.fold<number>({
				document: (_node, children) => children.length,
				element: (_node, children) => {
					empties.push(children.length === 0)
					return children.length
				},
				text: () => 1,
				comment: () => 0,
				doctype: () => 0,
			}),
		).not.toThrow()
		expect(empties).toContain(true)
	})

	it('contains rewrite failures but propagates query, reduce, and fold callback failures', () => {
		const page = new HTML('<p>x</p>')
		const handlers: HTMLHandlerMap<never> = {
			document: throwHostileHTMLAccess,
			element: throwHostileHTMLAccess,
			text: throwHostileHTMLAccess,
			comment: throwHostileHTMLAccess,
			doctype: throwHostileHTMLAccess,
		}
		expect(page.map(throwHostileHTMLAccess).document).toBe(page.document)
		expect(() => page.find(throwHostileHTMLAccess)).toThrow('hostile option access')
		expect(() => page.filter(throwHostileHTMLAccess)).toThrow('hostile option access')
		expect(() => page.reduce(throwHostileHTMLAccess, 0)).toThrow('hostile option access')
		expect(() => page.fold(handlers)).toThrow('hostile option access')
	})
})

describe('HTML - stream', () => {
	it('returns a web-standard ReadableStream over the root children', async () => {
		const page = new HTML('<h1>a</h1><p>b</p><hr>')
		expect(page.stream()).toBeInstanceOf(ReadableStream)
		expect(await collectStream(page.stream())).toEqual(page.document.children)
	})

	it('reports done after the last node, with no extra value', async () => {
		const reader = new HTML('<p>a</p>').stream().getReader()
		await reader.read()
		expect(await reader.read()).toEqual({ done: true, value: undefined })
	})

	it('is pull-based - one read yields exactly one node and leaves the rest undemanded', async () => {
		const page = new HTML('<h1>a</h1><h2>b</h2><h3>c</h3>')
		const reader = page.stream().getReader()
		const first = await reader.read()
		expect(first.done).toBe(false)
		expect(first.value).toBe(page.document.children[0])
		await reader.cancel()
		expect(await collectStream(page.stream())).toHaveLength(3)
	})

	it('cancels mid-stream and reports done afterwards', async () => {
		const reader = new HTML('<p>a</p><p>b</p>').stream().getReader()
		await reader.read()
		await expect(reader.cancel()).resolves.toBeUndefined()
		await expect(reader.read()).resolves.toEqual({ done: true, value: undefined })
	})

	it('is shallow - descendants never reach the stream', async () => {
		const page = new HTML('<div><p>deep</p></div>')
		expect(await collectStream(page.stream())).toHaveLength(1)
	})

	it('yields an empty stream for an empty document and replays independently', async () => {
		const page = new HTML('')
		expect(await collectStream(page.stream())).toEqual([])
		const other = new HTML('<p>a</p>')
		expect(await collectStream(other.stream())).toEqual(await collectStream(other.stream()))
	})

	it('pipes through a TransformStream', async () => {
		const page = new HTML('<h1>a</h1><p>b</p>')
		const names = new TransformStream<HTMLNode, string>({
			transform(node, controller) {
				controller.enqueue(node.category === 'element' ? node.name : node.category)
			},
		})
		const collected = await collectStream(page.stream().pipeThrough(names))
		expect(collected).toEqual(['h1', 'p'])
	})
})

describe('HTML - sanitize floor', () => {
	it('accepts exported arrays and caller sets for every sanitize allowlist', () => {
		expectTypeOf<HTMLSanitizeOptions['elements']>().toEqualTypeOf<
			ReadonlySet<string> | readonly string[] | undefined
		>()
		const source =
			'<p title="kept" onclick="drop()">text</p><a href="https://example.test">link</a>'
		const arrays = new HTML(source).sanitize({
			elements: SAFE_ELEMENTS,
			attributes: SAFE_ATTRIBUTES,
			schemes: SAFE_URL_SCHEMES,
		}).document
		const sets = new HTML(source).sanitize({
			elements: new Set(SAFE_ELEMENTS),
			attributes: new Set(SAFE_ATTRIBUTES),
			schemes: new Set(SAFE_URL_SCHEMES),
		}).document
		expect(arrays).toEqual(sets)
		expect(renderHTML(arrays)).toBe(
			'<p title="kept">text</p><a href="https://example.test">link</a>',
		)
	})

	it('keeps the sanitize floor beneath array and Set allowlists', () => {
		const source = '<script>drop</script><p onclick="x()">keep</p><a href="javascript:x">link</a>'
		const policies = [
			{
				elements: Object.freeze(['p', 'script']),
				attributes: Object.freeze(['onclick', 'href']),
				schemes: Object.freeze(['javascript']),
			},
			{
				elements: new Set(['p', 'script']),
				attributes: new Set(['onclick', 'href']),
				schemes: new Set(['javascript']),
			},
		]
		for (const policy of policies) {
			expect(renderHTML(new HTML(source).sanitize(policy).document)).toBe('<p>keep</p>link')
		}
	})

	it('fails closed for every throwing sanitize allowlist field and iterator shape', () => {
		const page = new HTML(
			'<script>drop</script><p onclick="x()">keep</p><a href="javascript:x">link</a>',
		)
		for (const allowlist of buildHostileHTMLAllowlists()) {
			const outputs = [
				page.sanitize({ elements: allowlist }),
				page.sanitize({ attributes: allowlist }),
				page.sanitize({ schemes: allowlist }),
			]
			for (const output of outputs) {
				expect(output.document).toEqual({ category: 'document', children: [] })
				expect(renderHTML(output.document)).toBe('')
			}
		}
	})

	it('fails closed when reading the sanitize options object or comment policy throws', () => {
		const trapped: HTMLSanitizeOptions = new Proxy({}, { get: throwHostileHTMLAccess })
		const comments: HTMLSanitizeOptions = {}
		Object.defineProperty(comments, 'comments', { get: throwHostileHTMLAccess })
		for (const options of [trapped, comments]) {
			const clean = new HTML('<script>drop</script><p onclick="x()">keep</p>').sanitize(options)
			expect(clean.document).toEqual({ category: 'document', children: [] })
			expect(renderHTML(clean.document)).toBe('')
		}
	})

	it('normalizes sanitize allowlists without consulting throwing has or size members', () => {
		const page = new HTML(
			'<script>drop</script><p onclick="x()">keep</p><a href="javascript:x">link</a>',
		)
		const allowlist = buildShadowedHTMLAllowlist()
		const outputs = [
			page.sanitize({ elements: allowlist }),
			page.sanitize({ attributes: allowlist }),
			page.sanitize({ schemes: allowlist }),
		]
		for (const output of outputs) {
			const rendered = renderHTML(output.document)
			expect(rendered).not.toContain('<script')
			expect(rendered).not.toContain('onclick')
			expect(rendered).not.toContain('javascript:')
		}
	})

	it('removes an unsafe subtree whole instead of unwrapping it', () => {
		const page = new HTML('<div>before<script>alert(1)</script><style>b{}</style>after</div>')
		expect(renderHTML(page.sanitize().document)).toBe('<div>beforeafter</div>')
	})

	it('strips every handler, styling, and namespaced attribute even when the allowlist names it', () => {
		const page = new HTML(
			'<p onclick="x()" ONMOUSEOVER="y" style="color:red" srcdoc="z" xlink:href="w" xmlns="v" title="t">a</p>',
		)
		const attributes = new Set([
			'onclick',
			'onmouseover',
			'style',
			'srcdoc',
			'xlink:href',
			'xmlns',
			'title',
		])
		expect(renderHTML(page.sanitize({ attributes }).document)).toBe('<p title="t">a</p>')
	})

	it('keeps an unsafe element unsafe even when the element allowlist names it', () => {
		const page = new HTML('<p>keep<script>alert(1)</script></p>')
		const elements = new Set(['p', 'script'])
		expect(renderHTML(page.sanitize({ elements }).document)).toBe('<p>keep</p>')
	})

	it('removes a dangerous or protocol-relative URL rather than emptying it', () => {
		const page = new HTML(
			'<a href="javascript:alert(1)">a</a><a href="//evil.test/x">b</a><a href="/safe">c</a>',
		)
		expect(renderHTML(page.sanitize().document)).toBe('<a>a</a><a>b</a><a href="/safe">c</a>')
	})

	it('refuses a hard-banned scheme even when the scheme allowlist names it', () => {
		const page = new HTML('<a href="javascript:alert(1)">a</a><a href="ftp://host/x">b</a>')
		const schemes = new Set(['javascript', 'ftp'])
		expect(renderHTML(page.sanitize({ schemes }).document)).toBe(
			'<a>a</a><a href="ftp://host/x">b</a>',
		)
	})

	it('proves each replacement allowlist cannot lower the sanitizer floor', () => {
		const page = new HTML(
			'<p title="removed" onclick="x()">keep</p><script>drop</script>' +
				'<a href="javascript:x">link</a>',
		)
		expect(renderHTML(page.sanitize({ attributes: new Set(['onclick']) }).document)).toBe(
			'<p>keep</p><a>link</a>',
		)
		expect(renderHTML(page.sanitize({ elements: new Set(['script']) }).document)).toBe('keeplink')
		expect(renderHTML(page.sanitize({ schemes: new Set(['javascript']) }).document)).toBe(
			'<p title="removed">keep</p><a>link</a>',
		)
	})

	it('keeps table-cell alignment unwidenable through Set and array attribute policies', () => {
		const source =
			'<div align="left">div</div><td align="justify">bad</td>' +
			'<th align=" LEFT ">head</th><td align="CeNtEr">cell</td>'
		for (const attributes of [new Set(['align']), ['align']]) {
			expect(renderHTML(new HTML(source).sanitize({ attributes }).document)).toBe(
				'<div>div</div><td>bad</td><th align="left">head</th><td align="center">cell</td>',
			)
		}
	})

	it('removes malformed table-cell alignment spellings', () => {
		const cases = [
			{ name: 'justify', attribute: 'align="justify"' },
			{ name: 'middle', attribute: 'align="middle"' },
			{ name: 'empty', attribute: 'align=""' },
			{ name: 'valueless', attribute: 'align' },
			{ name: 'declaration splice', attribute: 'align="left;color:red"' },
			{ name: 'compound value', attribute: 'align="left right"' },
			{ name: 'entity encoded', attribute: 'align="&lt;left&gt;"' },
			{ name: 'control splice', attribute: 'align="le\u0007ft"' },
			{ name: 'leading junk', attribute: 'align="xleft"' },
			{ name: 'trailing junk', attribute: 'align="leftx"' },
		]
		for (const alignment of cases) {
			const clean = new HTML(`<td ${alignment.attribute}>cell</td>`).sanitize().document
			expect({ name: alignment.name, html: renderHTML(clean) }).toEqual({
				name: alignment.name,
				html: '<td>cell</td>',
			})
		}
	})

	it('keeps the sanitizer floor after consumers attempt to mutate exported policy collections', () => {
		try {
			mutateHTMLPolicyCollections()
			const page = new HTML(
				'<script>alert(1)</script><p onclick="run()">text</p>' +
					'<a href="javascript:alert(2)">link</a>',
			)
			expect(Object.isFrozen(UNSAFE_ELEMENTS)).toBe(true)
			expect(Object.isFrozen(URL_ATTRIBUTES)).toBe(true)
			expect(renderHTML(page.sanitize().document)).toBe('<p>text</p><a>link</a>')
		} finally {
			restoreHTMLPolicyCollections()
		}
	})

	it('unwraps a safe element outside the allowlist and keeps its content', () => {
		const page = new HTML('<my-widget><p>kept</p></my-widget>')
		expect(renderHTML(page.sanitize().document)).toBe('<p>kept</p>')
		expect(renderHTML(page.sanitize({ elements: new Set(['div']) }).document)).toBe('kept')
	})

	it('rejoins the text that unwrapping splices together', () => {
		const clean = new HTML('<my-widget>a</my-widget>b').sanitize()
		expect(clean.document.children).toEqual([{ category: 'text', value: 'ab' }])
		expect(hasAdjacentHTMLText(clean.document)).toBe(false)
	})

	it('drops comments by default and keeps them on request', () => {
		const page = new HTML('<p>a<!--note--></p>')
		expect(renderHTML(page.sanitize().document)).toBe('<p>a</p>')
		expect(renderHTML(page.sanitize({ comments: true }).document)).toBe('<p>a<!--note--></p>')
	})

	it('neutralizes every retained-comment close variant and preserves the sanitize reparse law', () => {
		const sources = [
			'<!--x--!><script>alert(1)</script>-->',
			'<!--><script>alert(1)</script>-->',
			'<!---><script>alert(1)</script>-->',
		]
		for (const source of sources) {
			const clean = new HTML(source).sanitize({ comments: true }).document
			const rendered = renderHTML(clean)
			expect(rendered).not.toContain('--!>')
			expect(rendered).not.toContain('<!-->')
			expect(rendered).not.toContain('<!--->')
			const reparsed = parseDocument(rendered)
			expect(
				reparsed.children.some(
					(node) => node.category === 'element' && node.name.toLowerCase() === 'script',
				),
			).toBe(false)
			expect(reparsed).toEqual(clean)
			expect(new HTML(reparsed).sanitize({ comments: true }).document).toEqual(clean)
		}
	})

	it('drops hand-built close-sequence comments through sanitize and preserves the sanitize fixpoint law', () => {
		const values = ['x--><script>alert(1)</script>', 'x--!><img src=x onerror=alert(1)>']
		for (const value of values) {
			const document: HTMLDocument = {
				category: 'document',
				children: [{ category: 'comment', value }],
			}
			const clean = new HTML(document).sanitize({ comments: true }).document
			const rendered = renderHTML(clean)
			const reparsed = parseDocument(rendered)
			expect(reparsed.children.some((node) => node.category === 'element')).toBe(false)
			expect(new HTML(reparsed).sanitize({ comments: true }).document).toEqual(clean)
		}
	})

	it('keeps a doctype, which carries structure rather than risk', () => {
		const page = new HTML('<!DOCTYPE html><p>a</p>')
		expect(renderHTML(page.sanitize().document)).toBe('<!DOCTYPE html><p>a</p>')
	})

	it('canonicalizes unsafe doctype identifiers without serializing a live element', () => {
		const document: HTMLDocument = {
			category: 'document',
			children: [
				{
					category: 'doctype',
					name: 'html',
					public: '"\'><script>alert(1)</script><x "',
				},
			],
		}
		expect(renderHTML(document)).not.toContain('<script>')
		const clean = new HTML(document).sanitize().document
		const rendered = renderHTML(clean)
		expect(rendered).not.toContain('<script>')
		expect(new HTML(parseDocument(rendered)).sanitize().document).toEqual(clean)
	})

	it('fails closed when a throwing children read interrupts sanitizing', () => {
		const script: ElementNode = {
			category: 'element',
			name: 'script',
			attributes: [],
			children: [{ category: 'text', value: 'alert(1)' }],
		}
		const document: HTMLDocument = { category: 'document', children: [script] }
		const failures = [new Error('hostile children')].values()
		Object.defineProperty(document, 'children', {
			get() {
				const failure = failures.next().value
				if (failure !== undefined) throw failure
				return [script]
			},
		})
		const clean = new HTML(document).sanitize().document
		expect(renderHTML(clean)).toBe('')
		expect(JSON.stringify(clean)).not.toContain('script')
	})

	it('strips hidden and aria-hidden, the evidence distill therefore reads before sanitizing', () => {
		const page = new HTML('<p hidden aria-hidden="true">a</p>')
		expect(renderHTML(page.sanitize().document)).toBe('<p>a</p>')
	})

	it('keeps an image description and loses its download', () => {
		const page = new HTML('<img alt="a portrait" src="/photo.png" width="4">')
		expect(renderHTML(page.sanitize().document)).toBe('<img alt="a portrait" width="4">')
	})

	// D2. A quoted close tag ends a raw body, and the markup after it is live, so the floor reads it.
	it.for([
		['iframe', '<img>"&gt;r'],
		['noembed', '<img>"&gt;r'],
		['noframes', '<img>"&gt;r'],
		['plaintext', ''],
		['xmp', '<img>"&gt;r'],
	] as const)('removes %s whole under an allowlist that names it', ([name, tail]) => {
		const elements = [...SAFE_ELEMENTS, name]
		const outputs = [
			`<${name}><img src=x onerror=alert(1)></${name}>`,
			`<${name}><a title="</${name}><img src=x onerror=alert(1)>">r</a></${name}>`,
		].map((source) => renderHTML(new HTML(source).sanitize({ elements }).document))
		expect(outputs).toEqual(['', tail])
	})

	it('strips the handler of the markup after a quoted close tag of a raw element', () => {
		const page = new HTML('<xmp><a title="</xmp><img src=x onerror=alert(1)>">r</a></xmp>')
		const output = renderHTML(page.sanitize({ elements: ['xmp', 'a', 'img'] }).document)
		expect(output).toBe('<img>"&gt;r')
		expect(output).not.toContain('onerror')
	})

	// Q3. A metadata element carries no body content, so unwrapping it would invent body text.
	it('removes a metadata element the allowlist does not name, children included', () => {
		const page = new HTML('<html><head><title>Weekly</title></head><body><p>B</p></body></html>')
		expect(renderHTML(page.sanitize().document)).toBe('<p>B</p>')
		const elements = [...SAFE_ELEMENTS, 'title']
		expect(renderHTML(page.sanitize({ elements }).document)).toBe('<title>Weekly</title><p>B</p>')
		const outputs = METADATA_ELEMENTS.map((name) => {
			const document: HTMLDocument = {
				category: 'document',
				children: [
					{
						category: 'element',
						name,
						attributes: [],
						children: [{ category: 'text', value: 'Weekly' }],
					},
					{
						category: 'element',
						name: 'p',
						attributes: [],
						children: [{ category: 'text', value: 'B' }],
					},
				],
			}
			return renderHTML(new HTML(document).sanitize().document)
		})
		expect(outputs).toEqual(METADATA_ELEMENTS.map(() => '<p>B</p>'))
	})

	// F1. A legacy void metadata element holds no children, so its whole removal keeps what follows.
	it('keeps the content after a legacy void element it removes whole', () => {
		const sources = ['basefont face="Arial"', 'bgsound src="ding.wav"'].map(
			(tag) => `<body><${tag}><p>Hello</p><p>World</p></body>`,
		)
		expect(sources.map((source) => renderHTML(new HTML(source).sanitize().document))).toEqual([
			'<p>Hello</p><p>World</p>',
			'<p>Hello</p><p>World</p>',
		])
	})

	// D7. Only ASCII letters fold, so a Kelvin sign never matches the allowlisted `kind`.
	it('folds attribute names through lowercaseASCII and refuses a colon under any allowlist', () => {
		const document: HTMLDocument = {
			category: 'document',
			children: [
				{
					category: 'element',
					name: 'p',
					attributes: [
						{ name: 'Kind', value: 'kelvin' },
						{ name: 'xlink:title', value: 'colon' },
						{ name: 'TITLE', value: 'ascii' },
					],
					children: [{ category: 'text', value: 'x' }],
				},
			],
		}
		const attributes = ['kind', 'xlink:title', 'title']
		expect(renderHTML(new HTML(document).sanitize({ attributes }).document)).toBe(
			'<p title="ascii">x</p>',
		)
	})

	// D8. A control inside a character reference hides it from one decode pass but not the next.
	it('settles a URL whose control splits a character reference in one sanitize', () => {
		const once = new HTML(
			'<a href="&am\tp;x">one</a><a href="javascript&\tcolon;alert(1)">two</a>',
		).sanitize().document
		expect(renderHTML(once)).toBe('<a href="&amp;amp;x">one</a><a>two</a>')
		expect(new HTML(once).sanitize().document).toEqual(once)
	})
})

describe('HTML - inert checkbox', () => {
	it.for([
		['<input type=checkbox type=text>', '<input type="checkbox" disabled>'],
		['<input type=text type=checkbox>', ''],
		['<INPUT TYPE=CheckBox ONCLICK=x>', '<input type="checkbox" disabled>'],
		[
			'<input type="checkbox" formaction="javascript:x" form=f name=n>',
			'<input type="checkbox" disabled>',
		],
		['<input/type=checkbox/checked/onfocus=x autofocus>', ''],
		[
			'<input/type="checkbox"/checked/onfocus=x autofocus>',
			'<input type="checkbox" checked disabled>',
		],
		['<svg><input type=checkbox></svg>', ''],
		['<math><mi><input type=checkbox></mi></math>', ''],
		['<form><input type=checkbox></form>', ''],
		['<button><input type=checkbox></button>', ''],
		['<template><input type=checkbox></template>', ''],
		['<title><input type=checkbox></title>', ''],
		['<input type="&#99;heckbox" checked="false">', '<input type="checkbox" checked disabled>'],
		['<input type="checkbox&#0;">', ''],
		['<input type="checkbox\t">', ''],
		['<input =type=checkbox>', ''],
		['<input type="checkbox"><script>x()</script>', '<input type="checkbox" disabled>'],
		['a<input type=checkbox>b</input>c', 'a<input type="checkbox" disabled>bc'],
	] as const)('sanitizes %s to its inert form or to nothing', ([source, output]) => {
		const options: HTMLSanitizeOptions = {
			elements: [...SAFE_ELEMENTS, ...UNSAFE_ELEMENTS],
			attributes: ['type', 'name', 'form', 'formaction', 'onclick', 'onfocus', 'autofocus'],
			schemes: ['javascript'],
		}
		const clean = new HTML(source).sanitize(options).document
		const rendered = renderHTML(clean)
		expect(rendered).toBe(output)
		const reparsed = parseDocument(rendered)
		expect(reparsed).toEqual(clean)
		expect(new HTML(clean).sanitize(options).document).toEqual(clean)
		expect(new HTML(reparsed).sanitize(options).document).toEqual(clean)
	})

	it('returns a written task item byte for byte', () => {
		const source =
			'<ul><li><input type="checkbox" checked disabled> Weigh</li>' +
			'<li><input type="checkbox" disabled> Mix</li></ul>'
		const elements = [...SAFE_ELEMENTS, 'input']
		expect(renderHTML(new HTML(source).sanitize({ elements }).document)).toBe(source)
		expect(renderHTML(new HTML(source).sanitize().document)).toBe(
			'<ul><li> Weigh</li><li> Mix</li></ul>',
		)
	})

	it('removes every checkbox from a distilled document, even one its content set names', () => {
		const page = new HTML('<p>a<input type="checkbox" checked>b</p>')
		const elements = [...CONTENT_ELEMENTS, 'input']
		expect(renderHTML(page.distill({ elements }).document)).toBe('<p>ab</p>')
		expect(renderHTML(page.sanitize({ elements }).distill({ elements }).document)).toBe('<p>ab</p>')
	})

	it('lifts the floor for no other element an allowlist names beside input', () => {
		const elements = [...SAFE_ELEMENTS, ...UNSAFE_ELEMENTS]
		const outputs = UNSAFE_ELEMENTS.map((name) => {
			const element: ElementNode = {
				category: 'element',
				name,
				attributes: [{ name: 'type', value: 'checkbox' }],
				children: [{ category: 'text', value: 'body' }],
			}
			const document: HTMLDocument = { category: 'document', children: [element] }
			return [name, renderHTML(new HTML(document).sanitize({ elements }).document)]
		}).filter(([, output]) => output !== '')
		expect(outputs).toEqual([['input', '<input type="checkbox" disabled>']])
	})

	it('builds a hand-built checkbox with no child, no written value, and no shared node', () => {
		const source: ElementNode = {
			category: 'element',
			name: 'INPUT',
			attributes: [
				{ name: 'STYLE', value: 'color:red' },
				{ name: 'Checked', value: 'x"><script>' },
				{ name: 'TYPE', value: 'CHECKBOX' },
				{ name: 'type', value: 'image' },
				{ name: 'disabled', value: 'x' },
			],
			children: [{ category: 'element', name: 'p', attributes: [], children: [] }],
		}
		const document: HTMLDocument = {
			category: 'document',
			children: [source, { ...source, attributes: [...source.attributes] }],
		}
		const clean = new HTML(document).sanitize({ elements: ['input', 'p'] }).document
		const built = {
			category: 'element',
			name: 'input',
			attributes: [{ name: 'type', value: 'checkbox' }, { name: 'checked' }, { name: 'disabled' }],
			children: [],
		}
		expect(clean.children).toStrictEqual([built, built])
		expect(clean.children[0]).not.toBe(clean.children[1])
		expect(isHTMLDocument(clean)).toBe(true)
	})

	it('folds a checked name through lowercaseASCII, as a browser does', () => {
		const outputs = ['CHECKED', 'chec\u212Aed'].map((name) => {
			const document: HTMLDocument = {
				category: 'document',
				children: [
					{
						category: 'element',
						name: 'input',
						attributes: [{ name: 'type', value: 'checkbox' }, { name }],
						children: [],
					},
				],
			}
			return renderHTML(new HTML(document).sanitize({ elements: ['input'] }).document)
		})
		expect(outputs).toEqual([
			'<input type="checkbox" checked disabled>',
			'<input type="checkbox" disabled>',
		])
	})

	it('reads a shifting type one time and writes none of its answers', () => {
		const outputs = [
			['checkbox', 'image'],
			['image', 'checkbox'],
		].flatMap((answers) =>
			[false, true].map((proxied) => {
				const reads: string[] = []
				const attribute = defineShiftingHTMLValue(
					{ name: 'type', value: '' },
					'value',
					answers,
					reads,
				)
				const document: HTMLDocument = {
					category: 'document',
					children: [
						{
							category: 'element',
							name: 'input',
							attributes: [proxied ? new Proxy(attribute, {}) : attribute],
							children: [],
						},
					],
				}
				const clean = new HTML(document).sanitize({ elements: ['input'], attributes: ['type'] })
				return [renderHTML(clean.document), reads]
			}),
		)
		expect(outputs).toEqual([
			['<input type="checkbox" disabled>', ['checkbox']],
			['<input type="checkbox" disabled>', ['checkbox']],
			['', ['image']],
			['', ['image']],
		])
	})

	it('keeps no element whose shifting name reads as input under an allowlist without input', () => {
		const outputs = [
			['script', 'input'],
			['input', 'script'],
		].map((answers) => {
			const element: ElementNode = {
				category: 'element',
				name: 'input',
				attributes: [{ name: 'type', value: 'checkbox' }],
				children: [],
			}
			const document: HTMLDocument = {
				category: 'document',
				children: [defineShiftingHTMLValue(element, 'name', answers, [])],
			}
			return new HTML(document).sanitize({ elements: ['script', 'p'] }).document.children
		})
		expect(outputs).toEqual([[], []])
	})

	it('contains a throwing attribute read in the one element that holds it', () => {
		const type = { name: 'type', value: 'checkbox' }
		const trapped = Object.defineProperty({ name: '' }, 'name', { get: throwHostileHTMLAccess })
		const outputs = [
			[trapped, type],
			[type, trapped],
			[Object.defineProperty({ ...type }, 'value', { get: throwHostileHTMLAccess })],
		].map((attributes) => {
			const document: HTMLDocument = {
				category: 'document',
				children: [
					{ category: 'element', name: 'input', attributes, children: [] },
					{ category: 'text', value: 'kept' },
				],
			}
			return renderHTML(new HTML(document).sanitize({ elements: ['input'] }).document)
		})
		expect(outputs).toEqual(['kept', '<input type="checkbox" disabled>kept', 'kept'])
	})

	it('keeps the exception unchanged after consumers attempt to mutate exported policy collections', () => {
		try {
			mutateHTMLPolicyCollections()
			const page = new HTML('<input type="checkbox" name="n"><input type="text"><p>a</p>')
			const elements = ['input', 'p']
			expect(renderHTML(page.sanitize({ elements }).document)).toBe(
				'<input type="checkbox" disabled><p>a</p>',
			)
			expect(renderHTML(page.sanitize().document)).toBe('<p>a</p>')
		} finally {
			restoreHTMLPolicyCollections()
		}
	})

	it('answers a kept checkbox with the region of the tag it was built from', () => {
		const clean = new HTML('<p>a<input type="checkbox" name="n">b</p>').sanitize({
			elements: ['p', 'input'],
		})
		const box = clean.filter(isElementNode).find((element) => element.name === 'input')
		expect(box === undefined ? undefined : clean.span(box)).toEqual({ start: 4, end: 36 })
	})

	it('keeps a checkbox at level MAX_DEPTH and drops one past it', () => {
		const input: ElementNode = {
			category: 'element',
			name: 'input',
			attributes: [{ name: 'type', value: 'checkbox' }],
			children: [{ category: 'text', value: 'dropped' }],
		}
		const outputs = [MAX_DEPTH - 1, MAX_DEPTH].map((depth) => {
			const page = new HTML(buildNestedHTMLDocument(depth, [input]))
			return renderHTML(page.sanitize({ elements: ['input'] }).document)
		})
		expect(outputs).toEqual(['<input type="checkbox" disabled>', ''])
	})
})

describe('HTML - sanitize laws', () => {
	it('returns a NEW instance and never mutates the original', () => {
		const page = new HTML('<p onclick="x()">a</p>')
		const before = renderHTML(page.document)
		const clean = page.sanitize()
		expect(clean).not.toBe(page)
		expect(clean.document).not.toBe(page.document)
		expect(renderHTML(page.document)).toBe(before)
	})

	// D9. Unwrapping can expose a block to an implied close, so the reparse law reads one reparse.
	it('is a fixpoint on its own output, and the reparse of that output is a fixpoint of sanitize and of the roundtrip', () => {
		const documents = [
			...buildHTMLRoundtripCorpus(),
			...buildHTMLImpliedSources(400, TEST_SEED).map((source) => parseDocument(source)),
		]
		const failures = documents.flatMap((document) => {
			const once = new HTML(document).sanitize().document
			const reparsed = parseDocument(renderHTML(once))
			const laws = [
				isDeepStrictEqual(new HTML(once).sanitize().document, once),
				isDeepStrictEqual(new HTML(reparsed).sanitize().document, reparsed),
				isDeepStrictEqual(parseDocument(renderHTML(reparsed)), reparsed),
			]
			return laws.every(Boolean) ? [] : [{ source: renderHTML(document), laws }]
		})
		expect(documents.length).toBeGreaterThan(400)
		expect(failures).toEqual([])
	})

	it('reparses the D9 inputs to a document sanitize and the roundtrip keep', () => {
		const sources = [
			'<p><marquee><div>x</div></marquee></p>',
			'<ul><li>a<center><li>b</li></center></li></ul>',
			'<p>a<html><p>b</p></html></p>',
		]
		const readings = sources.map((source) => {
			const once = new HTML(source).sanitize().document
			const reparsed = parseDocument(renderHTML(once))
			return [
				renderHTML(once),
				renderHTML(reparsed),
				isDeepStrictEqual(new HTML(once).sanitize().document, once),
				isDeepStrictEqual(new HTML(reparsed).sanitize().document, reparsed),
				isDeepStrictEqual(parseDocument(renderHTML(reparsed)), reparsed),
			]
		})
		expect(readings).toEqual([
			['<p><div>x</div></p>', '<p></p><div>x</div>', true, true, true],
			['<ul><li>a<li>b</li></li></ul>', '<ul><li>a</li><li>b</li></ul>', true, true, true],
			['<p>a<p>b</p></p>', '<p>a</p><p>b</p>', true, true, true],
		])
	})

	it('keeps normalized cell alignment byte-identical through sanitize, render, and reparse', () => {
		const page = new HTML(
			'<table><thead><tr><th align=" RIGHT ">Head</th></tr></thead>' +
				'<tbody><tr><td align="left">Cell</td></tr></tbody></table>',
		)
		const once = page.sanitize().document
		const rendered =
			'<table><thead><tr><th align="right">Head</th></tr></thead>' +
			'<tbody><tr><td align="left">Cell</td></tr></tbody></table>'
		expect(renderHTML(once)).toBe(rendered)
		expect(new HTML(once).sanitize().document).toEqual(once)
		expect(renderHTML(new HTML(rendered).sanitize().document)).toBe(rendered)
		expect(new HTML(parseDocument(rendered)).sanitize().document).toEqual(once)
	})

	it('leaves an already-safe document identical', () => {
		const page = new HTML('<main><h1>Title</h1><p>Body <a href="/x">link</a></p></main>')
		expect(page.sanitize().document).toEqual(page.document)
	})

	it('stays total over an untrusted deep and a cyclic adopted AST', () => {
		const deep = new HTML(buildDeepHTMLDocument(MAX_DEPTH + 200))
		expect(() => deep.sanitize()).not.toThrow()
		const children: HTMLNode[] = []
		const element: ElementNode = { category: 'element', name: 'div', attributes: [], children }
		children.push(element)
		const cyclic = new HTML({ category: 'document', children: [element] })
		expect(() => cyclic.sanitize()).not.toThrow()
	})

	it('rejects a doubly encoded scheme in a hand-built AST', () => {
		const document: HTMLDocument = {
			category: 'document',
			children: [
				{
					category: 'element',
					name: 'a',
					attributes: [{ name: 'href', value: '&amp;#106;avascript:x' }],
					children: [{ category: 'text', value: 'link' }],
				},
			],
		}
		const clean = new HTML(document).sanitize().document
		expect(renderHTML(clean)).toBe('<a>link</a>')
		expect(new HTML(parseDocument(renderHTML(clean))).sanitize().document).toEqual(clean)
	})

	it('records named-entity URL strengthening in both the AST and rendered output', () => {
		for (const threat of buildHTMLEntityURLCorpus()) {
			const clean = new HTML(`<a href="${threat.source}">link</a>`).sanitize().document
			const attributes = threat.value === undefined ? [] : [{ name: 'href', value: threat.value }]
			const expected: HTMLDocument = {
				category: 'document',
				children: [
					{
						category: 'element',
						name: 'a',
						attributes,
						children: [{ category: 'text', value: 'link' }],
					},
				],
			}
			const html = threat.value === undefined ? '<a>link</a>' : `<a href="${threat.value}">link</a>`
			expect({ name: threat.name, document: clean }).toEqual({
				name: threat.name,
				document: expected,
			})
			expect({ name: threat.name, html: renderHTML(clean) }).toEqual({
				name: threat.name,
				html,
			})
		}
	})

	it('preserves the sanitize reparse fixpoint across encoded-scheme families', () => {
		for (const value of buildEncodedHTMLSchemeCorpus()) {
			const document: HTMLDocument = {
				category: 'document',
				children: [
					{
						category: 'element',
						name: 'a',
						attributes: [{ name: 'href', value }],
						children: [{ category: 'text', value: 'link' }],
					},
				],
			}
			const clean = new HTML(document).sanitize().document
			expect(JSON.stringify(clean)).not.toContain('"name":"href"')
			expect(new HTML(parseDocument(renderHTML(clean))).sanitize().document).toEqual(clean)
		}
	})
})

describe('HTML - untrusted sanitizer corpus', () => {
	it('removes every dangerous construct from both the AST and rendered HTML', () => {
		for (const threat of buildHTMLSanitizerCorpus()) {
			const clean = new HTML(threat.source).sanitize().document
			const ast = JSON.stringify(clean).toLowerCase()
			const html = renderHTML(clean).toLowerCase()
			for (const token of threat.ast) {
				expect({
					group: threat.group,
					name: threat.name,
					token,
					present: ast.includes(token),
				}).toEqual({ group: threat.group, name: threat.name, token, present: false })
			}
			for (const token of threat.html) {
				expect({
					group: threat.group,
					name: threat.name,
					token,
					present: html.includes(token),
				}).toEqual({ group: threat.group, name: threat.name, token, present: false })
			}
		}
	})

	it('keeps the full corpus at the sanitize fixpoint and its reparse at the sanitize and roundtrip fixpoints', () => {
		for (const threat of buildHTMLSanitizerCorpus()) {
			const once = new HTML(threat.source).sanitize().document
			const reparsed = parseDocument(renderHTML(once))
			expect({ name: threat.name, document: new HTML(once).sanitize().document }).toEqual({
				name: threat.name,
				document: once,
			})
			expect({ name: threat.name, document: new HTML(reparsed).sanitize().document }).toEqual({
				name: threat.name,
				document: reparsed,
			})
			expect({ name: threat.name, document: parseDocument(renderHTML(reparsed)) }).toEqual({
				name: threat.name,
				document: reparsed,
			})
		}
	})

	it('removes a dangerous link through the distilled path and leaves look-alike text inert', () => {
		const distilled = new HTML(
			'<p>[x](javascript:alert(1)) <a href="javascript:alert(2)">linked</a></p>',
		).distill()
		// The anchor loses its destination; the bracketed text that merely LOOKS like a link
		// is character data, so it survives verbatim rather than being rewritten or trusted.
		expect(renderHTML(distilled.document)).toBe('<p>[x](javascript:alert(1)) <a>linked</a></p>')
		expect(renderText(distilled.document)).toBe('[x](javascript:alert(1)) linked')
	})
})

describe('HTML - distill', () => {
	it('accepts exported arrays and caller sets for both distill allowlists', () => {
		expectTypeOf<HTMLDistillOptions['elements']>().toEqualTypeOf<
			ReadonlySet<string> | readonly string[] | undefined
		>()
		expectTypeOf<HTMLDistillOptions['boilerplate']>().toEqualTypeOf<
			ReadonlySet<string> | readonly string[] | undefined
		>()
		const source = '<nav>skip</nav><main><h1>Title</h1><p>Body</p></main>'
		const arrays = new HTML(source).distill({
			elements: CONTENT_ELEMENTS,
			boilerplate: BOILERPLATE_ELEMENTS,
		}).document
		const sets = new HTML(source).distill({
			elements: new Set(CONTENT_ELEMENTS),
			boilerplate: new Set(BOILERPLATE_ELEMENTS),
		}).document
		expect(arrays).toEqual(sets)
		expect(renderHTML(arrays)).toBe('<h1>Title</h1><p>Body</p>')
	})

	it('fails closed for every throwing distill allowlist field and iterator shape', () => {
		const page = new HTML(
			'<nav>noise</nav><main><script>drop</script><p onclick="x()">keep</p></main>',
		)
		for (const allowlist of buildHostileHTMLAllowlists()) {
			const outputs = [
				page.distill({ elements: allowlist }),
				page.distill({ boilerplate: allowlist }),
			]
			for (const output of outputs) {
				expect(output.document).toEqual({ category: 'document', children: [] })
				expect(renderHTML(output.document)).toBe('')
			}
		}
	})

	it('fails closed when reading the distill options object or base policy throws', () => {
		const trapped: HTMLDistillOptions = new Proxy({}, { get: throwHostileHTMLAccess })
		const base: HTMLDistillOptions = {}
		Object.defineProperty(base, 'base', { get: throwHostileHTMLAccess })
		for (const options of [trapped, base]) {
			const distilled = new HTML('<main><script>drop</script><p>keep</p></main>').distill(options)
			expect(distilled.document).toEqual({ category: 'document', children: [] })
			expect(renderHTML(distilled.document)).toBe('')
		}
	})

	it('normalizes distill allowlists without consulting throwing has or size members', () => {
		const page = new HTML(
			'<nav>noise</nav><main><script>drop</script><p onclick="x()">keep</p></main>',
		)
		const allowlist = buildShadowedHTMLAllowlist()
		const outputs = [
			page.distill({ elements: allowlist }),
			page.distill({ boilerplate: allowlist }),
		]
		for (const output of outputs) {
			const rendered = renderHTML(output.document)
			expect(rendered).not.toContain('<script')
			expect(rendered).not.toContain('onclick')
		}
	})

	it('reduces a whole page to its article content', () => {
		const page = new HTML(buildHTMLPageInput())
		expect(renderHTML(page.distill().document)).toBe(
			' <h1> Title here </h1> <p>Body <b>bold</b> <a href="page">link</a></p> ' +
				'<pre><code class="language-ts">const x  =  1</code></pre> ',
		)
	})

	it('projects that content to structural plain text, losing what text cannot carry', () => {
		const page = new HTML(buildHTMLPageInput())
		// The flat projection: heading level, link destination, and code fence are all gone,
		// which is why `distill` returns a handle and rendering stays a separate choice.
		expect(renderText(page.distill().document)).toBe('Title here\nBody bold link\nconst x  =  1')
	})

	it('resolves relative URLs against a base', () => {
		const page = new HTML(buildHTMLPageInput())
		const distilled = page.distill({ base: 'https://example.test/docs/index.html' })
		expect(renderHTML(distilled.document)).toContain('href="https://example.test/docs/page"')
	})

	it('drops a boilerplate region whole, with the content inside it', () => {
		const page = new HTML('<nav><p>menu</p></nav><p>body</p>')
		expect(renderHTML(page.distill().document)).toBe('<p>body</p>')
	})

	it('drops the regions the boilerplate option names instead of the defaults', () => {
		const page = new HTML('<section><p>chrome</p></section><nav><p>menu</p></nav>')
		const boilerplate = new Set(['section'])
		expect(renderHTML(page.distill({ boilerplate }).document)).toBe(' <p>menu</p> ')
		expect(renderHTML(page.distill().document)).toBe(' <p>chrome</p> ')
	})

	it('drops an author-hidden element even though sanitizing would erase the evidence', () => {
		const page = new HTML('<p hidden>gone</p><p aria-hidden="TRUE">gone</p><p>kept</p>')
		expect(renderHTML(page.distill().document)).toBe('<p>kept</p>')
	})

	it('re-roots at the single main, then at the single article', () => {
		const main = new HTML('<p>outside</p><main><p>inside</p></main>')
		expect(renderHTML(main.distill().document)).toBe('<p>inside</p>')
		const article = new HTML('<p>outside</p><div><article><p>inside</p></article></div>')
		expect(renderHTML(article.distill().document)).toBe('<p>inside</p>')
	})

	it('keeps the whole document when the region is absent or ambiguous', () => {
		const page = new HTML('<main><p>one</p></main><main><p>two</p></main>')
		expect(renderHTML(page.distill().document)).toBe(' <p>one</p> <p>two</p> ')
	})

	it('unwraps everything outside the content set and honors a narrower set', () => {
		const page = new HTML('<main><p>a</p><ul><li>b</li></ul></main>')
		expect(renderHTML(page.distill().document)).toBe('<p>a</p><ul><li>b</li></ul>')
		expect(renderHTML(page.distill({ elements: new Set(['p']) }).document)).toBe('<p>a</p> b ')
	})

	it('collapses an attribute-free element wrapping only its own kind', () => {
		const page = new HTML('<main><strong><strong>x</strong></strong></main>')
		expect(renderHTML(page.distill().document)).toBe('<strong>x</strong>')
	})

	it('never broadens wrapper collapse beyond attribute-free same-name single children', () => {
		const page = new HTML(
			'<main><strong class="outer"><strong>x</strong></strong>' +
				'<strong><em>y</em></strong></main>',
		)
		expect(renderHTML(page.distill().document)).toBe(
			'<strong class="outer"><strong>x</strong></strong><strong><em>y</em></strong>',
		)
	})

	it('collapses whitespace outside pre and code and preserves it inside', () => {
		const page = new HTML('<main><p>a   b</p><pre><code>a   b</code></pre></main>')
		expect(renderHTML(page.distill().document)).toBe('<p>a b</p><pre><code>a   b</code></pre>')
	})

	it('drops an empty non-void element and keeps a void one', () => {
		const page = new HTML('<main><p></p><p>x</p><br><img alt="a"></main>')
		const empty = page.find(
			(node): node is ElementNode =>
				node.category === 'element' && node.name === 'p' && node.children.length === 0,
		)
		if (empty === undefined) throw new Error('expected empty paragraph')
		expect(matchesEmptyElement(empty)).toBe(true)
		expect(renderHTML(page.distill().document)).toBe('<p>x</p><br><img alt="a">')
	})

	it('sanitizes before extracting, so no unsafe content survives the pass', () => {
		const page = new HTML('<main><p onclick="x()">a<script>bad</script></p></main>')
		expect(renderHTML(page.distill().document)).toBe('<p>a</p>')
	})

	it('prunes regions before sanitizing and extracting the sole surviving content region', () => {
		const page = new HTML(
			'<nav><main><p>noise</p></main></nav>' +
				'<main hidden><p>hidden</p></main><article><p>kept</p></article>',
		)
		expect(renderHTML(page.distill().document)).toBe('<p>kept</p>')
	})

	it('is idempotent on its own output', () => {
		const page = new HTML(buildHTMLPageInput())
		const options = { base: 'https://example.test/docs/index.html' }
		const once = page.distill(options).document
		expect(new HTML(once).distill(options).document).toEqual(once)
	})

	it('drops a doctype, which is structure rather than content', () => {
		expect(renderHTML(new HTML('<!DOCTYPE html><p>a</p>').distill().document)).toBe('<p>a</p>')
	})

	it('returns a NEW instance, never mutating the original', () => {
		const page = new HTML(buildHTMLPageInput())
		const before = renderHTML(page.document)
		const distilled = page.distill()
		expect(distilled).not.toBe(page)
		expect(renderHTML(page.document)).toBe(before)
		expect(isHTMLDocument(distilled.document)).toBe(true)
	})

	it('stays total over an untrusted deep AST', () => {
		expect(() => new HTML(buildDeepHTMLDocument(MAX_DEPTH + 200)).distill()).not.toThrow()
	})

	// D5. A base whose scheme sanitize refuses turns every relative URL into a refused one.
	it('keeps the written URL where resolving against the base yields a refused scheme', () => {
		const source = '<p><a href="#top">top</a> <a href="next.html">next</a></p>'
		const bases = [
			'javascript:alert(1)',
			'data:text/html,hi',
			'vbscript:x',
			'file:///home/user/page.html',
		]
		const readings = bases.map((base) => {
			const once = new HTML(source).distill({ base })
			const twice = once.distill({ base })
			return [renderHTML(once.document), isDeepStrictEqual(twice.document, once.document)]
		})
		expect(readings).toEqual(bases.map(() => [source, true]))
	})

	// D6. Literal text is decided by every `pre` or `code` ancestor, not by the direct parent.
	it('keeps the whitespace of text beneath an inline element nested in pre or code', () => {
		const sources = [
			'<pre>a   <b>b   c</b>   <a href="/x">d   e</a></pre>',
			'<p><code>x   <b>y   z</b></code></p>',
		]
		expect(sources.map((source) => renderHTML(new HTML(source).distill().document))).toEqual(
			sources,
		)
	})

	// Audit question 3. A block boundary separates words, so unwrapping it leaves a space.
	it('pads an unwrapped block with one space at each edge, and sanitize adds none', () => {
		const page = new HTML('<div>one</div><div>two</div><p>a<span>b</span>c</p>')
		expect(renderHTML(page.distill().document)).toBe(' one two <p>abc</p>')
		expect(renderHTML(page.sanitize({ elements: ['p'] }).document)).toBe('onetwo<p>abc</p>')
	})

	// Audit question 4. An empty cell holds a table column's position.
	it('keeps an empty td or th', () => {
		const page = new HTML('<table><tr><td></td><th></th><td>x</td></tr></table>')
		expect(renderHTML(page.distill().document)).toBe(
			'<table><tr><td></td><th></th><td>x</td></tr></table>',
		)
	})

	// Claim 5. The URL parser folds a host into a character reference, so the floor's answer is written.
	it('is idempotent with a base where the resolved host folds into a character reference', () => {
		const base = 'https://example.test/'
		const sources = [
			'<p><a href="https://A&Amp;B/">x</a></p>',
			'<p><a href="https://x＆amp；y/">x</a></p>',
		]
		const readings = sources.map((source) => {
			const once = new HTML(source).distill({ base })
			const rendered = renderHTML(once.document)
			return [
				rendered,
				renderHTML(new HTML(rendered).distill({ base }).document),
				isDeepStrictEqual(once.distill({ base }).document, once.document),
			]
		})
		expect(readings).toEqual([
			[
				'<p><a href="https://a&amp;amp;b/">x</a></p>',
				'<p><a href="https://a&amp;amp;b/">x</a></p>',
				true,
			],
			[
				'<p><a href="https://x&amp;amp;y/">x</a></p>',
				'<p><a href="https://x&amp;amp;y/">x</a></p>',
				true,
			],
		])
	})

	it('writes the resolved value of a folded reference, an inner space, and a non-ASCII path', () => {
		const base = 'https://example.test/docs/page'
		const readings = ['https://x&EAcute;y/', 'a b.png', '/café'].map((address) => {
			const once = new HTML(`<p><a href="${address}">x</a></p>`).distill({ base })
			const stable = isDeepStrictEqual(once.distill({ base }).document, once.document)
			return [renderHTML(once.document), stable]
		})
		expect(readings).toEqual([
			['<p><a href="https://x&amp;eacute;y/">x</a></p>', true],
			['<p><a href="https://example.test/docs/a%20b.png">x</a></p>', true],
			['<p><a href="https://example.test/caf%C3%A9">x</a></p>', true],
		])
	})

	// F2. Row Q1.6 keeps text beneath `pre` and `code` literal, so an unwrapped block there adds no space.
	it('pads no unwrapped block beneath a pre or code element', () => {
		const sources = [
			'<pre><div>x</div></pre>',
			'<code><div>x</div></code>',
			'<pre><b><div>x</div></b></pre>',
			'<pre><div><div>x</div> <section>y</section></div></pre>',
			'<pre><div><table><tr><td><!--c--></td></tr></table></div></pre>',
			'<div><pre><div>x</div></pre></div>',
		]
		expect(sources.map((source) => renderHTML(new HTML(source).distill().document))).toEqual([
			'<pre>x</pre>',
			'<code>x</code>',
			'<pre><b>x</b></pre>',
			'<pre>x y</pre>',
			'<pre><table><tr><td></td></tr></table></pre>',
			' <pre>x</pre> ',
		])
		expect(renderText(new HTML('<pre><div>x</div></pre>').distill().document)).toBe('x')
	})

	// An unwrapped `pre` or `code` keeps no text literal, so the blocks beneath it pad as anywhere else.
	it('pads the blocks beneath a pre or code element that elements unwraps', () => {
		const sources = [
			'<pre><div>a</div><div>b</div></pre>',
			'<code><div>a</div><div>b</div></code>',
			'<pre><code><div>a</div><div>b</div></code></pre>',
		]
		expect(
			sources.map((source) => renderHTML(new HTML(source).distill({ elements: ['p'] }).document)),
		).toEqual([' a b ', ' a b ', ' a b '])
		expect(
			renderHTML(
				new HTML('<pre><code><div>a</div><div>b</div></code></pre>').distill({ elements: ['code'] })
					.document,
			),
		).toBe(' <code>ab</code> ')
	})
})

// The parser builds elements down to level MAX_DEPTH, counting a document's child as level 1.
// A `built` row holds the same tail as elements no parse can produce.
describe('content past the deepest parsed level', () => {
	const audit =
		'visible<div hidden>HIDDEN-TEXT</div><script>SCRIPT-SOURCE()</script>' +
		'<noscript>NOSCRIPT-TEXT</noscript><nav>NAV-TEXT</nav>'

	it.for(
		[
			['script', '<script>SECRET()</script>'],
			['style', '<style>SECRET{}</style>'],
			['button', '<button>SECRET<b>SECRET</b></button>'],
			['template', '<template><p>SECRET</p></template>'],
			['title', '<title>SECRET</title>'],
			['hidden p', '<p hidden>SECRET<b>SECRET</b></p>'],
			['aria-hidden p', '<p aria-hidden="true">SECRET<br>SECRET</p>'],
			['display:none p', '<p style="display:none">SECRET</p>'],
			['ix:hidden', '<ix:hidden><p>SECRET</p></ix:hidden>'],
		].flatMap(([label = '', element = '']) => [
			{ label, level: 65, depth: 64, body: element },
			{ label, level: 66, depth: 65, body: element },
			{ label, level: 67, depth: 64, body: `<section><i>${element}</i></section>` },
			{ label, level: 68, depth: 65, body: `<section><i>${element}</i></section>` },
		]),
	)('refuses $label at level $level from every output', ({ depth, body }) => {
		const source = `kept${body}tail`
		const options = {
			elements: [...SAFE_ELEMENTS, 'button', 'ix:hidden', 'script', 'style', 'template', 'title'],
		}
		const readings = [
			['parsed', new HTML(buildNestedHTMLSource(depth, source))] as const,
			['built', new HTML(buildNestedHTMLDocument(depth, parseDocument(source).children))] as const,
		].flatMap(([path, page]) => [
			[`${path} sanitize`, renderHTML(page.sanitize().document)],
			[`${path} sanitize widened`, renderHTML(page.sanitize(options).document)],
			[`${path} distill`, renderHTML(page.distill().document)],
			[`${path} renderHTML`, renderHTML(page.document)],
			[`${path} renderText`, renderText(page.document)],
		])
		expect(readings.filter(([, text = '']) => text.includes('SECRET'))).toEqual([])
		expect(readings.filter(([, text = '']) => !/kept[^]*tail/.test(text))).toEqual([])
	})

	it.for(['<p / hidden>SECRET</p>', '<p/hidden>SECRET</p>'])(
		'reads the hidden attribute after the solidus of %s',
		(source) => {
			expect(renderText(new HTML(source).distill().document)).toBe('')
			const page = new HTML(buildNestedHTMLSource(MAX_DEPTH, `kept${source}`))
			for (const document of [page.document, page.sanitize().document, page.distill().document]) {
				expect(
					renderHTML(document)
						.replaceAll(/<[^>]*>/g, '')
						.trim(),
				).toBe('kept')
				expect(renderText(document)).toBe('kept')
			}
		},
	)

	it.for([
		['<p/ =hidden>VISIBLE</p>', 'VISIBLE'],
		['<p =style=x style=display:none>SECRET</p>', ''],
		['<p style" style="display:none">SECRET</p>', ''],
	] as const)('reads no second attribute from a malformed one in %s', ([source, text]) => {
		expect(renderText(new HTML(source).distill().document)).toBe(text)
		const page = new HTML(buildNestedHTMLSource(MAX_DEPTH, source))
		expect(
			[page, page.sanitize(), page.distill()].map(({ document }) => renderText(document)),
		).toEqual([text, text, text])
	})

	it.for([
		{
			source: '<p a" title="a<b>c" hidden>SECRET</p>',
			parsed: '<p title="a<b>c" hidden>SECRET</p>',
			text: '',
			deep: '',
		},
		{
			source: '<p class=x class=y title="a<b>c" hidden>SECRET</p>',
			parsed: '<p class="x" title="a<b>c" hidden>SECRET</p>',
			text: '',
			deep: '',
		},
		{
			source: '<p / title="a<b>c" hidden>SECRET</p>',
			parsed: '<p title="a<b>c" hidden>SECRET</p>',
			text: '',
			deep: '',
		},
		{
			source: '<p =x="a<b>c" hidden>SECRET</p>',
			parsed: '<p hidden>SECRET</p>',
			text: '',
			deep: '',
		},
		{
			source: '<p>a</p b="x<y>SECRET">tail',
			parsed: '<p>a</p>tail',
			text: 'a\ntail',
			deep: 'a tail',
		},
		{ source: '<a b=">" <p ="x hidden>SECRET"', parsed: '', text: '', deep: '' },
		{ source: '<p hidden b="x>SECRET" ', parsed: '', text: '', deep: '' },
		{
			source: 'before<p hidden b="x>SECRET" ',
			parsed: 'before',
			text: 'before',
			deep: 'before',
		},
		{
			source: '<style></style a="x>SECRET">tail',
			parsed: '<style></style>tail',
			text: 'tail',
			deep: 'tail',
		},
		{
			source: '<title></title a="x><img src=y>SECRET">tail',
			parsed: '<title></title>tail',
			text: 'tail',
			deep: 'tail',
		},
		{
			source: '<p class="a<b"title="u>v" hidden>SECRET</p>',
			parsed: '<p class="a<b" title="u>v" hidden>SECRET</p>',
			text: '',
			deep: '',
		},
		{
			source: '<p a="x<y"b c=">" hidden>SECRET</p>',
			parsed: '<p a="x<y" b c=">" hidden>SECRET</p>',
			text: '',
			deep: '',
		},
		{
			source: '<p>a</p b="x<y"c d="u>SECRET">tail',
			parsed: '<p>a</p>tail',
			text: 'a\ntail',
			deep: 'a tail',
		},
		{
			source: '<style></style b="x<y"c d="u>SECRET">tail',
			parsed: '<style></style>tail',
			text: 'tail',
			deep: 'tail',
		},
		{
			source: '<textarea></textarea a="x>SECRET">tail',
			parsed: '<textarea></textarea>tail',
			text: 'tail',
			deep: 'tail',
		},
	])('ends a tag at its first unquoted `>` in $source', ({ source, parsed, text, deep }) => {
		const page = new HTML(source)
		const nested = new HTML(`${'<div>'.repeat(MAX_DEPTH)}${source}`)
		expect({
			parsed: renderHTML(page.document),
			sanitized: renderHTML(page.sanitize().document),
			distilled: renderText(page.distill().document),
			nested: [nested, nested.sanitize(), nested.distill()].map(({ document }) =>
				renderText(document),
			),
		}).toEqual({
			parsed,
			sanitized: renderHTML(new HTML(parsed).sanitize().document),
			distilled: text,
			nested: [deep, deep, deep],
		})
	})

	it('refuses the address of an `href` after a solidus', () => {
		const page = new HTML('<a / href="javascript:x">y</a>')
		expect(renderHTML(page.document)).toBe('<a href="javascript:x">y</a>')
		expect(renderHTML(page.sanitize().document)).toBe('<a>y</a>')
		const deep = new HTML(buildNestedHTMLSource(MAX_DEPTH, '<a / href="javascript:x">y</a>'))
		expect(renderHTML(deep.sanitize().document)).toBe(buildNestedHTMLSource(MAX_DEPTH, 'y'))
	})

	it.for(['iframe', 'noembed', 'noframes', 'xmp'])(
		'writes no text of a raw %s body at level 1 or past the cap',
		(name) => {
			const source = `<p>kept<${name}><p>SECRET</p></${name}>tail`
			const [paragraph] = parseDocument(source).children
			expect(paragraph).toMatchObject({
				children: [
					{ value: 'kept' },
					{ name, children: [{ category: 'text', value: '<p>SECRET</p>' }] },
					{ value: 'tail' },
				],
			})
			const texts = [source, buildNestedHTMLSource(MAX_DEPTH, source)].flatMap((html) => {
				const page = new HTML(html)
				return [page, page.sanitize(), page.distill()].map(({ document }) => renderText(document))
			})
			expect(texts).toEqual(texts.map(() => 'kepttail'))
		},
	)

	it.for([
		{ tail: '<b>a<br></b>c', parsed: '<b>a </b>c', text: 'a c' },
		{ tail: '<b><br></b>c', parsed: '<b> </b>c', text: 'c' },
		{ tail: 'one<span><p>two</p></span>', parsed: 'one<span> two </span>', text: 'one two' },
		{
			tail: '<span>one<p>two</p></span>three',
			parsed: '<span>one two </span>three',
			text: 'one two three',
		},
		{
			tail: '<span>one<p>two</p> </span>three',
			parsed: '<span>one two </span>three',
			text: 'one two three',
		},
		{ tail: '<p>one<b>two<br></b></p>three', parsed: '<p>onetwo</p>three', text: 'onetwo\nthree' },
		{ tail: '<td>a<br></td>b', parsed: '<td>a </td>b', text: 'a b' },
		{ tail: 'one<td><p>two</p></td>', parsed: 'one<td> two </td>', text: 'one two' },
		{ tail: '<th>a<br></th>b', parsed: '<th>a </th>b', text: 'a b' },
		{
			tail: 'one<tr><td>two</td></tr>three',
			parsed: 'one<tr> two </tr>three',
			text: 'one two three',
		},
	])(
		'keeps the word boundary at the edges of a level-64 element in $tail',
		({ tail, parsed, text }) => {
			const page = new HTML(buildNestedHTMLSource(MAX_DEPTH - 1, tail))
			const twin = new HTML(buildNestedHTMLDocument(MAX_DEPTH - 1, parseDocument(tail).children))
			expect(renderHTML(page.document)).toBe(buildNestedHTMLSource(MAX_DEPTH - 1, parsed))
			expect(renderHTML(page.sanitize().document)).toBe(
				buildNestedHTMLSource(MAX_DEPTH - 1, parsed),
			)
			expect(
				[page, page.sanitize(), twin, twin.sanitize()].map((entry) => renderText(entry.document)),
			).toEqual([text, text, text, text])
		},
	)

	it.for([65, 66])('keeps a refused container met at level %i at its later position', (level) => {
		const [shared] = parseDocument('<p hidden>w1</p>').children
		if (shared === undefined) throw new Error('expected p')
		const chain = buildNestedHTMLDocument(level - 1, [shared]).children
		const page = new HTML({ category: 'document', children: [...chain, shared] })
		expect([
			renderText(page.sanitize().document),
			renderText(page.document),
			renderHTML(page.document).endsWith('<p hidden>w1</p>'),
		]).toEqual(['w1', 'w1', true])
	})

	it('counts a nested document as a level in every reading', () => {
		const inner = buildNestedHTMLDocument(40, parseDocument('kept<button>SECRET</button>').children)
		const page = new HTML(buildNestedHTMLDocument(40, [inner]))
		const readings = [page, page.sanitize()].flatMap(({ document }) => [
			renderHTML(document),
			renderText(document),
		])
		expect(readings.map((text) => text.replaceAll(/<\/?div>/g, '').trim())).toEqual(
			readings.map(() => 'kept'),
		)
		const names: string[] = []
		page.map((node) => {
			if (node.category === 'element') names.push(node.name)
			return node
		})
		expect(names).toEqual(Array.from({ length: MAX_DEPTH - 1 }, () => 'div'))
	})

	it('counts a nested document as a level in a walk', () => {
		const inner = buildNestedHTMLDocument(40, parseDocument('kept<button>SECRET</button>').children)
		const page = new HTML(buildNestedHTMLDocument(40, [inner]))
		const names = [...page.walk()].flatMap((node) =>
			node.category === 'element' ? [node.name] : [],
		)
		expect(names).toEqual(Array.from({ length: MAX_DEPTH }, () => 'div'))
	})

	it('counts a nested document as a level in a fold', () => {
		const inner = buildNestedHTMLDocument(40, parseDocument('kept<button>SECRET</button>').children)
		const page = new HTML(buildNestedHTMLDocument(40, [inner]))
		const names = page.fold<readonly string[]>({
			document: (_node, children) => children.flat(),
			element: (node, children) => [node.name, ...children.flat()],
			text: (node) => [node.value],
			comment: () => [],
			doctype: () => [],
		})
		expect(names).toEqual(Array.from({ length: MAX_DEPTH }, () => 'div'))
	})

	it('traces a chain of derivations longer than the call stack', () => {
		const texts = Array.from({ length: 12_000 }, (_, index): HTMLNode => ({
			category: 'text',
			value: `${index}`,
		}))
		const next = new Map(texts.map((text, index) => [text, texts[index + 1]]))
		const page = new HTML('<div>x</div>')
		const first = page.map((node) =>
			node.category === 'document'
				? { category: 'document', children: [...node.children, ...texts] }
				: node,
		)
		const second = first.map((node) =>
			next.has(node) ? (next.get(node) ?? { category: 'text', value: 'last' }) : node,
		)
		const [div] = page.document.children
		if (div === undefined) throw new Error('expected div')
		expect(second.document.children[0]).toBe(div)
		expect(second.span(div)).toEqual({ start: 0, end: 12 })
	}, 60_000)

	it('counts a nested document as a level in a span trace', () => {
		const page = new HTML(buildNestedHTMLSource(40, '<button>SECRET</button>'))
		const button = page.find(
			(node): node is ElementNode => node.category === 'element' && node.name === 'button',
		)
		if (button === undefined) throw new Error('expected button')
		const start = '<div>'.length * 40
		const span = { start, end: start + '<button>SECRET</button>'.length }
		const inner = buildNestedHTMLDocument(40, [button])
		const mapped = page.map((node) => (node === button ? inner : node))
		expect([page.span(button), mapped.span(inner), mapped.span(button)]).toEqual([
			span,
			span,
			undefined,
		])
	})

	it.for([
		{ tail: 'leaf', parsed: 'leaf', built: 'leaf' },
		{ tail: audit, parsed: 'visible NAV-TEXT', built: 'visible NAV-TEXT ' },
		{ tail: '<p>one</p><p>two</p>', parsed: 'one two', built: ' one  two ' },
		{ tail: '<div><p>one</p><p>two</p></div>', parsed: 'one two', built: ' one two ' },
		{ tail: '<p>one</p>\n<p>two</p>', parsed: 'one\ntwo', built: ' one \n two ' },
		{ tail: '<b><p>one</p></b>two', parsed: 'one two', built: ' one two' },
		{ tail: 'one<br>two', parsed: 'one two', built: 'one two' },
		{ tail: 'one<hr>two', parsed: 'one two', built: 'one two' },
		{ tail: 'one<br hidden>two', parsed: 'onetwo', built: 'onetwo' },
		{ tail: '<br>one', parsed: 'one', built: ' one' },
		{ tail: 'one<p></p>two', parsed: 'one two', built: 'one two' },
		{ tail: 'one<p><img src=x></p>two', parsed: 'one two', built: 'one two' },
		{ tail: 'one<p><!--c--></p>two', parsed: 'one two', built: 'one two' },
		{ tail: 'one<img src=x>two', parsed: 'onetwo', built: 'onetwo' },
		{ tail: 'visible<b>bold</b>', parsed: 'visiblebold', built: 'visiblebold' },
		{ tail: 'a<form>x</form>b', parsed: 'ab', built: 'ab' },
		{ tail: '<template>a<!--c-->b</template>z', parsed: 'z', built: 'z' },
		{ tail: '<title>T</title>x', parsed: 'x', built: 'x' },
		{ tail: '<p hidden>note</p>', parsed: '', built: '' },
		{ tail: '<button>Buy</button>', parsed: '', built: '' },
		{
			tail: '<a href="javascript:x">&lt;img src=x onerror=y></a>',
			parsed: '&lt;img src=x onerror=y&gt;',
			built: '&lt;img src=x onerror=y&gt;',
		},
	])('reads $tail at level 65 as text', ({ tail, parsed, built }) => {
		const page = new HTML(buildNestedHTMLSource(MAX_DEPTH, tail))
		const twin = new HTML(buildNestedHTMLDocument(MAX_DEPTH, parseDocument(tail).children))
		const elements = [...SAFE_ELEMENTS, 'title']
		expect({
			parsed: renderHTML(page.document),
			sanitized: renderHTML(page.sanitize({ elements }).document),
			built: renderHTML(twin.document),
			cleaned: renderHTML(twin.sanitize({ elements }).document),
		}).toEqual({
			parsed: buildNestedHTMLSource(MAX_DEPTH, parsed),
			sanitized: buildNestedHTMLSource(MAX_DEPTH, parsed),
			built: buildNestedHTMLSource(MAX_DEPTH, built),
			cleaned: buildNestedHTMLSource(MAX_DEPTH, built),
		})
		expect(renderText(twin.document)).toBe(renderText(page.document))
		expect(isHTMLDocument(twin.sanitize().document)).toBe(true)
		expect(parseDocument(renderHTML(page.document))).toEqual(page.document)
	})

	it.for([64, 65, 200])('keeps the leaf word of a %i-level quote chain', (levels) => {
		const source = `${'<blockquote>'.repeat(levels)}leaf${'</blockquote>'.repeat(levels)}`
		const leaf: HTMLNode = { category: 'text', value: 'leaf' }
		const pages = [
			new HTML(source),
			new HTML(buildNestedHTMLDocument(levels, [leaf], 'blockquote')),
		]
		for (const page of pages) {
			const clean = page.sanitize()
			expect(renderHTML(clean.document).match(/<blockquote>/g)).toHaveLength(MAX_DEPTH)
			expect(renderText(clean.document)).toBe('leaf')
			expect(renderText(page.distill().document)).toBe('leaf')
		}
	})

	it('keeps a comment that sits directly in the level-64 element and drops one inside a replaced element', () => {
		const readings = ['a<!--c-->b', '<p>a<!--c-->b</p>', 'a<p>b</p><!--c-->d'].map((tail) =>
			[
				new HTML(buildNestedHTMLSource(MAX_DEPTH, tail)),
				new HTML(buildNestedHTMLDocument(MAX_DEPTH, parseDocument(tail).children)),
			].map((page) => renderHTML(page.sanitize({ comments: true }).document)),
		)
		expect(readings).toEqual(
			[
				['a<!--c-->b', 'a<!--c-->b'],
				['ab', ' ab '],
				['a b<!--c--> d', 'a b <!--c-->d'],
			].map((row) => row.map((content) => buildNestedHTMLSource(MAX_DEPTH, content))),
		)
	})

	it('traces the kept text of the level-64 element to its source region', () => {
		const clean = new HTML(buildNestedHTMLSource(MAX_DEPTH, 'leaf')).sanitize()
		const text = clean.find(isTextNode)
		const start = '<div>'.length * MAX_DEPTH
		expect(text === undefined ? undefined : clean.span(text)).toEqual({ start, end: start + 4 })
	})

	it('collapses the whitespace of text in the level-64 element', () => {
		const source = `${'<blockquote class="q">'.repeat(MAX_DEPTH)}a  \nb`
		const content = new HTML(source).distill()
		expect(content.find(isTextNode)?.value).toBe('a b')
		const mapped = new HTML(buildNestedHTMLSource(MAX_DEPTH, 'leaf')).map((node) =>
			node.category === 'text' ? { category: 'text', value: 'LEAF' } : node,
		)
		expect(renderText(mapped.document)).toBe('LEAF')
	})

	it('counts a nested document as a level, so the sanitized tree passes the guard', () => {
		const inner = buildNestedHTMLDocument(40, [{ category: 'text', value: 'leaf' }])
		const page = new HTML(buildNestedHTMLDocument(40, [inner]))
		const clean = page.sanitize().document
		expect(isHTMLDocument(clean)).toBe(true)
		expect(renderHTML(clean).match(/<div>/g)).toHaveLength(MAX_DEPTH - 1)
		expect(renderText(clean)).toBe('leaf')
	})

	it('returns the first sanitize document from a second sanitize', () => {
		const clean = new HTML(buildNestedHTMLSource(MAX_DEPTH, audit)).sanitize()
		expect(clean.sanitize().document).toEqual(clean.document)
		expect(clean.distill().distill().document).toEqual(clean.distill().document)
	})

	it.for([
		{ depth: 62, image: true },
		{ depth: 63, image: true },
		{ depth: 64, image: false },
		{ depth: 65, image: false },
	])('reads depth row $depth as the level rule states', ({ depth, image }) => {
		const leaf = new HTML(buildNestedHTMLSource(depth, 'leaf'))
		expect(renderText(leaf.sanitize().document)).toBe('leaf')
		expect(renderText(leaf.distill().document)).toBe('leaf')
		const pixel = new HTML(
			buildNestedHTMLSource(depth, '<img src="https://tracker.example.test/p.gif" alt="x">'),
		)
		const widened = pixel.sanitize({ attributes: [...SAFE_ATTRIBUTES, 'src'] })
		expect(renderHTML(widened.document).includes('tracker.example.test')).toBe(image)
	})
})

describe('raw text beneath foreign content', () => {
	it.for(['<svg><xmp></svg><p>VISIBLE</p>', '<svg><style></svg><p>VISIBLE</p>'])(
		'reads no text after a raw element without its own close tag in %s',
		(source) => {
			const page = new HTML(source)
			expect(renderText(page.document)).toBe('')
			expect(page.sanitize().document.children).toEqual([])
		},
	)

	it('renders an encoded tag of an `xmp` body beneath `svg` unchanged', () => {
		const source = '<svg><xmp>&lt;img src=x onerror=alert(1)></xmp></svg>'
		expect(renderHTML(parseDocument(source))).toBe(source)
	})
})

// D12: a `script` body ends where the WHATWG script data states end it.
describe('script data states', () => {
	it('sanitizes a legacy `document.write` body to the paragraph after it', () => {
		const page = new HTML(
			'<script><!-- document.write("<script>x</script>") //--></script><p>after</p>',
		)
		expect(renderHTML(page.sanitize().document)).toBe('<p>after</p>')
		expect(renderHTML(page.sanitize().sanitize().document)).toBe('<p>after</p>')
	})
})

describe('HTML.distill - hidden container and inline style pruning', () => {
	it('drops ix:header, ix:hidden, display:none, and visibility:hidden independently before sanitize', () => {
		const page = new HTML(
			'<ix:header><p>header 999</p></ix:header>' +
				'<IX:HIDDEN><p>hidden 888</p></IX:HIDDEN>' +
				'<div style="display: none"><p>hidden block</p></div>' +
				'<span style="color:black; visibility: hidden">hidden inline</span>' +
				'<div style="display: block"><p>Visible 42</p></div>',
		)
		expect(renderHTML(page.distill().document)).toBe(' <p>Visible 42</p> ')
	})

	it('prunes a hidden main container before sole-region re-rooting', () => {
		const page = new HTML('<main style="display:none"><p>Secret</p></main><p>Shown</p>')
		expect(renderHTML(page.distill().document)).toBe('<p>Shown</p>')
	})
})
