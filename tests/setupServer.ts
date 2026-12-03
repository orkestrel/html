import type { MatrixCase, StateScenario } from '@orkestrel/test'
import type { HTMLNode } from '@src/core'
import { filterMatrixDistinct, requireValue } from '@orkestrel/test'
import { createHTML, renderHTML } from '@src/core'
import { buildHostileHTMLAllowlists } from './setup.js'

/** Resolves the workspace directory holding Markdown decision matrices for `@orkestrel/html`. */
export const HTML_MATRIX_DIRECTORY: URL = new URL('./fixtures/matrices', import.meta.url)

/** Lists every surface modeled in `html.md`. */
export const HTML_SURFACES: readonly string[] = Object.freeze(['sanitize', 'distill', 'stream'])

/** Lists every `sanitize` node class modeled in `html.md`. */
export const HTML_SANITIZE_NODES: readonly string[] = Object.freeze([
	'document',
	'comment',
	'doctype',
	'unsafeElement',
	'metadataElement',
	'disallowedElement',
	'voidElement',
	'safeElement',
])

/** Lists every `distill` region regime modeled in `html.md`. */
export const HTML_DISTILL_REGIONS: readonly string[] = Object.freeze([
	'boilerplate',
	'hiddenAttr',
	'ariaHidden',
	'soleMain',
	'soleArticle',
	'ambiguousRegions',
	'duplicateWrapper',
	'emptyElement',
	'emptyCell',
	'unwrappedBlock',
	'preformatted',
	'inlinePreformatted',
	'linkWithBase',
	'refusedBase',
	'hostileOption',
])

/** Lists every `HTMLStream` lifecycle state modeled in `html.md`. */
export const HTML_STREAM_STATES: readonly string[] = Object.freeze(['open', 'closed'])

/** Lists every `HTMLStream` lifecycle event modeled in `html.md`. */
export const HTML_STREAM_EVENTS: readonly string[] = Object.freeze([
	'pullMore',
	'pullEnd',
	'cancel',
])

/** Maps prose concepts in `html.md` to the condition columns that ground them. */
export const HTML_SPOKEN_RULES: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[/\bwidened\b/iu, ['allowlist']],
	[/\bhostileOption\b/iu, ['allowlist', 'region']],
	[/\bbannedAttr\b|\bsafeAttr\b/iu, ['attrPolicy']],
	[/\bfrom open\b|\bfrom closed\b/iu, ['from']],
	[/\bunsafeElement\b/iu, ['node']],
])

const RENDERED_OUTCOMES: Readonly<Record<string, string>> = Object.freeze({
	ab: 'coalescedAb',
	'': 'empty',
	'<!--note-->': 'noteComment',
	'<!DOCTYPE html>': 'htmlDoctype',
	'<br>': 'voidBr',
	'<a href="https://example.test" title="go">ok</a>': 'safeAnchor',
	'<a>ok</a>': 'strippedAnchor',
	'<p>body</p>': 'bodyParagraph',
	'<p>keep</p>': 'keepParagraph',
	'<p>focus</p>': 'focusParagraph',
	'<p>story</p>': 'storyParagraph',
	' <p>a</p> <p>b</p> ': 'twoParagraphs',
	'<strong> lead </strong>': 'collapsedStrong',
	'<p>keep<br></p>': 'keepBrParagraph',
	'<pre><code>line1\n  line2</code></pre>': 'verbatimPreCode',
	'<a href="https://example.test/docs/guide">doc</a>': 'resolvedAnchor',
	'<title>Weekly</title><p>body</p>': 'titledBody',
	'<pre>a   <b>b   c</b></pre>': 'verbatimPreBold',
	'<table><tr><td></td><th></th><td>x</td></tr></table>': 'emptyCellRow',
	' one two ': 'paddedWords',
	'<a href="guide">doc</a>': 'relativeAnchor',
})

function formatRenderedOutput(document: ReturnType<typeof createHTML>['document']): string {
	const serialized = renderHTML(document)
	if (!Object.hasOwn(RENDERED_OUTCOMES, serialized)) return serialized
	return RENDERED_OUTCOMES[serialized] ?? serialized
}

function collectSanitizeCases(): readonly MatrixCase[] {
	const hostileAllowlist = requireValue(
		buildHostileHTMLAllowlists()[0],
		'Missing hostile allowlist',
	)
	return [
		{
			label: 'sanitize/document',
			subject: { surface: 'sanitize', node: 'document' },
			observed: {
				disposition: 'merged',
				rendered: formatRenderedOutput(
					createHTML({
						category: 'document',
						children: [
							{ category: 'text', value: 'a' },
							{ category: 'text', value: 'b' },
						],
					}).sanitize().document,
				),
			},
		},
		{
			label: 'sanitize/comment/drop',
			subject: { surface: 'sanitize', node: 'comment', comments: 'drop' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(createHTML('<!--note-->').sanitize().document),
			},
		},
		{
			label: 'sanitize/comment/keep/clean',
			subject: { surface: 'sanitize', node: 'comment', comments: 'keep', syntax: 'clean' },
			observed: {
				disposition: 'retained',
				rendered: formatRenderedOutput(
					createHTML('<!--note-->').sanitize({ comments: true }).document,
				),
			},
		},
		{
			label: 'sanitize/comment/keep/hostile',
			subject: { surface: 'sanitize', node: 'comment', comments: 'keep', syntax: 'hostile' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(
					createHTML({
						category: 'document',
						children: [{ category: 'comment', value: 'x-->y' }],
					}).sanitize({ comments: true }).document,
				),
			},
		},
		{
			label: 'sanitize/doctype',
			subject: { surface: 'sanitize', node: 'doctype', comments: 'drop' },
			observed: {
				disposition: 'retained',
				rendered: formatRenderedOutput(createHTML('<!doctype html>').sanitize().document),
			},
		},
		{
			label: 'sanitize/unsafeElement/widened',
			subject: { surface: 'sanitize', node: 'unsafeElement', allowlist: 'widened' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(
					createHTML('<script>alert(1)</script>').sanitize({
						elements: ['script'],
						attributes: ['onclick'],
						schemes: ['javascript'],
					}).document,
				),
			},
		},
		{
			label: 'sanitize/unsafeElement/widened/xmp',
			subject: { surface: 'sanitize', node: 'unsafeElement', allowlist: 'widened' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(
					createHTML('<xmp><a title="</xmp><img src=x onerror=alert(1)>">r</a></xmp>').sanitize({
						elements: ['xmp', 'a', 'img'],
					}).document,
				),
			},
		},
		{
			label: 'sanitize/metadataElement/default',
			subject: { surface: 'sanitize', node: 'metadataElement', allowlist: 'default' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(
					createHTML('<title>Weekly</title><p>body</p>').sanitize().document,
				),
			},
		},
		{
			label: 'sanitize/metadataElement/widened',
			subject: { surface: 'sanitize', node: 'metadataElement', allowlist: 'widened' },
			observed: {
				disposition: 'retained',
				rendered: formatRenderedOutput(
					createHTML('<title>Weekly</title><p>body</p>').sanitize({ elements: ['title', 'p'] })
						.document,
				),
			},
		},
		{
			label: 'sanitize/disallowedElement/default',
			subject: { surface: 'sanitize', node: 'disallowedElement', allowlist: 'default' },
			observed: {
				disposition: 'unwrapped',
				rendered: formatRenderedOutput(createHTML('<my-widget>a</my-widget>b').sanitize().document),
			},
		},
		{
			label: 'sanitize/voidElement/default',
			subject: { surface: 'sanitize', node: 'voidElement', allowlist: 'default' },
			observed: {
				disposition: 'childless',
				rendered: formatRenderedOutput(
					createHTML({
						category: 'document',
						children: [
							{
								category: 'element',
								name: 'br',
								attributes: [],
								children: [{ category: 'text', value: 'ignored' }],
							},
						],
					}).sanitize().document,
				),
			},
		},
		{
			label: 'sanitize/safeElement/safeAttr',
			subject: {
				surface: 'sanitize',
				node: 'safeElement',
				allowlist: 'default',
				attrPolicy: 'safeAttr',
			},
			observed: {
				disposition: 'retained',
				rendered: formatRenderedOutput(
					createHTML('<a href="https://example.test" title="go">ok</a>').sanitize().document,
				),
			},
		},
		{
			label: 'sanitize/safeElement/bannedAttr',
			subject: {
				surface: 'sanitize',
				node: 'safeElement',
				allowlist: 'widened',
				attrPolicy: 'bannedAttr',
			},
			observed: {
				disposition: 'strippedAttrs',
				rendered: formatRenderedOutput(
					createHTML(
						'<a href="javascript:alert(1)" onclick="x()" style="color:red" xlink:href="https://x" align="left">ok</a>',
					).sanitize({
						attributes: ['href', 'onclick', 'style', 'xlink:href', 'align'],
						schemes: ['javascript', 'https'],
					}).document,
				),
			},
		},
		{
			label: 'sanitize/safeElement/hostileOption',
			subject: { surface: 'sanitize', node: 'safeElement', allowlist: 'hostileOption' },
			observed: {
				disposition: 'emptyFallback',
				rendered: formatRenderedOutput(
					createHTML('<p>kept</p>').sanitize({ elements: hostileAllowlist }).document,
				),
			},
		},
	]
}

function collectDistillCases(): readonly MatrixCase[] {
	const hostileAllowlist = requireValue(
		buildHostileHTMLAllowlists()[0],
		'Missing hostile allowlist',
	)
	return [
		{
			label: 'distill/boilerplate',
			subject: { surface: 'distill', region: 'boilerplate' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(
					createHTML('<nav><a href="/x">menu</a></nav><p>body</p>').distill().document,
				),
			},
		},
		{
			label: 'distill/hiddenAttr',
			subject: { surface: 'distill', region: 'hiddenAttr' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(
					createHTML('<header hidden><p>banner</p></header><p>body</p>').distill().document,
				),
			},
		},
		{
			label: 'distill/ariaHidden',
			subject: { surface: 'distill', region: 'ariaHidden' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(
					createHTML('<p aria-hidden=" true ">skip</p><p>keep</p>').distill().document,
				),
			},
		},
		{
			label: 'distill/soleMain',
			subject: { surface: 'distill', region: 'soleMain' },
			observed: {
				disposition: 'rerooted',
				rendered: formatRenderedOutput(
					createHTML('<header><article>noise</article></header><main><p>focus</p></main>').distill()
						.document,
				),
			},
		},
		{
			label: 'distill/soleArticle',
			subject: { surface: 'distill', region: 'soleArticle' },
			observed: {
				disposition: 'rerooted',
				rendered: formatRenderedOutput(
					createHTML('<div>intro</div><article><p>story</p></article>').distill().document,
				),
			},
		},
		{
			label: 'distill/ambiguousRegions',
			subject: { surface: 'distill', region: 'ambiguousRegions' },
			observed: {
				disposition: 'wholeKept',
				rendered: formatRenderedOutput(
					createHTML('<main><p>a</p></main><main><p>b</p></main>').distill().document,
				),
			},
		},
		{
			label: 'distill/duplicateWrapper',
			subject: { surface: 'distill', region: 'duplicateWrapper' },
			observed: {
				disposition: 'collapsed',
				rendered: formatRenderedOutput(
					createHTML('<strong><strong>  lead  </strong></strong>').distill().document,
				),
			},
		},
		{
			label: 'distill/emptyElement',
			subject: { surface: 'distill', region: 'emptyElement' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(
					createHTML('<p></p><div></div><p>keep<br></p>').distill().document,
				),
			},
		},
		{
			label: 'distill/preformatted',
			subject: { surface: 'distill', region: 'preformatted' },
			observed: {
				disposition: 'literalKept',
				rendered: formatRenderedOutput(
					createHTML('<pre><code>line1\n  line2</code></pre>').distill().document,
				),
			},
		},
		{
			label: 'distill/inlinePreformatted',
			subject: { surface: 'distill', region: 'inlinePreformatted' },
			observed: {
				disposition: 'literalKept',
				rendered: formatRenderedOutput(
					createHTML('<pre>a   <b>b   c</b></pre>').distill().document,
				),
			},
		},
		{
			label: 'distill/emptyCell',
			subject: { surface: 'distill', region: 'emptyCell' },
			observed: {
				disposition: 'retained',
				rendered: formatRenderedOutput(
					createHTML('<table><tr><td></td><th></th><td>x</td></tr></table>').distill().document,
				),
			},
		},
		{
			label: 'distill/unwrappedBlock',
			subject: { surface: 'distill', region: 'unwrappedBlock' },
			observed: {
				disposition: 'padded',
				rendered: formatRenderedOutput(
					createHTML('<div>one</div><div>two</div>').distill().document,
				),
			},
		},
		{
			label: 'distill/refusedBase',
			subject: { surface: 'distill', region: 'refusedBase' },
			observed: {
				disposition: 'retained',
				rendered: formatRenderedOutput(
					createHTML('<a href="guide">doc</a>').distill({ base: 'javascript:alert(1)' }).document,
				),
			},
		},
		{
			label: 'distill/linkWithBase',
			subject: { surface: 'distill', region: 'linkWithBase' },
			observed: {
				disposition: 'urlResolved',
				rendered: formatRenderedOutput(
					createHTML('<a href="guide">doc</a>').distill({
						base: 'https://example.test/docs/intro',
					}).document,
				),
			},
		},
		{
			label: 'distill/hostileOption',
			subject: { surface: 'distill', region: 'hostileOption' },
			observed: {
				disposition: 'emptyFallback',
				rendered: formatRenderedOutput(
					createHTML('<p>kept</p>').distill({ boilerplate: hostileAllowlist }).document,
				),
			},
		},
	]
}

async function runStreamCase(
	from: 'open' | 'closed',
	event: 'pullMore' | 'pullEnd' | 'cancel',
): Promise<MatrixCase> {
	const page = createHTML(from === 'open' && event === 'pullMore' ? '<p>a</p><p>b</p>' : '')
	const reader = page.stream().getReader()
	if (from === 'closed') {
		await reader.read()
	}

	if (event === 'cancel') {
		await reader.cancel()
		const afterCancel = await reader.read()
		return {
			label: `stream/${from}/cancel`,
			subject: { surface: 'stream', from, event: 'cancel' },
			observed: { to: afterCancel.done ? 'closed' : 'open', disposition: 'dropped' },
		}
	}

	const first = await reader.read()
	const second = event === 'pullMore' ? undefined : await reader.read()
	const closed = from === 'closed' || first.done || second?.done === true
	return {
		label: `stream/${from}/${event}`,
		subject: { surface: 'stream', from, event },
		observed: {
			to: closed ? 'closed' : 'open',
			disposition: first.done ? 'dropped' : 'retained',
		},
	}
}

/** Collects real `HTML` and `HTMLStream` `MatrixCase` executions for `html.md`. */
export async function collectHTMLMatrixCases(): Promise<readonly MatrixCase[]> {
	const streamCases = await Promise.all([
		runStreamCase('open', 'pullMore'),
		runStreamCase('open', 'pullEnd'),
		runStreamCase('open', 'cancel'),
		runStreamCase('closed', 'pullMore'),
		runStreamCase('closed', 'pullEnd'),
		runStreamCase('closed', 'cancel'),
	])
	return filterMatrixDistinct([...collectSanitizeCases(), ...collectDistillCases(), ...streamCases])
}

/** Describes the stateful reader context used by sequential `HTMLStream` scenarios. */
export interface HTMLStreamScenarioContext {
	readonly reader: ReadableStreamDefaultReader<HTMLNode>
	readonly seen: string[]
}

/** Creates a fresh sequential `HTMLStream` scenario context over two child elements. */
export function createHTMLStreamScenarioContext(): HTMLStreamScenarioContext {
	return {
		reader: createHTML('<p>first</p><p>second</p>').stream().getReader(),
		seen: [],
	}
}

/** Lists sequential `StateScenario` paths exercising real `HTMLStream` transitions. */
export function buildHTMLStreamScenarios(): ReadonlyArray<
	StateScenario<string, string, HTMLStreamScenarioContext>
> {
	return [
		{
			transition: {
				name: 'pulling root children advances open stream then closes at EOF',
				from: 'open',
				event: 'pullMore',
				to: 'closed',
			},
			arrange: () => {},
			act: async (context) => {
				const first = await context.reader.read()
				const second = await context.reader.read()
				const end = await context.reader.read()
				if (!first.done) context.seen.push(first.value.category)
				if (!second.done) context.seen.push(second.value.category)
				if (!end.done) context.seen.push('unexpected')
			},
			assert: (context) => {
				if (context.seen.join(',') !== 'element,element') {
					throw new Error(`Expected two streamed element nodes, saw ${context.seen.join(',')}`)
				}
			},
		},
		{
			transition: {
				name: 'canceling an open stream transitions cleanly to closed',
				from: 'open',
				event: 'cancel',
				to: 'closed',
			},
			arrange: async (context) => {
				const first = await context.reader.read()
				if (!first.done) context.seen.push(first.value.category)
			},
			act: async (context) => {
				await context.reader.cancel()
				const after = await context.reader.read()
				context.seen.push(after.done ? 'closed' : 'open')
			},
			assert: (context) => {
				if (context.seen.join(',') !== 'element,closed') {
					throw new Error(`Expected cancel to close stream, saw ${context.seen.join(',')}`)
				}
			},
		},
	]
}
