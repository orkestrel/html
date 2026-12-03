import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HTMLParse } from '../../../src/core/HTMLParse.js'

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
})
