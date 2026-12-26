// The consumer-side guides-parity drop-in: runs `@orkestrel/guide`'s checks against
// this repo's own `guides/README.md` manifest. The constants that follow are this
// package's own, as is the executed section that closes the file.

import type { HTMLHandlerMap, HTMLNode } from '@src/core'
import { GuideCommand } from '@orkestrel/guide/server'
import { readInventory } from '@orkestrel/test/server'
import { collectStream } from '@orkestrel/test'
import { createVitest } from 'vitest/node'

/** Every fence language this package's guides are allowed to use. */
const FENCE_LANGUAGES = Object.freeze(['ts'])
/** The fence language whose blocks count as worked examples. */
const EXAMPLE_LANGUAGE = 'ts'
/** The one guide this package sources, whose tagline the README pitch equals. */
const GUIDE_SPEC = 'guides/html.md'
/** Each import specifier this package's own guides may resolve against. */
const MODULES = Object.freeze({ '@orkestrel/html': 'src/core', '@src/core': 'src/core' })
/** Declarations deliberately kept out of the barrel, as `computeSymbolKey` strings. */
const INTERNAL: readonly string[] = Object.freeze([])

const ELEMENT_HANDLERS = Object.freeze<HTMLHandlerMap<number>>({
	document: (_, children) => children.reduce((total, value) => total + value, 0),
	element: (_, children) => 1 + children.reduce((total, value) => total + value, 0),
	text: () => 0,
	comment: () => 0,
	doctype: () => 0,
})

const LEAF_HANDLERS = Object.freeze<HTMLHandlerMap<number>>({
	document: (_, children) => children.reduce((total, value) => total + value, 0),
	element: (_, children) => children.reduce((total, value) => total + value, 0),
	text: () => 1,
	comment: () => 1,
	doctype: () => 1,
})

await new GuideCommand({
	root: new URL('../', import.meta.url),
	patterns: ['src/**/*.ts', 'tests/**/*.ts', 'guides/*.md', '*.md', 'package.json'],
	modules: MODULES,
	languages: FENCE_LANGUAGES,
	language: EXAMPLE_LANGUAGE,
	reader: readInventory,
	runner: createVitest,
}).execute(async ({ files, report, rows }) => {
	const { isObject, parseJSON } = await import('@orkestrel/contract')
	const { computeSymbolKey, findMissingSymbols } = await import('@orkestrel/guide')
	const { requireValue } = await import('@orkestrel/test')
	const {
		collapseSpace,
		collapseText,
		createHTML,
		decodeEntities,
		encodeAttribute,
		encodeText,
		extractHTMLTableGrid,
		extractRegion,
		findAttribute,
		foldNode,
		HIDDEN_ELEMENTS,
		HTML,
		HTML_MAX_COLSPAN,
		HTML_MAX_ROWSPAN,
		isElementNode,
		isHTMLCodePoint,
		isHTMLDocument,
		isHTMLNode,
		isTextNode,
		lowercaseASCII,
		matchesBlockElement,
		matchesCheckboxElement,
		matchesEmptyElement,
		matchesHiddenElement,
		matchesLiteralElement,
		matchesRawElement,
		matchesSafeURL,
		matchesVoidElement,
		MAX_DEPTH,
		mergeText,
		normalizeSource,
		parseDocument,
		parseProvenance,
		parseStartTag,
		projectSpan,
		pruneDocument,
		reduceNodes,
		REGION_ELEMENTS,
		renderHTML,
		renderHTMLPart,
		renderText,
		resolveAttributes,
		resolveDerivations,
		resolveURL,
		rewriteDocument,
		SAFE_ATTRIBUTES,
		SAFE_ELEMENTS,
		SAFE_URL_SCHEMES,
		sanitizeAttributes,
		sanitizeURL,
		scanAttributes,
		scanComment,
		scanDoctype,
		scanHTMLAttributeValue,
		scanHTMLIndex,
		scanRawText,
		scanTag,
		walkNodes,
	} = await import('@src/core')
	const { describe, expect, it } = await import('vitest')

	const manifest = parseJSON(requireValue(files['package.json'], 'Missing file: package.json'))

	it('executes the extracted scanner and renderer helper examples', () => {
		expect(scanHTMLIndex(0, 4, (index) => index < 2)).toBe(2)
		expect(scanHTMLAttributeValue('"a&amp;b">', 0)).toEqual(['a&b', 9])
		expect(renderHTMLPart({ category: 'text', value: '<' }, [])).toBe('&lt;')
		const node: HTMLNode = { category: 'text', value: 'x' }
		expect(resolveDerivations([[node, node]]).get(node)).toBe(node)
	})

	const identity = requireValue(
		Object.keys(MODULES).find((specifier) => !specifier.startsWith('@src/')),
		'Missing package identity module',
	)

	it('lists at least one guide in the manifest', () => {
		expect(report.input).toEqual([])
		expect(rows.length).toBeGreaterThan(0)
		expect(rows.map((row) => row.entry.spec)).toContain(GUIDE_SPEC)
	})

	// The example half of the equality case is silent over an empty population: with no
	// title on both sides `findDrift` compares no pair and the case passes on the summaries
	// alone. This pins the population this repository's own guide contributes, so removing
	// every `@example` title reddens the suite instead of quietly retiring half the gate.
	// The failure names both title sets, because a pin reporting only its own emptiness
	// leaves the reader to work out which side dropped the title.
	it('pairs at least one example title across the guide and the source', () => {
		expect(report.examples.titles.filter((finding) => finding.spec === GUIDE_SPEC)).toEqual([])
	})

	// The README's pitch and the guide's tagline are one text, each read as the blockquote
	// under its file's H1. `README.md` is outside the concept index, so the reader is
	// applied to it directly rather than through a manifest row. Each side is guarded
	// against `undefined` first, so a file that lost its blockquote reports that rather
	// than reporting two absences as agreement.
	it('opens the README with the guide tagline', () => {
		expect(isObject(manifest)).toBe(true)
		if (!isObject(manifest)) throw new Error('Expected object manifest')
		expect(Reflect.get(manifest, 'name')).toBe(identity)
		expect(report.pitch).toEqual([])
	})

	describe.for(rows.map((row) => [row.entry.concept, row] as const))(
		'%s',
		([, { entry, guide, source }]) => {
			it('uses only listed fence languages', () => {
				expect(report.fences.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('extracts a non-empty documented surface', () => {
				expect(guide.surface().length).toBeGreaterThan(0)
			})
			it('re-exports every direct declaration that is not named internal', () => {
				const stranded = findMissingSymbols(source.exports(), source.surface())
				expect(stranded.filter((key) => !INTERNAL.includes(key))).toEqual([])
			})
			it('names no symbol internal that the barrel already exports', () => {
				const stranded = findMissingSymbols(source.exports(), source.surface())
				expect(INTERNAL.filter((key) => !stranded.includes(key))).toEqual([])
			})
			it('re-exports only direct declarations', () => {
				expect(findMissingSymbols(source.surface(), source.exports())).toEqual([])
			})
			it('documents every barrel export', () => {
				expect(findMissingSymbols(source.surface(), guide.surface())).toEqual([])
			})
			it('documents only barrel exports', () => {
				expect(findMissingSymbols(guide.surface(), source.surface())).toEqual([])
			})

			it('exposes no hidden module-scope declarations', () => {
				expect(source.hidden().map(computeSymbolKey)).toEqual([])
			})

			it('keeps behavioral interfaces and implementing classes in parity', () => {
				expect(report.methods.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('keeps documented method groups aligned with declared behavioral types', () => {
				expect(report.declarations.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			// The equality gate: a `Summary` cell against its export's description paragraph, a
			// titled fence against the `@example` of that title. The shared report owns the
			// comparison and names both sides; converge the selected authority through the native
			// entry, never by weakening this assertion. It pairs an example only where a title is
			// present on both sides, so an untitled `@example` block is outside this case.
			it('keeps every compared summary and example equal to its source', () => {
				expect(report.drift.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('documents an example for every Surface function', () => {
				expect(report.examples.functions.filter((finding) => finding.spec === entry.spec)).toEqual(
					[],
				)
			})

			it('documents an example for every method', () => {
				expect(report.examples.methods.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('imports only real exports in every ```ts fence', () => {
				expect(report.imports.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})

			it('resolves every relative link', () => {
				expect(report.links.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})
			it('links only to test files that exist', () => {
				expect(report.tests.filter((finding) => finding.spec === entry.spec)).toEqual([])
			})
		},
	)

	// The EXECUTED half. Every preceding check reads a name — from the guide text or
	// from the barrel — and a name that resolves proves nothing about the sentence
	// beside it, so a fence whose comment claims a value the code contradicts passes
	// all of them. The cases here run the flagship fences and assert the values their
	// comments claim. Change a fence, change the transcription beside it.
	describe('flagship fences', () => {
		const guideText = requireValue(files[GUIDE_SPEC], `Missing file: ${GUIDE_SPEC}`)
		const readmeText = requireValue(files['README.md'], 'Missing file: README.md')

		it('parses a page, then queries it by guard, walk order, and span', () => {
			const page = createHTML('<h1>Title</h1><p>A <b>bold</b> word.</p>')

			expect(page.document.children[0]).toEqual({
				category: 'element',
				name: 'h1',
				attributes: [],
				children: [{ category: 'text', value: 'Title' }],
			})
			expect(page.span(page.document)).toEqual({ start: 0, end: 40 })
			expect(page.find(isElementNode)?.name).toBe('h1')
			expect(page.filter(isElementNode).map((element) => element.name)).toEqual(['h1', 'p', 'b'])

			const categories = page
				.walk()
				.map((node) => node.category)
				.toArray()
			expect(categories).toEqual([
				'document',
				'element',
				'text',
				'element',
				'text',
				'element',
				'text',
				'text',
			])
		})

		it('adopts a foreign document through the total guard and refuses a bogus one', () => {
			const candidate: unknown = { category: 'document', children: [] }
			const adopted = isHTMLDocument(candidate) ? new HTML(candidate) : undefined
			expect(adopted).toBeInstanceOf(HTML)

			const bogus: unknown = { category: 'bogus' }
			const refused = isHTMLDocument(bogus) ? new HTML(bogus) : undefined
			expect(refused).toBeUndefined()

			expect(isHTMLNode({ category: 'text', value: 'a & b' })).toBe(true)
		})

		it('rewrites with map, counts with reduce, and projects with fold', () => {
			const page = createHTML('<h1>Title</h1><p>A <b>bold</b> word.</p>')

			const shouted = page.map((node) =>
				node.category === 'text' ? { category: 'text', value: node.value.toUpperCase() } : node,
			)
			expect(renderHTML(shouted.document)).toBe('<h1>TITLE</h1><p>A <b>BOLD</b> WORD.</p>')
			expect(renderHTML(page.document)).toBe('<h1>Title</h1><p>A <b>bold</b> word.</p>')

			expect(
				page.reduce((total, node) => (isTextNode(node) ? total + node.value.length : total), 0),
			).toBe(17)

			expect(page.fold(ELEMENT_HANDLERS)).toBe(3)
		})

		it("streams the root's direct children through a reader and an async iteration", async () => {
			const page = createHTML('<h1>Title</h1><p>First.</p><p>Second.</p>')

			const read = (await collectStream(page.stream())).map((node) => node.category)
			expect(read).toEqual(['element', 'element', 'element'])

			const iterated: string[] = []
			for await (const node of page.stream()) iterated.push(node.category)
			expect(iterated).toEqual(read)
		})

		it('sanitizes to the floor whatever the element and attribute allowlists say', () => {
			const page = createHTML(
				'<div id="wrap"><p onclick="steal()">Hi <script>steal()</script>' +
					'<a href="javascript:alert(1)">bad</a></p><!-- note --></div>',
			)

			expect(renderHTML(page.sanitize().document)).toBe('<div><p>Hi <a>bad</a></p></div>')
			expect(renderHTML(page.sanitize({ comments: true }).document)).toBe(
				'<div><p>Hi <a>bad</a></p><!-- note --></div>',
			)
			expect(renderHTML(page.sanitize({ elements: new Set(['p']) }).document)).toBe('<p>Hi bad</p>')
			expect(renderHTML(page.sanitize({ elements: ['p'] }).document)).toBe('<p>Hi bad</p>')
			expect(renderHTML(page.sanitize({ elements: SAFE_ELEMENTS, comments: true }).document)).toBe(
				'<div><p>Hi <a>bad</a></p><!-- note --></div>',
			)

			const link = createHTML('<a href="/guide" onclick="steal()" title="Guide">g</a>')
			expect(renderHTML(link.sanitize({ attributes: new Set(['href', 'onclick']) }).document)).toBe(
				'<a href="/guide">g</a>',
			)

			expect(renderHTML(createHTML('<img src="/x.png" alt="x">').sanitize().document)).toBe(
				'<img alt="x">',
			)
			expect(
				renderHTML(createHTML('<a href="java&#115;cript:alert(1)">bad</a>').sanitize().document),
			).toBe('<a>bad</a>')
			expect(
				renderHTML(
					createHTML(
						'<table><tr><td align=" Center ">c</td></tr></table><p align="center">p</p>',
					).sanitize({ attributes: ['align'] }).document,
				),
			).toBe('<table><tr><td align="center">c</td></tr></table><p>p</p>')

			const task = createHTML(
				'<li><input type="checkbox" checked name="done" onclick="steal()"> Weigh</li>',
			)
			expect(renderHTML(task.sanitize().document)).toBe('<li> Weigh</li>')
			expect(renderHTML(task.sanitize({ elements: [...SAFE_ELEMENTS, 'input'] }).document)).toBe(
				'<li><input type="checkbox" checked disabled> Weigh</li>',
			)
		})

		it('distills a page to its content and keeps the handle a projection choice', () => {
			const content = {
				html: '<nav>Menu</nav><main><h1>Title</h1><p>Read the <a href="/b">guide</a>.</p></main>',
				url: 'https://x.dev/docs/page',
			}
			const page = createHTML(content.html)

			const safe = page.sanitize()
			const article = page.distill({ base: content.url })

			expect(renderHTML(article.document)).toBe(
				'<h1>Title</h1><p>Read the <a href="https://x.dev/b">guide</a>.</p>',
			)
			expect(renderText(article.document)).toBe('Title\nRead the guide.')
			expect(renderText(safe.document)).toBe('Menu\nTitle\nRead the guide.')

			const narrow = page.distill({ boilerplate: ['footer'], elements: new Set(['h1', 'p', 'a']) })
			expect(narrow.document.category).toBe('document')
		})

		it('drives the standalone leaves on a bare node with no handle at all', () => {
			const [document, spans] = parseProvenance('<nav>x</nav><main><p>Keep<!-- drop --></p></main>')
			expect(spans.get(document)).toEqual({ start: 0, end: 49 })

			const [region] = extractRegion(document, REGION_ELEMENTS)
			const [pruned] = pruneDocument(region, (node) => (node.category === 'comment' ? [] : [node]))
			expect(renderHTML(pruned)).toBe('<p>Keep</p>')

			const [lowered] = rewriteDocument(document, (node) =>
				node.category === 'text' ? { category: 'text', value: node.value.toLowerCase() } : node,
			)
			expect(renderText(lowered)).toBe('x\nkeep')

			expect([...walkNodes(region)].map((node) => node.category)).toEqual([
				'document',
				'element',
				'text',
				'comment',
			])

			expect(foldNode(region, LEAF_HANDLERS)).toBe(2)

			const joined: readonly HTMLNode[] = mergeText([
				{ category: 'text', value: 'a ' },
				{ category: 'text', value: 'b' },
			])
			expect(joined).toEqual([{ category: 'text', value: 'a b' }])
			expect(collapseText([{ category: 'text', value: ' a \n b ' }])[0]).toEqual([
				{ category: 'text', value: ' a b ' },
			])
		})

		it('scans one construct at a time and reports each exact end offset', () => {
			const [normalized, shifts] = normalizeSource('A\r\n\u{1d54f}')
			expect(normalized).toBe('A\n\u{1d54f}')
			expect(shifts).toEqual([1])
			expect(projectSpan(shifts, 2, 4)).toEqual({ start: 3, end: 5 })
			expect(normalizeSource('plain')).toEqual(['plain', []])

			expect(parseStartTag('<html lang="en" data-bs-theme="light">', 0)).toEqual({
				name: 'html',
				attributes: [
					{ name: 'lang', value: 'en' },
					{ name: 'data-bs-theme', value: 'light' },
				],
				slashed: false,
				next: 38,
			})
			expect(parseStartTag('<html data-note="unterminated>', 0)).toBeUndefined()

			expect(scanTag('<IMG SRC="x.png" alt=hi />', 0)).toEqual({
				name: 'img',
				attributes: [
					{ name: 'src', value: 'x.png' },
					{ name: 'alt', value: 'hi' },
				],
				final: false,
				next: 26,
			})

			expect(scanAttributes(' HREF="/a" disabled href="/b"')).toEqual([
				{ name: 'href', value: '/a' },
				{ name: 'disabled' },
			])

			expect(scanComment('<![CDATA[x]]>', 0)).toEqual({
				node: { category: 'comment', value: '[CDATA[x]]' },
				next: 13,
			})
			expect(scanDoctype('<!DOCTYPE html>', 0)).toEqual({
				node: { category: 'doctype', name: 'html' },
				next: 15,
			})
			expect(scanRawText('a < b</SCRIPT>tail', 0, 'script')).toEqual({
				node: { category: 'text', value: 'a < b' },
				span: { start: 0, end: 5 },
				next: 14,
				closed: true,
			})

			expect(decodeEntities('a &amp; b &#169; c &bogus;')).toBe('a & b \u{a9} c &bogus;')
			expect(lowercaseASCII('HTML-\u{3a9}')).toBe('html-\u{3a9}')
			expect(isHTMLCodePoint(0x1f600)).toBe(true)
			expect(isHTMLCodePoint(0xd800)).toBe(false)
		})

		it('escapes, resolves, and inspects one attribute at a time', () => {
			expect(encodeText('a & b < c')).toBe('a &amp; b &lt; c')
			expect(encodeAttribute('a "b" & c')).toBe('a &quot;b&quot; &amp; c')
			expect(collapseSpace('  a \n\t b  ')).toBe('a b')

			expect(sanitizeURL('java&#115;cript:alert(1)', SAFE_URL_SCHEMES)).toBe('')
			expect(sanitizeURL('/docs/page', SAFE_URL_SCHEMES)).toBe('/docs/page')
			expect(resolveURL('../a', 'https://x.dev/docs/page')).toBe('https://x.dev/a')

			const parsed = parseDocument('<a href="javascript:alert(1)" title="Home" onclick="x()">t</a>')
				.children[0]
			const anchor = requireValue(
				isElementNode(parsed) ? parsed : undefined,
				'The anchor fence parsed no element',
			)
			expect(findAttribute(anchor, 'TITLE')).toBe('Home')
			expect(sanitizeAttributes(anchor, SAFE_ATTRIBUTES, SAFE_URL_SCHEMES)).toEqual([
				{ name: 'title', value: 'Home' },
			])
			// The fence claims base resolution over every URL attribute and a lowercased name on
			// the rest. An absolute `javascript:` URL resolves to itself, so the value survives
			// exactly as written - the pass-through half of the same claim.
			expect(resolveAttributes(anchor, 'https://x.dev/docs/')).toEqual([
				{ name: 'href', value: 'javascript:alert(1)' },
				{ name: 'title', value: 'Home' },
				{ name: 'onclick', value: 'x()' },
			])
		})

		it('answers a name predicate, a URL predicate, and an emptiness predicate', () => {
			expect(matchesVoidElement('BR')).toBe(true)
			expect(matchesRawElement('script')).toBe(true)
			expect(matchesLiteralElement('title')).toBe(true)
			expect(matchesBlockElement('p')).toBe(true)
			expect(HIDDEN_ELEMENTS.includes('ix:header')).toBe(true)
			expect(HTML_MAX_COLSPAN).toBe(32)
			expect(HTML_MAX_ROWSPAN).toBe(64)

			const hiddenBlock = parseDocument('<div style="display: none">note</div>').children.find(
				isElementNode,
			)
			expect(hiddenBlock === undefined ? false : matchesHiddenElement(hiddenBlock)).toBe(true)

			const box = parseDocument('<input type="CheckBox" name="agree">').children.find(isElementNode)
			expect(box === undefined ? false : matchesCheckboxElement(box)).toBe(true)

			const spanTable = parseDocument(
				'<table><tr><th colspan="2">Summary</th></tr><tr><td>A</td><td>1</td></tr></table>',
			).children.find(isElementNode)
			expect(spanTable === undefined ? 0 : extractHTMLTableGrid(spanTable).columns).toBe(2)

			expect(matchesSafeURL('/a')).toBe(true)
			expect(matchesSafeURL('javascript:x')).toBe(false)
			expect(matchesSafeURL('ftp://x.dev', new Set(['ftp']))).toBe(true)

			const image = requireValue(
				parseDocument('<img src="a.png" alt="A">').children.find(isElementNode),
				'The image fence parsed no element',
			)
			expect(matchesEmptyElement(image)).toBe(true)
		})

		it('holds the AST fixpoint, canonical idempotence, and sanitize fixpoint laws', () => {
			const page = createHTML('<P CLASS=a>x<BR/></P>')

			expect(renderHTML(page.document)).toBe('<p class="a">x<br></p>')
			expect(parseDocument(renderHTML(page.document))).toEqual(page.document)
			expect(renderHTML(parseDocument(renderHTML(page.document)))).toBe(renderHTML(page.document))

			const clean = page.sanitize().document
			expect(renderHTML(createHTML(clean).sanitize().document)).toBe(renderHTML(clean))
			expect(renderHTML(createHTML(renderHTML(clean)).sanitize().document)).toBe(renderHTML(clean))
		})

		it('keeps the words past the deepest parsed level, drops a refused element there, and refuses a container at two positions', () => {
			const tail = 'visible<script>steal()</script><div hidden>secret</div>'
			const deep = createHTML(
				`${'<div>'.repeat(MAX_DEPTH)}${tail}<nav>menu</nav>${'</div>'.repeat(MAX_DEPTH)}`,
			)
			expect(renderText(deep.document)).toBe('visible menu')
			expect(renderText(deep.sanitize().document)).toBe('visible menu')
			expect(renderText(deep.distill().document)).toBe('visible menu')
			const shallow = createHTML(
				`${'<div>'.repeat(MAX_DEPTH - 2)}${tail}${'</div>'.repeat(MAX_DEPTH - 2)}`,
			)
			expect(renderText(shallow.sanitize().document)).toBe('visible\nsecret')
			expect(renderText(shallow.distill().document)).toBe('visible')

			const text: HTMLNode = { category: 'text', value: 'again' }
			const element: HTMLNode = { category: 'element', name: 'b', attributes: [], children: [] }
			expect(isHTMLNode({ category: 'document', children: [text, text] })).toBe(true)
			expect(isHTMLNode({ category: 'document', children: [element, element] })).toBe(false)
			const children: HTMLNode[] = []
			const paragraph: HTMLNode = { category: 'element', name: 'p', attributes: [], children }
			children.push(paragraph)
			expect(isHTMLNode(paragraph)).toBe(false)
			expect(renderHTML(paragraph)).toBe('<p><p></p></p>')

			expect(
				reduceNodes(
					parseDocument('<p>one <b>two</b></p>'),
					0,
					(_node, depth) => depth + 1,
					(_node, _depth, folded: readonly number[] | undefined) =>
						(folded ?? []).reduce((sum, value) => sum + value, 1),
				),
			).toBe(5)
		})

		it('answers the sanitize floor and distill pass examples with the values they claim', () => {
			const weekly = createHTML(
				'<html><head><title>Weekly</title></head><body><p>B</p></body></html>',
			)
			expect(renderHTML(weekly.sanitize().document)).toBe('<p>B</p>')
			expect(renderHTML(weekly.sanitize({ elements: [...SAFE_ELEMENTS, 'title'] }).document)).toBe(
				'<title>Weekly</title><p>B</p>',
			)
			expect(sanitizeURL('javascript&\tcolon;alert(1)', SAFE_URL_SCHEMES)).toBe('')
			expect(renderHTML(createHTML('<div>one</div><div>two</div>').distill().document)).toBe(
				' one two ',
			)
			expect(renderHTML(createHTML('<pre>a   <b>b   c</b></pre>').distill().document)).toBe(
				'<pre>a   <b>b   c</b></pre>',
			)
			expect(
				renderHTML(
					createHTML('<a href="#top">top</a>').distill({ base: 'javascript:alert(1)' }).document,
				),
			).toBe('<a href="#top">top</a>')
		})

		it('answers the README usage and start-tag fences with the values they claim', () => {
			const page = createHTML(
				'<nav>Menu</nav><main><h1>Title</h1><p>Read the <a href="/b">guide</a>.</p></main>',
			)
			const article = page.distill({ base: 'https://x.dev/docs/page' })

			expect(renderHTML(article.document)).toBe(
				'<h1>Title</h1><p>Read the <a href="https://x.dev/b">guide</a>.</p>',
			)
			expect(renderText(article.document)).toBe('Title\nRead the guide.')

			expect(parseStartTag('<html lang="en" data-note="a>b">', 0)).toEqual({
				name: 'html',
				attributes: [
					{ name: 'lang', value: 'en' },
					{ name: 'data-note', value: 'a>b' },
				],
				slashed: false,
				next: 32,
			})
			expect(parseStartTag('<html data-note="unterminated>', 0)).toBeUndefined()
		})

		// The presence guards beside the transcriptions. Each proves the transcribed line is
		// still the documented one and nothing whatever about behavior, so a fence input or a
		// documented value edited away from its transcription reddens here rather than leaving a
		// stale proof green.
		it('carries every guide fence line whose input or documented value a transcription reuses', () => {
			const claims = [
				"const page = createHTML('<h1>Title</h1><p>A <b>bold</b> word.</p>')",
				"page.document.children[0] // { category: 'element', name: 'h1', attributes: [], children: [...] }",
				'page.span(page.document) // { start: 0, end: 40 }',
				"page.find(isElementNode)?.name // 'h1'",
				"page.filter(isElementNode).map((element) => element.name) // ['h1', 'p', 'b']",
				"// ['document', 'element', 'text', 'element', 'text', 'element', 'text', 'text']",
				"adopt({ category: 'document', children: [] }) // an HTML handle",
				"adopt({ category: 'bogus' }) // undefined - rejected before any handle exists",
				"isHTMLNode({ category: 'text', value: 'a & b' }) // true - one leaf, validated from unknown",
				"node.category === 'text' ? { category: 'text', value: node.value.toUpperCase() } : node,",
				"renderHTML(shouted.document) // '<h1>TITLE</h1><p>A <b>BOLD</b> WORD.</p>'",
				"renderHTML(page.document) // '<h1>Title</h1><p>A <b>bold</b> word.</p>' - never mutated",
				'page.reduce((total, node) => (isTextNode(node) ? total + node.value.length : total), 0) // 17',
				'const elements: HTMLHandlerMap<number> = {\n\tdocument: (_, children) => children.reduce((total, value) => total + value, 0),\n\telement: (_, children) => 1 + children.reduce((total, value) => total + value, 0),\n\ttext: () => 0,\n\tcomment: () => 0,\n\tdoctype: () => 0,\n}',
				'page.fold(elements) // 3',
				"const page = createHTML('<h1>Title</h1><p>First.</p><p>Second.</p>')",
				"result.value.category // 'element' - the root's direct children only",
				'\'<div id="wrap"><p onclick="steal()">Hi <script>steal()</script>\' +',
				'\'<a href="javascript:alert(1)">bad</a></p><!-- note --></div>\',',
				"renderHTML(page.sanitize().document)\n// '<div><p>Hi <a>bad</a></p></div>'",
				"renderHTML(page.sanitize({ comments: true }).document)\n// '<div><p>Hi <a>bad</a></p><!-- note --></div>'",
				"renderHTML(page.sanitize({ elements: new Set(['p']) }).document)\n// '<p>Hi bad</p>'",
				"renderHTML(page.sanitize({ elements: ['p'] }).document) // '<p>Hi bad</p>' - same as the preceding Set",
				"renderHTML(page.sanitize({ elements: SAFE_ELEMENTS, comments: true }).document)\n// '<div><p>Hi <a>bad</a></p><!-- note --></div>'",
				'const link = createHTML(\'<a href="/guide" onclick="steal()" title="Guide">g</a>\')',
				"renderHTML(link.sanitize({ attributes: new Set(['href', 'onclick']) }).document)\n// '<a href=\"/guide\">g</a>'",
				'renderHTML(createHTML(\'<img src="/x.png" alt="x">\').sanitize().document)\n// \'<img alt="x">\' - alt kept, resource src removed by the default attributes',
				"renderHTML(createHTML('<a href=\"java&#115;cript:alert(1)\">bad</a>').sanitize().document)\n// '<a>bad</a>' - the entity-obfuscated scheme is decoded and refused",
				'renderHTML(\n\tcreateHTML(\'<table><tr><td align=" Center ">c</td></tr></table><p align="center">p</p>\').sanitize(\n\t\t{ attributes: [\'align\'] },\n\t).document,\n)\n// \'<table><tr><td align="center">c</td></tr></table><p>p</p>\' - only a cell keeps trimmed lowercase align',
				'\'<li><input type="checkbox" checked name="done" onclick="steal()"> Weigh</li>\',',
				"renderHTML(task.sanitize().document) // '<li> Weigh</li>'",
				"renderHTML(task.sanitize({ elements: [...SAFE_ELEMENTS, 'input'] }).document)\n// '<li><input type=\"checkbox\" checked disabled> Weigh</li>'",
				'html: \'<nav>Menu</nav><main><h1>Title</h1><p>Read the <a href="/b">guide</a>.</p></main>\',',
				"url: 'https://x.dev/docs/page',",
				'const safe = page.sanitize()',
				'const article = page.distill({ base: content.url })',
				'renderHTML(article.document) // \'<h1>Title</h1><p>Read the <a href="https://x.dev/b">guide</a>.</p>\'',
				"renderText(article.document) // 'Title\\nRead the guide.'",
				"renderText(safe.document) // 'Menu\\nTitle\\nRead the guide.'",
				"const narrow = page.distill({ boilerplate: ['footer'], elements: new Set(['h1', 'p', 'a']) })",
				"narrow.document.category // 'document' - always a handle, never a string",
				"const [document, spans] = parseProvenance('<nav>x</nav><main><p>Keep<!-- drop --></p></main>')",
				'spans.get(document) // { start: 0, end: 49 }',
				'const [region] = extractRegion(document, REGION_ELEMENTS)',
				"const [pruned] = pruneDocument(region, (node) => (node.category === 'comment' ? [] : [node]))",
				"renderHTML(pruned)\n// '<p>Keep</p>' - [] drops, node.children unwraps, [node] keeps",
				"node.category === 'text' ? { category: 'text', value: node.value.toLowerCase() } : node,",
				"renderText(lowered) // 'x\\nkeep'",
				'const categories = [...walkNodes(region)].map((node) => node.category)',
				"// ['document', 'element', 'text', 'comment'] - depth-first, pre-order, root included",
				'const leaves: HTMLHandlerMap<number> = {\n\tdocument: (_, children) => children.reduce((total, value) => total + value, 0),\n\telement: (_, children) => children.reduce((total, value) => total + value, 0),\n\ttext: () => 1,\n\tcomment: () => 1,\n\tdoctype: () => 1,\n}',
				'foldNode(region, leaves) // 2',
				"mergeText([\n\t{ category: 'text', value: 'a ' },\n\t{ category: 'text', value: 'b' },\n]) // [{ category: 'text', value: 'a b' }]",
				"collapseText([{ category: 'text', value: ' a \\n b ' }])[0]\n// [{ category: 'text', value: ' a b ' }]",
				// Every line carrying a non-ASCII literal is written as a code-point escape, here and
				// in the transcription it guards, because a retyped character would compare against
				// itself and pass while documenting a different one: U+03A9 and U+2126 render
				// identically.
				"const [normalized, shifts] = normalizeSource('A\\r\\n\u{1d54f}')",
				"normalized // 'A\\n\u{1d54f}'",
				"lowercaseASCII('HTML-\u{3a9}') // 'html-\u{3a9}' - Unicode is preserved",
				'shifts // [1] - the newline at index 1 lost its carriage return',
				'projectSpan(shifts, 2, 4) // { start: 3, end: 5 }',
				"normalizeSource('plain') // ['plain', []] - no carriage return or U+0000, no copy",
				"parseStartTag('<html lang=\"en\" data-bs-theme=\"light\">', 0)\n// { name: 'html', attributes: [{ name: 'lang', value: 'en' }, { name: 'data-bs-theme', value: 'light' }], slashed: false, next: 38 }",
				"parseStartTag('<html data-note=\"unterminated>', 0) // undefined",
				"scanTag('<IMG SRC=\"x.png\" alt=hi />', 0)\n// { name: 'img', attributes: [{ name: 'src', value: 'x.png' }, { name: 'alt', value: 'hi' }], final: false, next: 26 }",
				"scanAttributes(' HREF=\"/a\" disabled href=\"/b\"')\n// [{ name: 'href', value: '/a' }, { name: 'disabled' }] - lowercased, first wins, valueless stays valueless",
				"scanComment('<![CDATA[x]]>', 0) // { node: { category: 'comment', value: '[CDATA[x]]' }, next: 13 }",
				"scanDoctype('<!DOCTYPE html>', 0) // { node: { category: 'doctype', name: 'html' }, next: 15 }",
				"scanRawText('a < b</SCRIPT>tail', 0, 'script')\n// { node: { category: 'text', value: 'a < b' }, span: { start: 0, end: 5 }, next: 14, closed: true }",
				"decodeEntities('a &amp; b &#169; c &bogus;') // 'a & b \u{a9} c &bogus;'",
				'isHTMLCodePoint(0x1f600) // true',
				'isHTMLCodePoint(0xd800) // false - surrogate',
				"encodeText('a & b < c') // 'a &amp; b &lt; c'",
				"encodeAttribute('a \"b\" & c') // 'a &quot;b&quot; &amp; c'",
				"collapseSpace('  a \\n\\t b  ') // 'a b'",
				"sanitizeURL('java&#115;cript:alert(1)', SAFE_URL_SCHEMES) // '' - decoded first, then refused",
				"sanitizeURL('/docs/page', SAFE_URL_SCHEMES) // '/docs/page' - relative is always allowed",
				"resolveURL('../a', 'https://x.dev/docs/page') // 'https://x.dev/a'",
				'const anchor = parseDocument(\'<a href="javascript:alert(1)" title="Home" onclick="x()">t</a>\')',
				"findAttribute(anchor, 'TITLE') // 'Home' - case-insensitive; '' would mean present-but-valueless",
				"sanitizeAttributes(anchor, SAFE_ATTRIBUTES, SAFE_URL_SCHEMES) // [{ name: 'title', value: 'Home' }]",
				"resolveAttributes(anchor, 'https://x.dev/docs/') // href resolved, other names lowercased",
				"matchesVoidElement('BR') // true - case-insensitive, derived from the name, never stored",
				"matchesRawElement('script') // true",
				"matchesLiteralElement('title') // true",
				"matchesBlockElement('p') // true",
				"HIDDEN_ELEMENTS.includes('ix:header') // true",
				'HTML_MAX_COLSPAN // 32',
				'HTML_MAX_ROWSPAN // 64',
				'const hiddenBlock = parseDocument(\'<div style="display: none">note</div>\').children[0]',
				"hiddenBlock?.category === 'element' ? matchesHiddenElement(hiddenBlock) : false // true",
				'const box = parseDocument(\'<input type="CheckBox" name="agree">\').children[0]',
				"box?.category === 'element' ? matchesCheckboxElement(box) : false // true",
				"spanTable?.category === 'element' ? extractHTMLTableGrid(spanTable).columns : 0 // 2",
				"matchesSafeURL('/a') // true - relative",
				"matchesSafeURL('javascript:x') // false - refused whatever the scheme set says",
				"matchesSafeURL('ftp://x.dev', new Set(['ftp'])) // true - a caller may widen the safe schemes",
				'const image = parseDocument(\'<img src="a.png" alt="A">\').children[0]',
				'matchesEmptyElement(image) // true',
				"const page = createHTML('<P CLASS=a>x<BR/></P>')",
				'renderHTML(page.document) // \'<p class="a">x<br></p>\' - canonical, not byte-identical to the input',
				'parseDocument(renderHTML(page.document)) // deep-equals page.document',
				'renderHTML(parseDocument(renderHTML(page.document))) === renderHTML(page.document) // true',
				'const clean = page.sanitize().document',
				'renderHTML(createHTML(clean).sanitize().document) === renderHTML(clean) // true',
				'renderHTML(createHTML(renderHTML(clean)).sanitize().document) === renderHTML(clean) // true',
				'goes whole in the parser and in the sanitizer, so a `script` body or a `hidden` region there never survives as text.',
				'Past level `MAX_DEPTH` a `boilerplate` region is already text, so its words stay.',
				'A document or element reached a second time, through a cycle or a second parent, is refused; a text, comment, or doctype leaf can sit at several positions.',
				'Reduces an HTML node bottom-up over an iterative post-order walk, the one spine every tree pass folds on.',
				'`<html><head><title>Weekly</title></head><body><p>B</p></body></html>` sanitizes to `<p>B</p>`, not `Weekly<p>B</p>`. An allowlist that names `title` keeps it down to level `MAX_DEPTH`, and the result reads `<title>Weekly</title><p>B</p>`.',
				'and neither is `javascript&\\tcolon;`, whose tab hides the reference from the first decode and is gone before the second.',
				"so `<div>one</div><div>two</div>` renders as `' one two '`, never `'onetwo'`",
				'so `<pre>a   <b>b   c</b></pre>` keeps every space, inside the `b` too.',
				'`<a href="#top">` distilled against the base `javascript:alert(1)` keeps `#top`.',
			]
			expect(claims.filter((claim) => !guideText.includes(claim))).toEqual([])
		})

		it('carries every README fence line whose input or documented value the transcription reuses', () => {
			const claims = [
				'\'<nav>Menu</nav><main><h1>Title</h1><p>Read the <a href="/b">guide</a>.</p></main>\',',
				"const article = page.distill({ base: 'https://x.dev/docs/page' })",
				'renderHTML(article.document) // \'<h1>Title</h1><p>Read the <a href="https://x.dev/b">guide</a>.</p>\'',
				"renderText(article.document) // 'Title\\nRead the guide.'",
				"parseStartTag('<html lang=\"en\" data-note=\"a>b\">', 0)\n// { name: 'html', attributes: [{ name: 'lang', value: 'en' }, { name: 'data-note', value: 'a>b' }], slashed: false, next: 32 }",
				"parseStartTag('<html data-note=\"unterminated>', 0) // undefined",
			]
			expect(claims.filter((claim) => !readmeText.includes(claim))).toEqual([])
		})
	})
})
