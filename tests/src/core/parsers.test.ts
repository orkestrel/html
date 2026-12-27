import type { ElementNode } from '@src/core'
import type { MatrixTime } from '@orkestrel/test'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import {
	MAX_DEPTH,
	PREFORMATTED_ELEMENTS,
	isHTMLDocument,
	parseDocument,
	parseProvenance,
	pruneDocument,
	collapseSpace,
	renderHTML,
	renderText,
	walkNodes,
} from '@src/core'
import { attempt, seededRandom } from '@orkestrel/contract'
import {
	appendMatrixConflict,
	collectMatrixOwed,
	dropMatrixRow,
	scanMatrix,
	scanMatrixCases,
	scanMatrixIdle,
	scanMatrixSilent,
	scanMatrixSpoken,
	scanMatrixTransitions,
	scanMatrixUnlisted,
} from '@orkestrel/test'
import { readMatrix } from '@orkestrel/test/server'
import { describe, expect, it } from 'vitest'
import {
	PARSER_FEED_LEADS,
	PARSER_HEAD_EVENTS,
	PARSER_HEAD_STATES,
	TEST_SEED,
	auditCommentCorpus,
	buildDeepHTMLInput,
	buildHTMLAlphabetSources,
	buildHTMLAttributeInput,
	buildHTMLCommentEnumeration,
	buildHTMLDifferentialSources,
	buildHTMLImpliedSources,
	buildHTMLOverflowSources,
	buildHTMLRoundtripCorpus,
	buildHTMLSanitizerCorpus,
	buildHTMLTagEndSources,
	buildMixedHTMLInput,
	buildNestedHTMLSource,
	buildUncappedHTMLDocument,
	collectKeptHTMLWords,
	collectParserMatrixCases,
	collectUnsafeCommentValues,
	describeHTMLParse,
	extractHTMLText,
	hasAdjacentHTMLText,
	hasRestatedHTMLOverflow,
	isHTMLRecoveryTrigger,
	matchesUncappedHTMLParse,
	measureHTMLDepth,
	parseProvenanceOracle,
} from '../../setup.js'
import { HTML_MATRIX_DIRECTORY } from '../../setupServer.js'

const PARSERS_MATRIX = readMatrix(fileURLToPath(HTML_MATRIX_DIRECTORY), 'parsers')

describe('parseDocument recovery table', () => {
	it('returns provenance without changing parseDocument bare-document callers', () => {
		const [document, spans] = parseProvenance('<p>x</p>')
		expect(parseDocument('<p>x</p>')).toEqual(document)
		expect(spans.get(document)).toEqual({ start: 0, end: 8 })
		expect([...walkNodes(document)].map((node) => spans.get(node))).toEqual([
			{ start: 0, end: 8 },
			{ start: 0, end: 8 },
			{ start: 3, end: 4 },
		])
	})

	it('leaves void element start tags empty and discards stray closes', () => {
		const document = parseDocument('<p>a<br>b</br>c<img src=x></p>')
		const paragraph = document.children[0]
		if (paragraph?.category !== 'element') throw new Error('expected paragraph')
		expect(paragraph.children.map((node) => node.category)).toEqual([
			'text',
			'element',
			'text',
			'element',
		])
		const elements = paragraph.children.filter(
			(node): node is ElementNode => node.category === 'element',
		)
		expect(elements.map((node) => node.children)).toEqual([[], []])
	})

	// F1. A browser inserts and pops each of these at once, so the text after one is its sibling.
	it.for(['basefont', 'bgsound', 'frame', 'keygen', 'param'])(
		'parses a legacy `%s` childless and renders it with no end tag',
		(name) => {
			const document = parseDocument(`<div><${name} title="a">text</${name}>after</div>`)
			expect(document.children).toEqual([
				{
					category: 'element',
					name: 'div',
					attributes: [],
					children: [
						{
							category: 'element',
							name,
							attributes: [{ name: 'title', value: 'a' }],
							children: [],
						},
						{ category: 'text', value: 'textafter' },
					],
				},
			])
			expect(renderHTML(document)).toBe(`<div><${name} title="a">textafter</div>`)
		},
	)

	it('coalesces text separated only by a discarded void close tag', () => {
		const document = parseDocument('<p>a<br>b</br>c</p>')
		const paragraph = document.children[0]
		if (paragraph?.category !== 'element') throw new Error('expected paragraph')
		expect(paragraph.children).toEqual([
			{ category: 'text', value: 'a' },
			{ category: 'element', name: 'br', attributes: [], children: [] },
			{ category: 'text', value: 'bc' },
		])
		expect(hasAdjacentHTMLText(document)).toBe(false)
	})

	it('parses script and style bodies as one verbatim text child without scanning nested tags', () => {
		const document = parseDocument(
			'<script>if (a < b) &amp;<style>x</style></SCRIPT><style><b>&copy;</b></style>',
		)
		expect(document.children).toEqual([
			{
				category: 'element',
				name: 'script',
				attributes: [],
				children: [{ category: 'text', value: 'if (a < b) &amp;<style>x</style>' }],
			},
			{
				category: 'element',
				name: 'style',
				attributes: [],
				children: [{ category: 'text', value: '<b>&copy;</b>' }],
			},
		])
	})

	it('decodes entity references into one literal text child inside title and textarea bodies', () => {
		expect(parseDocument('<title>&lt;b&gt;&amp;</TITLE><textarea>&copy;</textarea>')).toEqual({
			category: 'document',
			children: [
				{
					category: 'element',
					name: 'title',
					attributes: [],
					children: [{ category: 'text', value: '<b>&' }],
				},
				{
					category: 'element',
					name: 'textarea',
					attributes: [],
					children: [{ category: 'text', value: '©' }],
				},
			],
		})
	})

	it('closes implied open tags when new li, dt, dd, option, optgroup, rt, and rp tags start', () => {
		const cases = [
			'<ul><li>a<li>b</ul>',
			'<dl><dt>a<dd>b<dt>c</dl>',
			'<select><option>a<option>b<optgroup><option>c</select>',
			'<ruby><rt>a<rp>b<rt>c</ruby>',
		]
		for (const source of cases) {
			const document = parseDocument(source)
			expect(isHTMLDocument(document)).toBe(true)
			expect(measureHTMLDepth(document)).toBeLessThanOrEqual(3)
		}
		const list = parseDocument(cases[0] ?? '').children[0]
		if (list?.category !== 'element') throw new Error('expected list')
		expect(list.children.filter((node) => node.category === 'element')).toHaveLength(2)
	})

	it('closes open p tags on block starts and implies configured closes for table row and cell starts', () => {
		const document = parseDocument('<p>one<div>two</div><table><tr><td>x<td>y<tr><th>z</table>')
		expect(
			document.children.map((node) => (node.category === 'element' ? node.name : 'text')),
		).toEqual(['p', 'div', 'table'])
		const table = document.children[2]
		if (table?.category !== 'element') throw new Error('expected table')
		expect(extractHTMLText({ category: 'document', children: [table] })).toBe('xyz')
		expect(isHTMLDocument(document)).toBe(true)
	})

	it('closes a keyed ancestor through intervening inline elements', () => {
		expect(renderHTML(parseDocument('<p><b>x<div>y'))).toBe('<p><b>x</b></p><div>y</div>')
	})

	it('keeps a paragraph open across a button scope barrier', () => {
		expect(renderHTML(parseDocument('<p><button>x<div>y'))).toBe(
			'<p><button>x<div>y</div></button></p>',
		)
	})

	it('keeps an outer list item open while inner list item siblings imply closes', () => {
		expect(renderHTML(parseDocument('<ul><li>x<ul><li>y<li>z'))).toBe(
			'<ul><li>x<ul><li>y</li><li>z</li></ul></li></ul>',
		)
	})

	it('closes a description entry through an intervening inline element', () => {
		expect(renderHTML(parseDocument('<dl><dt><b>x<dd>y'))).toBe(
			'<dl><dt><b>x</b></dt><dd>y</dd></dl>',
		)
	})

	it('keeps a description entry open across a nested description list barrier', () => {
		expect(renderHTML(parseDocument('<dl><dt>x<dl><dd>y'))).toBe(
			'<dl><dt>x<dl><dd>y</dd></dl></dt></dl>',
		)
	})

	it('rules a blocked deep candidate without abandoning a shallower open cell', () => {
		expect(renderHTML(parseDocument('<table><tr><td><p><button>x<td>y'))).toBe(
			'<table><tr><td><p><button>x</button></p></td><td>y</td></tr></table>',
		)
	})

	it('keeps a paragraph open across an applet barrier', () => {
		expect(renderHTML(parseDocument('<p><applet>x<div>y'))).toBe(
			'<p><applet>x<div>y</div></applet></p>',
		)
	})

	it('keeps a paragraph open across an object barrier', () => {
		expect(renderHTML(parseDocument('<p><object>x<div>y'))).toBe(
			'<p><object>x<div>y</div></object></p>',
		)
	})

	it('keeps a paragraph open across a marquee barrier', () => {
		expect(renderHTML(parseDocument('<p><marquee>x<div>y'))).toBe(
			'<p><marquee>x<div>y</div></marquee></p>',
		)
	})

	it('keeps a paragraph open across a template barrier', () => {
		expect(renderHTML(parseDocument('<p><template>x<div>y'))).toBe(
			'<p><template>x<div>y</div></template></p>',
		)
	})

	it('keeps a list item open across a special element barrier', () => {
		expect(renderHTML(parseDocument('<li><blockquote>x<li>y'))).toBe(
			'<li><blockquote>x<li>y</li></blockquote></li>',
		)
	})

	it('keeps a list item open across a table barrier', () => {
		expect(renderHTML(parseDocument('<li><table>x<li>y'))).toBe(
			'<li><table>x<li>y</li></table></li>',
		)
	})

	it('keeps an option open across a select barrier', () => {
		expect(renderHTML(parseDocument('<option><select>x<option>y'))).toBe(
			'<option><select>x<option>y</option></select></option>',
		)
	})

	it('keeps a ruby annotation open across a ruby barrier', () => {
		expect(renderHTML(parseDocument('<rt><ruby>x<rt>y'))).toBe('<rt><ruby>x<rt>y</rt></ruby></rt>')
	})

	it('reaches a represented implied closer through the depth overflow stack', () => {
		const ancestors = '<x>'.repeat(MAX_DEPTH - 1)
		const closes = '</x>'.repeat(MAX_DEPTH - 1)
		expect(renderHTML(parseDocument(`${ancestors}<p><b>x<div>y`))).toBe(
			`${ancestors}<p>x</p><div>y</div>${closes}`,
		)
	})

	// Claim 3. The overflow search reads `head`, so a `head` past the cap closes and bars no `li` close.
	it('closes a `head` opened past MAX_DEPTH at a start tag, so a later `li` still closes its sibling', () => {
		const ancestors = '<div>'.repeat(MAX_DEPTH - 1)
		const items = walkNodes(parseDocument(`${ancestors}<li>a<head><p>b<li>c`))
			.filter((node) => node.category === 'element' && node.name === 'li')
			.map((node) => renderHTML(node))
			.toArray()
		expect(items).toEqual(['<li>a b</li>', '<li>c</li>'])
	})

	it.for([
		['a<!--c-->b', 'a<!--c-->b'],
		['<p>a<!--c-->b<!DOCTYPE x>c</p>', 'abc'],
		['<form>a<!--c--></form>b', 'b'],
		['<b><p>one</b>two', 'one two'],
		['<b><form>x</b>y', 'y'],
		['<form><div></form>y', 'y'],
		['<p hidden>x<p>y', 'y'],
		['<select><option>a<option>b</select>c', 'c'],
		['<svg>x', ''],
		['<title>&lt;b></title>x<textarea>\ny</textarea>', 'x'],
		['a<script>x()<p></script><style>p{}</style>b', 'ab'],
		['<br>a<br><br>b<br>', 'a b'],
		['a <p>b</p>\nc', 'a b\nc'],
		['a&#10;<p>b', 'a\nb'],
		['a<svg><p>x</p></svg>b', 'ab'],
	])('reads %j past MAX_DEPTH as %j', ([tail = '', content = '']) => {
		const document = parseDocument(buildNestedHTMLSource(MAX_DEPTH, tail))
		expect(renderHTML(document)).toBe(buildNestedHTMLSource(MAX_DEPTH, content))
		expect(isHTMLDocument(document)).toBe(true)
		expect(hasAdjacentHTMLText(document)).toBe(false)
	})

	it('keeps every word outside a refused element past MAX_DEPTH and none inside one on generated sources', () => {
		const mismatches = buildHTMLOverflowSources(4_000, TEST_SEED).flatMap((source) => {
			const uncapped = buildUncappedHTMLDocument(source)
			const kept = collectKeptHTMLWords(uncapped)
			const parsed = extractHTMLText(parseDocument(source)).match(/w\d+/g) ?? []
			const pruned = pruneDocument(uncapped, (node) => [node])[0]
			const built = extractHTMLText(pruned).match(/w\d+/g) ?? []
			const words = [parseDocument(source), uncapped, pruned].map((document) =>
				collapseSpace(renderText(document)),
			)
			return isDeepStrictEqual([parsed, built], [kept, kept]) && new Set(words).size === 1
				? []
				: [{ source: source.replaceAll('<div>', ''), kept, parsed, built, words }]
		})
		expect(mismatches).toEqual([])
	}, 30_000)

	it('keeps two words apart at each edge of an inline level-64 element and traces both', () => {
		const ancestors = '<div>'.repeat(MAX_DEPTH - 1)
		const readings = ['<b>a<br></b>c', 'one<span><p>two</p></span>', '<b><br></b>c'].map((tail) => {
			const source = `${ancestors}${tail}`
			const [document, spans] = parseProvenance(source)
			return walkNodes(document)
				.filter((node) => node.category === 'text')
				.map((node) => [node.value, source.slice(spans.get(node)?.start, spans.get(node)?.end)])
				.toArray()
		})
		expect(readings).toEqual([
			[
				['a ', 'a<br>'],
				['c', 'c'],
			],
			[
				['one', 'one'],
				[' two ', 'two</p>'],
			],
			[
				[' ', '<br>'],
				['c', 'c'],
			],
		])
	})

	it('spans the text past MAX_DEPTH by its own source pieces', () => {
		const source = `${'<div>'.repeat(MAX_DEPTH)}a<p>b<script>x()</script></p>c`
		const [document, spans] = parseProvenance(source)
		const text = walkNodes(document).find((node) => node.category === 'text')
		expect(text).toEqual({ category: 'text', value: 'a b c' })
		expect(text === undefined ? undefined : spans.get(text)).toEqual({
			start: source.indexOf('a<p>'),
			end: source.length,
		})
		expect(spans.size).toBe(walkNodes(document).toArray().length)
	})

	it.for([64, 65, 200])('keeps the leaf word of a %i-level quote chain', (levels) => {
		const document = parseDocument(`${'<blockquote>'.repeat(levels)}leaf`)
		expect(measureHTMLDepth(document)).toBe(MAX_DEPTH)
		expect(extractHTMLText(document)).toBe('leaf')
	})

	it('closes the nearest matching tag and implicitly closes spanned elements on mis-nested closes', () => {
		const document = parseDocument('<b><i>x</b>y</i>')
		expect(document.children).toEqual([
			{
				category: 'element',
				name: 'b',
				attributes: [],
				children: [
					{
						category: 'element',
						name: 'i',
						attributes: [],
						children: [{ category: 'text', value: 'x' }],
					},
				],
			},
			{ category: 'text', value: 'y' },
		])
	})

	it('discards a stray close tag with no open match', () => {
		expect(parseDocument('</p>kept</unknown>').children).toEqual([
			{ category: 'text', value: 'kept' },
		])
	})

	it('parses unknown and custom elements as ordinary elements with children', () => {
		expect(parseDocument('<my-widget data-x=1>hello</my-widget>').children[0]).toEqual({
			category: 'element',
			name: 'my-widget',
			attributes: [{ name: 'data-x', value: '1' }],
			children: [{ category: 'text', value: 'hello' }],
		})
	})

	it('lowercases attribute names and keeps first values for duplicates', () => {
		const element = parseDocument('<DIV ID=first id=second CLASS="x">x</DIV>').children[0]
		if (element?.category !== 'element') throw new Error('expected element')
		expect(element.name).toBe('div')
		expect(element.attributes).toEqual([
			{ name: 'id', value: 'first' },
			{ name: 'class', value: 'x' },
		])
	})

	it('recovers from malformed and unterminated attributes without trusting later markup', () => {
		const document = parseDocument('<div disabled title="oops><p>safe</p>')
		const div = document.children[0]
		if (div?.category !== 'element') throw new Error('expected recovered element')
		expect(div.attributes).toEqual([{ name: 'disabled' }, { name: 'title' }])
		expect(div.children[0]?.category).toBe('element')
		expect(extractHTMLText(document)).toBe('safe')
	})

	it('keeps a less-than sign not followed by a markup starter as literal text', () => {
		expect(extractHTMLText(parseDocument('1 < 2 <<x'))).toBe('1 < 2 <')
	})

	it('parses processing instructions, non-doctype declarations, and CDATA as comments', () => {
		expect(parseDocument('<?work?><!ENTITY x><![CDATA[a<b]]>').children).toEqual([
			{ category: 'comment', value: 'work?' },
			{ category: 'comment', value: 'ENTITY x' },
			{ category: 'comment', value: '[CDATA[a<b]]' },
		])
	})

	it('extends an unterminated comment to the end of input', () => {
		expect(parseDocument('a<!--open').children).toEqual([
			{ category: 'text', value: 'a' },
			{ category: 'comment', value: 'open' },
		])
	})

	it('drops an incomplete tag at EOF without losing preceding text', () => {
		const document = parseDocument('<div>kept<span')
		expect(extractHTMLText(document)).toBe('kept')
		expect(isHTMLDocument(document)).toBe(true)
	})

	it('degrades depth beyond MAX_DEPTH at the deepest allowed element while keeping text', () => {
		const document = parseDocument(buildDeepHTMLInput(10_000, 'deep text'))
		expect(measureHTMLDepth(document)).toBe(MAX_DEPTH)
		expect(extractHTMLText(document)).toBe('deep text')
		expect(isHTMLDocument(document)).toBe(true)
	})

	it('normalizes CRLF, lone CR, and null before parsing', () => {
		expect(parseDocument('<p>a\r\nb\rc\0d</p>')).toEqual(parseDocument('<p>a\nb\nc\uFFFDd</p>'))
	})
})

describe('parseDocument entities and declarations', () => {
	it('decodes numeric and named entities in text and attribute values', () => {
		const document = parseDocument('<p title="&#x41;&#65;&amp;">&lt;&#128512;&euro;&unknown;</p>')
		const paragraph = document.children[0]
		if (paragraph?.category !== 'element') throw new Error('expected paragraph')
		expect(paragraph.attributes).toEqual([{ name: 'title', value: 'AA&' }])
		expect(extractHTMLText(document)).toBe('<😀€&unknown;')
	})

	it('turns invalid numeric scalars into replacement characters', () => {
		expect(extractHTMLText(parseDocument('&#0;&#xDFFF;&#x110000;'))).toBe('\uFFFD\uFFFD\uFFFD')
	})

	it('keeps a doctype in source order with public and system identifiers', () => {
		expect(
			parseDocument('before<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "legacy.dtd">after')
				.children,
		).toEqual([
			{ category: 'text', value: 'before' },
			{
				category: 'doctype',
				name: 'html',
				public: '-//W3C//DTD HTML 4.01//EN',
				system: 'legacy.dtd',
			},
			{ category: 'text', value: 'after' },
		])
	})
})

describe('parseDocument malformed corpus totality', () => {
	// Timeout basis for the sized parses that follow: each measured 25–137 ms across the
	// scoped `test:src:core` runs on 2026-08-24, so 30 s is far past any loaded-host reading and
	// catches a hang rather than grading the parse. The growth pairs these inputs came from live
	// in the benchmark block at the end of this file.
	it('parses 15,000 repeated raw elements into one empty script element each', () => {
		const document = parseDocument('<script></script>'.repeat(15_000))
		expect(document.children).toHaveLength(15_000)
		expect(document.children[0]).toEqual({
			category: 'element',
			name: 'script',
			attributes: [],
			children: [{ category: 'text', value: '' }],
		})
		expect(document.children[14_999]).toEqual({
			category: 'element',
			name: 'script',
			attributes: [],
			children: [{ category: 'text', value: '' }],
		})
		expect(isHTMLDocument(document)).toBe(true)
	}, 30_000)

	it('caps a 24,000-deep open run at MAX_DEPTH and discards the unmatched closes after it', () => {
		const document = parseDocument(`${'<x>'.repeat(24_000)}${'</y>'.repeat(24_000)}`)
		expect(measureHTMLDepth(document)).toBe(MAX_DEPTH)
		expect(document.children).toHaveLength(1)
		expect(isHTMLDocument(document)).toBe(true)
	}, 30_000)

	it('discards 100,000 unmatched closes against a full open-element stack', () => {
		const document = parseDocument(`${'<x>'.repeat(MAX_DEPTH)}${'</y>'.repeat(100_000)}`)
		expect(measureHTMLDepth(document)).toBe(MAX_DEPTH)
		expect(document.children).toHaveLength(1)
		expect(isHTMLDocument(document)).toBe(true)
	}, 30_000)

	it('collapses 192,000 duplicate quoted attributes to one first-wins attribute', () => {
		const document = parseDocument(buildHTMLAttributeInput(192_000))
		const element = document.children[0]
		if (element?.category !== 'element') throw new Error('expected element')
		expect(element.name).toBe('x')
		expect(element.attributes).toEqual([{ name: 'a', value: '' }])
		expect(document.children).toHaveLength(1)
		expect(isHTMLDocument(document)).toBe(true)
	}, 30_000)

	it('parses mixed attribute, raw-element, and close-soup pressure into its documented shape', () => {
		const document = parseDocument(buildMixedHTMLInput(20_000))
		expect(document.children).toHaveLength(20_002)
		expect(measureHTMLDepth(document)).toBe(MAX_DEPTH)
		expect(isHTMLDocument(document)).toBe(true)
	}, 30_000)

	const cases = [
		'',
		'<',
		'</',
		'<!',
		'<?',
		'<!--',
		'<div',
		'<div a="',
		'<script>unterminated <b>&amp;',
		'<style><script>nested</script>',
		'</a></b></c>'.repeat(1000),
		'<'.repeat(10_000),
		'\0\r\r\n',
	]

	it.for(cases.map((source) => [JSON.stringify(source.slice(0, 32)), source] as const))(
		'never throws for %s',
		([, source]) => {
			const outcome = attempt(() => parseDocument(source))
			expect(outcome.success).toBe(true)
			expect(outcome.success && isHTMLDocument(outcome.value)).toBe(true)
		},
	)

	it('never emits adjacent text siblings across the malformed corpus', () => {
		for (const source of cases) expect(hasAdjacentHTMLText(parseDocument(source))).toBe(false)
	})

	it('survives a 100,000-tag flood without throwing and returns a guard-valid document', () => {
		const source = '<div>'.repeat(100_000)
		const outcome = attempt(() => parseDocument(source))
		expect(outcome.success).toBe(true)
		expect(outcome.success && isHTMLDocument(outcome.value)).toBe(true)
	})

	it('discards 100,000 stray close tags and retains following text', () => {
		const document = parseDocument(`${'</div>'.repeat(100_000)}kept`)
		expect(extractHTMLText(document)).toBe('kept')
		expect(isHTMLDocument(document)).toBe(true)
	})

	it('keeps __proto__ as an ordinary own attribute name', () => {
		const element = parseDocument('<x __proto__=safe constructor=also-safe>x</x>').children[0]
		if (element?.category !== 'element') throw new Error('expected custom element')
		expect(element.attributes).toEqual([
			{ name: '__proto__', value: 'safe' },
			{ name: 'constructor', value: 'also-safe' },
		])
		expect(Object.getPrototypeOf(element.attributes[0])).toBe(Object.prototype)
	})
})

describe('parseDocument parse and guard soundness', () => {
	it('constructs representable comments throughout the representative roundtrip corpus', () => {
		const violations = buildHTMLRoundtripCorpus().flatMap(collectUnsafeCommentValues)
		expect(violations).toEqual([])
	})

	it('preserves all 57,812 unique bounded comment-token sources exhaustively', () => {
		const sources = buildHTMLCommentEnumeration()
		const { invariantFailures, roundtripFailures } = auditCommentCorpus(sources)
		expect(sources).toHaveLength(57_812)
		expect(invariantFailures).toEqual([])
		expect(roundtripFailures).toEqual([])
	})

	it('returns a guard-valid document for every representative parse input', () => {
		const sources = [
			'plain',
			'<!doctype html>',
			'<main><h1>Title</h1><p>Text<br>more</p></main>',
			'<script>x < y && y > z</script>',
			'<table><tr><td>a<td>b</table>',
			buildDeepHTMLInput(MAX_DEPTH + 20),
		]
		for (const source of sources) expect(isHTMLDocument(parseDocument(source))).toBe(true)
	})

	it('retains text through mixed malformed close-tag soup', () => {
		const source = '<a>one<b>two</a>three</b><custom>four'
		expect(extractHTMLText(parseDocument(source))).toBe('onetwothreefour')
	})
})

describe('parseProvenance differential against the bec4eac walk', () => {
	it('equals the oracle over the roundtrip and sanitizer corpora outside the recovery filter', () => {
		const sources = [
			...buildHTMLDifferentialSources(),
			...buildHTMLSanitizerCorpus().map((entry) => entry.source),
		]
		const compared = sources.filter((source) => !isHTMLRecoveryTrigger(source))
		const restated = compared.filter((source) =>
			hasRestatedHTMLOverflow(buildUncappedHTMLDocument(source)),
		)
		const mismatches = compared.filter(
			(source) =>
				JSON.stringify(parseProvenance(source)[0]) !== JSON.stringify(parseDocument(source)) ||
				(!restated.includes(source) &&
					describeHTMLParse(parseProvenance(source)) !==
						describeHTMLParse(parseProvenanceOracle(source))),
		)
		expect(compared.length).toBeGreaterThan(sources.length * 0.9)
		expect(restated).toHaveLength(4)
		expect(mismatches).toEqual([])
		expect(restated.filter((source) => !matchesUncappedHTMLParse(source))).toEqual([])
	})

	it(
		'equals the oracle on every generated string over the tag alphabet',
		{ timeout: 120_000 },
		() => {
			const sources = buildHTMLAlphabetSources('<a/\'"> =!-x', 5)
			const mismatches = sources.filter(
				(source) =>
					!isHTMLRecoveryTrigger(source) &&
					describeHTMLParse(parseProvenance(source)) !==
						describeHTMLParse(parseProvenanceOracle(source)),
			)
			expect(sources).toHaveLength(177_155)
			expect(mismatches).toEqual([])
		},
	)

	it(
		'ends every tag where the oracle ends it on every short source and on seeded tag pieces',
		{ timeout: 120_000 },
		() => {
			const enumerated = buildHTMLAlphabetSources('<>"\'=/ ap', 6)
			// The shortest source a quoted `>` or `<` decides has 8 characters, so each lead opens a value first.
			const tails = buildHTMLAlphabetSources('<>"\'=/ ap', 5)
			const led = [
				'<p a" a="',
				'</p a="',
				'<style></style a="',
				'<p a="<"a="',
				'</p a="<"a="',
				'<style></style a="<"a="',
			].flatMap((lead) => tails.map((tail) => `${lead}${tail}`))
			const seeded = buildHTMLTagEndSources(50_000, TEST_SEED).filter(
				(source) => !isHTMLRecoveryTrigger(source),
			)
			const mismatches = [...led, ...enumerated, ...seeded].filter(
				(source) =>
					describeHTMLParse(parseProvenance(source)) !==
					describeHTMLParse(parseProvenanceOracle(source)),
			)
			expect(enumerated).toHaveLength(597_870)
			expect(led).toHaveLength(398_574)
			expect(seeded).toHaveLength(48_729)
			expect(mismatches.slice(0, 20)).toEqual([])
		},
	)

	it('closes the element the oracle closes on generated implied-close sequences', () => {
		const sources = buildHTMLImpliedSources(4_000, TEST_SEED).filter(
			(source) => !isHTMLRecoveryTrigger(source),
		)
		const restated = sources.filter((source) =>
			hasRestatedHTMLOverflow(buildUncappedHTMLDocument(source)),
		)
		const mismatches = sources.filter(
			(source) =>
				!restated.includes(source) &&
				describeHTMLParse(parseProvenance(source)) !==
					describeHTMLParse(parseProvenanceOracle(source)),
		)
		expect(restated).toHaveLength(556)
		expect(mismatches).toEqual([])
		expect(
			restated
				.filter((source) => !matchesUncappedHTMLParse(source))
				.map((source) => source.replaceAll('<div>', '')),
		).toEqual([])
		expect(renderHTML(parseDocument('<li>a<p>b<li>c'))).toBe('<li>a<p>b</p></li><li>c</li>')
	})

	it('keeps scanning tags after a close tag whose name is not a letter', () => {
		expect(parseDocument('</ ><a>x')).toEqual({
			category: 'document',
			children: [
				{
					category: 'element',
					name: 'a',
					attributes: [],
					children: [{ category: 'text', value: 'x' }],
				},
			],
		})
		expect(describeHTMLParse(parseProvenance('</ ><a>x'))).toBe(
			describeHTMLParse(parseProvenanceOracle('</ ><a>x')),
		)
	})

	it('answers the quoted-`>` shape as the oracle does and drops a tag with no bare `>`', () => {
		for (const unit of ["<a '>'", '<a ">"', "<b '>'x<i>", "<p '>'<br>", '<a b=">"']) {
			const source = unit.repeat(200)
			expect(describeHTMLParse(parseProvenance(source))).toBe(
				describeHTMLParse(parseProvenanceOracle(source)),
			)
		}
		expect(parseDocument(`kept${'<a b=">"'.repeat(200)}`).children).toEqual([
			{ category: 'text', value: 'kept' },
		])
	})
})

describe('parseProvenance differential against 0.0.22', () => {
	it('returns the 0.0.22 documents and spans on seeded strings over the text alphabet', () => {
		const tokens = [
			'<',
			'a',
			'/',
			'!',
			'?',
			'&',
			';',
			'>',
			' ',
			'\n',
			'<head>',
			'</head>',
			'<title>',
			'</title>',
			'<pre>',
			'</pre>',
		]
		const sources = Array.from({ length: 2_000 }, (_, seed) => {
			const random = seededRandom(seed)
			return Array.from(
				{ length: 1 + Math.floor(random() * 24) },
				() => tokens[Math.floor(random() * tokens.length)] ?? '',
			).join('')
		})
		const mismatches = sources.flatMap((source, seed) => {
			const [document, spans] = parseProvenance(source)
			const bare = JSON.stringify(parseDocument(source)) === JSON.stringify(document)
			const covered = walkNodes(document).every((node) => spans.has(node))
			return bare && covered ? [] : [seed]
		})
		// 0.0.22 ends a tag's attributes at a solidus and starts a name after a `<`, so a tag that holds either is left out.
		const compared = sources.filter(
			(source) => !/<[a-z][^>]*(?:\/[^>]*[^\s/>]|<)[^>]*>/.test(source),
		)
		const digest = createHash('sha256')
			.update(compared.map((source) => describeHTMLParse(parseProvenance(source))).join('\n'))
			.digest('hex')
		expect(mismatches).toEqual([])
		expect({ count: compared.length, digest }).toEqual({
			count: 1936,
			digest: '40ddfe3cfa28475e61c7089319fdd336c12d2e8052dc9508c6937704e5e36f25',
		})
	})
})

describe('parseDocument browser recoveries', () => {
	it('ends a doctype at its first `>` as Chromium 2026-12-03 reads `PUBLIC "a>b"`', () => {
		expect(parseDocument('<!doctype html PUBLIC "a>b"><img src=x onerror=alert(1)>')).toEqual({
			category: 'document',
			children: [
				{ category: 'doctype', name: 'html', public: 'a' },
				{ category: 'text', value: 'b">' },
				{
					category: 'element',
					name: 'img',
					attributes: [
						{ name: 'src', value: 'x' },
						{ name: 'onerror', value: 'alert(1)' },
					],
					children: [],
				},
			],
		})
		expect(parseDocument('<!DOCTYPE html PUBLIC "p" "s>t">tail').children).toEqual([
			{ category: 'doctype', name: 'html', public: 'p', system: 's' },
			{ category: 'text', value: 't">tail' },
		])
		expect(parseDocument('<!DOCTYPE html PUBLIC "a"b>c">tail').children[0]).toEqual({
			category: 'doctype',
			name: 'html',
			public: 'a',
		})
	})

	it('ends a raw body at `</script/` and keeps `</SCRİPT>` and a no-break space inside, as Chromium 2026-12-03 does', () => {
		expect(parseDocument('<script>a</script/b>')).toEqual({
			category: 'document',
			children: [
				{
					category: 'element',
					name: 'script',
					attributes: [],
					children: [{ category: 'text', value: 'a' }],
				},
			],
		})
		expect(parseDocument('<script>a</SCRİPT>b</script>c').children).toEqual([
			{
				category: 'element',
				name: 'script',
				attributes: [],
				children: [{ category: 'text', value: 'a</SCRİPT>b' }],
			},
			{ category: 'text', value: 'c' },
		])
		expect(parseDocument('<script>a</script >b</script>c').children).toEqual([
			{
				category: 'element',
				name: 'script',
				attributes: [],
				children: [{ category: 'text', value: 'a</script >b' }],
			},
			{ category: 'text', value: 'c' },
		])
		expect(parseDocument('<style>a</style/').children).toEqual([
			{
				category: 'element',
				name: 'style',
				attributes: [],
				children: [{ category: 'text', value: 'a' }],
			},
		])
		expect(parseDocument('<title>a</title/b>c').children).toEqual([
			{
				category: 'element',
				name: 'title',
				attributes: [],
				children: [{ category: 'text', value: 'a' }],
			},
			{ category: 'text', value: 'c' },
		])
	})

	it('closes head before body content and keeps whitespace and template content in it, as Chromium 2026-12-03 does', () => {
		expect(renderHTML(parseDocument('<head><title>T</title><p>Body text</p>'))).toBe(
			'<head><title>T</title></head><p>Body text</p>',
		)
		expect(renderHTML(parseDocument('<head> \n<title>T</title>\t</head>'))).toBe(
			'<head> \n<title>T</title>\t</head>',
		)
		expect(renderHTML(parseDocument('<head><template><p>x</p></template></head>'))).toBe(
			'<head><template><p>x</p></template></head>',
		)
		expect(renderHTML(parseDocument('<head> x'))).toBe('<head> </head>x')
		expect(renderHTML(parseDocument('<head>&#32;x'))).toBe('<head> </head>x')
		expect(renderHTML(parseDocument('<head>&nbsp;x'))).toBe('<head></head> x')
		expect(renderHTML(parseDocument('<head><noscript>x'))).toBe(
			'<head><noscript></noscript></head>x',
		)
		expect(renderHTML(parseDocument('<head><noframes>f</noframes><p>x'))).toBe(
			'<head><noframes>f</noframes></head><p>x</p>',
		)
		const [document, spans] = parseProvenance('<head> x')
		const head = document.children[0]
		const text = document.children[1]
		if (head?.category !== 'element' || text === undefined) throw new Error('expected head')
		expect(spans.get(head)).toEqual({ start: 0, end: 7 })
		expect(spans.get(head.children[0] ?? text)).toEqual({ start: 6, end: 7 })
		expect(spans.get(text)).toEqual({ start: 7, end: 8 })
	})

	it('holds the body of a noframes element in head as text', () => {
		const body = '<p>x</p></head><template><!--c-->'
		const page = parseDocument(`<head><noframes>${body}</noframes><meta><p>y`)
		expect(page.children).toEqual([
			{
				category: 'element',
				name: 'head',
				attributes: [],
				children: [
					{
						category: 'element',
						name: 'noframes',
						attributes: [],
						children: [{ category: 'text', value: body }],
					},
					{ category: 'element', name: 'meta', attributes: [], children: [] },
				],
			},
			{
				category: 'element',
				name: 'p',
				attributes: [],
				children: [{ category: 'text', value: 'y' }],
			},
		])
	})

	it('drops one newline after a preformatted start tag, as Chromium 2026-12-03 does', () => {
		for (const name of ['pre', 'listing', 'textarea']) {
			const single = parseDocument(`<${name}>\nx</${name}>`).children[0]
			const double = parseDocument(`<${name}>\n\nx</${name}>`).children[0]
			const reference = parseDocument(`<${name}>&#10;x</${name}>`).children[0]
			expect(single?.category === 'element' ? single.children : []).toEqual([
				{ category: 'text', value: 'x' },
			])
			expect(double?.category === 'element' ? double.children : []).toEqual([
				{ category: 'text', value: '\nx' },
			])
			expect(reference?.category === 'element' ? reference.children : []).toEqual([
				{ category: 'text', value: 'x' },
			])
		}
		const [document, spans] = parseProvenance('<pre>\r\nx</pre>')
		const pre = document.children[0]
		const text = pre?.category === 'element' ? pre.children[0] : undefined
		expect(text === undefined ? undefined : spans.get(text)).toEqual({ start: 7, end: 8 })
		expect(renderHTML(parseDocument('<pre><b>\nx</b></pre>'))).toBe('<pre><b>\nx</b></pre>')
		for (const name of ['pre', 'listing', 'textarea']) {
			for (const body of ['&#13;x', '&#13;&#10;x', 'a&#13;b']) {
				const parsed = parseDocument(`<${name}>${body}</${name}>`)
				expect(renderHTML(parsed)).toBe(`<${name}>${body.replace('&#10;', '\n')}</${name}>`)
				expect(parseDocument(renderHTML(parsed))).toEqual(parsed)
			}
		}
	})
})

describe('parsers.md decision and transition matrix', () => {
	it('passes structural, conflict, and owed scans', () => {
		expect(PARSERS_MATRIX.findings).toEqual([])
		expect(scanMatrix(PARSERS_MATRIX)).toEqual([])
		expect(collectMatrixOwed([PARSERS_MATRIX])).toEqual([])
	})

	it('proves head-state completeness, determinism, and reachability from closed', () => {
		const times: readonly MatrixTime[] = ['ruled', 'today']
		for (const time of times) {
			expect(
				scanMatrixTransitions(PARSERS_MATRIX, {
					states: PARSER_HEAD_STATES,
					events: PARSER_HEAD_EVENTS,
					initial: ['closed'],
					guards: [{ scope: 'head' }],
					time,
				}),
			).toEqual([])
		}
	})

	it('covers every head state, head event, preformatted element, and lead', () => {
		expect(scanMatrixUnlisted(PARSERS_MATRIX, 'from', PARSER_HEAD_STATES)).toEqual([])
		expect(scanMatrixUnlisted(PARSERS_MATRIX, 'event', PARSER_HEAD_EVENTS)).toEqual([])
		expect(scanMatrixUnlisted(PARSERS_MATRIX, 'element', PREFORMATTED_ELEMENTS)).toEqual([])
		expect(scanMatrixUnlisted(PARSERS_MATRIX, 'lead', PARSER_FEED_LEADS)).toEqual([])
	})

	it('matches real parses with zero silent or idle rows', () => {
		const cases = collectParserMatrixCases()
		const subjects = cases.map((entry) => entry.subject)
		const head = subjects.filter((subject) => subject.scope === 'head')
		const feed = subjects.filter((subject) => subject.scope === 'feed')
		expect(scanMatrixCases(PARSERS_MATRIX, cases, 'today')).toEqual([])
		expect(scanMatrixCases(PARSERS_MATRIX, cases, 'ruled')).toEqual([])
		expect(scanMatrixSilent(PARSERS_MATRIX, head, 'to', 'today')).toEqual([])
		expect(scanMatrixSilent(PARSERS_MATRIX, head, 'placement', 'today')).toEqual([])
		expect(scanMatrixSilent(PARSERS_MATRIX, feed, 'feed', 'today')).toEqual([])
		expect(scanMatrixIdle(PARSERS_MATRIX, subjects, 'today')).toEqual([])
		expect(scanMatrixIdle(PARSERS_MATRIX, subjects, 'ruled')).toEqual([])
	})

	it('grounds head, template, and newline rationale in checked columns', () => {
		expect(
			scanMatrixSpoken(PARSERS_MATRIX, [
				[/\bhead\b/i, ['scope', 'from', 'event']],
				[/template/i, ['from', 'event']],
				[/newline/i, ['lead']],
			]),
		).toEqual([])
	})

	it('catches a dropped transition row and a planted conflicting outcome', () => {
		const dropped = dropMatrixRow(PARSERS_MATRIX, 'parsers-8')
		expect(
			scanMatrixTransitions(dropped, {
				states: PARSER_HEAD_STATES,
				events: PARSER_HEAD_EVENTS,
				initial: ['closed'],
				guards: [{ scope: 'head' }],
				time: 'ruled',
			}).length,
		).toBeGreaterThan(0)
		expect(
			scanMatrixCases(dropped, collectParserMatrixCases(), 'today').some(
				(finding) => finding.rule === 'outcome',
			),
		).toBe(true)
		const conflicted = appendMatrixConflict(PARSERS_MATRIX, 'parsers-15', 'feed', 'kept')
		expect(scanMatrix(conflicted).length).toBeGreaterThan(0)
	})
})
