import { MAX_DEPTH, isHTMLDocument, parseDocument } from '@src/core'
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
const quotedSmall = "<a '>'".repeat(6_000)
const quotedLarge = "<a '>'".repeat(24_000)
const overflowSmall = `${'<div>'.repeat(MAX_DEPTH)}${Array.from({ length: 2_000 }, (_, index) => `<t${index.toString(36)}>`).join('')}`
const overflowLarge = `${'<div>'.repeat(MAX_DEPTH)}${Array.from({ length: 8_000 }, (_, index) => `<t${index.toString(36)}>`).join('')}`
// Fixed runs with no warmup, so a quadratic arm finishes; at 4 times the input, linear reads near 4 and quadratic near 16.
const growthOptions = { time: 0, iterations: 10, warmup: false }
const growthTimeout = { timeout: 300_000 }
const growthBar = 10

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
