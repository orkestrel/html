import type { HTMLNode } from '@src/core'
import { collapseText, decodeEntities, extractRegion, mergeText, parseDocument } from '@src/core'
import { describe, expect, it } from 'vitest'

// One entry past 2^24, the `Map` size the host refuses past.
const limitCount = 16_777_216
// The limit rows hold GiBs and run seconds per call, so each reads one cold call.
const coldOptions = { time: 0, iterations: 1, warmup: false }
const limitTimeout = { timeout: 600_000 }

const recognizedSmall = '&NotEqualTilde;'.repeat(40_000)
const recognizedLarge = '&NotEqualTilde;'.repeat(80_000)
const unknownSmall = `&${'unknown'.repeat(30_000)};`
const unknownLarge = `&${'unknown'.repeat(60_000)};`
const nestedSmall = '&amp;amp;'.repeat(40_000)
const nestedLarge = '&amp;amp;'.repeat(80_000)

it('decodeEntities — 40,000 recognized references', async ({ bench }) => {
	await bench('decodeEntities — 40,000 recognized references', {}, () => {
		decodeEntities(recognizedSmall)
	}).run()
	expect(decodeEntities(recognizedSmall)).toBe('≂̸'.repeat(40_000))
})

it('decodeEntities — 80,000 recognized references', async ({ bench }) => {
	await bench('decodeEntities — 80,000 recognized references', {}, () => {
		decodeEntities(recognizedLarge)
	}).run()
	expect(decodeEntities(recognizedLarge)).toBe('≂̸'.repeat(80_000))
})

it('decodeEntities — one unknown name of 30,000 segments', async ({ bench }) => {
	await bench('decodeEntities — one unknown name of 30,000 segments', {}, () => {
		decodeEntities(unknownSmall)
	}).run()
	expect(decodeEntities(unknownSmall)).toBe(unknownSmall)
})

it('decodeEntities — one unknown name of 60,000 segments', async ({ bench }) => {
	await bench('decodeEntities — one unknown name of 60,000 segments', {}, () => {
		decodeEntities(unknownLarge)
	}).run()
	expect(decodeEntities(unknownLarge)).toBe(unknownLarge)
})

it('decodeEntities — 40,000 nested references', async ({ bench }) => {
	await bench('decodeEntities — 40,000 nested references', {}, () => {
		decodeEntities(nestedSmall)
	}).run()
	expect(decodeEntities(nestedSmall)).toBe('&amp;'.repeat(40_000))
})

it('decodeEntities — 80,000 nested references', async ({ bench }) => {
	await bench('decodeEntities — 80,000 nested references', {}, () => {
		decodeEntities(nestedLarge)
	}).run()
	expect(decodeEntities(nestedLarge)).toBe('&amp;'.repeat(80_000))
})

it(
	'mergeText and collapseText — return the list as passed past the host `Map` limit',
	limitTimeout,
	async ({ bench }) => {
		const element: HTMLNode = { category: 'element', name: 'b', attributes: [], children: [] }
		const spaced: HTMLNode = { category: 'text', value: 'a  b' }
		// Two touching texts start one run, and each element starts one more: 2^24 + 1 runs.
		const runs: readonly HTMLNode[] = [
			{ category: 'text', value: 'a' },
			{ category: 'text', value: 'b' },
			...Array.from({ length: limitCount }, () => element),
		]
		const texts: readonly HTMLNode[] = Array.from({ length: limitCount + 1 }, () => spaced)
		await bench('mergeText and collapseText — 2^24 + 1 entries, one cold call each', {}, () => {
			expect(mergeText(runs)).toBe(runs)
			const [collapsed, derivations] = collapseText(texts)
			expect(collapsed).toBe(texts)
			expect(derivations.size).toBe(0)
		}).run(coldOptions)
	},
)

describe('`extractRegion` past the host `Set` limit', () => {
	it(
		'answers its fallback when the walk reaches more containers than the host holds',
		limitTimeout,
		async ({ bench }) => {
			// The first `main` sits before the refusal, so a prefix answer re-roots at it.
			const document = parseDocument('<main>a</main>' + '<p>'.repeat(limitCount) + '<main>b</main>')
			await bench('extractRegion — the limit fixture, one cold call', {}, () => {
				const [region, derivations] = extractRegion(document, ['main', 'article'])
				// Compare by identity: a failed `toBe` would print the whole document.
				expect(region === document).toBe(true)
				expect(derivations.size).toBe(0)
			}).run(coldOptions)
		},
	)
})
