import type {
	DoctypeNode,
	ElementNode,
	HTMLDocument,
	HTMLHandlerMap,
	HTMLNode,
	HTMLStartTag,
} from '@src/core'
import {
	HIDDEN_ELEMENTS,
	HTML_MAX_COLSPAN,
	HTML_MAX_ROWSPAN,
	HTML_STANDARD_ELEMENTS,
	MAX_DEPTH,
	METADATA_ELEMENTS,
	NAMED_ENTITIES,
	RAW_ELEMENTS,
	REGION_ELEMENTS,
	SAFE_ATTRIBUTES,
	SAFE_URL_SCHEMES,
	UNSAFE_ELEMENTS,
	collapseSpace,
	collapseText,
	createHTML,
	decodeEntities,
	encodeAttribute,
	encodeText,
	extractHTMLTableGrid,
	extractRegion,
	findAttribute,
	findOpenPosition,
	findRawClose,
	foldNode,
	isHTMLDocument,
	isHTMLNode,
	lowercaseASCII,
	matchesBlockElement,
	matchesEmptyElement,
	matchesCheckboxElement,
	matchesHiddenElement,
	matchesHTML,
	matchesLineElement,
	matchesLiteralElement,
	matchesRawElement,
	matchesRefusedElement,
	matchesSafeURL,
	matchesVoidElement,
	mergeText,
	normalizeSource,
	parseDocument,
	parseStartTag,
	projectDepth,
	projectSpan,
	pruneDocument,
	reduceNodes,
	renderHTML,
	renderHTMLPart,
	renderOverflow,
	renderText,
	resolveAttributes,
	resolveDerivations,
	resolveURL,
	rewriteDocument,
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
} from '@src/core'
import { createHash } from 'node:crypto'
import { seededRandom } from '@orkestrel/contract'
import { describe, expect, it } from 'vitest'
import { createRecorder } from '@orkestrel/test'
import {
	URL_SAFETY_GROUPS,
	WHATWG_NAMED_ENTITIES,
	buildDeepHTMLDocument,
	buildBranchingHTMLElement,
	buildDiamondHTMLDocument,
	buildHTMLEntityURLCorpus,
	buildHTMLRoundtripCorpus,
	buildHTMLSpineCorpus,
	buildNestedHTMLDocument,
	buildNestedHTMLSource,
	buildRecordingHTMLHandlers,
	buildRecordingHTMLPrune,
	buildRecordingHTMLRewrite,
	buildReversedHTMLDocument,
	buildSharedHTMLDocument,
	buildSharedHTMLPreDocument,
	buildSparseHTMLDocument,
	buildURLSafetyCorpus,
	buildURLTokenCorpus,
	buildWordedHTMLDocument,
	cleanHTMLNode,
	collapseBaselineText,
	countHTMLChildren,
	countHTMLLeaf,
	extractBaselineRegion,
	extractHTMLText,
	foldBaselineNode,
	hasAdjacentHTMLText,
	buildHTMLAlphabetSources,
	buildHTMLDifferentialSources,
	buildHTMLSanitizerCorpus,
	decodeEntitiesOracle,
	lowercaseASCIIOracle,
	mergeBaselineText,
	normalizeSourceOracle,
	parseStartTagOracle,
	projectSpanOracle,
	pruneBaselineDocument,
	renderBaselineHTML,
	renderBaselineHTMLPart,
	renderBaselineText,
	rewriteBaselineDocument,
	scanAttributesOracle,
	scanHTMLAttributeValueOracle,
	scanHTMLIndexOracle,
	scanTagOracle,
	throwHostileHTMLGetter,
	walkBaselineNodes,
} from '../../setup.js'

describe('HTML escaping and URL helpers', () => {
	it('`resolveDerivations` keeps one source and refuses conflicting identities', () => {
		const node: HTMLNode = { category: 'text', value: 'x' }
		const other: HTMLNode = { category: 'text', value: 'x' }
		expect(resolveDerivations([[node, node]]).get(node)).toBe(node)
		expect(
			resolveDerivations([
				[node, node],
				[node, node],
			]).get(node),
		).toBe(node)
		const ambiguous = resolveDerivations([
			[node, node],
			[node, other],
			[node, node],
		])
		expect([...ambiguous]).toEqual([[node, undefined]])
		expect(resolveDerivations([]).size).toBe(0)
	})

	it('`scanHTMLIndex` visits ascending indices and stops at the first refusal', () => {
		const reads = createRecorder<readonly [number]>()
		expect(
			scanHTMLIndex(2, 8, (index) => {
				reads.handler(index)
				return index < 5
			}),
		).toBe(5)
		expect(reads.calls).toEqual([[2], [3], [4], [5]])
		expect(scanHTMLIndex(4, 4, () => true)).toBe(4)
		expect(scanHTMLIndex(0, 3, () => true)).toBe(3)
	})

	it('`scanHTMLIndex` propagates a predicate failure without visiting later indices', () => {
		const reads = createRecorder<readonly [number]>()
		const failure = new Error('predicate')
		expect(() =>
			scanHTMLIndex(0, 8, (index) => {
				reads.handler(index)
				if (index === 2) throw failure
				return true
			}),
		).toThrow(failure)
		expect(reads.calls).toEqual([[0], [1], [2]])
	})

	it('`scanHTMLAttributeValue` decodes complete values and refuses broken boundaries', () => {
		expect(scanHTMLAttributeValue('"a&amp;b">', 0)).toEqual(['a&b', 9])
		expect(scanHTMLAttributeValue('value >', 0)).toEqual(['value', 5])
		expect(scanHTMLAttributeValue('"x"tail>', 0)).toBeUndefined()
		expect(scanHTMLAttributeValue('"unfinished>', 0)).toBeUndefined()
		expect(scanHTMLAttributeValue('>', 0)).toBeUndefined()
	})

	it('`renderHTMLPart` combines rendered children and refuses unsafe leaf syntax', () => {
		expect(renderHTMLPart({ category: 'text', value: '<' }, [])).toBe('&lt;')
		expect(renderHTMLPart({ category: 'document', children: [] }, ['a', 'b'])).toBe('ab')
		expect(renderHTMLPart({ category: 'comment', value: '-->' }, [])).toBe('')
		expect(
			renderHTMLPart({ category: 'element', name: 'p', attributes: [], children: [] }, ['x']),
		).toBe('<p>x</p>')
	})

	it('`normalizeSource` records each CRLF shift and projects boundaries to original UTF-16 offsets', () => {
		const [source, shifts] = normalizeSource('A\r\n𝕏\r\0B')
		expect(source).toBe('A\n𝕏\n\uFFFDB')
		expect(shifts).toEqual([1])
		expect(projectSpan(shifts, 2, 4)).toEqual({ start: 3, end: 5 })
	})

	it('`projectSpan` moves a boundary past every shift strictly below it', () => {
		expect(projectSpan([1], 1, 2)).toEqual({ start: 1, end: 3 })
		expect(projectSpan([0, 1, 2], 0, 3)).toEqual({ start: 0, end: 6 })
		expect(projectSpan([], 4, 9)).toEqual({ start: 4, end: 9 })
	})

	it('`findOpenPosition` returns the last represented position of an open name', () => {
		expect(findOpenPosition(new Map([['p', [1]]]), new Map(), 'p')).toEqual({
			overflow: false,
			position: 1,
		})
		expect(
			findOpenPosition(
				new Map([
					['p', [1, 4]],
					['div', [2]],
				]),
				new Map(),
				'p',
			),
		).toEqual({ overflow: false, position: 4 })
	})

	it('`findOpenPosition` returns undefined for a name no stack records', () => {
		expect(findOpenPosition(new Map([['p', [1]]]), new Map(), 'div')).toBeUndefined()
		expect(findOpenPosition(new Map([['p', [1]]]), new Map([['b', [0]]]), 'div')).toBeUndefined()
		expect(findOpenPosition(new Map(), new Map(), 'p')).toBeUndefined()
	})

	it('`findOpenPosition` prefers an overflow occurrence over a represented one', () => {
		const represented = new Map([['p', [1]]])
		const overflow = new Map([['p', [0, 3]]])
		expect(findOpenPosition(represented, overflow, 'p')).toEqual({ overflow: true, position: 3 })
		expect(findOpenPosition(new Map(), overflow, 'p')).toEqual({ overflow: true, position: 3 })
	})

	it('`projectDepth` leaves a represented position on its own scale', () => {
		expect(projectDepth(false, 2, 5)).toBe(2)
		expect(projectDepth(false, 0, 64)).toBe(0)
	})

	it('`projectDepth` measures an overflow position below the whole represented stack', () => {
		expect(projectDepth(true, 2, 5)).toBe(7)
		expect(projectDepth(true, 0, 5)).toBe(5)
	})

	it('`projectDepth` ranks every overflow position deeper than every represented one', () => {
		const height = 4
		const deepestRepresented = projectDepth(false, height - 1, height)
		expect(projectDepth(true, 0, height)).toBeGreaterThan(deepestRepresented)
	})

	it('`lowercaseASCII` folds only ASCII uppercase characters', () => {
		expect(lowercaseASCII('HTML-İ-Ω-ω')).toBe('html-İ-Ω-ω')
	})

	it('`decodeEntities` decodes decimal, hexadecimal, invalid-scalar, and named references', () => {
		expect(decodeEntities('&#65; &#x1F600;')).toBe('A 😀')
		expect(decodeEntities('&#0; &#xD800; &#1114112;')).toBe('\uFFFD \uFFFD \uFFFD')
		expect(decodeEntities('&amp; &copy; &Alpha; &nbsp;')).toBe('& © Α \u00A0')
		expect(decodeEntities('&unknown; &amp')).toBe('&unknown; &amp')
	})

	it('decodes every semicolon-terminated WHATWG named entity exactly', () => {
		expect(Object.isFrozen(NAMED_ENTITIES)).toBe(true)
		expect(NAMED_ENTITIES).toEqual(WHATWG_NAMED_ENTITIES)
		for (const [name, value] of Object.entries(WHATWG_NAMED_ENTITIES)) {
			expect({ name, decoded: decodeEntities(`&${name};`) }).toEqual({ name, decoded: value })
		}
	})

	it('decodes multi-codepoint values and digit-bearing names', () => {
		expect(decodeEntities('&fjlig;&NotEqualTilde;&ThickSpace;&race;')).toBe(
			'fj\u2242\u0338\u205F\u200A\u223D\u0331',
		)
		expect(decodeEntities('&frac12;&sup1;&blk12;')).toBe('\u00BD\u00B9\u2592')
	})

	it('keeps unknown, wrong-case, prototype-like, and unterminated names literal', () => {
		const literal = [
			'&definitelyUnknown;',
			'&aMp;',
			'&constructor;',
			'&__proto__;',
			'&hasOwnProperty;',
			'&copy',
			'&NotEqualTilde',
			'&frac12',
		].join('|')
		expect(decodeEntities(literal)).toBe(literal)
	})

	it('audits every security-relevant generated entity value against the reviewed set', () => {
		const entries = Object.entries(NAMED_ENTITIES)
		const controls = entries
			.filter(([, value]) =>
				[...value].some((character) => {
					const point = character.codePointAt(0)
					return point !== undefined && (point <= 0x1f || point === 0x7f || character === '&')
				}),
			)
			.map(([name]) => name)
		const punctuation = entries
			.filter(([, value]) => value === ':' || value === '/' || value === '\\')
			.map(([name]) => name)
		expect(controls).toEqual(['AMP', 'NewLine', 'Tab', 'amp'])
		expect(punctuation).toEqual(['bsol', 'colon', 'sol'])
	})

	it('preserves the AST roundtrip law across every entity parsing context', () => {
		const references = Object.keys(NAMED_ENTITIES).map((name) => `&${name};`)
		const text = parseDocument(references.join('|'))
		const literal = parseDocument(
			`<title>${references.join('|')}</title><textarea>${references.join('|')}</textarea>`,
		)
		const attributes = parseDocument(
			references.map((reference) => `<p title="${reference}"></p>`).join(''),
		)
		for (const document of [text, literal, attributes]) {
			expect(parseDocument(renderHTML(document))).toEqual(document)
		}
	})

	// Timeout basis: the decodes together measured 101–116 ms across the scoped
	// `test:src:core` runs on 2026-08-24, so 30 s is far past any loaded-host reading and catches
	// a hang rather than grading the decode. The growth pairs these inputs came from live in the
	// benchmark block at the end of this file.
	it('decodes large recognized, unknown, and nested entity inputs to their exact values', () => {
		const recognized = '&NotEqualTilde;'.repeat(80_000)
		expect(decodeEntities(recognized)).toBe('\u2242\u0338'.repeat(80_000))

		const unknown = `&${'unknown'.repeat(60_000)};`
		expect(decodeEntities(unknown)).toBe(unknown)

		// One decode pass, not a fixpoint: the inner reference survives as literal text.
		const nested = '&amp;amp;'.repeat(80_000)
		expect(decodeEntities(nested)).toBe('&amp;'.repeat(80_000))
	}, 30_000)

	it('encodes HTML text minimally', () => {
		expect(encodeText('&<>"\'\r\n')).toBe('&amp;&lt;&gt;"\'&#13;\n')
	})

	it('encodes double-quoted attribute values minimally', () => {
		expect(encodeAttribute('&"<>\'\r\n')).toBe("&amp;&quot;<>'&#13;\n")
	})

	it('sanitizes untrusted URL forms after entity and control decoding', () => {
		const schemes = new Set(['http', 'https', 'mailto'])
		const rejected = [
			'javascript:alert(1)',
			'JaVaScRiPt:alert(1)',
			'java\tscript:alert(1)',
			'&#106;avascript:alert(1)',
			'data:text/html,x',
			'//host/path',
			'\\\\host\\path',
			'/\\host/path',
			'\\/\u0068ost/path',
			'\0java\nscript:alert(1)',
			'file:///tmp/value',
			'vbscript:run',
		]
		for (const value of rejected) expect(sanitizeURL(value, schemes)).toBe('')
		expect(sanitizeURL('./docs/page.html', schemes)).toBe('./docs/page.html')
		expect(sanitizeURL('/root/path', schemes)).toBe('/root/path')
		expect(sanitizeURL('https://example.test/a b', schemes)).toBe('https://example.test/a b')
		expect(sanitizeURL('mailto:test@example.test', schemes)).toBe('mailto:test@example.test')
		expect(sanitizeURL('tel:+12025550123', schemes)).toBe('')
	})

	it('keeps hard-banned schemes forbidden even when callers allow them', () => {
		const schemes = new Set(['javascript', 'data', 'vbscript', 'file'])
		for (const scheme of schemes) {
			expect(sanitizeURL(`${scheme}:payload`, schemes)).toBe('')
		}
	})

	it('decodes URL entities to a bounded fixpoint and fails closed beyond the bound', () => {
		expect(sanitizeURL('&amp;#106;avascript:x', SAFE_URL_SCHEMES)).toBe('')
		expect(sanitizeURL('&amp;amp;#x6A;avascript:x', SAFE_URL_SCHEMES)).toBe('')
		expect(sanitizeURL(`&${'amp;'.repeat(10)}#106;avascript:x`, SAFE_URL_SCHEMES)).toBe('')
	})

	it('sanitizes the complete reviewed named-entity URL corpus', () => {
		for (const threat of buildHTMLEntityURLCorpus()) {
			expect({ name: threat.name, value: sanitizeURL(threat.source, SAFE_URL_SCHEMES) }).toEqual({
				name: threat.name,
				value: threat.value === undefined ? '' : threat.source,
			})
		}
	})

	it('honors eight changing decode passes and fails closed before a ninth rewrite', () => {
		const bounded = `&${'amp;'.repeat(7)}colon;`
		const excessive = `&${'amp;'.repeat(8)}colon;`
		expect(sanitizeURL(bounded, SAFE_URL_SCHEMES)).toBe(bounded)
		expect(sanitizeURL(excessive, SAFE_URL_SCHEMES)).toBe('')
	})

	it('counts the strip that joins a split reference as one pass of the bound', () => {
		const settled = `&${'amp;'.repeat(6)}colon;`
		expect(sanitizeURL(`&\t${'amp;'.repeat(6)}colon;`, SAFE_URL_SCHEMES)).toBe(settled)
		expect(sanitizeURL(settled, SAFE_URL_SCHEMES)).toBe(settled)
		expect(sanitizeURL(`&\t${'amp;'.repeat(7)}colon;`, SAFE_URL_SCHEMES)).toBe('')
	})

	it('terminates without oscillation for every named entity value', () => {
		for (const name of Object.keys(NAMED_ENTITIES)) {
			const sanitized = sanitizeURL(`&${name};`, SAFE_URL_SCHEMES)
			expect({ name, repeated: sanitizeURL(sanitized, SAFE_URL_SCHEMES) }).toEqual({
				name,
				repeated: sanitized,
			})
		}
	})

	it('keeps the URL predicate and sanitizer on one C1-aware security floor', () => {
		const schemes = new Set(['ftp', 'http', 'https'])
		const values = [
			'',
			'/relative',
			'//host/path',
			'\\\\host\\path',
			'https://example.test/path',
			'ftp://example.test/path',
			'javascript:alert(1)',
			'java\u0085script:alert(1)',
			'da\u009Fta:text/html,x',
			'custom:value',
		]
		for (const value of values) {
			expect(matchesSafeURL(value, schemes)).toBe(sanitizeURL(value, schemes) !== '')
		}
	})

	it('resolves WHATWG URLs and preserves an unresolvable value', () => {
		expect(resolveURL('../asset.png', 'https://example.test/docs/page')).toBe(
			'https://example.test/asset.png',
		)
		expect(resolveURL('https://other.test/x', 'https://example.test/base')).toBe(
			'https://other.test/x',
		)
		expect(resolveURL('relative', 'not a base')).toBe('relative')
	})

	it('looks up attributes case-insensitively and distinguishes presence from absence', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'input',
			attributes: [{ name: 'DISABLED' }, { name: 'title', value: '' }],
			children: [],
		}
		expect(findAttribute(element, 'disabled')).toBe('')
		expect(findAttribute(element, 'TITLE')).toBe('')
		expect(findAttribute(element, 'missing')).toBeUndefined()
	})

	it('collapses inter-word whitespace and trims edges', () => {
		expect(collapseSpace(' \talpha\r\n beta  gamma\n')).toBe('alpha beta gamma')
	})
})

describe('element and URL predicates', () => {
	it('classifies void, raw, literal, and block names case-insensitively', () => {
		expect(matchesVoidElement('BR')).toBe(true)
		expect(matchesVoidElement('div')).toBe(false)
		expect(matchesRawElement('SCRIPT')).toBe(true)
		expect(matchesRawElement('title')).toBe(false)
		expect(matchesLiteralElement('TEXTAREA')).toBe(true)
		expect(matchesLiteralElement('style')).toBe(false)
		expect(matchesBlockElement('ARTICLE')).toBe(true)
		expect(matchesBlockElement('span')).toBe(false)
		expect(['BR', 'p', 'table', 'tr', 'TD', 'th', 'span'].filter(matchesLineElement)).toEqual([
			'BR',
			'p',
			'table',
		])
	})

	it('recognizes an element with no children', () => {
		const empty: ElementNode = {
			category: 'element',
			name: 'div',
			attributes: [],
			children: [],
		}
		const child: HTMLNode = { category: 'text', value: '' }
		expect(matchesEmptyElement(empty)).toBe(true)
		expect(matchesEmptyElement({ ...empty, children: [child] })).toBe(false)
	})

	it('recognizes relative and allowed URLs and rejects the hard floor', () => {
		expect(matchesSafeURL('/guide?q=1')).toBe(true)
		expect(matchesSafeURL('https://example.com')).toBe(true)
		expect(matchesSafeURL('MAILTO:a@example.com')).toBe(true)
		expect(matchesSafeURL('javascript:alert(1)')).toBe(false)
		expect(matchesSafeURL('java\nscript:alert(1)')).toBe(false)
		expect(matchesSafeURL('data:text/html,x')).toBe(false)
		expect(matchesSafeURL('//example.com')).toBe(false)
		expect(matchesSafeURL('\\\\example.com')).toBe(false)
		expect(matchesSafeURL('')).toBe(false)
	})

	it('applies a caller scheme set without lowering the dangerous-scheme floor', () => {
		const schemes = new Set(['custom', 'javascript'])
		expect(matchesSafeURL('custom:value', schemes)).toBe(true)
		expect(matchesSafeURL('https://example.com', schemes)).toBe(false)
		expect(matchesSafeURL('javascript:value', schemes)).toBe(false)
	})
})

describe('whole-payload HTML detection', () => {
	it('freezes, deduplicates, and sorts the canonical standard element list', () => {
		expect(Object.isFrozen(HTML_STANDARD_ELEMENTS)).toBe(true)
		expect(HTML_STANDARD_ELEMENTS.length).toBe(115)
		expect(HTML_STANDARD_ELEMENTS).toEqual([...new Set(HTML_STANDARD_ELEMENTS)].sort())
		for (const tag of [
			'html',
			'head',
			'body',
			'div',
			'span',
			'p',
			'a',
			'table',
			'tr',
			'td',
			'svg',
			'math',
			'param',
			'col',
			'wbr',
		]) {
			expect(HTML_STANDARD_ELEMENTS).toContain(tag)
		}
		for (const nonStandard of ['foo', 'think', 'tool_call', 't', 'f32', 'mycard']) {
			expect(HTML_STANDARD_ELEMENTS).not.toContain(nonStandard)
		}
	})

	it('accepts complete HTML5 documents, standard-element fragments, standalone void tags, and leading comments', () => {
		const valid = [
			'<!DOCTYPE html><html><head><title>Page</title></head><body><p>Hi</p></body></html>',
			'  <!doctype html>\n<div>Hello</div>  ',
			'<!DOCTYPE html>',
			'<div><p>hi</p></div>',
			'<DIV class="card"><P>Hi</P></DIV >',
			'<br>',
			'<br/>',
			'<HR>',
			'<img src="/a.png" alt="A">',
			'<table><tr><td>1</td></tr></table>',
			'<!-- leading comment --><div>hi</div>',
			'<!-- c1 -->\n<!-- c2 -->\n<!DOCTYPE html><html><body>ok</body></html>',
			'<script>if (a < b) c()</script>',
			'<div data-note="a>b">ok</div>',
			'<div>a</div>\n<div>b</div>',
		]
		for (const sample of valid) expect(matchesHTML(sample)).toBe(true)
	})

	it('rejects prose, code generics, non-standard tags, unclosed markup, XML, and non-string values', () => {
		const rejected = [
			'',
			'   ',
			'plain text',
			'List<T>',
			'Vec<f32>',
			'if a<b > c',
			'Hello <b>world</b>',
			'<foo>bar</foo>',
			'<think>abc</think>',
			'<tool_call>{"name":"x"}</tool_call>',
			'<T>foo</T>',
			'<f32>1</f32>',
			'<MyCard />',
			'<div',
			'<div>hello',
			'<div>hello<b>world</b>',
			'<div>a</div> extra',
			'<div>a</div> extra </div>',
			'<div>a</div> extra <div>b</div>',
			'<div>ok< /div>',
			'<div>ok</ div>',
			'<div a=1 a=2>ok</div>',
			'<div title="unterminated>ok</div>',
			'<br>extra</br>',
			'<?xml version="1.0"?><root/>',
			'<?xml version="1.0"?><div>hi</div>',
			'<!-- c --><?xml version="1.0"?><div>hi</div>',
			'<!-- comment only -->',
			'<!-- unclosed <div>hi</div>',
			'<!-- comment --> prose <div>hi</div>',
			'<!DOCTYPE svg><svg></svg>',
			'<!DOCTYPE html> hello <p>hi</p>',
		]
		for (const sample of rejected) expect(matchesHTML(sample)).toBe(false)
		for (const invalid of [undefined, null, 42, {}, []]) {
			expect(Reflect.apply(matchesHTML, undefined, [invalid])).toBe(false)
		}
	})
})

describe('scanning pieces', () => {
	it('`scanAttributes` parses quoted, unquoted, minimized, duplicate, and malformed names', () => {
		expect(
			scanAttributes(' ID="first" id=second disabled empty="" title=\'a &amp; b\' __proto__=safe'),
		).toEqual([
			{ name: 'id', value: 'first' },
			{ name: 'disabled' },
			{ name: 'empty', value: '' },
			{ name: 'title', value: 'a & b' },
			{ name: '__proto__', value: 'safe' },
		])
	})

	it.for([
		[' / hidden', [{ name: 'hidden' }]],
		['/hidden', [{ name: 'hidden' }]],
		['/a/b / c=d', [{ name: 'a' }, { name: 'b' }, { name: 'c', value: 'd' }]],
		[' a="b"/c', [{ name: 'a', value: 'b' }, { name: 'c' }]],
		[' a=b/c/', [{ name: 'a', value: 'b/c/' }]],
		['/', []],
		[' / ', []],
	] as const)(
		'`scanAttributes` skips the solidus that separates names in %j',
		([source, attributes]) => {
			expect(scanAttributes(source)).toEqual(attributes)
		},
	)

	it.for([
		['/ =hidden', []],
		[' =style=x style=display:none', [{ name: 'style', value: 'display:none' }]],
		[' style" style="display:none"', [{ name: 'style', value: 'display:none' }]],
		[' ="a b" c', [{ name: 'c' }]],
		[` a<b = 'hidden' c`, [{ name: 'c' }]],
	] as const)(
		'`scanAttributes` drops a malformed attribute whole in %j',
		([source, attributes]) => {
			expect(scanAttributes(source)).toEqual(attributes)
		},
	)

	it.for([`<p a" b="x>y">VISIBLE</p>`, `<p a' b='x>y'>VISIBLE</p>`])(
		'opens a value only at its start in %s',
		(source) => {
			expect(parseStartTag(source, 0)).toBeUndefined()
			expect(parseDocument(source).children).toEqual([
				{
					category: 'element',
					name: 'p',
					attributes: [{ name: 'b', value: 'x>y' }],
					children: [{ category: 'text', value: 'VISIBLE' }],
				},
			])
		},
	)

	it('opens a value only at its start in a close tag', () => {
		expect(scanTag('</p a" b="x>y">', 0)).toEqual({
			name: 'p',
			attributes: [],
			final: true,
			next: 15,
		})
		expect(parseDocument('<p>a</p a" b="x>y">VISIBLE').children).toEqual([
			{
				category: 'element',
				name: 'p',
				attributes: [],
				children: [{ category: 'text', value: 'a' }],
			},
			{ category: 'text', value: 'VISIBLE' },
		])
	})

	it('`scanAttributes` minimizes an unterminated quoted value', () => {
		expect(scanAttributes(' title="unterminated')).toEqual([{ name: 'title' }])
	})

	it('`scanAttributes` keeps first values and order for duplicates after many distinct names', () => {
		// Base: e8376bf:src/core/helpers.ts:296 preserves the first occurrence in source order.
		const distinct = Array.from({ length: 10_000 }, (_, index) => ({
			name: `data-${index}`,
			value: `${index}`,
		}))
		const source = distinct.map(({ name, value }) => `${name}=${value}`).join(' ')

		expect(
			scanAttributes(
				`DISABLED empty="" ${source} disabled=changed EMPTY=changed DATA-0=changed DATA-9999=changed title=last`,
			),
		).toEqual([
			{ name: 'disabled' },
			{ name: 'empty', value: '' },
			...distinct,
			{ name: 'title', value: 'last' },
		])
	})

	it('`scanTag` scans lowercased start and close tags and rejects incomplete tags', () => {
		expect(scanTag('<DIV A=1>', 0)).toEqual({
			name: 'div',
			attributes: [{ name: 'a', value: '1' }],
			final: false,
			next: 9,
		})
		expect(scanTag('x</DiV >y', 1)).toEqual({
			name: 'div',
			attributes: [],
			final: true,
			next: 8,
		})
		expect(scanTag('<div', 0)).toBeUndefined()
	})

	it.for([
		['<p a" b="x<y>z">', 16],
		["<p / b='x<y>z' c>", 17],
		['</p b="x<y>z">', 14],
		['<p a" b="x<y>z"/>', 17],
		['<p b="x<y>z"c>', 10],
		['<p b="xy>z"c>', 13],
		['<p b="x<y>z"', 10],
		['</p b="x>y', 9],
		['<p class="a<b"title="u>v" hidden>', 33],
		['<p a="x<y"b c=">" hidden>', 25],
		['</p b="x<y"c d="u>v">', 21],
		[`<p b="x<y"c='u<v'd=">">`, 23],
		[`<p a="x b='>' c>`, 12],
	] as const)('`scanTag` reads a quoted value whole in %j when it closes', ([source, next]) => {
		expect(scanTag(source, 0)?.next).toBe(next)
	})

	it('uses one ASCII-folding and HTML-whitespace grammar across recovery paths', () => {
		expect(scanTag('<p Ω=one>', 0)?.attributes).toEqual([{ name: 'Ω', value: 'one' }])
		expect(scanTag('<p Ω=one Ω=two>', 0)?.attributes).toEqual([{ name: 'Ω', value: 'one' }])
		expect(scanTag('<p lang=en\u00a0>', 0)?.attributes).toEqual([
			{ name: 'lang', value: 'en\u00a0' },
		])
		expect(scanTag('<p a\u00a0b=c a\u00a0b=d>', 0)?.attributes).toEqual([
			{ name: 'a\u00a0b', value: 'c' },
		])
	})

	it('`scanComment` parses standard, bogus, CDATA, and unterminated comments', () => {
		expect(scanComment('<!--hello-->x', 0)).toEqual({
			node: { category: 'comment', value: 'hello' },
			next: 12,
		})
		expect(scanComment('<?work?>', 0)?.node.value).toBe('work?')
		expect(scanComment('<![CDATA[x<y]]>', 0)?.node.value).toBe('[CDATA[x<y]]')
		expect(scanComment('<!--open', 0)).toEqual({
			node: { category: 'comment', value: 'open' },
			next: 8,
		})
	})

	it('`scanComment` closes abrupt and incorrectly closed forms into representable tokens', () => {
		expect(scanComment('<!-->x-->', 0)).toEqual({
			node: { category: 'comment', value: '' },
			next: 5,
		})
		expect(scanComment('<!--->x-->', 0)).toEqual({
			node: { category: 'comment', value: '' },
			next: 6,
		})
		expect(scanComment('<!--x--!>tail', 0)).toEqual({
			node: { category: 'comment', value: 'x' },
			next: 9,
		})
	})

	it('`scanDoctype` parses simple, public, and system declarations', () => {
		expect(scanDoctype('<!DOCTYPE HTML>', 0)?.node).toEqual({
			category: 'doctype',
			name: 'html',
		})
		expect(
			scanDoctype('<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "legacy.dtd">', 0)?.node,
		).toEqual({
			category: 'doctype',
			name: 'html',
			public: '-//W3C//DTD HTML 4.01//EN',
			system: 'legacy.dtd',
		})
		expect(scanDoctype('<!doctype html SYSTEM "about:legacy-compat">', 0)?.node).toEqual({
			category: 'doctype',
			name: 'html',
			system: 'about:legacy-compat',
		})
		expect(scanDoctype('<!doctype html SYSTEM "identifier>part">', 0)).toEqual({
			node: { category: 'doctype', name: 'html', system: 'identifier' },
			next: 34,
		})
		expect(scanDoctype('<!doctype html', 0)).toBeUndefined()
	})

	it('`scanRawText` finds a case-insensitive close and optionally decodes entities', () => {
		expect(scanRawText('a <b>&amp;</b></ScRiPt>x', 0, 'script')).toEqual({
			node: { category: 'text', value: 'a <b>&amp;</b>' },
			span: { start: 0, end: 14 },
			next: 23,
			closed: true,
		})
		expect(scanRawText('&lt;b&gt;</TITLE>', 0, 'title', true)).toEqual({
			node: { category: 'text', value: '<b>' },
			span: { start: 0, end: 9 },
			next: 17,
			closed: true,
		})
		expect(scanRawText('unterminated', 0, 'style')).toEqual({
			node: { category: 'text', value: 'unterminated' },
			span: { start: 0, end: 12 },
			next: 12,
			closed: false,
		})
	})

	it('`scanRawText` returns the exact source body boundary', () => {
		const recovered = scanRawText('a</script <fake>>tail', 0, 'script')
		expect(recovered.span).toEqual({ start: 0, end: 1 })
		expect(recovered.next).toBe(16)
	})

	it.for([
		['style', 'a</style b="x>y">z', 17, true],
		['title', 'a</title b="x>y">z', 17, true],
		['textarea', 'a</textarea b="x>y">z', 20, true],
		['script', 'a</script b="x>y">z', 18, true],
		['style', 'a</style b="x>y<i>z', 14, true],
		['style', 'a</style b="x<y"c d="u>v">z', 26, true],
		['style', 'a</style b="x>y" ', 17, false],
	] as const)(
		'`scanRawText` ends a %s close tag where `scanTag` ends it in %j',
		([name, source, next, closed]) => {
			expect(scanRawText(source, 0, name)).toEqual({
				node: { category: 'text', value: 'a' },
				span: { start: 0, end: 1 },
				next,
				closed,
			})
		},
	)

	it('`scanRawText` truncates the scan offset while preserving the source span', () => {
		expect(scanRawText('</script>', 0.5, 'script')).toEqual({
			node: { category: 'text', value: '' },
			span: { start: 0.5, end: 0 },
			next: 9,
			closed: true,
		})
	})
})

describe('strict start tag parsing', () => {
	it('returns exact source boundaries for unambiguous start tags', () => {
		const source = 'x<HTML lang="en" data-note="a>b">tail'
		const next = source.indexOf('>tail') + 1
		const parsed: HTMLStartTag | undefined = parseStartTag(source, 1)

		expect(parsed).toEqual({
			name: 'html',
			attributes: [
				{ name: 'lang', value: 'en' },
				{ name: 'data-note', value: 'a>b' },
			],
			slashed: false,
			next,
		})
		expect(source.slice(1, parsed?.next)).toBe('<HTML lang="en" data-note="a>b">')
	})

	it('preserves valueless, empty, quoted, unquoted, and decoded attribute values', () => {
		const source = '<html data-empty="" disabled lang=en data-note=\'a>b\' data-code="&gt;">'

		expect(parseStartTag(source, 0)).toEqual({
			name: 'html',
			attributes: [
				{ name: 'data-empty', value: '' },
				{ name: 'disabled' },
				{ name: 'lang', value: 'en' },
				{ name: 'data-note', value: 'a>b' },
				{ name: 'data-code', value: '>' },
			],
			slashed: false,
			next: source.length,
		})
	})

	it('accepts HTML whitespace and reports the trailing solidus without inventing semantics', () => {
		const spaced = '<html\tlang="en"\rdata-note=\'a>b\'\n>'

		expect(parseStartTag(spaced, 0)).toEqual({
			name: 'html',
			attributes: [
				{ name: 'lang', value: 'en' },
				{ name: 'data-note', value: 'a>b' },
			],
			slashed: false,
			next: spaced.length,
		})
		expect(parseStartTag('<html/>', 0)).toEqual({
			name: 'html',
			attributes: [],
			slashed: true,
			next: 7,
		})
		expect(parseStartTag('<html disabled/>', 0)).toEqual({
			name: 'html',
			attributes: [{ name: 'disabled' }],
			slashed: true,
			next: 16,
		})
		expect(parseStartTag('<html lang=en/>', 0)).toEqual({
			name: 'html',
			attributes: [{ name: 'lang', value: 'en/' }],
			slashed: false,
			next: 15,
		})
	})

	it('tracks UTF-16 offsets exactly', () => {
		const source = '😀<html data-note="ok">'
		const offset = source.indexOf('<')

		expect(parseStartTag(source, offset)?.next).toBe(source.length)
		expect(source.slice(offset, parseStartTag(source, offset)?.next)).toBe('<html data-note="ok">')
	})

	it('folds only ASCII attribute-name case and preserves distinct Unicode names', () => {
		const source = '<html DATA-X=one İ=two Ω=three ω=four>'

		expect(parseStartTag(source, 0)).toEqual({
			name: 'html',
			attributes: [
				{ name: 'data-x', value: 'one' },
				{ name: 'İ', value: 'two' },
				{ name: 'Ω', value: 'three' },
				{ name: 'ω', value: 'four' },
			],
			slashed: false,
			next: source.length,
		})
	})

	it('accepts Unicode scalar values and refuses surrogates and noncharacters', () => {
		const valid = '<html 😀="🦅" data=🦅>'
		const rejected = [
			'<html \ud800=x>',
			'<html \udfff=x>',
			'<html data="\ud800">',
			'<html data="\udfff">',
			'<html data=\ud800>',
			'<html data=\udfff>',
			'<html data="\u{1fffe}">',
		]

		expect(parseStartTag(valid, 0)).toEqual({
			name: 'html',
			attributes: [
				{ name: '😀', value: '🦅' },
				{ name: 'data', value: '🦅' },
			],
			slashed: false,
			next: valid.length,
		})
		for (const source of rejected) expect(parseStartTag(source, 0)).toBeUndefined()
	})

	it('refuses malformed, ambiguous, duplicated, closing, and incomplete source', () => {
		const rejected = [
			'<html',
			'</html>',
			'< html>',
			'<1html>',
			'<html data=>',
			'<html data="unterminated>',
			"<html data='unterminated>",
			'<html data="ok"x>',
			'<html data=one=two>',
			'<html data<bad>',
			'<html data"bad>',
			'<html data=`bad`>',
			'<x-élément>',
			'<html data="ok"data-next="bad">',
			'<html id=first ID=second>',
			'<html data=\0>',
			'<html / >',
			'<html/ >',
			'<html\u00a0lang="en">',
			'<html\vlang="en">',
		]

		for (const source of rejected) expect(parseStartTag(source, 0)).toBeUndefined()
	})

	it('refuses every invalid source offset', () => {
		const source = '<html>'
		const offsets = [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, source.length]

		for (const offset of offsets) expect(parseStartTag(source, offset)).toBeUndefined()
	})

	it('leaves total scanner and document recovery unchanged', () => {
		const source = '<div disabled title="oops><p>safe</p>'

		expect(parseStartTag(source, 0)).toBeUndefined()
		expect(scanTag(source, 0)).toEqual({
			name: 'div',
			attributes: [{ name: 'disabled' }, { name: 'title' }],
			final: false,
			next: 26,
		})
		expect(renderHTML(parseDocument(source))).toBe('<div disabled title><p>safe</p></div>')
	})

	it('parses large valid and unterminated quoted inputs', () => {
		const attributes = Array.from(
			{ length: 10_000 },
			(_, index) => ` data-${index}="${index}>value"`,
		).join('')
		const valid = `<html${attributes}>`
		const unterminated = `<html data-note="${'>'.repeat(100_000)}`

		expect(parseStartTag(valid, 0)?.attributes).toHaveLength(10_000)
		expect(parseStartTag(valid, 0)?.next).toBe(valid.length)
		expect(parseStartTag(unterminated, 0)).toBeUndefined()
	})

	it('refuses a duplicate after many distinct names without changing the valid tag', () => {
		// Base: e8376bf:src/core/helpers.ts:371 refuses a duplicate ASCII-lowercased name.
		const attributes = Array.from({ length: 10_000 }, (_, index) => ({
			name: `data-${index}`,
			value: `${index}`,
		}))
		const source = attributes.map(({ name, value }) => `${name}=${value}`).join(' ')
		const valid = `<html disabled ${source}>`

		expect(parseStartTag(valid, 0)).toEqual({
			name: 'html',
			attributes: [{ name: 'disabled' }, ...attributes],
			slashed: false,
			next: valid.length,
		})
		for (const name of ['DISABLED', 'DATA-0', 'DATA-5000', 'DATA-9999']) {
			expect(parseStartTag(`<html disabled ${source} ${name}=changed>`, 0)).toBeUndefined()
		}
	})
})

// The scheme and control floor `sanitizeURL` enforces, driven from `buildURLSafetyCorpus`
// so the whole floor reads as one list of vectors and dispositions (guides/html.md §
// The sanitize floor states the rules). The named tests after the corpus sweep are the
// rules that follow from WHERE this sanitizer sits — on the AST, upstream of the
// serializer, behind a caller-replaceable allowlist — each pinned by name rather than
// left implicit in a corpus row.
describe('sanitizeURL — URL-safety corpus', () => {
	it('disposes of every vector exactly as the corpus records', () => {
		const changed = buildURLSafetyCorpus().flatMap((threat) => {
			const value = sanitizeURL(threat.source, SAFE_URL_SCHEMES)
			return value === (threat.value ?? '') ? [] : [`${threat.name}: ${value}`]
		})
		expect(changed).toEqual([])
	})

	it('covers every threat group', () => {
		const groups = [...new Set(buildURLSafetyCorpus().map((threat) => threat.group))]
		expect(groups).toEqual([...URL_SAFETY_GROUPS])
	})

	// Rule 1 — escaping position. The raw surviving value is retained and encoded later, in
	// `renderHTML`'s serializer, because sanitizing happens on the AST and serialization is
	// a separate downstream pass.
	it('keeps a surviving URL unescaped for the serializer', () => {
		const source = 'https://ok.dev/?a=1&b=2'
		expect(sanitizeURL(source, SAFE_URL_SCHEMES)).toBe(source)
		expect(encodeAttribute(sanitizeURL(source, SAFE_URL_SCHEMES))).toBe(
			'https://ok.dev/?a=1&amp;b=2',
		)
		// The quote survivor is the one that matters: it cannot break out of the attribute,
		// because the serializer — not the sanitizer — is what encodes it.
		expect(encodeAttribute(sanitizeURL('https://ok.dev/"onmouseover=x', SAFE_URL_SCHEMES))).toBe(
			'https://ok.dev/&quot;onmouseover=x',
		)
	})

	// Rule 2 — the entity-decode pass. Character references decode to a bounded fixpoint
	// before the scheme is read, because a hand-built AST can defer decoding to a later
	// serialize/reparse; a value that decodes to a dangerous scheme is refused, and one that
	// decodes to an ALLOWED scheme survives as written.
	it('refuses an entity-encoded scheme outright', () => {
		expect(sanitizeURL('&#106;avascript:x', SAFE_URL_SCHEMES)).toBe('')
		expect(sanitizeURL('javascript&colon;x', SAFE_URL_SCHEMES)).toBe('')
		expect(sanitizeURL('&sol;&sol;evil.dev', SAFE_URL_SCHEMES)).toBe('')
		expect(sanitizeURL('https&colon;&sol;&sol;ok.dev', SAFE_URL_SCHEMES)).toBe(
			'https&colon;&sol;&sol;ok.dev',
		)
	})

	// Rule 3 — allowlist shape. The allowlist comes from the caller and REPLACES the
	// default, so `javascript`, `data`, `vbscript`, and `file` need an unwidenable refusal of
	// their own: a widened allowlist still admits its safe entries and still cannot buy
	// `javascript`.
	it('refuses a caller-widened dangerous scheme while honoring the same allowlist for safe ones', () => {
		const widened = new Set(['http', 'https', 'javascript', 'data', 'vbscript', 'file'])
		for (const scheme of ['javascript', 'data', 'vbscript', 'file']) {
			expect(sanitizeURL(`${scheme}:payload`, widened)).toBe('')
		}
		expect(sanitizeURL('https://ok.dev', widened)).toBe('https://ok.dev')
		expect([...SAFE_URL_SCHEMES].sort()).toEqual(['http', 'https', 'mailto', 'tel'])
		for (const scheme of ['javascript', 'data', 'vbscript', 'file']) {
			expect(SAFE_URL_SCHEMES.includes(scheme)).toBe(false)
		}
	})

	it('keeps an inner NUL, which the URL parser encodes and a parsed page reads as U+FFFD', () => {
		const base = 'https://example.test/'
		const kept = sanitizeURL('a\0b', SAFE_URL_SCHEMES)
		expect(URL.parse(kept, base)?.href).toBe('https://example.test/a%00b')
		const [link] = parseDocument(`<a href="${encodeAttribute(kept)}">x</a>`).children
		expect(link).toMatchObject({ attributes: [{ name: 'href', value: 'a\uFFFDb' }] })
	})

	it('keeps an inner C1 control that the strict start-tag scanner refuses', () => {
		const clean = createHTML('<a href="a\u0085b.png">x</a>').sanitize().document
		expect(renderHTML(clean)).toBe('<a href="a\u0085b.png">x</a>')
		expect(matchesHTML(renderHTML(clean))).toBe(false)
		expect(matchesHTML('<a href="ab.png">x</a>')).toBe(true)
	})
})

describe('sanitizeURL — the characters and the cost of the judged form', () => {
	it('refuses a scheme or slash pair that any stripped code point splits', () => {
		const codes = [
			...Array.from({ length: 0x21 }, (_, code) => code),
			...Array.from({ length: 0x21 }, (_, index) => 0x7f + index),
		]
		const kept = codes.filter((code) => {
			const splice = String.fromCharCode(code)
			return [`java${splice}script:x`, `/${splice}/evil.dev`].some(
				(value) => sanitizeURL(value, SAFE_URL_SCHEMES) !== '',
			)
		})
		expect(kept).toEqual([])
	})

	it.for(['0', '9', '+', '.', '-'])('refuses an unlisted scheme that holds %s', (character) => {
		expect(sanitizeURL(`x${character}y:z`, SAFE_URL_SCHEMES)).toBe('')
	})

	it('reads an inner run of spaces in time linear in its length', () => {
		const [small = 0, large = 0] = [250_000, 1_000_000].map((length) => {
			const value = `a${' '.repeat(length)}b`
			const times = Array.from({ length: 7 }, () => {
				const start = performance.now()
				expect(sanitizeURL(value, SAFE_URL_SCHEMES)).toHaveLength(length + 2)
				return performance.now() - start
			})
			return Math.min(...times)
		})
		// Linear work reads near 4 and quadratic work near 16.
		expect(large / small).toBeLessThan(10)
	}, 60_000)
})

describe('sanitizeURL — laws over every string of up to 4 URL tokens', () => {
	const base = 'https://example.test/docs/page'
	const corpus = buildURLTokenCorpus()

	it('refuses exactly the values the 0.0.29 release refuses', () => {
		const refused = corpus.filter((value) => sanitizeURL(value, SAFE_URL_SCHEMES) === '')
		const digest = createHash('sha256').update(JSON.stringify(refused)).digest('hex')
		// Read on the published 0.0.29 build.
		expect({ count: refused.length, digest }).toEqual({
			count: 4452,
			digest: '3dfd0e1b7ff325e53573d8cc1e20dbbe078507137966b2a61cb2c49c4ba442e6',
		})
	})

	it('returns a kept value unchanged on a second call', () => {
		const failures = corpus.filter((value) => {
			const kept = sanitizeURL(value, SAFE_URL_SCHEMES)
			return sanitizeURL(kept, SAFE_URL_SCHEMES) !== kept
		})
		expect({ count: failures.length, first: failures.slice(0, 3) }).toEqual({ count: 0, first: [] })
	})

	it('names the same resource as the tree value', () => {
		const failures = corpus.filter((value) => {
			const kept = sanitizeURL(value, SAFE_URL_SCHEMES)
			return kept !== '' && URL.parse(kept, base)?.href !== URL.parse(value, base)?.href
		})
		expect({ count: failures.length, first: failures.slice(0, 3) }).toEqual({ count: 0, first: [] })
	})

	it('opens no refused protocol, and no other host without a scheme', () => {
		const failures = corpus.filter((value) => {
			const kept = sanitizeURL(value, SAFE_URL_SCHEMES)
			const parsed = kept === '' ? null : URL.parse(kept, base)
			if (parsed === null) return false
			const scheme = /^[A-Za-z][A-Za-z0-9+.-]*:/.test(kept)
			return (
				!SAFE_URL_SCHEMES.includes(parsed.protocol.slice(0, -1)) ||
				(!scheme && parsed.host !== 'example.test')
			)
		})
		expect({ count: failures.length, first: failures.slice(0, 3) }).toEqual({ count: 0, first: [] })
	})

	it('stays kept after one more decode', () => {
		const failures = corpus.filter((value) => {
			const kept = sanitizeURL(value, SAFE_URL_SCHEMES)
			return kept !== '' && sanitizeURL(decodeEntities(kept), SAFE_URL_SCHEMES) === ''
		})
		expect({ count: failures.length, first: failures.slice(0, 3) }).toEqual({ count: 0, first: [] })
	})

	it('reads back from a rendered page unchanged', () => {
		const failures = corpus.filter((value) => {
			const kept = sanitizeURL(value, SAFE_URL_SCHEMES)
			if (kept === '') return false
			const link: ElementNode = {
				category: 'element',
				name: 'a',
				attributes: [{ name: 'href', value: kept }],
				children: [],
			}
			const [read] = parseDocument(renderHTML({ category: 'document', children: [link] })).children
			return read?.category !== 'element' || findAttribute(read, 'href') !== kept
		})
		expect({ count: failures.length, first: failures.slice(0, 3) }).toEqual({ count: 0, first: [] })
	})
})

describe('sanitizeAttributes', () => {
	it.for(['background', 'longdesc'])('judges the address of an allowed `%s` attribute', (name) => {
		const outputs = ['javascript:alert(1)', '//evil.test/x', '/kept'].map((value) =>
			sanitizeAttributes(
				{ category: 'element', name: 'td', attributes: [{ name, value }], children: [] },
				[name],
				SAFE_URL_SCHEMES,
			),
		)
		expect(outputs).toEqual([[], [], [{ name, value: '/kept' }]])
	})

	it('keeps and normalizes only the closed table-cell alignment values', () => {
		const cases = [
			{ source: 'left', value: 'left' },
			{ source: 'right', value: 'right' },
			{ source: 'center', value: 'center' },
			{ source: ' LEFT ', value: 'left' },
			{ source: 'CeNtEr', value: 'center' },
		]
		for (const name of ['td', 'th']) {
			for (const alignment of cases) {
				const element: ElementNode = {
					category: 'element',
					name,
					attributes: [{ name: 'align', value: alignment.source }],
					children: [],
				}
				expect(sanitizeAttributes(element, ['align'], SAFE_URL_SCHEMES)).toEqual([
					{ name: 'align', value: alignment.value },
				])
			}
		}
	})

	it('removes table alignment from every non-cell element even when allowlisted', () => {
		for (const name of ['div', 'p', 'img', 'table', 'tr', 'thead']) {
			const element: ElementNode = {
				category: 'element',
				name,
				attributes: [{ name: 'align', value: 'left' }],
				children: [],
			}
			expect({
				name,
				attributes: sanitizeAttributes(element, ['align'], SAFE_URL_SCHEMES),
			}).toEqual({ name, attributes: [] })
		}
	})

	it('removes every alignment value outside the exact closed vocabulary', () => {
		const values: ReadonlyArray<string | undefined> = [
			'justify',
			'middle',
			'',
			undefined,
			'left;color:red',
			'left right',
			'<left>',
			'le\u0007ft',
			'xleft',
			'leftx',
		]
		for (const value of values) {
			const element: ElementNode = {
				category: 'element',
				name: 'td',
				attributes: [value === undefined ? { name: 'align' } : { name: 'align', value }],
				children: [],
			}
			expect({
				value,
				attributes: sanitizeAttributes(element, new Set(['align']), SAFE_URL_SCHEMES),
			}).toEqual({ value, attributes: [] })
		}
	})

	it('keeps allowlisted attributes in source order and preserves valuelessness', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'th',
			attributes: [
				{ name: 'COLSPAN', value: '2' },
				{ name: 'title' },
				{ name: 'dir', value: 'rtl' },
			],
			children: [],
		}
		expect(sanitizeAttributes(element, SAFE_ATTRIBUTES, SAFE_URL_SCHEMES)).toEqual([
			{ name: 'colspan', value: '2' },
			{ name: 'title' },
			{ name: 'dir', value: 'rtl' },
		])
	})

	it('removes handler, styling, namespaced, and unwritable names even when allowlisted', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'p',
			attributes: [
				{ name: 'onclick', value: 'x()' },
				{ name: 'ONLOAD', value: 'y()' },
				{ name: 'style', value: 'color:red' },
				{ name: 'srcdoc', value: '<p>' },
				{ name: 'xlink:href', value: '#x' },
				{ name: 'xmlns', value: 'urn:x' },
				{ name: 'bad name', value: 'x' },
				{ name: '', value: 'x' },
				{ name: 'title', value: 'kept' },
			],
			children: [],
		}
		const attributes = new Set([
			'onclick',
			'onload',
			'style',
			'srcdoc',
			'xlink:href',
			'xmlns',
			'bad name',
			'',
			'title',
		])
		expect(sanitizeAttributes(element, attributes, SAFE_URL_SCHEMES)).toEqual([
			{ name: 'title', value: 'kept' },
		])
	})

	it('removes an unsafe or valueless URL attribute rather than emptying it', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'a',
			attributes: [
				{ name: 'href', value: 'javascript:alert(1)' },
				{ name: 'cite', value: '//evil.test/x' },
				{ name: 'title' },
			],
			children: [],
		}
		expect(sanitizeAttributes(element, SAFE_ATTRIBUTES, SAFE_URL_SCHEMES)).toEqual([
			{ name: 'title' },
		])
		const bare: ElementNode = {
			category: 'element',
			name: 'a',
			attributes: [{ name: 'href' }],
			children: [],
		}
		expect(sanitizeAttributes(bare, SAFE_ATTRIBUTES, SAFE_URL_SCHEMES)).toEqual([])
	})

	it('keeps a URL its scheme allowlist admits, as written', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'a',
			attributes: [{ name: 'href', value: 'https://example.test/a b' }],
			children: [],
		}
		expect(sanitizeAttributes(element, SAFE_ATTRIBUTES, SAFE_URL_SCHEMES)).toEqual([
			{ name: 'href', value: 'https://example.test/a b' },
		])
		expect(sanitizeAttributes(element, SAFE_ATTRIBUTES, new Set(['mailto']))).toEqual([])
	})

	it('deduplicates hand-built attributes with conservative first-wins semantics', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'a',
			attributes: [
				{ name: 'href', value: 'javascript:x' },
				{ name: 'HREF', value: '/safe' },
				{ name: 'title', value: 'first' },
				{ name: 'TITLE', value: 'second' },
			],
			children: [],
		}
		expect(sanitizeAttributes(element, SAFE_ATTRIBUTES, SAFE_URL_SCHEMES)).toEqual([
			{ name: 'title', value: 'first' },
		])
	})

	it('keeps first values and refusals for lowercase duplicates after many distinct names', () => {
		// Base: e8376bf:src/core/helpers.ts:897 records names before applying the safety floor.
		const distinct = Array.from({ length: 10_000 }, (_, index) => ({
			name: `data-${index}`,
			value: `${index}`,
		}))
		const element: ElementNode = {
			category: 'element',
			name: 'a',
			attributes: [
				{ name: 'HREF', value: 'javascript:x' },
				{ name: 'ID' },
				{ name: 'TITLE', value: '' },
				...distinct,
				{ name: 'href', value: '/safe' },
				{ name: 'id', value: 'changed' },
				{ name: 'title', value: 'changed' },
				{ name: 'DATA-0', value: 'changed' },
				{ name: 'DATA-9999', value: 'changed' },
				{ name: 'LANG', value: 'en' },
			],
			children: [],
		}
		const allowed = new Set(['href', 'id', 'title', 'lang', ...distinct.map(({ name }) => name)])

		expect(sanitizeAttributes(element, allowed, SAFE_URL_SCHEMES)).toEqual([
			{ name: 'id' },
			{ name: 'title', value: '' },
			...distinct,
			{ name: 'lang', value: 'en' },
		])
	})
})

describe('resolveAttributes', () => {
	it('resolves every URL attribute and leaves the others alone', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'a',
			attributes: [
				{ name: 'HREF', value: '../asset.png' },
				{ name: 'src', value: 'https://other.test/x' },
				{ name: 'title', value: '../not-a-url' },
				{ name: 'download' },
			],
			children: [],
		}
		expect(resolveAttributes(element, 'https://example.test/docs/page')).toEqual([
			{ name: 'href', value: 'https://example.test/asset.png' },
			{ name: 'src', value: 'https://other.test/x' },
			{ name: 'title', value: '../not-a-url' },
			{ name: 'download' },
		])
	})

	it('leaves a value the platform cannot resolve exactly as written', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'a',
			attributes: [{ name: 'href', value: 'relative' }],
			children: [],
		}
		expect(resolveAttributes(element, 'not a base')).toEqual([{ name: 'href', value: 'relative' }])
	})
})

describe('mergeText', () => {
	it('joins adjacent text, drops empty text, and passes other nodes through', () => {
		const element: ElementNode = { category: 'element', name: 'b', attributes: [], children: [] }
		expect(
			mergeText([
				{ category: 'text', value: 'a' },
				{ category: 'text', value: '' },
				{ category: 'text', value: 'b' },
				element,
				{ category: 'text', value: 'c' },
			]),
		).toEqual([{ category: 'text', value: 'ab' }, element, { category: 'text', value: 'c' }])
	})

	it('returns an empty list for an empty or wholly empty-text list', () => {
		expect(mergeText([])).toEqual([])
		expect(mergeText([{ category: 'text', value: '' }])).toEqual([])
	})

	it('returns its input list itself when nothing joins or drops', () => {
		const settled: readonly HTMLNode[] = [
			{ category: 'text', value: 'a' },
			{ category: 'element', name: 'b', attributes: [], children: [] },
			{ category: 'text', value: 'c' },
		]
		expect(mergeText(settled)).toBe(settled)
		const empty: readonly HTMLNode[] = []
		expect(mergeText(empty)).toBe(empty)
	})

	it('returns the list as passed when reading a sibling throws', () => {
		const unreadable = new Proxy<HTMLNode>(
			{ category: 'text', value: 'a' },
			{
				get: (target, key) => {
					if (key === 'value') throw new RangeError('unreadable')
					return Reflect.get(target, key)
				},
			},
		)
		const children: readonly HTMLNode[] = [unreadable, { category: 'text', value: 'b' }]
		// Compares identity as a boolean, so a failure report never reads the unreadable sibling.
		expect(mergeText(children) === children).toBe(true)
		const [collapsed, derivations] = collapseText(children)
		expect(collapsed === children).toBe(true)
		expect(derivations.size).toBe(0)
	})

	it('answers every sibling list of the corpora as the bec4eac form does', () => {
		const lists = buildHTMLSpineCorpus(false).flatMap((document) =>
			walkNodes(document)
				.flatMap((node) =>
					node.category === 'document' || node.category === 'element' ? [node.children] : [],
				)
				.toArray(),
		)
		const spliced = lists.map((children) =>
			children.flatMap((child) => (child.category === 'element' ? child.children : [child])),
		)
		expect(lists.length).toBeGreaterThan(100)
		for (const children of [...lists, ...spliced]) {
			expect(mergeText(children)).toEqual(mergeBaselineText(children))
			const [collapsed, derivations] = collapseText(children)
			const [baseline, baselineDerivations] = collapseBaselineText(children)
			expect(collapsed).toEqual(baseline)
			expect(collapsed.map((node) => derivations.get(node) ?? node)).toEqual(
				baseline.map((node) => baselineDerivations.get(node) ?? node),
			)
		}
	})
})

describe('collapseText', () => {
	it('collapses whitespace runs in text children while keeping edge spaces', () => {
		const element: ElementNode = { category: 'element', name: 'b', attributes: [], children: [] }
		const first: HTMLNode = { category: 'text', value: ' a \n  b ' }
		const last: HTMLNode = { category: 'text', value: '\t' }
		const [collapsed, derivations] = collapseText([first, element, last])
		expect(collapsed).toEqual([
			{ category: 'text', value: ' a b ' },
			element,
			{ category: 'text', value: ' ' },
		])
		expect(derivations.get(collapsed[0] ?? element)).toBe(first)
		expect(derivations.get(collapsed[2] ?? element)).toBe(last)
	})

	it('returns its input list itself and an empty map when no run collapses', () => {
		const settled: readonly HTMLNode[] = [
			{ category: 'text', value: ' a b ' },
			{ category: 'element', name: 'b', attributes: [], children: [] },
			{ category: 'text', value: '' },
		]
		const [collapsed, derivations] = collapseText(settled)
		expect(collapsed).toBe(settled)
		expect(derivations.size).toBe(0)
		expect(collapseText([{ category: 'text', value: 'a b' }])[0]).toEqual([
			{ category: 'text', value: 'a b' },
		])
		expect(collapseText([{ category: 'text', value: 'a  b' }])[0]).toEqual([
			{ category: 'text', value: 'a b' },
		])
	})
})

describe('extractRegion', () => {
	it('re-roots at the sole occurrence of the first qualifying name', () => {
		const document = parseDocument('<p>outside</p><main><p>inside</p></main>')
		const region = [...walkNodes(document)].find(
			(node) => node.category === 'element' && node.name === 'main',
		)
		const [rooted, derivations] = extractRegion(document, ['main', 'article'])
		expect(renderHTML(rooted)).toBe('<p>inside</p>')
		expect(derivations.get(rooted)).toBe(region)
	})

	it('skips an absent or repeated name and falls through to the next', () => {
		const document = parseDocument('<article><p>only</p></article>')
		expect(renderHTML(extractRegion(document, ['main', 'article'])[0])).toBe('<p>only</p>')
		const repeated = parseDocument('<main><p>a</p></main><MAIN><p>b</p></MAIN>')
		expect(extractRegion(repeated, ['main'])[0]).toBe(repeated)
		expect(extractRegion(parseDocument('<p>a</p>'), ['main', 'article'])[0]).toEqual({
			category: 'document',
			children: [
				{
					category: 'element',
					name: 'p',
					attributes: [],
					children: [{ category: 'text', value: 'a' }],
				},
			],
		})
	})

	it('counts a nested document as a level', () => {
		const inner = buildNestedHTMLDocument(40, parseDocument('<main>x</main>').children)
		const document = buildNestedHTMLDocument(40, [inner])
		const [rooted, derivations] = extractRegion(document, ['main'])
		expect(rooted).toBe(document)
		expect(derivations.size).toBe(0)
	})

	it('reads alternating elements and nested documents in time linear in their levels', () => {
		const [small = 0, large = 0] = [5_000, 20_000].map((levels) => {
			const document = Array.from({ length: levels }).reduce<HTMLDocument>(
				(inner) => ({
					category: 'document',
					children: [{ category: 'element', name: 'div', attributes: [], children: [inner] }],
				}),
				{ category: 'document', children: [] },
			)
			const times = Array.from({ length: 5 }, () => {
				const start = performance.now()
				const [rooted] = extractRegion(document, ['main'])
				const elapsed = performance.now() - start
				expect(rooted).toBe(document)
				return elapsed
			})
			return Math.min(...times)
		})
		expect(large / small).toBeLessThan(10)
	}, 60_000)

	it('answers every corpus document and region name as the bec4eac form does', () => {
		const names = [...REGION_ELEMENTS, 'p', 'div', 'span', 'li', 'td']
		const documents = [
			...buildHTMLSpineCorpus(false).filter((document) => isHTMLDocument(document)),
			buildDeepHTMLDocument(MAX_DEPTH + 40),
		]
		for (const document of documents) {
			for (const name of names) {
				expect(extractRegion(document, [name])).toEqual(extractBaselineRegion(document, [name]))
			}
			expect(extractRegion(document, names)).toEqual(extractBaselineRegion(document, names))
		}
	})
})

describe('pruneDocument', () => {
	it('drops, unwraps, and keeps nodes from one bottom-up pass', () => {
		const document = parseDocument('<div><span>a</span><!--c--><p>b</p></div>')
		const [pruned, derivations] = pruneDocument(document, (node) => {
			if (node.category === 'comment') return []
			if (node.category === 'element' && node.name === 'span') return node.children
			return [node]
		})
		expect(renderHTML(pruned)).toBe('<div>a<p>b</p></div>')
		expect(derivations.get(pruned)).toBe(document)
	})

	it('hands each node its children already pruned, bottom-up, root last', () => {
		const document = parseDocument('<div><span>drop</span><p>a</p></div>')
		const seen: string[] = []
		const rendered: string[] = []
		pruneDocument(document, (node) => {
			seen.push(node.category === 'element' ? node.name : node.category)
			if (node.category === 'element' && node.name === 'span') return []
			if (node.category === 'element' && node.name === 'div') rendered.push(renderHTML(node))
			return [node]
		})
		expect(seen).toEqual(['text', 'span', 'text', 'p', 'div', 'document'])
		expect(rendered).toEqual(['<div><p>a</p></div>'])
	})

	it('derives one node per kept node, one per document, and one per container holding a child other than text, as `sanitize` keeps them', () => {
		const document = parseDocument('<!DOCTYPE html><p><b></b><!--c--></p><p>x</p>')
		const [pruned, derivations] = pruneDocument(document, (node) =>
			node.category === 'document'
				? [{ category: 'document', children: mergeText(node.children) }]
				: node.category === 'element'
					? [{ ...node, attributes: [], children: mergeText(node.children) }]
					: node.category === 'text'
						? [node]
						: [{ ...node }],
		)
		expect(renderHTML(pruned)).toBe(renderHTML(document))
		// The doctype, comment, `b`, and second `p` derive one each; the document and first `p` two each.
		expect(derivations.size).toBe(8)
	})

	it('derives one node for the element at level MAX_DEPTH that holds text alone, as `sanitize` counts it', () => {
		const document = parseDocument('<div>'.repeat(MAX_DEPTH - 1) + '<p>x</p>')
		const [, derivations] = pruneDocument(document, cleanHTMLNode)
		// The document and the 63 `div` elements derive two each, and the `p` at level MAX_DEPTH one.
		expect(derivations.size).toBe(2 * MAX_DEPTH + 1)
	})

	it('derives the text that replaces an element past level MAX_DEPTH, as `sanitize` counts it', () => {
		// The parser opens no element past level MAX_DEPTH, so the element child is built by hand.
		const deepest: ElementNode = {
			category: 'element',
			name: 'p',
			attributes: [],
			children: [
				{
					category: 'element',
					name: 'b',
					attributes: [],
					children: [{ category: 'text', value: 'x' }],
				},
			],
		}
		const document = buildNestedHTMLDocument(MAX_DEPTH - 1, [deepest])
		const [pruned, derivations] = pruneDocument(document, cleanHTMLNode)
		// The document, the 63 `div` elements, and the `p` derive two each, and the text one.
		expect(derivations.size).toBe(2 * (MAX_DEPTH + 1) + 1)
		const text = walkNodes(pruned).find((node) => node.category === 'text')
		expect(derivations.get(text ?? pruned)).toBe(deepest.children[0])
	})

	it('keeps the reference of a subtree nothing changed', () => {
		const document = parseDocument('<div><p>a</p></div>')
		expect(pruneDocument(document, (node) => [node])[0]).toBe(document)
	})

	it('rebuilds a root from replacements that are not a document', () => {
		const document = parseDocument('<p>a</p>')
		expect(
			pruneDocument(document, (node) => (node.category === 'document' ? [] : [node]))[0],
		).toEqual({
			category: 'document',
			children: [],
		})
	})

	it('stays total and stops at level MAX_DEPTH over a hand-built deep document', () => {
		const document = buildDeepHTMLDocument(MAX_DEPTH + 500)
		const seen = createRecorder<[HTMLNode]>()
		const [pruned] = pruneDocument(document, (node) => {
			seen.handler(node)
			return [node]
		})
		expect(seen.calls.map(([node]) => node.category)).toEqual([
			'text',
			...Array.from({ length: MAX_DEPTH }, () => 'element'),
			'document',
		])
		expect(isHTMLDocument(pruned)).toBe(true)
	})

	// Level reading on bec4eac's parser: 64 open `div` tags build elements at levels 1 to 64,
	// counting a document's child as level 1, and the tail lands as one text child of level 64.
	it('keeps the overflow text the parser appends to its deepest element, by reference', () => {
		const document = parseDocument(buildNestedHTMLSource(MAX_DEPTH, 'visible<b>bold</b>'))
		const [pruned] = pruneDocument(document, (node) => [node])
		expect(renderText(pruned)).toBe('visiblebold')
		expect(pruned).toBe(document)
		const shallow = parseDocument(buildNestedHTMLSource(MAX_DEPTH - 1, 'kept'))
		expect(pruneDocument(shallow, (node) => [node])[0]).toBe(shallow)
	})

	// The throw originates INSIDE the handler, after it has already kept several nodes, so
	// this exercises the `prune(candidate)` call itself rather than an earlier traversal
	// read. Fail-closed means the nodes it successfully kept are discarded too: a partial
	// document would be one a policy never finished vetting.
	it('fails closed when the prune handler throws, discarding even the nodes it already kept', () => {
		const script: ElementNode = {
			category: 'element',
			name: 'script',
			attributes: [],
			children: [{ category: 'text', value: 'alert(1)' }],
		}
		const document: HTMLDocument = {
			category: 'document',
			children: [{ category: 'text', value: 'keep me' }, script],
		}
		const recorder = createRecorder<[HTMLNode]>()
		const [pruned] = pruneDocument(document, (node) => {
			recorder.handler(node)
			if (node.category === 'element' && node.name === 'script') {
				throw new Error('hostile handler')
			}
			return [node]
		})

		expect(recorder.count).toBeGreaterThan(1)
		expect(pruned).toEqual({ category: 'document', children: [] })
		expect(renderHTML(pruned)).toBe('')
		expect(JSON.stringify(pruned)).not.toContain('keep me')
		expect(JSON.stringify(pruned)).not.toContain('script')
	})
})

describe('renderHTML', () => {
	it('serializes canonical tags, attributes, void elements, comments, and doctypes', () => {
		const document = parseDocument(
			'<!doctype HTML><DIV DISABLED title=\'a &amp; "b"\'><!--note--><BR></DIV>',
		)
		expect(renderHTML(document)).toBe(
			'<!DOCTYPE html><div disabled title="a &amp; &quot;b&quot;"><!--note--><br></div>',
		)
	})

	it('roundtrips representative parser-produced comments without losing content', () => {
		const sources = [
			'<!-->x-->',
			'<!--->x-->',
			'<!--a--!>tail',
			'<!--a--b-->',
			'<!--a---->',
			'<!--one--two--three-->',
			'<!--open',
		]
		for (const source of sources) {
			const document = parseDocument(source)
			expect(parseDocument(renderHTML(document))).toEqual(document)
		}
		expect(renderText(parseDocument('<!-->x-->'))).toBe('x-->')
		expect(renderText(parseDocument('<!--->x-->'))).toBe('x-->')
		expect(renderText(parseDocument('<!--a--!>tail'))).toBe('tail')
	})

	it('drops hand-built comments containing a genuine close sequence instead of emitting markup', () => {
		const values = ['x--><script>alert(1)</script>', 'x--!><img src=x onerror=alert(1)>']
		for (const value of values) {
			const document: HTMLDocument = {
				category: 'document',
				children: [{ category: 'comment', value }],
			}
			const rendered = renderHTML(document)
			expect(rendered).toBe('')
			expect(parseDocument(rendered).children.some((node) => node.category === 'element')).toBe(
				false,
			)
		}
	})

	it('preserves raw text verbatim and re-encodes literal text minimally', () => {
		const document = parseDocument(
			'<script>if (a < b) x &amp; y</script><title>&lt;x&gt; &amp;</title>',
		)
		expect(renderHTML(document)).toBe(
			'<script>if (a < b) x &amp; y</script><title>&lt;x&gt; &amp;</title>',
		)
	})

	it('drops a raw body containing its own case-insensitive close-tag sequence', () => {
		const script: ElementNode = {
			category: 'element',
			name: 'SCRIPT',
			attributes: [],
			children: [{ category: 'text', value: 'before</ScRiPt>after' }],
		}
		expect(renderHTML(script)).toBe('<script></script>')
	})

	it('writes a namespaced attribute name from a hand-built element, folded to ASCII lowercase', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'a',
			attributes: [
				{ name: 'XLINK:HREF', value: '#icon' },
				{ name: 'title', value: 'safe' },
			],
			children: [{ category: 'text', value: 'link' }],
		}
		expect(renderHTML(element)).toBe('<a xlink:href="#icon" title="safe">link</a>')
	})

	it('omits an attribute name that is empty or holds HTML whitespace, `=`, `/`, a quote, `<`, or `>`', () => {
		const names = [
			'',
			'a b',
			'a\tb',
			'a\nb',
			'a\fb',
			'a\rb',
			'a=b',
			'a/b',
			'a"b',
			"a'b",
			'a<b',
			'a>b',
		]
		for (const name of names) {
			const element: ElementNode = {
				category: 'element',
				name: 'p',
				attributes: [
					{ name, value: 'refused' },
					{ name: 'id', value: 'kept' },
				],
				children: [],
			}
			expect(renderHTML(element)).toBe('<p id="kept"></p>')
		}
	})

	it('preserves the AST fixpoint on namespaced, non-ASCII, and no-break-space attribute names and on free-form doctype names', () => {
		const sources = [
			'<p xml:lang="en">x</p>',
			'<a xlink:href="#a">x</a>',
			'<p dÄta="1">x</p>',
			'<p d ta="1">x</p>',
			'<!DOCTYPE html5!>',
			'<!doctype my_html>',
		]
		for (const source of sources) {
			const document = parseDocument(source)
			expect(parseDocument(renderHTML(document))).toEqual(document)
		}
	})

	it('keeps a raw body whose close-tag name a no-break space ends, and its AST fixpoint', () => {
		const script: ElementNode = {
			category: 'element',
			name: 'script',
			attributes: [],
			children: [{ category: 'text', value: 'a</script x' }],
		}
		expect(renderHTML(script)).toBe('<script>a</script x</script>')
		const document = parseDocument('<script>a</script x</script>')
		expect(parseDocument(renderHTML(document))).toEqual(document)
	})

	it('drops a raw body holding its close tag ended by `/`, HTML whitespace, or `>`', () => {
		for (const value of ['a</script/b', 'a</SCRIPT b', 'a</script>b', 'a</ScRiPt\fb']) {
			const script: ElementNode = {
				category: 'element',
				name: 'script',
				attributes: [],
				children: [{ category: 'text', value }],
			}
			expect(renderHTML(script)).toBe('<script></script>')
		}
		const style: ElementNode = {
			category: 'element',
			name: 'style',
			attributes: [],
			children: [{ category: 'text', value: '</style/><img src=x onerror=alert(1)>' }],
		}
		expect(renderHTML(style)).toBe('<style></style>')
	})

	it('drops a `script` body that leaves its written close tag in the script data double escaped state', () => {
		for (const value of [
			'<!--<script>',
			'<!--<SCRIPT/',
			'<!--<script>--x',
			'<!--<script></script><script>',
			'<!--<script>--',
		]) {
			const script: ElementNode = {
				category: 'element',
				name: 'script',
				attributes: [],
				children: [{ category: 'text', value }],
			}
			expect(renderHTML(script)).toBe('<script></script>')
		}
	})

	it('writes a `script` body whose written close tag ends it verbatim, and keeps the AST fixpoint', () => {
		const script: ElementNode = {
			category: 'element',
			name: 'script',
			attributes: [],
			children: [{ category: 'text', value: '<!--<script></script><p>after</p>' }],
		}
		expect(renderHTML(script)).toBe('<script><!--<script></script><p>after</p></script>')
		for (const source of [
			'<script><!--<script></script><p>after</p>',
			'<script><!-- document.write("<script>x</script>") //--></script><p>after</p>',
			'<script><!--</script><p>after</p>',
			'<script><!--<script></script></script><p>after</p>',
			'<script><!--<script></script>--><script></script><p>after</p>',
			'<script><!--<script></script><script>--><script></script><p>after</p>',
			'<script><!--<script></script>--><!--><script></script><p>after</p>',
			'<script><!--<script></script>--><!---><script></script><p>after</p>',
		]) {
			const document = parseDocument(source)
			expect(parseDocument(renderHTML(document))).toEqual(document)
		}
	})

	it('renders a literal element as its encoded text children alone', () => {
		const title: ElementNode = {
			category: 'element',
			name: 'title',
			attributes: [],
			children: [
				{ category: 'text', value: 'a</title>' },
				{ category: 'element', name: 'b', attributes: [], children: [] },
			],
		}
		expect(renderHTML(title)).toBe('<title>a&lt;/title&gt;</title>')
	})

	it('omits a doctype public or system identifier holding `>` and folds the name to ASCII lowercase', () => {
		const doctypes: readonly DoctypeNode[] = [
			{
				category: 'doctype',
				name: 'HTML',
				public: '-//W3C//DTD HTML 4.01//EN',
				system: 'legacy.dtd',
			},
			{
				category: 'doctype',
				name: 'html',
				public: 'a><img src=x onerror=alert(1)>',
				system: 'legacy.dtd',
			},
			{
				category: 'doctype',
				name: 'html',
				public: '-//W3C//DTD HTML 4.01//EN',
				system: "a'><img src=x onerror=alert(1)>",
			},
			{ category: 'doctype', name: 'html', system: 'a"><img src=x onerror=alert(1)>' },
		]
		expect(doctypes.map((doctype) => renderHTML(doctype))).toEqual([
			'<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "legacy.dtd">',
			'<!DOCTYPE html SYSTEM "legacy.dtd">',
			'<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN">',
			'<!DOCTYPE html>',
		])
	})

	it('renders nothing for a doctype name that is empty or holds HTML whitespace or `>`', () => {
		for (const name of ['', 'ht ml', 'html\t', 'html\n', 'html\f', 'html\r', 'html>', '>']) {
			expect(renderHTML({ category: 'doctype', name })).toBe('')
		}
	})

	it('sanitizes a doctype identifier holding `>` to output that reparses to the sanitized AST', () => {
		const sources = [
			'<!DOCTYPE html PUBLIC "a><img src=x onerror=alert(1)>">',
			"<!DOCTYPE html SYSTEM 'a><img src=x onerror=alert(1)>'>",
		]
		for (const source of sources) {
			const sanitized = createHTML(source).sanitize().document
			const rendered = renderHTML(sanitized)
			expect(parseDocument(rendered)).toEqual(sanitized)
			expect(rendered).not.toContain('onerror')
		}
		const document: HTMLDocument = {
			category: 'document',
			children: [{ category: 'doctype', name: 'html', public: 'a><img src=x onerror=alert(1)>' }],
		}
		const sanitized = createHTML(document).sanitize().document
		const rendered = renderHTML(sanitized)
		expect(parseDocument(rendered)).toEqual(sanitized)
		expect(parseDocument(rendered).children.some((node) => node.category === 'element')).toBe(false)
	})

	it('writes the line feed a `pre`, `listing`, or `textarea` needs to keep its first text', () => {
		for (const name of ['pre', 'listing', 'textarea']) {
			const document = parseDocument(`<${name}>\n\nx</${name}>`)
			expect(renderHTML(document)).toBe(`<${name}>\n\nx</${name}>`)
			expect(parseDocument(renderHTML(document))).toEqual(document)
		}
	})

	it('unwraps an invalid element name instead of writing an unsafe tag', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'bad name',
			attributes: [],
			children: [{ category: 'text', value: '<safe>' }],
		}
		expect(renderHTML(element)).toBe('&lt;safe&gt;')
	})

	it('ignores children carried by a hand-built void element', () => {
		const element: ElementNode = {
			category: 'element',
			name: 'BR',
			attributes: [{ name: 'DATA-X', value: 'a&b' }],
			children: [{ category: 'text', value: 'ignored' }],
		}
		expect(renderHTML(element)).toBe('<br data-x="a&amp;b">')
	})

	it('preserves AST fixpoint where parseDocument(renderHTML(d)) deep-equals d', () => {
		for (const document of buildHTMLRoundtripCorpus()) {
			expect(hasAdjacentHTMLText(document)).toBe(false)
			expect(parseDocument(renderHTML(document))).toEqual(document)
		}
	})

	it('renders a hand-built element holding itself with the repeat childless', () => {
		const children: HTMLNode[] = []
		const paragraph: ElementNode = { category: 'element', name: 'p', attributes: [], children }
		children.push(paragraph)
		expect(renderHTML(paragraph)).toBe('<p><p></p></p>')
		expect(renderHTML({ category: 'document', children: [paragraph, paragraph] })).toBe(
			'<p><p></p></p><p></p>',
		)
	})

	// Claim 7. A raw or literal element reads its text from the node, so a repeat writes it again.
	it('writes the text of a repeated raw or literal element at each position', () => {
		const title: ElementNode = {
			category: 'element',
			name: 'title',
			attributes: [],
			children: [{ category: 'text', value: 'T' }],
		}
		const script: ElementNode = {
			category: 'element',
			name: 'script',
			attributes: [],
			children: [{ category: 'text', value: 'run()' }],
		}
		expect(renderHTML({ category: 'document', children: [title, title, script, script] })).toBe(
			'<title>T</title><title>T</title><script>run()</script><script>run()</script>',
		)
	})

	it('preserves canonical idempotence where renderHTML(parseDocument(renderHTML(d))) equals renderHTML(d)', () => {
		for (const document of buildHTMLRoundtripCorpus()) {
			const canonical = renderHTML(document)
			expect(renderHTML(parseDocument(canonical))).toBe(canonical)
		}
	})
})

describe('renderText', () => {
	it('uses block and line-break boundaries while collapsing inline whitespace', () => {
		const document = parseDocument(
			'<div> Alpha <span> beta </span><p>Gamma<br>Delta</p><p>Epsilon</p></div>',
		)
		expect(renderText(document)).toBe('Alpha beta\nGamma\nDelta\nEpsilon')
	})

	it('excludes raw script and style text while retaining title text and verbatim textarea text', () => {
		const document = parseDocument(
			'<script>bad</script><style>worse</style><title>Title </title><textarea> Area</textarea>',
		)
		expect(renderText(document)).toBe('Title  Area')
	})

	it('keeps the whitespace beneath a `pre`, `listing`, or `textarea`', () => {
		for (const name of ['pre', 'listing', 'textarea']) {
			expect(renderText(parseDocument(`<${name}>a  b</${name}>`))).toBe('a  b')
		}
	})

	it('renders a shared text node at each position and a repeated container without its children', () => {
		expect(renderText(buildSharedHTMLDocument())).toBe('DONE\nDONE\nmark')
	})
})

describe('renderer equivalence', () => {
	it('answers as the bec4eac `renderHTMLPart` and `renderText` do outside the D7 and D11 inputs', () => {
		const sources = [
			...buildHTMLDifferentialSources(),
			...buildHTMLSanitizerCorpus().map((entry) => entry.source),
			...buildHTMLAlphabetSources('<p>/ "=\n!-', 3),
		]
		const documents = [
			...sources.flatMap((source) => [
				parseDocument(source),
				createHTML(source).sanitize().document,
			]),
			...buildHTMLSpineCorpus(true),
		]
		const html = documents.filter(
			(document) =>
				renderHTML(document) !==
				reduceNodes<number, string>(
					document,
					-1,
					(current, depth) =>
						depth < MAX_DEPTH &&
						(current.category === 'document' ||
							(current.category === 'element' &&
								!RAW_ELEMENTS.includes(current.name.toLowerCase())))
							? current.category === 'document'
								? 0
								: depth + 1
							: undefined,
					(current, _depth, parts) => renderBaselineHTMLPart(current, parts ?? []),
				),
		)
		expect(html.map((document) => renderHTML(document))).toEqual(
			Array.from(
				{ length: 2 },
				() => '<p style="color:red" xlink:href="#x" xmlns:xlink="urn:x" title="safe">text</p>',
			),
		)
		const text = documents.filter(
			(document) => renderText(document) !== renderBaselineText(document),
		)
		expect(text).toEqual([buildSharedHTMLDocument()])
	})

	it('separates adjacent table cells with tabs', () => {
		const document = parseDocument('<table><tr><td>a</td><td>b</td></tr></table>')
		expect(renderText(document)).toBe('a\tb')
	})

	it('separates table rows with newlines', () => {
		const document = parseDocument(
			'<table><tr><th>Flag</th><th>Meaning</th></tr>' +
				'<tr><td>--src</td><td>library</td></tr></table>',
		)
		expect(renderText(document)).toBe('Flag\tMeaning\n--src\tlibrary')
	})

	it('keeps block content within a cell while preserving the next cell boundary', () => {
		const document = parseDocument('<table><tr><td><p>a1</p><p>a2</p></td><td>b</td></tr></table>')
		expect(renderText(document)).toBe('a1\na2\tb')
	})

	it('preserves empty table cells as adjacent separators', () => {
		const document = parseDocument('<table><tr><td>a</td><td></td><td>b</td></tr></table>')
		expect(renderText(document)).toBe('a\t\tb')
	})

	it('preserves inherited whitespace within preformatted content', () => {
		const document = parseDocument('<pre><code>line1\n  line2</code></pre>')
		expect(renderText(document)).toBe('line1\n  line2')
	})

	it('collapses code whitespace outside preformatted content', () => {
		const document = parseDocument('<code>line1\nline2</code>')
		expect(renderText(document)).toBe('line1 line2')
	})

	it('preserves blank lines within preformatted content', () => {
		const document = parseDocument('<pre>line1\n\nline3</pre>')
		expect(renderText(document)).toBe('line1\n\nline3')
	})

	it.each([
		['<pre>two<br><br>x</pre>', 'two\n\nx'],
		['<pre><code>two<br><br>x</code></pre>', 'two\n\nx'],
		['<pre>two<BR><br><br>x</pre>', 'two\n\n\nx'],
		['<pre>two\n<br>x</pre>', 'two\n\nx'],
		['<pre>  two<br>  x</pre>', '  two\n  x'],
		['<pre>two<br></pre>', 'two\n'],
		// Control: the same breaks outside preformatted content are one boundary.
		['<p>two<br><br>x</p>', 'two\nx'],
		['<pre>two</pre><br><br><p>x</p>', 'two\nx'],
	])(
		'writes one newline for each line break within preformatted content, in %s',
		(source, text) => {
			expect(renderText(parseDocument(source))).toBe(text)
		},
	)
})

describe('AST walkers', () => {
	it('`walkNodes` yields depth-first pre-order with the root included', () => {
		const document = parseDocument('<div><p>x<strong>y</strong></p><br></div>')
		expect(
			[...walkNodes(document)].map((node) =>
				node.category === 'element' ? node.name : node.category,
			),
		).toEqual(['document', 'div', 'p', 'text', 'strong', 'text', 'br'])
	})

	it('`foldNode` evaluates as a total children-first catamorphism', () => {
		const document = parseDocument('<p>x<strong>y</strong></p><!--z-->')
		const handlers: HTMLHandlerMap<number> = {
			document: countHTMLChildren,
			element: countHTMLChildren,
			text: countHTMLLeaf,
			comment: countHTMLLeaf,
			doctype: countHTMLLeaf,
		}
		expect(foldNode(document, handlers)).toBe([...walkNodes(document)].length)
	})

	it('`rewriteDocument` preserves every reference for an identity rewrite', () => {
		const document = parseDocument('<div><p>x</p><p>y</p></div>')
		const div = document.children[0]
		const [rewritten] = rewriteDocument(document, (node) => node)
		expect(rewritten).toBe(document)
		expect(rewritten.children[0]).toBe(div)
	})

	it('`rewriteDocument` invokes its handler bottom-up, including the document root', () => {
		const document = parseDocument('<p>x</p>')
		const order: string[] = []
		rewriteDocument(document, (node) => {
			order.push(node.category === 'element' ? node.name : node.category)
			return node
		})
		expect(order).toEqual(['text', 'p', 'document'])
	})

	it('`rewriteDocument` changes only the rewritten path and retains untouched siblings', () => {
		const document = parseDocument('<div><p>x</p><p>y</p></div>')
		const div = document.children[0]
		if (div?.category !== 'element') throw new Error('expected div')
		const first = div.children[0]
		const second = div.children[1]
		const [rewritten, derivations] = rewriteDocument(document, (node): HTMLNode =>
			node.category === 'text' && node.value === 'x' ? { category: 'text', value: 'X' } : node,
		)
		const rewrittenDiv = rewritten.children[0]
		if (rewrittenDiv?.category !== 'element') throw new Error('expected rewritten div')
		expect(rewritten).not.toBe(document)
		expect(rewrittenDiv).not.toBe(div)
		expect(rewrittenDiv.children[0]).not.toBe(first)
		expect(rewrittenDiv.children[1]).toBe(second)
		expect(derivations.get(rewrittenDiv.children[0] ?? rewrittenDiv)).toBe(first)
		expect(renderText(rewritten)).toBe('X\ny')
	})

	it('stops every iterative engine at the depth cap on a hand-built deep AST', () => {
		const document: HTMLDocument = buildDeepHTMLDocument(MAX_DEPTH + 1_000)
		const levels = MAX_DEPTH + 1
		expect(renderHTML(document)).toBe(buildNestedHTMLSource(MAX_DEPTH, ' leaf '))
		expect(renderText(document)).toBe('leaf')
		expect(
			walkNodes(document)
				.map((node) => node.category)
				.toArray(),
		).toEqual(['document', ...Array.from({ length: levels }, () => 'element')])
		expect(
			foldNode(document, {
				document: (_node, children) => Math.max(0, ...children),
				element: (_node, children) => 1 + Math.max(0, ...children),
				text: () => 1_000_000,
				comment: () => 1_000_000,
				doctype: () => 1_000_000,
			}),
		).toBe(levels)
		expect(rewriteDocument(document, (node) => node)[0]).toBe(document)
	})

	it('`rewriteDocument` hands a leaf past the cap to its handler and returns a container there as it is', () => {
		const document = buildNestedHTMLDocument(MAX_DEPTH, [
			{ category: 'text', value: 'leaf' },
			{ category: 'element', name: 'b', attributes: [], children: [] },
			{ category: 'document', children: [{ category: 'text', value: 'inner' }] },
		])
		const rewrites: HTMLNode[] = []
		rewriteDocument(document, buildRecordingHTMLRewrite(rewrites))
		expect(rewrites.map((node) => node.category)).toEqual([
			'text',
			...Array.from({ length: MAX_DEPTH }, () => 'element'),
			'document',
		])
	})

	it('renders, walks, folds, rewrites, and prunes a branching cycle with each container expanded once', () => {
		const element = buildBranchingHTMLElement('div')
		const document: HTMLDocument = { category: 'document', children: [element] }
		const rendered = '<div><div></div><div></div></div>'
		expect(renderHTML(document)).toBe(rendered)
		expect(renderText(document)).toBe('')
		expect(
			walkNodes(document)
				.map((node) => node.category)
				.toArray(),
		).toEqual(['document', 'element', 'element', 'element'])
		expect(foldNode(document, buildRecordingHTMLHandlers([]))).toBe('document(div(div(),div()))')
		expect(renderHTML(rewriteDocument(document, (node) => node)[0])).toBe(rendered)
		expect(renderHTML(pruneDocument(document, (node) => [node])[0])).toBe(rendered)
	})

	it('expands each container of a census-depth diamond once in every spine', () => {
		const document = buildDiamondHTMLDocument(MAX_DEPTH)
		const folds: Array<readonly [HTMLNode, readonly string[]]> = []
		const handlers = buildRecordingHTMLHandlers(folds)
		foldNode(document, {
			...handlers,
			element: (node, children) => {
				expect(folds.length).toBeLessThan(2 * MAX_DEPTH + 2)
				return handlers.element(node, children)
			},
		})
		expect(folds.length).toBe(2 * MAX_DEPTH + 2)
		expect(folds.filter(([, children]) => children.length === 2).length).toBe(MAX_DEPTH)
		const rewrites: HTMLNode[] = []
		rewriteDocument(document, buildRecordingHTMLRewrite(rewrites))
		expect(rewrites.length).toBe(2 * MAX_DEPTH + 2)
		const prunes: HTMLNode[] = []
		pruneDocument(document, buildRecordingHTMLPrune(prunes))
		expect(prunes.length).toBe(2 * MAX_DEPTH + 2)
		expect(renderHTML(document)).toBe(
			Array.from({ length: MAX_DEPTH - 1 }).reduce<string>(
				(inner) => `<span>${inner}<span></span></span>`,
				'<span>leafleaf</span>',
			),
		)
		expect(walkNodes(document).toArray().length).toBe(2 * MAX_DEPTH + 2)
	})

	it('renders the one shared span of the pre-fallback graph in full once and empty after', () => {
		const count = 4_000
		const document = buildSharedHTMLPreDocument(count)
		const comments = Array.from({ length: count }, (_, index) => `<!--comment-${index}-->`)
		expect(renderHTML(document)).toBe(
			`<pre><span>${comments.join('')}</span></pre>${'<pre><span></span></pre>'.repeat(count - 1)}`,
		)
		expect(renderText(document)).toBe('')
	})

	it('answers foldNode, rewriteDocument, pruneDocument, and renderHTML as the bec4eac forms do, handler calls included', () => {
		for (const document of [...buildHTMLSpineCorpus(true), buildDeepHTMLDocument(MAX_DEPTH + 40)]) {
			const folds: Array<readonly [HTMLNode, readonly string[]]> = []
			const baselineFolds: Array<readonly [HTMLNode, readonly string[]]> = []
			expect(foldNode(document, buildRecordingHTMLHandlers(folds))).toBe(
				foldBaselineNode(document, buildRecordingHTMLHandlers(baselineFolds)),
			)
			expect(folds).toEqual(baselineFolds)
			const rewrites: HTMLNode[] = []
			const baselineRewrites: HTMLNode[] = []
			expect(rewriteDocument(document, buildRecordingHTMLRewrite(rewrites))).toEqual(
				rewriteBaselineDocument(document, buildRecordingHTMLRewrite(baselineRewrites)),
			)
			expect(rewrites).toEqual(baselineRewrites)
			expect(rewriteDocument(document, (node) => node)[0] === document).toBe(
				rewriteBaselineDocument(document, (node) => node)[0] === document,
			)
		}
		for (const document of buildHTMLSpineCorpus(true)) {
			expect(renderHTML(document)).toBe(renderBaselineHTML(document))
		}
		for (const document of buildHTMLSpineCorpus(false)) {
			const prunes: HTMLNode[] = []
			const baselinePrunes: HTMLNode[] = []
			expect(pruneDocument(document, buildRecordingHTMLPrune(prunes))).toEqual(
				pruneBaselineDocument(document, buildRecordingHTMLPrune(baselinePrunes)),
			)
			expect(prunes).toEqual(baselinePrunes)
			expect(pruneDocument(document, (node) => [node])[0] === document).toBe(
				pruneBaselineDocument(document, (node) => [node])[0] === document,
			)
		}
	})

	it('reads children through a replaced iterator and skips holes as the bec4eac forms do', () => {
		const reversed = buildReversedHTMLDocument()
		expect(renderHTML(reversed)).toBe('<!--c-->b<p>a</p>')
		expect(foldNode(reversed, buildRecordingHTMLHandlers([]))).toBe(
			'document(comment:c,text:b,p(text:a))',
		)
		const sparse = buildSparseHTMLDocument()
		expect(renderHTML(sparse)).toBe('a<b>c</b>')
		expect(foldNode(sparse, buildRecordingHTMLHandlers([]))).toBe('document(text:a,b(text:c))')
		expect(renderHTML(pruneDocument(sparse, (node) => [node])[0])).toBe('a<b>c</b>')
		const holes = buildSparseHTMLDocument().children
		const [widened] = pruneDocument(parseDocument('<i>x</i>'), (node) =>
			node.category === 'element' ? holes : [node],
		)
		expect(widened.children.length).toBe(5)
		expect(widened).toEqual(
			pruneBaselineDocument(parseDocument('<i>x</i>'), (node) =>
				node.category === 'element' ? holes : [node],
			)[0],
		)
	})

	it('hands foldNode handlers an empty child list, never undefined, at the cap and on a repeat', () => {
		const lists: unknown[] = []
		foldNode(
			{ category: 'document', children: [buildBranchingHTMLElement('p')] },
			{
				document: (_node, children) => lists.push(children),
				element: (_node, children) => lists.push(children),
				text: (_node, children) => lists.push(children),
				comment: (_node, children) => lists.push(children),
				doctype: (_node, children) => lists.push(children),
			},
		)
		expect(lists).toEqual([[], [], [1, 2], [3]])
		const capped: unknown[] = []
		foldNode(buildDeepHTMLDocument(MAX_DEPTH + 2), {
			document: (_node, children) => capped.push(children),
			element: (_node, children) => capped.push(children),
			text: (_node, children) => capped.push(children),
			comment: (_node, children) => capped.push(children),
			doctype: (_node, children) => capped.push(children),
		})
		expect(capped[0]).toEqual([])
	})

	it('`walkNodes` yields the bec4eac order on every document holding each node at one position', () => {
		const documents = [
			...buildHTMLSpineCorpus(false).filter((document) => isHTMLDocument(document)),
			buildDeepHTMLDocument(MAX_DEPTH + 40),
		]
		expect(documents.length).toBeGreaterThan(40)
		for (const document of documents) {
			expect(walkNodes(document).toArray()).toEqual(walkBaselineNodes(document).toArray())
		}
	})

	it('`walkNodes` yields a shared leaf at every position and a repeated container unexpanded', () => {
		expect(
			walkNodes(buildSharedHTMLDocument())
				.map((node) => (node.category === 'text' ? node.value : node.category))
				.toArray(),
		).toEqual(['document', 'element', 'DONE', 'element', 'DONE', 'element', 'mark', 'element'])
	})

	it('`rewriteDocument` keeps the rebuilt root when the root rewrite answers a non-document', () => {
		const document = parseDocument('<p>x</p>')
		const [rewritten] = rewriteDocument(document, (node): HTMLNode => {
			if (node.category === 'document') return { category: 'text', value: 'gone' }
			return node.category === 'text' ? { category: 'text', value: 'X' } : node
		})
		expect(renderHTML(rewritten)).toBe('<p>X</p>')
		const [kept] = rewriteDocument(document, (node): HTMLNode => {
			if (node.category === 'document') return { category: 'text', value: 'gone' }
			return node
		})
		expect(kept).toBe(document)
	})

	it('`renderHTML` leaves a raw element unexpanded and reads only its text children', () => {
		const child: ElementNode = { category: 'element', name: 'b', attributes: [], children: [] }
		Object.defineProperty(child, 'children', { get: throwHostileHTMLGetter })
		const script: ElementNode = {
			category: 'element',
			name: 'script',
			attributes: [],
			children: [{ category: 'text', value: 'a()' }, child],
		}
		expect(renderHTML(script)).toBe('<script>a()</script>')
		expect(renderBaselineHTML(script)).toBe('<script>a()</script>')
	})

	it('`reduceNodes` hands `step` undefined for an unexpanded container and [] for a leaf', () => {
		const document = parseDocument('<p>a</p><!--b-->')
		const seen: Array<readonly [string, number, readonly string[] | undefined]> = []
		const result = reduceNodes<number, string>(
			document,
			0,
			(_node, level) => (level < 1 ? level + 1 : undefined),
			(node, level, children) => {
				seen.push([node.category, level, children])
				return `${node.category}[${(children ?? ['-']).join(',')}]`
			},
		)
		expect(result).toBe('document[element[-],comment[]]')
		expect(seen).toEqual([
			['element', 1, undefined],
			['comment', 1, []],
			['document', 0, ['element[-]', 'comment[]']],
		])
	})
})

describe('tokenizer rewrites against their bec4eac oracles', () => {
	const corpus = [
		...buildHTMLDifferentialSources(),
		...buildHTMLSanitizerCorpus().map((entry) => entry.source),
	]

	it('`normalizeSource` returns an input without a carriage return or NUL with no shifts', () => {
		for (const source of ['', 'plain', '<p>a\nb</p>', '\u{1d54f}\n\t&amp;']) {
			const [normalized, shifts] = normalizeSource(source)
			expect(Object.is(normalized, source)).toBe(true)
			expect(shifts).toEqual([])
		}
	})

	it('`projectSpan` equals the dense-map oracle at every boundary of every corpus input', () => {
		const sources = [
			...corpus,
			...buildHTMLAlphabetSources('\r\na\0', 6),
			'\r\n'.repeat(70),
			'a\r\r\nb\r\n\r\nc\rd\r\n',
		]
		const mismatches = sources.flatMap((source) => {
			const [normalized, shifts] = normalizeSource(source)
			const [expected, offsets] = normalizeSourceOracle(source)
			const boundaries = Array.from({ length: normalized.length + 1 }, (_, boundary) => boundary)
			const drift = boundaries.filter((boundary) => {
				const span = projectSpan(shifts, boundary, normalized.length - boundary)
				const oracle = projectSpanOracle(offsets, boundary, normalized.length - boundary)
				return span.start !== oracle?.start || span.end !== oracle.end
			})
			return normalized === expected && drift.length === 0 ? [] : [JSON.stringify(source)]
		})
		expect(mismatches).toEqual([])
	})

	it('matches the oracles of `decodeEntities` and `lowercaseASCII` over the corpus and generated strings', () => {
		const sources = [
			...corpus,
			...buildHTMLAlphabetSources('&#xX;1aA', 5),
			...buildHTMLAlphabetSources('&#;0', 6),
			...buildHTMLAlphabetSources('AZaz@[`{Ä', 4),
			'&#x10FFFF;&#x110000;&#xd800;&#0;&#65;&NewLine;&ThickSpace;&amp&ampx;&AMP;',
		]
		const mismatches = sources.filter(
			(source) =>
				decodeEntities(source) !== decodeEntitiesOracle(source) ||
				lowercaseASCII(source) !== lowercaseASCIIOracle(source),
		)
		expect(mismatches).toEqual([])
		expect(Object.is(decodeEntities('no reference'), 'no reference')).toBe(true)
		expect(lowercaseASCII('ÀBC-Ä')).toBe('Àbc-Ä')
	})

	it('matches the oracles of `parseStartTag`, `scanTag`, `scanAttributes`, and `scanHTMLAttributeValue` at every offset', () => {
		const generated = buildHTMLAlphabetSources(' a=/"\'<>\t&`', 4)
		const sources = [
			...corpus,
			...generated,
			...generated.map((source) => `<a${source}`),
			...generated.map((source) => `</a${source}`),
			'<a \u{1d54f}=x \u{1d54f}y="\u{1d54f}">',
			'<a b="\udc00">',
		]
		const mismatches = sources.flatMap((source) => {
			const offsets = Array.from({ length: source.length }, (_, offset) => offset)
			const drift = offsets.filter(
				(offset) =>
					JSON.stringify(parseStartTag(source, offset)) !==
						JSON.stringify(parseStartTagOracle(source, offset)) ||
					JSON.stringify(scanTag(source, offset)) !==
						JSON.stringify(scanTagOracle(source, offset)) ||
					JSON.stringify(scanHTMLAttributeValue(source, offset)) !==
						JSON.stringify(scanHTMLAttributeValueOracle(source, offset)),
			)
			const attributes =
				JSON.stringify(scanAttributes(source)) === JSON.stringify(scanAttributesOracle(source))
			return attributes && drift.length === 0 ? [] : [JSON.stringify(source)]
		})
		expect(mismatches).toEqual([])
	})

	it('`scanHTMLIndex` calls its predicate on the oracle bisection indices in the same order', () => {
		const bounds = [
			[0, 0],
			[0, 1],
			[0, 7],
			[3, 20],
			[0.5, 3],
			[5, 2],
			[2, 2.5],
		]
		for (const [start = 0, end = 0] of bounds) {
			for (let limit = -1; limit <= 21; limit += 1) {
				const calls: number[] = []
				const oracleCalls: number[] = []
				const result = scanHTMLIndex(start, end, (index) => {
					calls.push(index)
					return index < limit
				})
				const oracle = scanHTMLIndexOracle(start, end, (index) => {
					oracleCalls.push(index)
					return index < limit
				})
				expect([result, calls]).toEqual([oracle, oracleCalls])
			}
		}
	})

	it('`findRawClose` matches a close tag under ASCII case folding before a tag boundary only', () => {
		expect(findRawClose('a</SCRIPT/b>', 'script', 0)).toBe(1)
		expect(findRawClose('a</scripts>', 'script', 0)).toBeUndefined()
		expect(findRawClose('</SCRİPT>', 'script', 0)).toBeUndefined()
		expect(findRawClose('</script >', 'script', 0)).toBeUndefined()
		expect(findRawClose('</script', 'script', 0)).toBeUndefined()
		expect(findRawClose('</style></style>', 'STYLE', 1)).toBe(8)
		for (const boundary of ['\t', '\n', '\f', '\r', ' ', '/', '>']) {
			expect(findRawClose(`x</Title${boundary}`, 'title', 0)).toBe(1)
		}
		for (const boundary of ['\v', ' ', ' ', 'x', '-', '<']) {
			expect(findRawClose(`x</title${boundary}`, 'title', 0)).toBeUndefined()
		}
	})

	it('`findRawClose` follows the WHATWG script data states from the offset for a name that folds to `script`', () => {
		expect(findRawClose('<script></script>', 'script', 0)).toBe(8)
		expect(findRawClose('<!-<script></script>', 'script', 0)).toBe(11)
		expect(findRawClose('<!--</script>', 'script', 0)).toBe(4)
		expect(findRawClose('<!--<script></script>', 'script', 0)).toBeUndefined()
		expect(findRawClose('<!--<script></script></script>', 'SCRIPT', 0)).toBe(21)
		expect(findRawClose('<!--<script>--></script>', 'script', 0)).toBe(15)
		expect(findRawClose('<!--<script>--!></script></script>', 'script', 0)).toBe(25)
		expect(findRawClose('<!--<script><!--</script>', 'script', 0)).toBeUndefined()
		expect(findRawClose('<!--<script></script>--><script></script>', 'script', 0)).toBe(32)
		expect(findRawClose('<!--><script></script>', 'script', 0)).toBe(13)
		expect(findRawClose('<!---><script></script>', 'script', 0)).toBe(14)
		expect(findRawClose('<!--<--><script></script>', 'script', 0)).toBe(16)
		expect(findRawClose('<!--<script><--><script></script>', 'script', 0)).toBe(24)
		expect(findRawClose('x<!--<script></script></script>', 'script', 1)).toBe(22)
		for (const boundary of ['\t', '\n', '\f', '\r', ' ', '/', '>']) {
			expect(findRawClose(`<!--<SCRIPT${boundary}</script>`, 'script', 0)).toBeUndefined()
			expect(findRawClose(`<!--<script></Script${boundary}</script>`, 'script', 0)).toBe(21)
		}
		for (const boundary of ['\v', ' ', 'x', '1', '-', '<']) {
			expect(findRawClose(`<!--<script${boundary}</script>`, 'script', 0)).toBe(12)
			expect(findRawClose(`<!--<script></script${boundary}`, 'script', 0)).toBeUndefined()
		}
		expect(findRawClose('<!--<style></style>', 'style', 0)).toBe(11)
		expect(findRawClose('<!--<title></title>', 'TITLE', 0)).toBe(11)
	})

	it('`scanRawText` reads a `script` body through the script data states', () => {
		expect(scanRawText('<!--<script></script></script>x', 0, 'script')).toEqual({
			node: { category: 'text', value: '<!--<script></script>' },
			span: { start: 0, end: 21 },
			next: 30,
			closed: true,
		})
		expect(scanRawText('<!--<script></script>x', 0, 'script')).toEqual({
			node: { category: 'text', value: '<!--<script></script>x' },
			span: { start: 0, end: 22 },
			next: 22,
			closed: false,
		})
	})

	it('`scanRawText` ends a raw body at a slash boundary and at a close tag with no `>`', () => {
		expect(scanRawText('a</script/b>c', 0, 'script')).toEqual({
			node: { category: 'text', value: 'a' },
			span: { start: 0, end: 1 },
			next: 12,
			closed: true,
		})
		expect(scanRawText('a</style/', 0, 'style')).toEqual({
			node: { category: 'text', value: 'a' },
			span: { start: 0, end: 1 },
			next: 9,
			closed: false,
		})
		expect(scanRawText('a</style', 0, 'style').node.value).toBe('a</style')
	})
})

describe('tree pass membership', () => {
	it('keeps every tree pass answering as 0.0.22 does on 500 seeded documents with shared containers and a cycle', () => {
		const names = ['div', 'p', 'b', 'table', 'tr', 'td', 'pre', 'span']
		const leaf: HTMLNode = { category: 'text', value: 'a' }
		const leaves: readonly HTMLNode[] = [
			leaf,
			{ category: 'text', value: 'b  c' },
			{ category: 'text', value: '\n d ' },
			{ category: 'comment', value: 'note' },
		]
		// Draws in the order `tmp/probes/uh/differential.ts` draws; that probe read the pinned digest on 41ace98.
		const descriptions = Array.from({ length: 500 }, (_, seed) => {
			const random = seededRandom(seed)
			const links: HTMLNode[][] = Array.from({ length: 1 + Math.floor(random() * 3) }, () => [])
			const ring: readonly HTMLNode[] = links.map((children) => ({
				category: 'element',
				name: names[Math.floor(random() * names.length)] ?? 'div',
				attributes: [],
				children,
			}))
			for (const [index, children] of links.entries()) {
				children.push(ring[(index + 1) % ring.length] ?? leaf)
			}
			const levels = Array.from({ length: 1 + Math.floor(random() * 4) }).reduce<
				ReadonlyArray<readonly HTMLNode[]>
			>((built) => {
				const below = built[0] ?? []
				const level = Array.from({ length: 1 + Math.floor(random() * 3) }, (): HTMLNode => {
					const children = Array.from({ length: 1 + Math.floor(random() * 2) }, (): HTMLNode => {
						const pick = Math.floor(random() * 4)
						if (pick === 0 && below.length > 0) {
							return below[Math.floor(random() * below.length)] ?? leaf
						}
						if (pick === 1) return ring[0] ?? leaf
						return leaves[Math.floor(random() * leaves.length)] ?? leaf
					})
					return {
						category: 'element',
						name: names[Math.floor(random() * names.length)] ?? 'div',
						attributes: [],
						children,
					}
				})
				return [level, ...built]
			}, [])
			const top = levels[0] ?? []
			const document: HTMLDocument = {
				category: 'document',
				children:
					Math.floor(random() * 2) === 0
						? top
						: [...top, top[Math.floor(random() * top.length)] ?? leaf],
			}
			return [
				renderHTML(document),
				renderText(document),
				walkNodes(document)
					.map((node) => (node.category === 'element' ? node.name : node.category))
					.toArray()
					.join(','),
				String(
					foldNode(document, {
						document: countHTMLChildren,
						element: countHTMLChildren,
						text: countHTMLChildren,
						comment: countHTMLChildren,
						doctype: countHTMLChildren,
					}),
				),
				String(
					reduceNodes<number, number>(
						document,
						0,
						(_node, level) => (level < MAX_DEPTH ? level + 1 : undefined),
						(node, _level, children) => countHTMLChildren(node, children ?? []),
					),
				),
				String(isHTMLDocument(document)),
				String(isHTMLNode(document)),
				renderHTML(rewriteDocument(document, (node) => node)[0]),
				renderHTML(pruneDocument(document, (node) => [node])[0]),
			].join('\u0000')
		})
		const digest = createHash('sha256').update(descriptions.join('\n')).digest('hex')
		// Read on 41ace98, the 0.0.22 release record.
		expect(digest).toBe('1ae4bba2e3467a9eefafc964c6855c44bd0b25798cf35fbb030458a49f301b75')
	})
})

const THROWING_ELEMENT: ElementNode = {
	category: 'element',
	attributes: [],
	children: [],
	get name(): string {
		throw new Error('throwing getter')
	},
}

describe('matchesCheckboxElement', () => {
	it('accepts an input whose first type is checkbox in any ASCII letter case and no other', () => {
		const readings = parseDocument(
			'<input type="checkbox"><INPUT TYPE=CheckBox><input type=checkbox type=text>' +
				'<input type=text type=checkbox><input><input type><input type="">' +
				'<input type=" checkbox "><input type="check\u0000box"><input type="chec\u212Abox">' +
				'<input type="checkboxes"><input type="radio"><button type="checkbox"></button>',
		).children.map((node) => node.category === 'element' && matchesCheckboxElement(node))
		expect(readings).toEqual([true, true, true, ...Array.from({ length: 10 }, () => false)])
	})

	it('reads the first type of a hand-built element that repeats the attribute', () => {
		const types = [
			{ name: 'TYPE', value: 'CHECKBOX' },
			{ name: 'type', value: 'text' },
		]
		const readings = [types, types.toReversed()].map((attributes) =>
			matchesCheckboxElement({ category: 'element', name: 'Input', attributes, children: [] }),
		)
		expect(readings).toEqual([true, false])
	})

	it('answers false for an element whose name read throws', () => {
		expect(matchesCheckboxElement(THROWING_ELEMENT)).toBe(false)
	})
})

describe('matchesRefusedElement', () => {
	it('accepts every unsafe, metadata, and hidden element and no other', () => {
		const names = [...new Set([...UNSAFE_ELEMENTS, ...METADATA_ELEMENTS, ...HIDDEN_ELEMENTS])]
		const refused = HTML_STANDARD_ELEMENTS.concat(names, 'my-widget').filter((name) =>
			matchesRefusedElement({ category: 'element', name, attributes: [], children: [] }),
		)
		expect(new Set(refused)).toEqual(new Set(names))
		const readings = parseDocument(
			'<SVG></SVG><p hidden></p><p aria-hidden=true></p><p style="display:none"></p><p class=x></p>',
		).children.map((node) => node.category === 'element' && matchesRefusedElement(node))
		expect(readings).toEqual([true, true, true, true, false])
		expect(
			matchesRefusedElement({ category: 'element', name: 'SCRIPT', attributes: [], children: [] }),
		).toBe(true)
	})
})

describe('renderOverflow', () => {
	it.for([
		['a<b>b</b>c', 'abc'],
		['a<p>b</p>c', 'a b c'],
		['<div><p>a</p><p>b</p></div>', ' a b '],
		['a <p>b</p>', 'a  b '],
		['a<br>b<hr>c<img alt=x>d', 'a b cd'],
		['a<br hidden>b', 'ab'],
		['<!DOCTYPE html>a<!--c-->b', 'ab'],
		['a<form>x</form><title>y</title><p hidden>z</p>b', 'ab'],
		['<p></p>', ' '],
		['<b><img src=x></b><!--c-->', ''],
		['  a \n b  ', '  a \n b  '],
	])('reads %j as %j', ([source = '', text]) => {
		expect(renderOverflow(parseDocument(source), new Set())[0]).toBe(text)
	})

	it('returns the containers it expanded, skips the ones it was given, and leaves the given set as it was', () => {
		const document = parseDocument('<p>a<b>b</b><i>c</i></p>')
		const paragraph = document.children[0]
		if (paragraph?.category !== 'element') throw new Error('expected p')
		const [, bold, italic] = paragraph.children
		if (bold === undefined || italic === undefined) throw new Error('expected b and i')
		const given = new Set<HTMLNode>([bold])
		const [text, reached] = renderOverflow(document, given)
		expect(text).toBe(' ac ')
		expect(reached).toEqual(new Set([document, paragraph, italic]))
		expect(given).toEqual(new Set([bold]))
		expect(renderOverflow(bold, given)).toEqual(['', new Set()])
		expect(renderOverflow({ category: 'text', value: 'x' }, given)).toEqual(['x', new Set()])
	})

	it('ends on a cycle, reads a shared leaf at each position, and skips a hole', () => {
		const element = buildBranchingHTMLElement('p')
		expect(renderOverflow(element, new Set())[0]).toBe(' ')
		expect(renderOverflow(buildSharedHTMLDocument(), new Set())[0]).toBe(' DONE DONE mark')
		expect(renderOverflow(buildSparseHTMLDocument(), new Set())[0]).toBe('ac')
		expect(renderOverflow(buildWordedHTMLDocument(100_000), new Set())[0]).toMatch(/ w100000 $/)
	})
})

describe('one pass past the depth cap', () => {
	const ring = Array.from({ length: MAX_DEPTH }, (_, index) => `w${index + 1}`)
	const word: HTMLNode = { category: 'text', value: 'w1' }
	const repeated: ElementNode = {
		category: 'element',
		name: 'b',
		attributes: [],
		children: [word],
	}
	const [chain = repeated] = buildNestedHTMLDocument(MAX_DEPTH, [
		{ category: 'element', name: 'i', attributes: [], children: [repeated] },
	]).children

	it.for([
		{
			label: 'a ring of 64 levels',
			document: buildWordedHTMLDocument(MAX_DEPTH, true),
			words: ring,
		},
		{
			label: 'a container past the cap and then above it',
			document: { category: 'document', children: [chain, repeated] } satisfies HTMLDocument,
			words: ['w1'],
		},
		{
			label: 'a container above the cap and then past it',
			document: { category: 'document', children: [repeated, chain] } satisfies HTMLDocument,
			words: ['w1'],
		},
		{
			label: 'a container at two positions past the cap',
			document: buildNestedHTMLDocument(MAX_DEPTH, [repeated, repeated]),
			words: ['w1'],
		},
	])('writes each word of $label one time', ({ document, words }) => {
		const readings = {
			renderHTML: renderHTML(document),
			renderText: renderText(document),
			pruneDocument: renderHTML(pruneDocument(document, (node) => [node])[0]),
			sanitize: renderHTML(createHTML(document).sanitize().document),
			distill: renderText(createHTML(document).distill().document),
		}
		expect(Object.entries(readings).map(([reader, text]) => [reader, text.match(/w\d+/g)])).toEqual(
			Object.keys(readings).map((reader) => [reader, words]),
		)
	})

	it.for(['', '<img src=x>', '<!--c-->'])(
		'keeps two words apart around an empty block holding %j past the cap',
		(content) => {
			const tail = `one<p>${content}</p>two`
			const document = buildNestedHTMLDocument(MAX_DEPTH, parseDocument(tail).children)
			expect(renderHTML(document)).toBe(buildNestedHTMLSource(MAX_DEPTH, 'one two'))
			expect(renderText(document)).toBe('one two')
			expect(renderText(pruneDocument(document, (node) => [node])[0])).toBe('one two')
			expect(renderText(parseDocument(buildNestedHTMLSource(MAX_DEPTH, tail)))).toBe('one two')
		},
	)

	it.for([
		['p', 'one x two three', 'one x two three'],
		['b', 'onextwothree', 'onextwothree'],
		['hr', 'one two three', 'one two three'],
		['br', 'one two three', 'one two three'],
		['form', 'onetwothree', 'onetwothree'],
	] as const)(
		'writes the boundary of a %s met again past the cap and none of its children',
		([name, content, text]) => {
			const shared: ElementNode = {
				category: 'element',
				name,
				attributes: [],
				children: [{ category: 'text', value: 'x' }],
			}
			const document = buildNestedHTMLDocument(MAX_DEPTH, [
				{ category: 'text', value: 'one' },
				shared,
				{ category: 'text', value: 'two' },
				shared,
				{ category: 'text', value: 'three' },
			])
			expect(renderHTML(document)).toBe(buildNestedHTMLSource(MAX_DEPTH, content))
			expect(renderText(document)).toBe(text)
			expect(renderText(pruneDocument(document, (node) => [node])[0])).toBe(text)
		},
	)

	it('writes no boundary of a hidden block met above the cap and again past it', () => {
		const [shared] = parseDocument('<p hidden>w1</p>').children
		if (shared === undefined) throw new Error('expected p')
		const deep = buildNestedHTMLDocument(MAX_DEPTH, [
			{ category: 'text', value: 'one' },
			shared,
			{ category: 'text', value: 'two' },
		])
		const document: HTMLDocument = { category: 'document', children: [shared, ...deep.children] }
		expect([
			renderHTML(document).includes('<div>onetwo</div>'),
			renderText(document),
			renderHTML(pruneDocument(document, (node) => [node])[0]).includes('<div>onetwo</div>'),
		]).toEqual([true, 'w1\nonetwo', true])
	})

	it('hands a prune handler nothing for an element past the cap that holds no word and no boundary', () => {
		const seen: HTMLNode[] = []
		const document = buildNestedHTMLDocument(
			MAX_DEPTH,
			parseDocument('<form>x</form><b></b>').children,
		)
		pruneDocument(document, (node) => {
			seen.push(node)
			return [node]
		})
		expect(seen.filter((node) => node.category === 'text')).toEqual([])
		expect(seen).toHaveLength(MAX_DEPTH + 1)
	})

	it('drops a handler-refused text that replaces an element past the cap', () => {
		const document = buildNestedHTMLDocument(MAX_DEPTH, parseDocument('<b>a</b>').children)
		const seen: HTMLNode[] = []
		const [pruned] = pruneDocument(document, (node) => {
			seen.push(node)
			return node.category === 'text' ? [] : [node]
		})
		expect(seen[0]).toEqual({ category: 'text', value: 'a' })
		expect(renderHTML(pruned)).toBe(buildNestedHTMLSource(MAX_DEPTH, ''))
	})

	it('prunes a chain with text at each level in time linear in its levels', () => {
		const [small = 0, large = 0] = [20_000, 80_000].map((levels) => {
			const document = buildWordedHTMLDocument(levels)
			const times = Array.from({ length: 7 }, () => {
				const start = performance.now()
				const [pruned] = pruneDocument(document, (node) => [node])
				const elapsed = performance.now() - start
				expect(extractHTMLText(pruned).endsWith(` w${levels} `)).toBe(true)
				return elapsed
			})
			return Math.min(...times)
		})
		// Linear work reads near 4 and quadratic work near 16.
		expect(large / small).toBeLessThan(10)
	}, 60_000)

	it('renders alternating elements and nested documents in time linear in their levels', () => {
		const [small = 0, large = 0] = [20_000, 80_000].map((levels) => {
			const document = Array.from({ length: levels }).reduce<HTMLDocument>(
				(inner) => ({
					category: 'document',
					children: [
						{
							category: 'element',
							name: 'div',
							attributes: [],
							children: [{ category: 'text', value: 'w' }, inner],
						},
					],
				}),
				{ category: 'document', children: [] },
			)
			const times = Array.from({ length: 5 }, () => {
				const start = performance.now()
				const rendered = renderHTML(document)
				const elapsed = performance.now() - start
				expect(rendered.match(/w/g)).toHaveLength(levels)
				return elapsed
			})
			return Math.min(...times)
		})
		expect(large / small).toBeLessThan(10)
	}, 60_000)
})

describe('matchesHiddenElement and extractHTMLTableGrid', () => {
	it('identifies hidden containers, inline CSS hidden rules, negative controls, and throwing getters', () => {
		expect(HIDDEN_ELEMENTS).toContain('ix:header')
		expect(HIDDEN_ELEMENTS).toContain('ix:hidden')
		expect(HTML_MAX_COLSPAN).toBe(32)
		expect(HTML_MAX_ROWSPAN).toBe(64)

		const samples = parseDocument(
			'<ix:header>meta</ix:header>' +
				'<IX:HIDDEN>upper-hidden</IX:HIDDEN>' +
				'<div hidden>attr</div>' +
				'<span aria-hidden=" TRUE ">aria</span>' +
				'<span aria-hidden="false">visible-aria</span>' +
				'<div style="color: red; display: none">css-none</div>' +
				'<div STYLE="DISPLAY:NONE">upper-none</div>' +
				'<div style="visibility: hidden !important">css-vis</div>' +
				'<div style="VISIBILITY:HIDDEN">upper-vis</div>' +
				'<div style="display: block">visible</div>' +
				'<div style="display: inline">inline</div>' +
				'<div style="display: none-something">custom</div>' +
				'<div style="my-display: none">prefixed</div>' +
				'<div>plain</div>',
		).children
		const matched = samples
			.filter((node): node is ElementNode => node.category === 'element')
			.map((element) => [element.name, matchesHiddenElement(element)] as const)
		expect(matched).toEqual([
			['ix:header', true],
			['ix:hidden', true],
			['div', true],
			['span', true],
			['span', false],
			['div', true],
			['div', true],
			['div', true],
			['div', true],
			['div', false],
			['div', false],
			['div', false],
			['div', false],
			['div', false],
		])

		expect(matchesHiddenElement(THROWING_ELEMENT)).toBe(false)
	})

	it('expands colspan and rowspan into a rectangular grid with origin tracking', () => {
		const document = parseDocument(
			'<table>' +
				'<caption>Table caption</caption>' +
				'<thead>' +
				'<tr><th rowspan="2">Metric</th><th colspan="2">Quarter</th></tr>' +
				'<tr><th>Q1</th><th>Q2</th></tr>' +
				'</thead>' +
				'<tbody>' +
				'<tr><td rowspan="2">North</td><td>10</td><td>20</td></tr>' +
				'<tr><th>Total</th><td>25</td></tr>' +
				'</tbody>' +
				'</table>',
		)
		const table = document.children[0]
		expect(table?.category).toBe('element')
		if (table?.category !== 'element') throw new Error('Expected table element')

		const grid = extractHTMLTableGrid(table)
		expect(grid.columns).toBe(3)
		expect(grid.rows.length).toBe(4)
		expect(
			grid.rows.map((row) =>
				row.map((slot) =>
					slot === undefined
						? undefined
						: {
								text: renderText(slot.node).trim(),
								heading: slot.heading,
								origin: slot.origin,
								rowspan: slot.rowspan,
								colspan: slot.colspan,
							},
				),
			),
		).toEqual([
			[
				{ text: 'Metric', heading: true, origin: true, rowspan: 2, colspan: 1 },
				{ text: 'Quarter', heading: true, origin: true, rowspan: 1, colspan: 2 },
				{ text: 'Quarter', heading: true, origin: false, rowspan: 1, colspan: 2 },
			],
			[
				{ text: 'Metric', heading: true, origin: false, rowspan: 2, colspan: 1 },
				{ text: 'Q1', heading: true, origin: true, rowspan: 1, colspan: 1 },
				{ text: 'Q2', heading: true, origin: true, rowspan: 1, colspan: 1 },
			],
			[
				{ text: 'North', heading: false, origin: true, rowspan: 2, colspan: 1 },
				{ text: '10', heading: false, origin: true, rowspan: 1, colspan: 1 },
				{ text: '20', heading: false, origin: true, rowspan: 1, colspan: 1 },
			],
			[
				{ text: 'North', heading: false, origin: false, rowspan: 2, colspan: 1 },
				{ text: 'Total', heading: true, origin: true, rowspan: 1, colspan: 1 },
				{ text: '25', heading: false, origin: true, rowspan: 1, colspan: 1 },
			],
		])
	})

	it('isolates nested tables, skips hidden rows/cells, pads ragged rows, and clamps huge spans safely', () => {
		const document = parseDocument(
			'<table>' +
				'<tr style="display:none"><td>hidden-row</td></tr>' +
				'<tr><th colspan="999" rowspan="999">Wide</th></tr>' +
				'<tr><td>Outer</td><td hidden>Skip</td><table><tr><td>Inner</td></tr></table><td>End</td></tr>' +
				'<tr><td colspan="0">A</td><td colspan="abc">B</td></tr>' +
				'</table>',
		)
		const table = document.children[0]
		expect(table?.category).toBe('element')
		if (table?.category !== 'element') throw new Error('Expected table element')

		const clamped = extractHTMLTableGrid(table, { colspan: 4, rowspan: 3 })
		expect(clamped.columns).toBe(6)
		expect(clamped.rows.length).toBe(3)
		expect(renderText(clamped.rows[0]?.[0]?.node ?? document)).toBe('Wide')
		expect(clamped.rows[0]?.[0]?.colspan).toBe(4)
		expect(clamped.rows[0]?.[0]?.rowspan).toBe(3)
		expect(clamped.rows[1]?.[0]?.origin).toBe(false)
		expect(renderText(clamped.rows[1]?.[4]?.node ?? document)).toBe('Outer')
		expect(renderText(clamped.rows[1]?.[5]?.node ?? document)).toBe('End')
		expect(renderText(clamped.rows[2]?.[4]?.node ?? document)).toBe('A')
		expect(renderText(clamped.rows[2]?.[5]?.node ?? document)).toBe('B')
		expect(JSON.stringify(clamped)).not.toContain('hidden-row')
		expect(JSON.stringify(clamped)).not.toContain('Skip')
		expect(JSON.stringify(clamped)).not.toContain('Inner')

		const defaultClamped = extractHTMLTableGrid(table)
		expect(defaultClamped.rows[0]?.[0]?.colspan).toBe(HTML_MAX_COLSPAN)
		expect(defaultClamped.rows[0]?.[0]?.rowspan).toBe(HTML_MAX_ROWSPAN)
		expect(defaultClamped.rows.length).toBe(HTML_MAX_ROWSPAN)
		expect(defaultClamped.rows[1]?.[HTML_MAX_COLSPAN + 2]).toBeUndefined()

		expect(extractHTMLTableGrid(table, { colspan: 0 })).toEqual({ rows: [], columns: 0 })
		expect(extractHTMLTableGrid(table, { rowspan: 0 })).toEqual({ rows: [], columns: 0 })
		expect(extractHTMLTableGrid(table, { colspan: -1 })).toEqual({ rows: [], columns: 0 })
		expect(extractHTMLTableGrid(table, { colspan: 1.5 })).toEqual({ rows: [], columns: 0 })
	})

	it('returns empty grids for non-tables, hidden tables, empty tables, and cycles and reads direct cells', () => {
		const div = parseDocument('<div>not a table</div>').children[0]
		const hiddenTable = parseDocument('<table hidden><tr><td>x</td></tr></table>').children[0]
		const emptyTable = parseDocument('<table></table>').children[0]
		const directTable = parseDocument('<table><td>Left</td><td>Right</td></table>').children[0]
		if (
			div?.category !== 'element' ||
			hiddenTable?.category !== 'element' ||
			emptyTable?.category !== 'element' ||
			directTable?.category !== 'element'
		) {
			throw new Error('Expected element fixtures')
		}

		expect(extractHTMLTableGrid(div)).toEqual({ rows: [], columns: 0 })
		expect(extractHTMLTableGrid(hiddenTable)).toEqual({ rows: [], columns: 0 })
		expect(extractHTMLTableGrid(emptyTable)).toEqual({ rows: [], columns: 0 })

		const directGrid = extractHTMLTableGrid(directTable)
		expect(directGrid.columns).toBe(2)
		expect(directGrid.rows.length).toBe(1)

		const cyclicRow: ElementNode = { category: 'element', name: 'tr', attributes: [], children: [] }
		const cyclicTable: ElementNode = {
			category: 'element',
			name: 'table',
			attributes: [],
			children: [cyclicRow, cyclicRow],
		}
		expect(extractHTMLTableGrid(cyclicTable)).toEqual({ rows: [], columns: 0 })
	})
})
