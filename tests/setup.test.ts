import type { CollectionMutation } from './setup.js'
import type { ElementNode, HTMLDocument, HTMLNode } from '@src/core'
import {
	MAX_DEPTH,
	SAFE_ELEMENTS,
	SAFE_URL_SCHEMES,
	UNSAFE_ELEMENTS,
	URL_ATTRIBUTES,
	parseDocument,
	parseProvenance,
} from '@src/core'
import { describe, expect, it } from 'vitest'
import WHATWG_ENTITIES from './src/core/fixtures/entities.json' with { type: 'json' }
import {
	attemptCollectionMutation,
	auditCommentCorpus,
	buildBranchingHTMLElement,
	buildCyclicHTMLNode,
	buildDeepHTMLDocument,
	buildDeepHTMLInput,
	buildDeepHTMLNode,
	buildDiamondHTMLDocument,
	buildEncodedHTMLSchemeCorpus,
	buildHTMLAttributeInput,
	buildHTMLCommentEnumeration,
	buildHTMLEntityURLCorpus,
	buildHTMLOverflowSources,
	buildHTMLPageInput,
	buildHTMLRoundtripCorpus,
	buildHTMLSanitizerCorpus,
	buildHTMLTagEndSources,
	buildHostileHTMLAllowlists,
	buildHostileHTMLNode,
	buildHostileHTMLPrototype,
	buildMixedHTMLInput,
	buildNestedHTMLDocument,
	buildRevokedHTMLNode,
	buildShadowedHTMLAllowlist,
	buildSharedHTMLPreDocument,
	buildURLSafetyCorpus,
	buildURLTokenCorpus,
	buildUncappedHTMLDocument,
	buildWordedHTMLDocument,
	collectContiguousGroups,
	collectDocumentCategories,
	collectKeptHTMLWords,
	collectUnsafeCommentValues,
	countHTMLChildren,
	countHTMLLeaf,
	defineShiftingHTMLValue,
	countReachableHTMLNodes,
	describeHTMLElements,
	parseProvenanceOracle,
	extractHTMLText,
	hasAdjacentHTMLText,
	hasRestatedHTMLOverflow,
	matchesUncappedHTMLParse,
	measureHTMLDepth,
	mutateHTMLPolicyCollections,
	readHostileAllowlistOutcome,
	restoreCollectionMutation,
	restoreHTMLPolicyCollections,
	returnHTMLNonIterator,
	scanDoctypeOracle,
	scanRawTextOracle,
	scanTagOracle,
	throwHostileHTMLAccess,
	TEST_SEED,
	throwHostileHTMLGetter,
	URL_SAFETY_GROUPS,
	WHATWG_NAMED_ENTITIES,
} from './setup.js'

// The behavior tests/setup.ts exports to the workspace's suites, one case per contract those
// suites rely on. Production behavior is out of scope here: helpers.test.ts pins
// NAMED_ENTITIES against WHATWG_NAMED_ENTITIES, and it pins URL_SAFETY_GROUPS against the
// groups buildURLSafetyCorpus carries, so neither equality is restated in the cases that
// follow. TEST_SEED is a shared constant with no behavior of its own - `seededRandom` owns
// the determinism factories.test.ts and shapers.test.ts consume through it.
//
// Every expectation is derived by a route the module cannot share: the entity table is checked
// against the vendored fixture read directly and against WHATWG values written by hand, the
// enumerations are rebuilt by an independent odometer, the encoded corpora are decoded by an
// independent character-reference pass, and the graph builders are compared against hand-written
// documents and identity walks.

describe('setup - WHATWG entity table', () => {
	it('exposes every semicolon-terminated fixture name bare and excludes the rest', () => {
		const expected = Object.keys(WHATWG_ENTITIES)
			.filter((name) => /^&[^&;]+;$/.test(name))
			.map((name) => name.slice(1, -1))
		expect(Object.keys(WHATWG_NAMED_ENTITIES).sort()).toEqual(expected.sort())
		// `&amp` sits in the fixture beside `&amp;`; unfiltered it would arrive as `am`.
		expect(Object.hasOwn(WHATWG_NAMED_ENTITIES, 'amp')).toBe(true)
		expect(Object.hasOwn(WHATWG_NAMED_ENTITIES, 'am')).toBe(false)
	})

	it('maps each name to the fixture character string rather than its codepoints', () => {
		const fixture = new Map<string, string>()
		for (const [name, entry] of Object.entries(WHATWG_ENTITIES)) {
			fixture.set(name, entry.characters)
		}
		const mismatched = Object.entries(WHATWG_NAMED_ENTITIES)
			.filter(([name, value]) => fixture.get(`&${name};`) !== value)
			.map(([name, value]) => ({ name, value }))
		expect(mismatched).toEqual([])
		// Values written from the WHATWG reference, so a codepoint-array table cannot pass.
		expect(WHATWG_NAMED_ENTITIES.amp).toBe('&')
		expect(WHATWG_NAMED_ENTITIES.copy).toBe('©')
		expect(WHATWG_NAMED_ENTITIES.fjlig).toBe('fj')
		expect(WHATWG_NAMED_ENTITIES.NotEqualTilde).toBe('≂̸')
	})

	it('refuses every mutation of the table', () => {
		expect(Object.isFrozen(WHATWG_NAMED_ENTITIES)).toBe(true)
		expect(Reflect.set(WHATWG_NAMED_ENTITIES, 'amp', 'mutated')).toBe(false)
		expect(Reflect.deleteProperty(WHATWG_NAMED_ENTITIES, 'amp')).toBe(false)
		expect(() => Object.defineProperty(WHATWG_NAMED_ENTITIES, 'added', { value: 'x' })).toThrow(
			TypeError,
		)
		expect(WHATWG_NAMED_ENTITIES.amp).toBe('&')
	})
})

describe('setup - collection mutation', () => {
	it('refuses a frozen array and a frozen record, and restores an unfrozen collection', () => {
		// The unfrozen pair is the control. An attempt that lands nothing would report every
		// frozen collection immutable without ever having tried a write that works, and a
		// restore that lands nothing would read the same way.
		const frozenList: readonly string[] = Object.freeze(['area', 'base'])
		const frozenTable: Readonly<Record<string, string>> = Object.freeze({ p: 'block' })
		const list = ['area', 'base']
		const table: Record<string, string> = { p: 'block' }
		const mutations: readonly CollectionMutation[] = [
			{ collection: frozenList, remove: 'area', key: 'area', value: 'p', original: 'area' },
			{ collection: frozenTable, remove: 'p', key: 'p', value: 'x', original: 'block' },
			{ collection: list, remove: 'area', key: 'area', value: 'p', original: 'area' },
			{ collection: table, remove: 'p', key: 'p', value: 'x', original: 'block' },
		]

		for (const mutation of mutations) attemptCollectionMutation(mutation)
		expect(Object.isFrozen(frozenList)).toBe(true)
		expect(Object.isFrozen(frozenTable)).toBe(true)
		expect([...frozenList]).toEqual(['area', 'base'])
		expect({ ...frozenTable }).toEqual({ p: 'block' })
		expect([...list]).not.toEqual(['area', 'base'])
		expect({ ...table }).not.toEqual({ p: 'block' })

		for (const mutation of mutations) restoreCollectionMutation(mutation)
		expect(Object.isFrozen(frozenList)).toBe(true)
		expect(Object.isFrozen(frozenTable)).toBe(true)
		expect([...frozenList]).toEqual(['area', 'base'])
		expect({ ...frozenTable }).toEqual({ p: 'block' })
		// Restoration returns the members. A named property the mutation cycle wrote beside them
		// is left behind - `area` on the array, `0` on the record - which is why a caller reads
		// the collection rather than the object.
		expect([...list]).toEqual(['area', 'base'])
		expect(table.p).toBe('block')
	})
})

describe('setup - HTML source builders', () => {
	it('carries every region the distiller prunes in one page', () => {
		const page = buildHTMLPageInput()
		const regions = [
			'<!DOCTYPE html>',
			'<script>track()</script>',
			'<nav>',
			'<header hidden>',
			'<p aria-hidden="true">',
			'<div class="wrap">',
			'<pre><code class="language-ts">',
			'<div></div>',
			'<footer>',
			'<main><article>',
		]
		const missing = regions.filter((region) => !page.includes(region))
		expect(missing).toEqual([])
	})

	it('nests the requested depth around the leaf and defaults the leaf text', () => {
		expect(buildDeepHTMLInput(2, 'x')).toBe('<div><div>x</div></div>')
		expect(buildDeepHTMLInput(1)).toBe('<div>leaf</div>')
		expect(buildDeepHTMLInput(0, 'bare')).toBe('bare')
		const deep = buildDeepHTMLInput(5_000, 'deep text')
		expect(deep.split('<div>').length - 1).toBe(5_000)
		expect(deep.split('</div>').length - 1).toBe(5_000)
		expect(deep.includes('<div>deep text</div>')).toBe(true)
	})

	it('builds one start tag carrying the requested count of duplicate empty attributes', () => {
		expect(buildHTMLAttributeInput(3)).toBe('<x a="" a="" a="" ></x>')
		const wide = buildHTMLAttributeInput(2_000)
		expect(wide.split('a=""').length - 1).toBe(2_000)
		expect(wide.startsWith('<x ')).toBe(true)
		expect(wide.endsWith('></x>')).toBe(true)
	})

	it('concatenates every parser-pressure family at the requested size', () => {
		expect(buildMixedHTMLInput(2)).toBe(
			'<x a="" a="" ></x><script></script><script></script><x><x></y></y>',
		)
		const mixed = buildMixedHTMLInput(500)
		expect(mixed.split('a=""').length - 1).toBe(500)
		expect(mixed.split('<script></script>').length - 1).toBe(500)
		expect(mixed.split('</y>').length - 1).toBe(500)
	})

	it('enumerates every bounded comment source over every introducer exactly once', () => {
		const alphabet = ['<', '!', '-', '>', 'x']
		const expected = new Set(
			['<!--', '<!', '<?'].flatMap((prefix) =>
				Array.from({ length: 7 }).flatMap((_length, length) =>
					Array.from({ length: alphabet.length ** length }, (_index, index) => {
						const suffix = Array.from({ length }, (_position, position) => {
							const divisor = alphabet.length ** (length - position - 1)
							return alphabet[Math.floor(index / divisor) % alphabet.length] ?? ''
						}).join('')
						return prefix + suffix
					}),
				),
			),
		)
		const sources = buildHTMLCommentEnumeration()
		expect(new Set(sources).size).toBe(sources.length)
		expect(new Set(sources)).toEqual(expected)
	})

	it('parses every roundtrip source into a document spanning the recovery families', () => {
		const corpus = buildHTMLRoundtripCorpus()
		for (const document of corpus) {
			expect(document.category).toBe('document')
		}
		expect([...collectDocumentCategories(corpus)]).toEqual([
			'comment',
			'doctype',
			'element',
			'text',
		])
		const empty = corpus.filter((document) => document.children.length === 0).length
		// The empty source and the depth-saturating source are the boundaries the roundtrip
		// laws need, so a corpus that lost either would stop covering them.
		expect(empty).toBe(1)
		expect(corpus.some((document) => measureHTMLDepth(document) >= MAX_DEPTH)).toBe(true)
	})
})

describe('setup - untrusted corpora', () => {
	it('keeps every sanitizer token lowercase and non-empty for the consuming sweep', () => {
		// HTML.test.ts lowercases the serialized AST and the rendered HTML before matching, so an
		// uppercase token could never match and its absence assertion would pass vacuously.
		const corpus = buildHTMLSanitizerCorpus()
		expect(corpus.length).toBeGreaterThan(0)
		const unmatchable = corpus.flatMap((threat) =>
			[...threat.ast, ...threat.html]
				.filter((token) => token !== token.toLowerCase())
				.map((token) => ({ name: threat.name, token })),
		)
		const tokenless = corpus
			.filter(
				(threat) =>
					threat.ast.length === 0 || threat.html.length === 0 || threat.source.length === 0,
			)
			.map((threat) => threat.name)
		expect(unmatchable).toEqual([])
		expect(tokenless).toEqual([])
	})

	it('inventories the sanitizer corpus by contiguous family under unique names', () => {
		const corpus = buildHTMLSanitizerCorpus()
		const families = collectContiguousGroups(corpus)
		expect(families).toEqual(['attributes', 'urls', 'elements', 'recovery', 'text'])
		const names = corpus.map((threat) => `${threat.group}/${threat.name}`)
		expect(new Set(names).size).toBe(names.length)
	})

	it('groups the URL-safety corpus into one contiguous block per family', () => {
		// helpers.test.ts reads the corpus's families by first appearance and compares them
		// against URL_SAFETY_GROUPS, so a family reappearing after another begins would leave
		// that comparison reporting an order the corpus does not have.
		const corpus = buildURLSafetyCorpus()
		const blocks = collectContiguousGroups(corpus)
		expect(blocks).toEqual([...new Set(blocks)])
		const names = corpus.map((threat) => `${threat.group}/${threat.name}`)
		expect(new Set(names).size).toBe(names.length)
	})

	it('refuses every mutation of the URL-safety group list', () => {
		// helpers.test.ts compares the corpus's families against this list, so a suite that
		// pushed, replaced, or removed a member would move the population that comparison
		// reads rather than reporting the drift it exists to catch.
		const original = [...URL_SAFETY_GROUPS]
		expect(Object.isFrozen(URL_SAFETY_GROUPS)).toBe(true)
		expect(Reflect.set(URL_SAFETY_GROUPS, '0', 'mutated')).toBe(false)
		expect(Reflect.deleteProperty(URL_SAFETY_GROUPS, '0')).toBe(false)
		expect(() => Reflect.apply(Array.prototype.push, URL_SAFETY_GROUPS, ['added'])).toThrow(
			TypeError,
		)
		expect([...URL_SAFETY_GROUPS]).toEqual(original)
	})

	it('declares a retained value on every kept vector and none on a refused one', () => {
		const corpus = buildURLSafetyCorpus()
		const missing = corpus
			.filter(
				(threat) =>
					['kept', 'escaping', 'verbatim'].includes(threat.group) && threat.value === undefined,
			)
			.map((threat) => threat.name)
		const retained = corpus
			.filter(
				(threat) =>
					(threat.group === 'controls' || threat.group === 'schemes') && threat.value !== undefined,
			)
			.map((threat) => threat.name)
		expect(missing).toEqual([])
		expect(retained).toEqual([])
	})

	it('enumerates every string of up to 4 URL tokens one time', () => {
		const corpus = buildURLTokenCorpus()
		expect(corpus).toHaveLength(1 + 16 + 16 ** 2 + 16 ** 3 + 16 ** 4)
		expect(new Set(corpus).size).toBe(corpus.length)
		expect(corpus).toEqual(
			expect.arrayContaining(['', '&', 'javascript&colon;a', '&sol;/', 'https:\\\\', 'a \u0085\t']),
		)
	})

	it('obfuscates every entity URL and retains only the decoded allowed scheme', () => {
		const corpus = buildHTMLEntityURLCorpus()
		const plain = corpus
			.filter((threat) => !threat.source.includes('&'))
			.map((threat) => threat.name)
		const kept = corpus.filter((threat) => threat.value !== undefined).map((threat) => threat.name)
		expect(plain).toEqual([])
		expect(kept).toEqual(['allowed named HTTPS'])
		const allowed = corpus.find((threat) => threat.value !== undefined)
		const decoded = allowed?.source.replace(
			/&([a-zA-Z][a-zA-Z0-9]*);/g,
			(match: string, name: string) => WHATWG_NAMED_ENTITIES[name] ?? match,
		)
		expect(decoded).toBe(allowed?.value)
		expect(decoded).toBe('https://host')
	})

	it('encodes every banned scheme as a direct, numeric, hexadecimal, and doubled form', () => {
		const shapes = new Map<string, Set<string>>()
		for (const value of buildEncodedHTMLSchemeCorpus()) {
			const decoded = Array.from({ length: 4 }).reduce<string>(
				(current) =>
					current
						.replace(/&#x([0-9a-fA-F]+);/g, (_match: string, hex: string) =>
							String.fromCodePoint(Number.parseInt(hex, 16)),
						)
						.replace(/&#(\d+);/g, (_match: string, digits: string) =>
							String.fromCodePoint(Number.parseInt(digits, 10)),
						)
						.replaceAll('&amp;', '&'),
				value,
			)
			expect(decoded.endsWith(':payload')).toBe(true)
			const scheme = decoded.slice(0, decoded.indexOf(':'))
			const shape = value.startsWith('&amp;')
				? 'doubled'
				: value.startsWith('&#x')
					? 'hexadecimal'
					: value.startsWith('&#')
						? 'numeric'
						: 'direct'
			const shapesForScheme = shapes.get(scheme) ?? new Set<string>()
			shapesForScheme.add(shape)
			shapes.set(scheme, shapesForScheme)
		}
		expect([...shapes.keys()].sort()).toEqual(['data', 'file', 'javascript', 'vbscript'])
		for (const [scheme, forms] of shapes) {
			expect({ scheme, forms: [...forms].sort() }).toEqual({
				scheme,
				forms: ['direct', 'doubled', 'hexadecimal', 'numeric'],
			})
		}
	})
})

describe('setup - trapped test values', () => {
	it('throws on every call and returns a non-object from the iterator stand-in', () => {
		expect(throwHostileHTMLAccess).toThrow('hostile option access')
		expect(throwHostileHTMLGetter).toThrow('hostile HTML getter')
		expect(returnHTMLNonIterator()).toBe(0)
		expect(typeof returnHTMLNonIterator()).not.toBe('object')
	})

	it('fails each trapped allowlist at its own collection seam', () => {
		const outcomes = buildHostileHTMLAllowlists().map(readHostileAllowlistOutcome)
		// A throwing iterator, a proxy trapping every read, and an iterator returning a
		// non-object - the malformed one fails the protocol rather than the access.
		expect(outcomes).toEqual(['hostile option access', 'hostile option access', 'TypeError'])
	})

	it('keeps the shadowed allowlist iterable while its query members throw', () => {
		const allowlist = buildShadowedHTMLAllowlist()
		expect([...allowlist]).toEqual(['script', 'p', 'onclick', 'href', 'javascript'])
		expect(() => allowlist.has('p')).toThrow('hostile option access')
		expect(() => allowlist.size).toThrow('hostile option access')
	})

	it('answers each read of a shifting value in turn, repeats the last answer, and logs each read', () => {
		const reads: string[] = []
		const target = defineShiftingHTMLValue(
			{ name: 'type', value: '' },
			'value',
			['checkbox', 'text'],
			reads,
		)
		expect([target.value, target.value, target.value]).toEqual(['checkbox', 'text', 'text'])
		expect(reads).toEqual(['checkbox', 'text', 'text'])
	})

	it('throws from every trapped value a structural read touches', () => {
		expect(() => JSON.stringify(buildHostileHTMLNode())).toThrow('hostile HTML getter')
		expect(() => JSON.stringify(buildRevokedHTMLNode())).toThrow(TypeError)
	})

	it('inherits the trapped prototype property and throws only when it is read', () => {
		const prototype = buildHostileHTMLPrototype()
		expect(Object.getOwnPropertyDescriptor(prototype, 'poison')?.enumerable).toBe(true)
		const child: object = Object.create(prototype)
		expect(Object.keys(child)).toEqual([])
		expect(() => Reflect.get(child, 'poison')).toThrow('hostile HTML getter')
	})
})

describe('setup - graph builders', () => {
	it('nests exactly the requested depth above one text leaf in both node shapes', () => {
		const expected: HTMLDocument = {
			category: 'document',
			children: [
				{
					category: 'element',
					name: 'div',
					attributes: [],
					children: [
						{
							category: 'element',
							name: 'div',
							attributes: [],
							children: [{ category: 'text', value: 'leaf' }],
						},
					],
				},
			],
		}
		expect(buildDeepHTMLDocument(2)).toEqual(expected)
		expect(buildDeepHTMLNode(2)).toEqual(expected)
		expect(buildDeepHTMLDocument(0)).toEqual({
			category: 'document',
			children: [{ category: 'text', value: 'leaf' }],
		})
		const deep = JSON.stringify(buildDeepHTMLNode(MAX_DEPTH + 1))
		expect(deep.split('"name":"div"').length - 1).toBe(MAX_DEPTH + 1)
	})

	it('nests a chain around its tail and writes one word at each worded level', () => {
		const tail: readonly HTMLNode[] = [{ category: 'text', value: 'a' }]
		expect(buildNestedHTMLDocument(2, tail, 'q')).toEqual(parseDocument('<q><q>a</q></q>'))
		expect(buildNestedHTMLDocument(0, tail).children).toEqual(tail)
		expect(buildWordedHTMLDocument(3)).toEqual(parseDocument('<div>w1<div>w2<div>w3'))
		const [first] = buildWordedHTMLDocument(1, true).children
		expect(first?.category === 'element' && first.children[1] === first).toBe(true)
	})

	it('builds the uncapped tree of a source and finds what it opens past the cap', () => {
		const [document = { category: 'document', children: [] }, ...others] = [
			'<p>x',
			'<br>',
			'<svg>x',
			'<b>x',
		].map((tail) =>
			buildUncappedHTMLDocument(`<li>${'<div>'.repeat(MAX_DEPTH - 1)}${tail}</div>y<li>z`),
		)
		expect(measureHTMLDepth(document)).toBe(MAX_DEPTH + 1)
		expect(document.children).toHaveLength(2)
		expect(extractHTMLText(document)).toBe('xyz')
		expect(buildUncappedHTMLDocument('<p>a')).toEqual(parseDocument('<p>a'))
		expect([document, ...others].map((tree) => hasRestatedHTMLOverflow(tree))).toEqual([
			true,
			true,
			true,
			false,
		])
		expect(hasRestatedHTMLOverflow(parseDocument('<p>a<br>'))).toBe(false)
	})

	it('generates sources that hold and lose words past the cap', () => {
		const sources = buildHTMLOverflowSources(50, TEST_SEED)
		expect(buildHTMLOverflowSources(50, TEST_SEED)).toEqual(sources)
		const kept = sources.map((source) => collectKeptHTMLWords(buildUncappedHTMLDocument(source)))
		expect(kept.some((words) => words.length > 5)).toBe(true)
		expect(
			sources.some(
				(source, index) => (source.match(/w\d+/g)?.length ?? 0) > (kept[index] ?? []).length,
			),
		).toBe(true)
		const [above, past] = [MAX_DEPTH - 1, MAX_DEPTH].map((depth) =>
			collectKeptHTMLWords(
				buildNestedHTMLDocument(depth, parseDocument('w1<svg>w2</svg><p hidden>w3</p>w4').children),
			),
		)
		expect(above).toEqual(['w1', 'w2', 'w3', 'w4'])
		expect(past).toEqual(['w1', 'w4'])
	})

	it('accepts a parse that keeps the words of its uncapped tree and refuses one that closes otherwise', () => {
		const readings = [
			`${'<div>'.repeat(MAX_DEPTH)}a<p>b`,
			`${'<div>'.repeat(MAX_DEPTH - 1)}<b>a<br></b>c`,
			`<head>${'<div>'.repeat(MAX_DEPTH)}a<p>b`,
		].map((source) => matchesUncappedHTMLParse(source))
		expect(readings).toEqual([true, true, false])
	})

	it('refuses a parse whose elements agree and whose words differ from the uncapped tree', () => {
		// The 10 close tags leave the shortened run, so the hidden element stands above the cap there.
		const source = `${'<div>'.repeat(MAX_DEPTH + 16)}${'</div>'.repeat(10)}<p hidden>x</p>y`
		expect(describeHTMLElements(parseProvenance(source))).toBe(
			describeHTMLElements(parseProvenanceOracle(source)),
		)
		expect(matchesUncappedHTMLParse(source)).toBe(false)
	})

	it('opens a doctype identifier only at its start in the doctype oracle', () => {
		expect(scanDoctypeOracle('<!doctype html x"a>b">', 0)).toEqual({
			node: { category: 'doctype', name: 'html' },
			next: 19,
		})
		expect(scanDoctypeOracle(`<!doctype html PUBLIC "a>b"'c>d'>`, 0)).toEqual({
			node: { category: 'doctype', name: 'html', public: 'a>b', system: 'c>d' },
			next: 33,
		})
	})

	it('reads a closed quoted value whole in the tag oracle and recovers an open one at the next `>`', () => {
		const ends = [
			'<p a" b="x<y>z">',
			"</p b='x<y>z'>",
			'<p b="xy>z"c>',
			'<p b="x<y>z"c>',
			'<p b="x>y<i>',
			'<p b="x>y" ',
			'<p a="x<y"b c=">" hidden>',
			"</p b='x<y'c d='u>v'>",
		].map((source) => scanTagOracle(source, 0)?.next)
		expect(ends).toEqual([16, 14, 13, 10, 8, undefined, 25, 21])
	})

	it('ends a raw close tag after its quoted value in the raw text oracle', () => {
		const readings = ['a</style b="x>y">z', 'a</style <fake>>z', 'a</style b="x>y" ', 'a'].map(
			(source) => {
				const { node, next, closed } = scanRawTextOracle(source, 0, 'style')
				return [node.value, next, closed]
			},
		)
		expect(readings).toEqual([
			['a', 17, true],
			['a', 15, true],
			['a', 17, false],
			['a', 1, false],
		])
	})

	it('ends the walk of the parse oracle at a named tag with no end', () => {
		const trees = ['a<p b="x>y" ', 'a<a b=">" <p ="x hidden>y"', 'a</ "x>b', 'a</'].map(
			(source) => parseProvenanceOracle(source)[0].children,
		)
		expect(trees).toEqual([
			[{ category: 'text', value: 'a' }],
			[{ category: 'text', value: 'a' }],
			[{ category: 'text', value: 'ab' }],
			[{ category: 'text', value: 'a' }],
		])
	})

	it('generates sources whose tags end after a quoted `>`, at a `<`, and never', () => {
		const sources = buildHTMLTagEndSources(200, TEST_SEED)
		expect(buildHTMLTagEndSources(200, TEST_SEED)).toEqual(sources)
		expect(sources).toHaveLength(200)
		const ends = sources.flatMap((source) =>
			Array.from(source.matchAll(/<\/?[ap]/g), (match) => {
				const next = scanTagOracle(source, match.index)?.next
				return next === undefined ? 'never' : next === source.indexOf('>', match.index) + 1
			}),
		)
		expect(new Set(ends)).toEqual(new Set(['never', true, false]))
	})

	it('describes the elements of a parse and leaves its text out', () => {
		expect(describeHTMLElements(parseProvenance('<p>a<b>c</b></p>'))).toBe(
			'["p(b())",[{"start":0,"end":16},{"start":4,"end":12}]]',
		)
	})

	it('shares one node per diamond layer so the node count stays linear', () => {
		const depth = 20
		const document = buildDiamondHTMLDocument(depth)
		const root = document.children.at(0)
		expect(root?.category === 'element' && root.children[0] === root.children[1]).toBe(true)
		const reachableCount = countReachableHTMLNodes(document)
		// One `span` per layer plus the single text leaf, however many paths reach it.
		expect(reachableCount).toBe(depth + 1)
		expect(measureHTMLDepth(document)).toBe(depth)
	})

	it('gives every pre element the same comment-bearing child', () => {
		const count = 4
		const document = buildSharedHTMLPreDocument(count)
		const elements = document.children.filter(
			(child): child is ElementNode => child.category === 'element',
		)
		const names = elements.map((child) => child.name)
		const children = new Set<HTMLNode>(elements.flatMap((child) => child.children.slice(0, 1)))
		expect(names).toEqual(['pre', 'pre', 'pre', 'pre'])
		expect(children.size).toBe(1)
		const shared = [...children].at(0)
		const values =
			shared?.category === 'element'
				? shared.children.map((node) => (node.category === 'comment' ? node.value : node.category))
				: []
		expect(values).toEqual(['comment-0', 'comment-1', 'comment-2', 'comment-3'])
	})

	it('points both branching children and the cyclic node back at their own element', () => {
		const element = buildBranchingHTMLElement('section')
		expect(element.name).toBe('section')
		expect(element.children[0]).toBe(element)
		expect(element.children[1]).toBe(element)
		expect(() => JSON.stringify(element)).toThrow(TypeError)
		expect(() => JSON.stringify(buildCyclicHTMLNode())).toThrow(TypeError)
	})
})

describe('setup - document traversal helpers', () => {
	it('collects every text value in source order at any depth', () => {
		const document: HTMLDocument = {
			category: 'document',
			children: [
				{ category: 'doctype', name: 'html' },
				{
					category: 'element',
					name: 'p',
					attributes: [],
					children: [
						{ category: 'text', value: 'one ' },
						{ category: 'comment', value: 'skipped' },
						{
							category: 'element',
							name: 'b',
							attributes: [],
							children: [{ category: 'text', value: 'two ' }],
						},
						{ category: 'text', value: 'three ' },
					],
				},
				{ category: 'text', value: 'four' },
			],
		}
		expect(extractHTMLText(document)).toBe('one two three four')
		expect(extractHTMLText({ category: 'document', children: [] })).toBe('')
		// The traversal is iterative, so a document far past any call-stack budget still returns.
		expect(extractHTMLText(buildDeepHTMLDocument(50_000))).toBe('leaf')
	})

	it('detects adjacent text siblings at any depth and passes a separated list', () => {
		const separated: HTMLDocument = {
			category: 'document',
			children: [
				{ category: 'text', value: 'a' },
				{
					category: 'element',
					name: 'b',
					attributes: [],
					children: [{ category: 'text', value: 'inner' }],
				},
				{ category: 'text', value: 'c' },
			],
		}
		expect(hasAdjacentHTMLText(separated)).toBe(false)
		const adjacent: HTMLDocument = {
			category: 'document',
			children: [
				{
					category: 'element',
					name: 'div',
					attributes: [],
					children: [
						{
							category: 'element',
							name: 'p',
							attributes: [],
							children: [
								{ category: 'text', value: 'a' },
								{ category: 'text', value: 'b' },
							],
						},
					],
				},
			],
		}
		expect(hasAdjacentHTMLText(adjacent)).toBe(true)
		expect(hasAdjacentHTMLText(buildDeepHTMLDocument(50_000))).toBe(false)
	})

	it('measures the greatest element depth and ignores every other category', () => {
		const document: HTMLDocument = {
			category: 'document',
			children: [
				{ category: 'text', value: 'root text' },
				{ category: 'comment', value: 'root comment' },
				{
					category: 'element',
					name: 'p',
					attributes: [],
					children: [{ category: 'text', value: 'shallow' }],
				},
				{
					category: 'element',
					name: 'div',
					attributes: [],
					children: [
						{
							category: 'element',
							name: 'span',
							attributes: [],
							children: [
								{
									category: 'element',
									name: 'b',
									attributes: [],
									children: [{ category: 'text', value: 'deep' }],
								},
							],
						},
					],
				},
			],
		}
		expect(measureHTMLDepth(document)).toBe(3)
		expect(measureHTMLDepth({ category: 'document', children: [] })).toBe(0)
		expect(
			measureHTMLDepth({
				category: 'document',
				children: [{ category: 'text', value: 'flat' }],
			}),
		).toBe(0)
		expect(measureHTMLDepth(buildDeepHTMLDocument(500))).toBe(500)
	})
})

describe('setup - fold, comment audit, and policy helpers', () => {
	it('counts one plus the sum of child counts and returns one per leaf', () => {
		const node: ElementNode = {
			category: 'element',
			name: 'div',
			attributes: [],
			children: [],
		}

		expect(countHTMLLeaf()).toBe(1)
		expect(countHTMLChildren(node, [])).toBe(1)
		expect(countHTMLChildren(node, [2, 3])).toBe(6)
	})

	it('collects only comment values violating HTML comment boundary invariants', () => {
		const document: HTMLDocument = {
			category: 'document',
			children: [
				{ category: 'comment', value: 'safe comment' },
				{ category: 'comment', value: '>leading' },
				{ category: 'comment', value: '->dash' },
				{
					category: 'element',
					name: 'div',
					attributes: [],
					children: [
						{ category: 'comment', value: 'inner--ok' },
						{ category: 'comment', value: 'a-->b' },
						{ category: 'comment', value: 'c--!>d' },
					],
				},
			],
		}

		expect(collectUnsafeCommentValues(document)).toEqual(['>leading', '->dash', 'a-->b', 'c--!>d'])
	})

	it('audits valid comment sources with zero invariant or roundtrip failures', () => {
		expect(auditCommentCorpus(['<!--ok-->', '<!--a--b-->', '<p>text</p>'])).toEqual({
			invariantFailures: [],
			roundtripFailures: [],
		})
	})

	it('leaves frozen HTML policy collections intact across mutation and restoration', () => {
		const unsafeBefore = [...UNSAFE_ELEMENTS]
		const urlBefore = [...URL_ATTRIBUTES]
		const safeBefore = [...SAFE_ELEMENTS]
		const schemesBefore = [...SAFE_URL_SCHEMES]

		mutateHTMLPolicyCollections()
		expect([...UNSAFE_ELEMENTS]).toEqual(unsafeBefore)
		expect([...URL_ATTRIBUTES]).toEqual(urlBefore)
		expect([...SAFE_ELEMENTS]).toEqual(safeBefore)
		expect([...SAFE_URL_SCHEMES]).toEqual(schemesBefore)

		restoreHTMLPolicyCollections()
		expect(UNSAFE_ELEMENTS).toContain('script')
		expect(URL_ATTRIBUTES).toContain('href')
		expect(SAFE_ELEMENTS).not.toContain('script')
		expect(SAFE_URL_SCHEMES).not.toContain('javascript')
	})
})
