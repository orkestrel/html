import type { MatrixCase, MatrixSubject, StateScenario } from '@orkestrel/test'
import type { HTMLNode, HTMLSanitizeOptions } from '@src/core'
import { isDeepStrictEqual } from 'node:util'
import { buildMatrixSubjects, filterMatrixDistinct, requireValue } from '@orkestrel/test'
import {
	createHTML,
	isElementNode,
	MAX_DEPTH,
	renderHTML,
	SAFE_ATTRIBUTES,
	SAFE_ELEMENTS,
} from '@src/core'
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
	'checkboxElement',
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
	'namedInput',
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
	'<input type="checkbox" checked disabled>': 'inertCheckbox',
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
					createHTML('<xmp><img src=x onerror=alert(1)></xmp>').sanitize({
						elements: ['xmp', 'a', 'img'],
					}).document,
				),
			},
		},
		{
			label: 'sanitize/checkboxElement/default',
			subject: { surface: 'sanitize', node: 'checkboxElement', allowlist: 'default' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(
					createHTML('<input type="checkbox" checked>').sanitize().document,
				),
			},
		},
		{
			label: 'sanitize/checkboxElement/widened',
			subject: { surface: 'sanitize', node: 'checkboxElement', allowlist: 'widened' },
			observed: {
				disposition: 'retained',
				rendered: formatRenderedOutput(
					createHTML('<input type="checkbox" checked name="n" onclick="x()">').sanitize({
						elements: ['input'],
						attributes: ['name', 'onclick'],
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
			label: 'distill/namedInput',
			subject: { surface: 'distill', region: 'namedInput' },
			observed: {
				disposition: 'dropped',
				rendered: formatRenderedOutput(
					createHTML('<p><input type="checkbox" checked>body</p>').distill({
						elements: ['p', 'input'],
					}).document,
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

/** Lists every value of each `checkbox.md` condition column, keyed by column. */
export const CHECKBOX_AXES: Readonly<Record<string, readonly string[]>> = Object.freeze({
	elements: Object.freeze(['default', 'named']),
	attributes: Object.freeze(['default', 'empty', 'widened']),
	type: Object.freeze([
		'checkbox',
		'foldedCheckbox',
		'checkboxFirst',
		'checkboxSecond',
		'absent',
		'valueless',
		'blank',
		'text',
		'password',
		'hidden',
		'submit',
		'image',
		'file',
		'radio',
		'button',
		'reset',
		'padded',
		'nullCharacter',
		'kelvinSign',
		'suffixed',
	]),
	mark: Object.freeze(['checked', 'unchecked']),
	letters: Object.freeze(['lower', 'upperElement', 'upperAttribute', 'upperBoth']),
	place: Object.freeze([
		'paragraph',
		'listItem',
		'label',
		'tableCell',
		'unwrapped',
		'removed',
		'deep',
	]),
})

/** Maps prose concepts in `checkbox.md` to the condition columns that ground them. */
export const CHECKBOX_SPOKEN_RULES: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[/\bnamed\b|\bdefault elements\b/iu, ['elements']],
	[/\battributes allowlist\b/iu, ['attributes']],
	[/\btypes?\b/iu, ['type']],
	[/\bmark\b/iu, ['mark']],
	[/\bcapital letters\b/iu, ['letters']],
	[/\bsubtree\b|\bdeepest level\b/iu, ['place']],
])

const CHECKBOX_TYPES: Readonly<Record<string, string>> = Object.freeze({
	checkbox: ' type="checkbox"',
	foldedCheckbox: ' type="ChEcKbOx"',
	checkboxFirst: ' type="checkbox" type="text"',
	checkboxSecond: ' type="text" type="checkbox"',
	absent: '',
	valueless: ' type',
	blank: ' type=""',
	text: ' type="text"',
	password: ' type="password"',
	hidden: ' type="hidden"',
	submit: ' type="submit"',
	image: ' type="image"',
	file: ' type="file"',
	radio: ' type="radio"',
	button: ' type="button"',
	reset: ' type="reset"',
	padded: ' type=" checkbox "',
	nullCharacter: ' type="check\u0000box"',
	kelvinSign: ' type="chec\u212Abox"',
	suffixed: ' type="checkboxes"',
})

const CHECKBOX_PLACES: Readonly<Record<string, readonly [lead: string, tail: string]>> =
	Object.freeze({
		paragraph: ['<p>', ' Weigh</p>'],
		listItem: ['<ul><li>', ' Weigh</li></ul>'],
		label: ['<p><label>', ' Weigh</label></p>'],
		tableCell: ['<table><tbody><tr><td>', ' Weigh</td></tr></tbody></table>'],
		unwrapped: ['<p><my-widget>', ' Weigh</my-widget></p>'],
		removed: ['<form>', ' Weigh</form>'],
		deep: ['<div>'.repeat(MAX_DEPTH), ` Weigh${'</div>'.repeat(MAX_DEPTH)}`],
	})

const CHECKBOX_WRITTEN: Readonly<Record<string, string>> = Object.freeze({
	'': 'absent',
	'type="checkbox" checked disabled': 'inertChecked',
	'type="checkbox" disabled': 'inertUnchecked',
})

/** Lists the attribute names the `widened` value of `checkbox.md` admits. */
export const CHECKBOX_WIDENED_ATTRIBUTES: readonly string[] = Object.freeze([
	'name',
	'form',
	'onclick',
	'autofocus',
	'value',
	'type',
	'style',
	'class',
	'formaction',
])

/**
 * Writes the HTML source one `checkbox.md` subject describes, with an attribute of every
 * class the built element must lose.
 *
 * @param subject - One value of each condition column
 * @returns The HTML source
 */
export function renderCheckboxSource(subject: MatrixSubject): string {
	const type = requireValue(CHECKBOX_TYPES[String(subject.type)], 'Missing checkbox type')
	const [lead, tail] = requireValue(
		CHECKBOX_PLACES[String(subject.place)],
		'Missing checkbox place',
	)
	const upper = String(subject.letters)
	const name = upper === 'upperElement' || upper === 'upperBoth' ? 'INPUT' : 'input'
	const written =
		`${type}${subject.mark === 'checked' ? ' checked' : ''}` +
		' name="n" form="f" value="v" class="c" style="color:red" onclick="x()"' +
		' formaction="javascript:x" autofocus'
	const attributes =
		upper === 'upperAttribute' || upper === 'upperBoth'
			? written.replace(/ [a-z]+/g, (attribute) => attribute.toUpperCase())
			: written
	return `${lead}<${name}${attributes}>${tail}`
}

/**
 * Resolves the `sanitize` options one `checkbox.md` subject describes.
 *
 * @param subject - One value of each condition column
 * @returns The options, holding no key a `default` value leaves out
 */
export function resolveCheckboxOptions(subject: MatrixSubject): HTMLSanitizeOptions {
	return {
		...(subject.elements === 'named' ? { elements: [...SAFE_ELEMENTS, 'label', 'input'] } : {}),
		...(subject.attributes === 'empty' ? { attributes: [] } : {}),
		...(subject.attributes === 'widened'
			? { attributes: [...SAFE_ATTRIBUTES, ...CHECKBOX_WIDENED_ATTRIBUTES] }
			: {}),
	}
}

/**
 * Sanitizes one `checkbox.md` subject and reads the `input` the result holds.
 *
 * @param subject - One value of each condition column
 * @returns The matrix case
 */
export function observeCheckboxCase(subject: MatrixSubject): MatrixCase {
	const options = resolveCheckboxOptions(subject)
	const page = createHTML(renderCheckboxSource(subject)).sanitize(options)
	const inputs = page.filter(isElementNode).filter((element) => element.name === 'input')
	const again = createHTML(page.document).sanitize(options).document
	const reparsed = createHTML(renderHTML(page.document)).sanitize(options).document
	const written = inputs
		.map((input) =>
			input.attributes
				.map(({ name, value }) => (value === undefined ? name : `${name}="${value}"`))
				.join(' '),
		)
		.join(', ')
	return {
		label: Object.values(subject).join('/'),
		subject,
		observed: {
			disposition: inputs.length === 0 ? 'dropped' : 'kept',
			written: Object.hasOwn(CHECKBOX_WRITTEN, written)
				? (CHECKBOX_WRITTEN[written] ?? written)
				: written,
			second: isDeepStrictEqual(again, page.document) ? 'equal' : 'changed',
			reparse: isDeepStrictEqual(reparsed, page.document) ? 'equal' : 'changed',
		},
	}
}

/**
 * Builds every combination of the `checkbox.md` axes, with `deep` taken at the first value of
 * `attributes` and `letters` alone, because a parse past `MAX_DEPTH` opens no element that
 * could read either.
 *
 * @returns The subjects
 */
export function buildCheckboxSubjects(): readonly MatrixSubject[] {
	return buildMatrixSubjects(CHECKBOX_AXES).filter(
		(subject) =>
			subject.place !== 'deep' || (subject.attributes === 'default' && subject.letters === 'lower'),
	)
}

/** Collects one real `sanitize` execution for every `buildCheckboxSubjects` subject. */
export function collectCheckboxMatrixCases(): readonly MatrixCase[] {
	return buildCheckboxSubjects().map((subject) => observeCheckboxCase(subject))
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
