import {
	HTML,
	MAX_DEPTH,
	isHTMLDocument,
	parseDocument,
	parseProvenance,
	parseStartTag,
	renderHTML,
	renderText,
	scanAttributes,
} from '@src/core'
import { expect, it } from 'vitest'
import { buildHTMLAttributeInput, buildMixedHTMLInput } from '../../setup.js'

const rawElements = '<script></script>'.repeat(15_000)
const closeSoupSmall = `${'<x>'.repeat(12_000)}${'</y>'.repeat(12_000)}`
const closeSoupLarge = `${'<x>'.repeat(24_000)}${'</y>'.repeat(24_000)}`
const strayCloseSmall = `${'<x>'.repeat(MAX_DEPTH)}${'</y>'.repeat(50_000)}`
const strayCloseLarge = `${'<x>'.repeat(MAX_DEPTH)}${'</y>'.repeat(100_000)}`
const attributesSmall = buildHTMLAttributeInput(96_000)
const attributesLarge = buildHTMLAttributeInput(192_000)
const mixedSmall = buildMixedHTMLInput(10_000)
const mixedLarge = buildMixedHTMLInput(20_000)
const quotedSmall = "<a b='>'".repeat(6_000)
const quotedLarge = "<a b='>'".repeat(24_000)
const overflowSmall = `${'<div>'.repeat(MAX_DEPTH)}${Array.from({ length: 2_000 }, (_, index) => `<t${index.toString(36)}>`).join('')}`
const overflowLarge = `${'<div>'.repeat(MAX_DEPTH)}${Array.from({ length: 8_000 }, (_, index) => `<t${index.toString(36)}>`).join('')}`
// Fixed runs with no warmup, so a quadratic arm finishes; at 4 times the input, linear reads near 4 and quadratic near 16.
const growthOptions = { time: 0, iterations: 10, warmup: false }
const growthTimeout = { timeout: 300_000 }
const growthBar = 10
const lessSmall = '<'.repeat(1_048_576)
const lessLarge = '<'.repeat(4_194_304)
const plainLarge = 'x'.repeat(4_194_304)
// A run of `<` is one text token; 0.0.22 read a node and a span per `<`, 8,545 times the plain run on 2026-12-03, and one token read 4.8 times it.
const lessBar = 25
// One `<p>` element per entry and the document pass 2^24 entries, the `Map` size the host refuses past; 0.0.22 throws here.
const limitCount = 16_777_216
// The limit rows hold about 3 GiB and run seconds per call, so each reads one cold call.
const coldOptions = { time: 0, iterations: 1, warmup: false }
const limitTimeout = { timeout: 600_000 }
// On 2026-12-03 parseProvenance against itself read 0.978, and parseDocument against it 0.676 and 0.720.
const recordingBar = 0.9

it('parseDocument — 15,000 repeated raw elements', async ({ bench }) => {
	await bench('parseDocument — 15,000 repeated raw elements', {}, () => {
		parseDocument(rawElements)
	}).run()
	expect(isHTMLDocument(parseDocument(rawElements))).toBe(true)
})

it('parseDocument — 12,000 opens then 12,000 unmatched closes', async ({ bench }) => {
	await bench('parseDocument — 12,000 opens then 12,000 unmatched closes', {}, () => {
		parseDocument(closeSoupSmall)
	}).run()
	expect(isHTMLDocument(parseDocument(closeSoupSmall))).toBe(true)
})

it('parseDocument — 24,000 opens then 24,000 unmatched closes', async ({ bench }) => {
	await bench('parseDocument — 24,000 opens then 24,000 unmatched closes', {}, () => {
		parseDocument(closeSoupLarge)
	}).run()
	expect(isHTMLDocument(parseDocument(closeSoupLarge))).toBe(true)
})

it('parseDocument — 50,000 unmatched closes against a full stack', async ({ bench }) => {
	await bench('parseDocument — 50,000 unmatched closes against a full stack', {}, () => {
		parseDocument(strayCloseSmall)
	}).run()
	expect(isHTMLDocument(parseDocument(strayCloseSmall))).toBe(true)
})

it('parseDocument — 100,000 unmatched closes against a full stack', async ({ bench }) => {
	await bench('parseDocument — 100,000 unmatched closes against a full stack', {}, () => {
		parseDocument(strayCloseLarge)
	}).run()
	expect(isHTMLDocument(parseDocument(strayCloseLarge))).toBe(true)
})

it('parseDocument — 96,000 duplicate quoted attributes', async ({ bench }) => {
	await bench('parseDocument — 96,000 duplicate quoted attributes', {}, () => {
		parseDocument(attributesSmall)
	}).run()
	expect(isHTMLDocument(parseDocument(attributesSmall))).toBe(true)
})

it('parseDocument — 192,000 duplicate quoted attributes', async ({ bench }) => {
	await bench('parseDocument — 192,000 duplicate quoted attributes', {}, () => {
		parseDocument(attributesLarge)
	}).run()
	expect(isHTMLDocument(parseDocument(attributesLarge))).toBe(true)
})

it('parseDocument — mixed pressure at 10,000 per family', async ({ bench }) => {
	await bench('parseDocument — mixed pressure at 10,000 per family', {}, () => {
		parseDocument(mixedSmall)
	}).run()
	expect(isHTMLDocument(parseDocument(mixedSmall))).toBe(true)
})

it('parseDocument — mixed pressure at 20,000 per family', async ({ bench }) => {
	await bench('parseDocument — mixed pressure at 20,000 per family', {}, () => {
		parseDocument(mixedLarge)
	}).run()
	expect(isHTMLDocument(parseDocument(mixedLarge))).toBe(true)
})

it(
	'parseDocument — quoted-`>` tags with no bare close grow linearly from 6,000 to 24,000',
	growthTimeout,
	async ({ bench }) => {
		const results = await bench.compare(
			bench('parseDocument — 6,000 quoted-`>` tags with no bare close', {}, () => {
				parseDocument(quotedSmall)
			}),
			bench('parseDocument — 24,000 quoted-`>` tags with no bare close', {}, () => {
				parseDocument(quotedLarge)
			}),
			growthOptions,
		)
		const small = results.get('parseDocument — 6,000 quoted-`>` tags with no bare close')
		const large = results.get('parseDocument — 24,000 quoted-`>` tags with no bare close')
		expect(large.latency.p50 / small.latency.p50).toBeLessThan(growthBar)
		expect(isHTMLDocument(parseDocument(quotedLarge))).toBe(true)
	},
)

it(
	'parseDocument — distinct names past `MAX_DEPTH` grow linearly from 2,000 to 8,000',
	growthTimeout,
	async ({ bench }) => {
		const results = await bench.compare(
			bench('parseDocument — 2,000 distinct names past MAX_DEPTH', {}, () => {
				parseDocument(overflowSmall)
			}),
			bench('parseDocument — 8,000 distinct names past MAX_DEPTH', {}, () => {
				parseDocument(overflowLarge)
			}),
			growthOptions,
		)
		const small = results.get('parseDocument — 2,000 distinct names past MAX_DEPTH')
		const large = results.get('parseDocument — 8,000 distinct names past MAX_DEPTH')
		expect(large.latency.p50 / small.latency.p50).toBeLessThan(growthBar)
		expect(isHTMLDocument(parseDocument(overflowLarge))).toBe(true)
	},
)

it(
	'parseProvenance — a run of `<` grows linearly from 1,048,576 to 4,194,304 and reads near a plain run',
	growthTimeout,
	async ({ bench }) => {
		const results = await bench.compare(
			bench('parseProvenance — 1,048,576 `<`', {}, () => {
				parseProvenance(lessSmall)
			}),
			bench('parseProvenance — 4,194,304 `<`', {}, () => {
				parseProvenance(lessLarge)
			}),
			bench('parseProvenance — 4,194,304 `x`', {}, () => {
				parseProvenance(plainLarge)
			}),
			growthOptions,
		)
		const small = results.get('parseProvenance — 1,048,576 `<`')
		const large = results.get('parseProvenance — 4,194,304 `<`')
		const plain = results.get('parseProvenance — 4,194,304 `x`')
		expect(large.latency.p50 / small.latency.p50).toBeLessThan(growthBar)
		expect(large.latency.p50 / plain.latency.p50).toBeLessThan(lessBar)
		expect(parseDocument(lessLarge).children).toEqual([{ category: 'text', value: lessLarge }])
	},
)

it(
	'parseDocument — 16,777,216 `<p>` reads under parseProvenance, which records spans',
	limitTimeout,
	async ({ bench }) => {
		const source = '<p>'.repeat(limitCount)
		const results = await bench.compare(
			bench('parseDocument — 16,777,216 `<p>`', {}, () => {
				parseDocument(source)
			}),
			bench('parseProvenance — 16,777,216 `<p>`', {}, () => {
				parseProvenance(source)
			}),
			coldOptions,
		)
		const bare = results.get('parseDocument — 16,777,216 `<p>`')
		const recorded = results.get('parseProvenance — 16,777,216 `<p>`')
		expect(bare.latency.p50 / recorded.latency.p50).toBeLessThan(recordingBar)
	},
)

it(
	'parseProvenance — 16,777,216 `<p>` returns the whole document and an empty map',
	limitTimeout,
	async ({ bench }) => {
		const source = '<p>'.repeat(limitCount)
		await bench('parseProvenance — 16,777,216 `<p>`, one cold call', {}, () => {
			const [document, spans] = parseProvenance(source)
			expect(document.children).toHaveLength(limitCount)
			expect(spans.size).toBe(0)
			expect(spans.get(document)).toBeUndefined()
		}).run(coldOptions)
	},
)

it(
	'HTML — constructs on 16,777,216 `<p>` and answers `span` and `stream`, one cold call each',
	limitTimeout,
	async ({ bench }) => {
		const page = new HTML('<p>'.repeat(limitCount))
		expect(page.document.children).toHaveLength(limitCount)
		await bench.compare(
			bench('HTML.span — 16,777,216 `<p>`', {}, () => {
				expect(page.span(page.document)).toBeUndefined()
			}),
			bench('HTML.stream — 16,777,216 `<p>`', {}, async () => {
				const first = await page.stream().getReader().read()
				expect(first.value).toBe(page.document.children[0])
			}),
			coldOptions,
		)
	},
)

it(
	'parseDocument — returns a document past the host `Map` limit on distinct names opened past `MAX_DEPTH`',
	limitTimeout,
	async ({ bench }) => {
		// The 2^24 + 1st name is the one the host refuses to index, so its close tag matches nothing.
		const names = Array.from({ length: limitCount + 1 }, (_, index) => `q-${index.toString(36)}`)
		const source = `${'<div>'.repeat(MAX_DEPTH)}${names.map((name) => `<${name}>`).join('')}</${names.at(-1)}>tail`
		await bench('parseDocument — 2^24 + 1 distinct names past MAX_DEPTH, one cold call', {}, () => {
			expect(renderHTML(parseDocument(source))).toBe(
				`${'<div>'.repeat(MAX_DEPTH)}tail${'</div>'.repeat(MAX_DEPTH)}`,
			)
		}).run(coldOptions)
	},
)

it.for([
	{
		label: 'an unsafe element',
		lead: '',
		count: limitCount,
		tail: '<template>SECRET</template>tail',
	},
	{ label: 'a hidden element', lead: '', count: limitCount, tail: '<p hidden>SECRET</p>tail' },
	{
		label: 'an ordinary element inside a refused one',
		lead: '<form>',
		count: limitCount - 1,
		tail: '<div>SECRET</div>SECRET',
	},
])(
	'HTML — keeps no word after $label the full name index refuses past `MAX_DEPTH`',
	limitTimeout,
	async ({ lead, count, tail }, { bench }) => {
		const names = Array.from({ length: count }, (_, index) => `<q-${index.toString(36)}>`).join('')
		const source = `${'<div>'.repeat(MAX_DEPTH)}kept${lead}${names}${tail}`
		await bench('HTML — a full name index past MAX_DEPTH, one cold call', {}, () => {
			const page = new HTML(parseDocument(source))
			const readings = [
				renderHTML(page.document),
				renderHTML(page.sanitize().document),
				renderHTML(page.distill().document),
				renderText(page.document),
				renderText(page.sanitize().document),
			]
			expect(readings.map((reading) => reading.replaceAll(/<[^>]*>/g, '').trim())).toEqual(
				readings.map(() => 'kept'),
			)
		}).run(coldOptions)
	},
)

it(
	'parseStartTag, scanAttributes, and parseDocument — answer `undefined`, the prefix, and a document past the host `Set` limit on one tag',
	limitTimeout,
	async ({ bench }) => {
		const names = Array.from({ length: limitCount + 1 }, (_, index) => `a${index.toString(36)}`)
		const segment = names.map((name) => ` ${name}`).join('')
		const source = `<p${segment}>x`
		await bench('attribute names — 2^24 + 1 on one tag, one cold call each', {}, () => {
			expect(parseStartTag(source, 0)).toBeUndefined()
			const attributes = scanAttributes(segment)
			expect(attributes).toHaveLength(limitCount)
			expect(attributes.at(-1)).toEqual({ name: names.at(-2) })
			const [paragraph] = parseDocument(source).children
			expect(paragraph).toHaveProperty('attributes.length', limitCount)
			expect(paragraph).toHaveProperty('children', [{ category: 'text', value: 'x' }])
		}).run(coldOptions)
	},
)

it(
	'parseProvenance — returns a document when a text merge follows a full span map',
	limitTimeout,
	async ({ bench }) => {
		// 2^24 - 2 `p` spans and two text pieces fill the map before the one merge records.
		const source = `${'<p>'.repeat(limitCount - 2)}a</x>a`
		await bench('parseProvenance — 2^24 - 2 `<p>` and a text merge, one cold call', {}, () => {
			const [document] = parseProvenance(source)
			expect(document.children).toHaveLength(limitCount - 2)
			expect(document.children.at(-1)).toHaveProperty('children', [
				{ category: 'text', value: 'aa' },
			])
		}).run(coldOptions)
	},
)

it(
	'HTML.sanitize — answers an empty document when it derives more nodes than the host `Map` holds',
	limitTimeout,
	async ({ bench }) => {
		// 2^24 / 3 + 1 pairs hold 11,184,813 containers, under the limit, and derive 3 nodes each.
		const page = new HTML(parseDocument('<p><b>'.repeat(5_592_406)))
		await bench('HTML.sanitize — 5,592,406 `<p><b>`, one cold call', {}, () => {
			expect(page.sanitize().document.children).toHaveLength(0)
		}).run(coldOptions)
	},
)
