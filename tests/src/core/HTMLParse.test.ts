import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { describe, expect, it } from 'vitest'
import { HTMLParse } from '../../../src/core/HTMLParse.js'
import { buildHTMLDifferentialSources, buildHTMLSanitizerCorpus } from '../../setup.js'

describe('HTMLParse', () => {
	it('projects normalized text with its original source span', () => {
		const parsed = new HTMLParse('a\r\nb')
		const [document, spans] = parsed.result
		expect(document).toEqual({
			category: 'document',
			children: [{ category: 'text', value: 'a\nb' }],
		})
		expect(spans.get(document)).toEqual({ start: 0, end: 4 })
		const child = document.children[0]
		if (child === undefined) throw new Error('Missing parsed text')
		expect(spans.get(child)).toEqual({ start: 0, end: 4 })
		expect(parsed.result).toBe(parsed.result)
	})

	it('answers an empty map and the recorded document when `traced` is false', () => {
		const sources = [
			...buildHTMLDifferentialSources(),
			...buildHTMLSanitizerCorpus().map((entry) => entry.source),
		]
		const differences = sources.filter((source) => {
			const [document, spans] = new HTMLParse(source, { traced: false }).result
			return spans.size !== 0 || !isDeepStrictEqual(document, new HTMLParse(source).result[0])
		})
		expect(sources.length).toBeGreaterThan(50)
		expect(differences).toEqual([])
	})

	it('keeps no thrown error in the parse walk', () => {
		const source = readFileSync(new URL('../../../src/core/HTMLParse.ts', import.meta.url), 'utf8')
		expect(source).not.toContain('throw new Error')
	})

	it('keeps text nodes that touch no other text as the parsed objects', () => {
		const [document, spans] = new HTMLParse('a<b>c</b>d').result
		expect(document.children.every((child) => spans.has(child))).toBe(true)
		const [merged, mergedSpans] = new HTMLParse('a<3').result
		expect(merged.children).toEqual([{ category: 'text', value: 'a<3' }])
		expect(mergedSpans.get(merged.children[0] ?? merged)).toEqual({ start: 0, end: 3 })
		expect(mergedSpans.size).toBe(2)
	})

	describe('script data states', () => {
		it('keeps a `</script>` that the script data double escaped state reads inside the `script` body', () => {
			const [open] = new HTMLParse('<script><!--<script></script><p>after</p>').result
			expect(open.children).toEqual([
				{
					category: 'element',
					name: 'script',
					attributes: [],
					children: [{ category: 'text', value: '<!--<script></script><p>after</p>' }],
				},
			])
			const [legacy, spans] = new HTMLParse(
				'<script><!-- document.write("<script>x</script>") //--></script><p>after</p>',
			).result
			expect(legacy.children).toEqual([
				{
					category: 'element',
					name: 'script',
					attributes: [],
					children: [
						{ category: 'text', value: '<!-- document.write("<script>x</script>") //-->' },
					],
				},
				{
					category: 'element',
					name: 'p',
					attributes: [],
					children: [{ category: 'text', value: 'after' }],
				},
			])
			expect(spans.get(legacy.children[0] ?? legacy)).toEqual({ start: 0, end: 64 })
		})

		it('closes a `script` body at `</script>` in the script data escaped state', () => {
			for (const { source, body } of [
				{ source: '<script><!--</script><p>after</p>', body: '<!--' },
				{
					source: '<script><!--<script></script></script><p>after</p>',
					body: '<!--<script></script>',
				},
				{
					source: '<script><!--<script></SCRIPT/></script><p>after</p>',
					body: '<!--<script></SCRIPT/>',
				},
			]) {
				const [document] = new HTMLParse(source).result
				expect(document.children).toEqual([
					{
						category: 'element',
						name: 'script',
						attributes: [],
						children: [{ category: 'text', value: body }],
					},
					{
						category: 'element',
						name: 'p',
						attributes: [],
						children: [{ category: 'text', value: 'after' }],
					},
				])
			}
		})

		it('returns to the script data state at `-->` from the escaped and double escaped states', () => {
			for (const { source, body } of [
				{
					source: '<script><!--<script></script>--><script></script><p>after</p>',
					body: '<!--<script></script>--><script>',
				},
				{
					source: '<script><!--<script></script><script>--><script></script><p>after</p>',
					body: '<!--<script></script><script>--><script>',
				},
			]) {
				const [document] = new HTMLParse(source).result
				expect(document.children).toEqual([
					{
						category: 'element',
						name: 'script',
						attributes: [],
						children: [{ category: 'text', value: body }],
					},
					{
						category: 'element',
						name: 'p',
						attributes: [],
						children: [{ category: 'text', value: 'after' }],
					},
				])
			}
		})

		it('opens and closes the escape in one `<!-->` or `<!--->` sequence', () => {
			for (const { source, body } of [
				{
					source: '<script><!--<script></script>--><!--><script></script><p>after</p>',
					body: '<!--<script></script>--><!--><script>',
				},
				{
					source: '<script><!--<script></script>--><!---><script></script><p>after</p>',
					body: '<!--<script></script>--><!---><script>',
				},
			]) {
				const [document] = new HTMLParse(source).result
				expect(document.children).toEqual([
					{
						category: 'element',
						name: 'script',
						attributes: [],
						children: [{ category: 'text', value: body }],
					},
					{
						category: 'element',
						name: 'p',
						attributes: [],
						children: [{ category: 'text', value: 'after' }],
					},
				])
			}
		})
	})

	it('pins prototype members as non-configurable', () => {
		const resultDescriptor = Object.getOwnPropertyDescriptor(HTMLParse.prototype, 'result')
		const constructorDescriptor = Object.getOwnPropertyDescriptor(
			HTMLParse.prototype,
			'constructor',
		)
		expect(resultDescriptor?.configurable).toBe(false)
		expect(constructorDescriptor?.configurable).toBe(false)
		expect(constructorDescriptor?.writable).toBe(false)
	})
})
