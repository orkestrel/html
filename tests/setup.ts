import type {
	DoctypeNode,
	ElementNode,
	HTMLAttribute,
	HTMLAttributeValue,
	HTMLDerivation,
	HTMLDistillOptions,
	HTMLDocument,
	HTMLHandlerMap,
	HTMLNode,
	HTMLOpenPosition,
	HTMLOrigin,
	HTMLParseResult,
	HTMLPruneHandler,
	HTMLRawText,
	HTMLRewriteHandler,
	HTMLSanitizeOptions,
	HTMLScan,
	HTMLSpan,
	HTMLStartTag,
	HTMLTag,
	HTMLTextMode,
	TextNode,
} from '@src/core'
import type { MatrixCase } from '@orkestrel/test'
import { attempt, isFiniteNumber, isInteger, seededRandom } from '@orkestrel/contract'
import {
	BLOCK_ELEMENTS,
	BOILERPLATE_ELEMENTS,
	collapseSpace,
	collapseText,
	CONTENT_ELEMENTS,
	decodeEntities,
	encodeAttribute,
	encodeText,
	extractRegion,
	findAttribute,
	findOpenPosition,
	HTML_WHITESPACE,
	IMPLIED_BARRIERS,
	IMPLIED_CLOSERS,
	isHTMLCodePoint,
	LITERAL_ELEMENTS,
	matchesEmptyElement,
	MAX_DEPTH,
	mergeText,
	METADATA_ELEMENTS,
	NAMED_ENTITIES,
	parseDocument,
	parseProvenance,
	PREFORMATTED_ELEMENTS,
	projectDepth,
	pruneDocument,
	RAW_ELEMENTS,
	REGION_ELEMENTS,
	renderHTML,
	renderHTMLPart,
	renderText,
	resolveAttributes,
	resolveDerivations,
	rewriteDocument,
	SAFE_ATTRIBUTES,
	SAFE_ELEMENTS,
	SAFE_URL_SCHEMES,
	scanComment,
	TABLE_ALIGNMENTS,
	TABLE_CELL_ELEMENTS,
	UNSAFE_ELEMENTS,
	URL_ATTRIBUTES,
	VOID_ELEMENTS,
	walkNodes,
} from '@src/core'
import WHATWG_ENTITIES from './src/core/fixtures/entities.json' with { type: 'json' }

/** Counts a node together with its accumulated child counts. */
export function countHTMLChildren(_node: HTMLNode, children: readonly number[]): number {
	return 1 + children.reduce((total, count) => total + count, 0)
}

/** Counts a leaf as one node. */
export function countHTMLLeaf(): number {
	return 1
}

/** Rebuilds a document or element with no attributes and merged text, as `sanitize` derives it, and keeps every other node. */
export function cleanHTMLNode(node: HTMLNode): readonly HTMLNode[] {
	return node.category === 'document'
		? [{ category: 'document', children: mergeText(node.children) }]
		: node.category === 'element'
			? [{ ...node, attributes: [], children: mergeText(node.children) }]
			: [node]
}

// Fetched from https://html.spec.whatwg.org/entities.json on 2026-08-24. The repository
// formatter reshaped the file's whitespace after the fetch; the parsed entries are the fetched
// ones unchanged.
/** Holds the semicolon-terminated names and characters from the vendored WHATWG entity reference. */
export const WHATWG_NAMED_ENTITIES: Readonly<Record<string, string>> = Object.freeze(
	Object.fromEntries(
		Object.entries(WHATWG_ENTITIES)
			.filter(([name]) => name.endsWith(';'))
			.map(([name, entity]) => [name.slice(1, -1), entity.characters] as const),
	),
)

// ── Deterministic randomness ─────────────────────────────────────────────────
//
// The single house seed for tests that need generated input (a contract's
// `.generate(random)`). Suites call `seededRandom(TEST_SEED)` for a fresh,
// deterministic `RandomFunction`, so every suite starts from the same point.

/** Holds the shared seed for deterministic generated test input. */
export const TEST_SEED = 42

/** Describes one mutation attempt against a frozen collection, beside what restores it. */
export interface CollectionMutation {
	readonly collection: object
	readonly remove: string
	readonly key: string
	readonly value: unknown
	readonly original: unknown
}

/**
 * Attempts every mutation shape a caller could reach an exported collection through.
 *
 * @remarks
 * Array, `Set`, and `Map` each answer a different mutator, so one attempt covers all
 * three: `delete` / `add` / `set` where the collection declares them, an indexed write
 * behind `indexOf`, and a bare property write and delete. A frozen collection refuses
 * every one of them silently outside strict mode, which is why the caller asserts the
 * collection's contents afterwards rather than the return value here.
 *
 * @param mutation - The collection and the values to write, remove, and restore
 */
export function attemptCollectionMutation(mutation: CollectionMutation): void {
	const remove = Reflect.get(mutation.collection, 'delete')
	if (typeof remove === 'function') Reflect.apply(remove, mutation.collection, [mutation.remove])
	const add = Reflect.get(mutation.collection, 'add')
	if (typeof add === 'function') Reflect.apply(add, mutation.collection, [mutation.value])
	const set = Reflect.get(mutation.collection, 'set')
	if (typeof set === 'function') {
		Reflect.apply(set, mutation.collection, [mutation.key, mutation.value])
	}
	const indexOf = Reflect.get(mutation.collection, 'indexOf')
	if (typeof indexOf === 'function') {
		const index = Reflect.apply(indexOf, mutation.collection, [mutation.remove])
		if (typeof index === 'number' && index >= 0) {
			Reflect.set(mutation.collection, String(index), mutation.value)
		}
	}
	Reflect.set(mutation.collection, '0', mutation.value)
	Reflect.deleteProperty(mutation.collection, '0')
	Reflect.set(mutation.collection, mutation.key, mutation.value)
	Reflect.deleteProperty(mutation.collection, mutation.remove)
}

/**
 * Undoes every write {@link attemptCollectionMutation} lands on a collection that accepted it.
 *
 * @remarks
 * A frozen collection accepted nothing, so this is a no-op there. An unfrozen one is
 * returned to its original contents, which is what keeps a failing immutability
 * assertion from leaking into the suites that read the same collection afterwards.
 *
 * @param mutation - The same collection and values the attempt was given
 */
export function restoreCollectionMutation(mutation: CollectionMutation): void {
	const add = Reflect.get(mutation.collection, 'add')
	if (typeof add === 'function') Reflect.apply(add, mutation.collection, [mutation.remove])
	const remove = Reflect.get(mutation.collection, 'delete')
	if (typeof remove === 'function') Reflect.apply(remove, mutation.collection, [mutation.value])
	const set = Reflect.get(mutation.collection, 'set')
	if (typeof set === 'function') {
		Reflect.apply(set, mutation.collection, [mutation.remove, mutation.original])
		if (mutation.key !== mutation.remove) {
			Reflect.apply(remove, mutation.collection, [mutation.key])
		}
	}
	const indexOf = Reflect.get(mutation.collection, 'indexOf')
	if (typeof indexOf === 'function') {
		const index = Reflect.apply(indexOf, mutation.collection, [mutation.value])
		if (typeof index === 'number' && index >= 0) {
			Reflect.set(mutation.collection, String(index), mutation.remove)
		}
	}
	Reflect.set(mutation.collection, '0', mutation.original)
	Reflect.set(mutation.collection, mutation.remove, mutation.original)
	if (mutation.key !== mutation.remove) Reflect.deleteProperty(mutation.collection, mutation.key)
}

/**
 * Builds a realistic article page carrying every region the distiller prunes.
 *
 * @remarks
 * One page with navigation, a hidden banner, a hidden paragraph, a tracking
 * script, a wrapper `div`, a fenced code block, an empty element, and a footer -
 * so one distill assertion covers the whole pipeline instead of a fragment per region.
 *
 * @returns The page source
 */
export function buildHTMLPageInput(): string {
	return [
		'<!DOCTYPE html>',
		'<html lang="en"><head><title>Doc</title><script>track()</script></head>',
		'<body>',
		'<nav><a href="/home">Home</a></nav>',
		'<header hidden>Banner</header>',
		'<main><article>',
		'<h1>  Title   here </h1>',
		'<p aria-hidden="true">Hidden note</p>',
		'<div class="wrap"><p>Body <b>bold</b> <a href="page">link</a></p></div>',
		'<pre><code class="language-ts">const x  =  1</code></pre>',
		'<div></div>',
		'</article></main>',
		'<footer>Footer</footer>',
		'</body></html>',
	].join('')
}

/**
 * Builds a deeply nested HTML source around one text leaf.
 *
 * @param depth - The number of nested `div` start and close tags
 * @param leaf - The text placed at the deepest point
 * @returns The nested HTML source
 */
export function buildDeepHTMLInput(depth: number, leaf = 'leaf'): string {
	return `${'<div>'.repeat(depth)}${leaf}${'</div>'.repeat(depth)}`
}

/**
 * Builds a representative parser-produced corpus for HTML roundtrip laws.
 *
 * @returns Documents covering realistic pages and representative parser recovery families
 */
export function buildHTMLRoundtripCorpus(): readonly HTMLDocument[] {
	const sources = [
		'',
		'plain text &amp; entities',
		'<!DOCTYPE html><main><article><h1>Title</h1><p>Lead <strong>bold</strong>.</p></article></main>',
		'<html lang=en><head><title>A &amp; B</title></head><body><nav>Menu</nav><main><p>Body<br>line</p></main></body></html>',
		'<p>a<br>b</br>c<img src=x></p>',
		'<script>if (a < b) &amp;<style>x</style></SCRIPT><style><b>&copy;</b></style>',
		'<title>&lt;b&gt;&amp;</TITLE><textarea>&copy;</textarea>',
		'<ul><li>a<li>b</ul>',
		'<dl><dt>a<dd>b<dt>c</dl>',
		'<select><option>a<option>b<optgroup><option>c</select>',
		'<ruby><rt>a<rp>b<rt>c</ruby>',
		'<p>one<div>two</div><table><tr><td>x<td>y<tr><th>z</table>',
		'<table><thead><tr><th align=" RIGHT ">Head</th></tr></thead><tbody><tr><td align="left">Cell</td></tr></tbody></table>',
		'<b><i>x</b>y</i>',
		'</p>kept</unknown>',
		'<my-widget data-x=1>hello</my-widget>',
		'<DIV ID=first id=second CLASS="x">x</DIV>',
		'<div disabled title="oops><p>safe</p>',
		'1 < 2 <<x',
		'<?work?><!ENTITY x><![CDATA[a<b]]>',
		'<!--a--b-->',
		'<!--a---->',
		'<!--one--two--three-->',
		'<!-->x-->',
		'<!--->x-->',
		'<!--a--!>tail',
		'a<!--open',
		'<div>kept<span',
		buildDeepHTMLInput(MAX_DEPTH + 20, 'deep text'),
		'<p>a\r\nb\rc\0d</p>',
		'before<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "legacy.dtd">after',
		'<a>one<b>two</a>three</b><custom>four',
		'<script>unterminated <b>&amp;',
		'<p title="a&#13;b">a&#13;b</p><pre>&#13;pre</pre><pre>&#13;&#10;pre</pre>',
	]
	return sources.map((source) => parseDocument(source))
}

/**
 * Builds every unique bounded comment-token source from the `<!--`, `<!`, and `<?` introducers
 * and a small alphabet.
 *
 * @returns All sources with a `<!--`, `<!`, or `<?` introducer and up to six suffix characters
 */
export function buildHTMLCommentEnumeration(): readonly string[] {
	const alphabet = ['<', '!', '-', '>', 'x']
	const suffixes = [{ value: '', depth: 0 }]
	for (const suffix of suffixes) {
		if (suffix.depth >= 6) continue
		for (const character of alphabet) {
			suffixes.push({ value: suffix.value + character, depth: suffix.depth + 1 })
		}
	}
	const sources = ['<!--', '<!', '<?'].flatMap((prefix) =>
		suffixes.map((suffix) => prefix + suffix.value),
	)
	return [...new Set(sources)]
}

/**
 * Throws whenever a hostile test value is asked to produce or expose collection behavior.
 *
 * @returns Never returns
 */
export function throwHostileHTMLAccess(): never {
	throw new Error('hostile option access')
}

/**
 * Returns a value that deliberately violates the iterator protocol.
 *
 * @returns A non-iterator value
 */
export function returnHTMLNonIterator(): number {
	return 0
}

/**
 * Replaces one property with an accessor that gives a different answer on each read.
 *
 * @param target - The object the accessor is defined on
 * @param key - The property to replace
 * @param answers - The answers in order; every read past the last repeats it
 * @param reads - The log that receives each answer given
 * @returns The target
 */
export function defineShiftingHTMLValue<T extends object>(
	target: T,
	key: string,
	answers: readonly string[],
	reads: string[],
): T {
	return Object.defineProperty(target, key, {
		enumerable: true,
		get(): string {
			const answer = answers[Math.min(reads.length, answers.length - 1)] ?? ''
			reads.push(answer)
			return answer
		},
	})
}

/**
 * Builds the hostile allowlist shapes every shaping option must contain.
 *
 * @returns Throwing-iterator, throwing-proxy, and malformed-iterator collections
 */
export function buildHostileHTMLAllowlists(): ReadonlyArray<
	ReadonlySet<string> | readonly string[]
> {
	const throwing = new Set(['script', 'p', 'onclick', 'href', 'javascript'])
	Object.defineProperty(throwing, Symbol.iterator, { value: throwHostileHTMLAccess })
	const trapped = new Proxy(new Set(['script', 'p', 'onclick', 'href', 'javascript']), {
		get: throwHostileHTMLAccess,
	})
	const malformed = new Set(['script', 'p', 'onclick', 'href', 'javascript'])
	Object.defineProperty(malformed, Symbol.iterator, { value: returnHTMLNonIterator })
	return [throwing, trapped, malformed]
}

/**
 * Builds an allowlist whose collection-query members throw if normalization consults them.
 *
 * @returns An iterable Set with hostile `has` and `size` accessors
 */
export function buildShadowedHTMLAllowlist(): ReadonlySet<string> {
	const allowlist = new Set(['script', 'p', 'onclick', 'href', 'javascript'])
	Object.defineProperty(allowlist, 'has', { get: throwHostileHTMLAccess })
	Object.defineProperty(allowlist, 'size', { get: throwHostileHTMLAccess })
	return allowlist
}

/**
 * Describes one adversarial sanitizer input and the tokens whose absence proves its dangerous
 * construct was removed from both the AST and its HTML serialization.
 */
export interface HTMLSanitizerCase {
	/** The threat family used to inventory corpus coverage. */
	readonly group: string
	/** The behavior-specific case name. */
	readonly name: string
	/** The hostile HTML source. */
	readonly source: string
	/** Lowercase tokens that must not occur in the sanitized AST. */
	readonly ast: readonly string[]
	/** Lowercase tokens that must not occur in the rendered sanitized HTML. */
	readonly html: readonly string[]
}

/**
 * Builds the adversarial corpus for the sanitizer's security boundary.
 *
 * @returns Hostile inputs spanning attributes, URL schemes, unsafe elements, parser
 * recovery, raw-text boundaries, and link-shaped literal text
 */
export function buildHTMLSanitizerCorpus(): readonly HTMLSanitizerCase[] {
	return [
		{
			group: 'attributes',
			name: 'mixed-case handlers',
			source: '<p OnClIcK="x()" ONMOUSEOVER="y()" oNfOcUs="z()" title="safe">text</p>',
			ast: ['"name":"onclick"', '"name":"onmouseover"', '"name":"onfocus"'],
			html: ['onclick', 'onmouseover', 'onfocus'],
		},
		{
			group: 'attributes',
			name: 'handler inside an allowed link',
			source: '<a href="/safe" onclick="x()">link</a>',
			ast: ['"name":"onclick"'],
			html: ['onclick'],
		},
		{
			group: 'attributes',
			name: 'style and namespace channels',
			source: '<p style="color:red" xlink:href="#x" xmlns:xlink="urn:x" title="safe">text</p>',
			ast: ['"name":"style"', '"name":"xlink:href"', '"name":"xmlns:xlink"'],
			html: [' style=', 'xlink:', 'xmlns:'],
		},
		{
			group: 'attributes',
			name: 'hostile attribute names',
			source: '<p __proto__="x" constructor="y" on\0click="z">text</p>',
			ast: ['"name":"__proto__"', '"name":"constructor"', '"name":"on\uFFFDclick"'],
			html: ['__proto__', 'constructor', 'on\uFFFDclick'],
		},
		{
			group: 'attributes',
			name: 'duplicate href keeps the dangerous first value',
			source: '<a href="javascript:x" href="/safe">link</a>',
			ast: ['"name":"href"', 'javascript:'],
			html: ['href=', 'javascript:'],
		},
		{
			group: 'urls',
			name: 'decimal entity scheme',
			source: '<a href="&#106;avascript:x">link</a>',
			ast: ['javascript:'],
			html: ['javascript:'],
		},
		{
			group: 'urls',
			name: 'hexadecimal entity scheme',
			source: '<a href="&#x6A;avascript:x">link</a>',
			ast: ['javascript:'],
			html: ['javascript:'],
		},
		{
			group: 'urls',
			name: 'doubly encoded entity scheme',
			source: '<a href="&amp;#106;avascript:x">link</a>',
			ast: ['&#106;avascript:'],
			html: ['&amp;#106;avascript:'],
		},
		{
			group: 'urls',
			name: 'control-spliced scheme',
			source: '<a href="java\tscript:x">tab</a><a href="java\nscript:y">line</a>',
			ast: ['javascript:'],
			html: ['javascript:'],
		},
		{
			group: 'urls',
			name: 'data html scheme',
			source: '<a href="data:text/html,&lt;script&gt;x&lt;/script&gt;">link</a>',
			ast: ['data:text/html'],
			html: ['data:text/html'],
		},
		{
			group: 'urls',
			name: 'vbscript scheme',
			source: '<a href="vbscript:run">link</a>',
			ast: ['vbscript:'],
			html: ['vbscript:'],
		},
		{
			group: 'urls',
			name: 'file scheme',
			source: '<a href="file:///tmp/value">link</a>',
			ast: ['file:'],
			html: ['file:'],
		},
		{
			group: 'urls',
			name: 'control splitting a character reference',
			source: '<a href="&am\tp;x">link</a>',
			ast: ['\\t'],
			html: ['\t'],
		},
		{
			group: 'urls',
			name: 'control splitting a scheme reference',
			source: '<a href="javascript&\tcolon;alert(1)">link</a>',
			ast: ['javascript'],
			html: ['javascript'],
		},
		{
			group: 'urls',
			name: 'slash protocol-relative URL',
			source: '<a href="//evil.test/path">link</a>',
			ast: ['evil.test'],
			html: ['evil.test'],
		},
		{
			group: 'urls',
			name: 'backslash protocol-relative URL',
			source: '<a href="\\\\evil.test\\path">link</a>',
			ast: ['evil.test'],
			html: ['evil.test'],
		},
		{
			group: 'urls',
			name: 'mixed-slash protocol-relative URL',
			source: '<a href="/\\evil.test/path">link</a>',
			ast: ['evil.test'],
			html: ['evil.test'],
		},
		{
			group: 'elements',
			name: 'svg handler',
			source: '<svg onload="x()"><circle></circle></svg><p>safe</p>',
			ast: ['"name":"svg"', '"name":"onload"'],
			html: ['<svg', 'onload'],
		},
		{
			group: 'elements',
			name: 'svg script subtree',
			source: '<svg><script>alert(1)</script></svg><p>safe</p>',
			ast: ['"name":"svg"', '"name":"script"'],
			html: ['<svg', '<script'],
		},
		{
			group: 'elements',
			name: 'math link',
			source: '<math href="javascript:x"><mi>x</mi></math><p>safe</p>',
			ast: ['"name":"math"', 'javascript:'],
			html: ['<math', 'javascript:'],
		},
		{
			group: 'elements',
			name: 'iframe srcdoc',
			source: '<iframe srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"></iframe><p>safe</p>',
			ast: ['"name":"iframe"', '"name":"srcdoc"'],
			html: ['<iframe', 'srcdoc'],
		},
		{
			group: 'elements',
			name: 'object data',
			source: '<object data="https://evil.test/payload">fallback</object><p>safe</p>',
			ast: ['"name":"object"', '"name":"data"'],
			html: ['<object', ' data='],
		},
		{
			group: 'elements',
			name: 'embed source',
			source: '<embed src="https://evil.test/payload"><p>safe</p>',
			ast: ['"name":"embed"', '"name":"src"'],
			html: ['<embed', ' src='],
		},
		{
			group: 'elements',
			name: 'applet subtree',
			source: '<applet code="evil">fallback</applet><p>safe</p>',
			ast: ['"name":"applet"'],
			html: ['<applet'],
		},
		{
			group: 'elements',
			name: 'template script subtree',
			source: '<template><script>alert(1)</script></template><p>safe</p>',
			ast: ['"name":"template"', '"name":"script"'],
			html: ['<template', '<script'],
		},
		{
			group: 'elements',
			name: 'base URL mutation',
			source: '<base href="https://evil.test/"><p>safe</p>',
			ast: ['"name":"base"', 'evil.test'],
			html: ['<base', 'evil.test'],
		},
		{
			group: 'elements',
			name: 'form action',
			source: '<form action="javascript:x"><p>submit</p></form><p>safe</p>',
			ast: ['"name":"form"', 'javascript:'],
			html: ['<form', 'javascript:'],
		},
		...['noembed', 'noframes', 'plaintext', 'xmp'].map((name): HTMLSanitizerCase => ({
			group: 'elements',
			name: `${name} body read as raw text`,
			source: `<${name}><a title="</${name}><img src=x onerror=alert(1)>">r</a></${name}><p>safe</p>`,
			ast: [`"name":"${name}"`, 'onerror'],
			html: [`<${name}`, 'onerror'],
		})),
		{
			group: 'elements',
			name: 'title outside the allowlist',
			source: '<html><head><title>Weekly</title></head><body><p>B</p></body></html>',
			ast: ['"name":"title"', 'weekly'],
			html: ['<title', 'weekly'],
		},
		{
			group: 'recovery',
			name: 'raw close sequence in allowed text',
			source: '<p>&lt;/script&gt;<strong>safe</strong></p>',
			ast: ['"name":"script"'],
			html: ['</script>'],
		},
		{
			group: 'recovery',
			name: 'script-shaped textarea literal',
			source: '<textarea>&lt;script&gt;alert(1)&lt;/script&gt;</textarea><p>safe</p>',
			ast: ['"name":"textarea"', '<script>'],
			html: ['<textarea', '<script>'],
		},
		{
			group: 'recovery',
			name: 'unclosed script swallows the tail',
			source: '<p>before</p><script>alert(1)<p>swallowed tail</p>',
			ast: ['"name":"script"', 'swallowed tail'],
			html: ['<script', 'swallowed tail'],
		},
		{
			group: 'recovery',
			name: 'deep unsafe subtree',
			source: `${'<div>'.repeat(32)}<iframe src="/evil">bad</iframe>${'</div>'.repeat(32)}`,
			ast: ['"name":"iframe"', '"name":"src"'],
			html: ['<iframe', ' src='],
		},
		{
			group: 'recovery',
			name: 'unsafe subtree under implied-close recovery',
			source: '<ul><li>safe<script>bad</script><li>tail</ul>',
			ast: ['"name":"script"', '"value":"bad"'],
			html: ['<script', '>bad<'],
		},
		{
			group: 'recovery',
			name: 'unwrapped marquee exposing a block in a paragraph',
			source: '<p><marquee><div>x</div></marquee></p>',
			ast: ['"name":"marquee"'],
			html: ['<marquee'],
		},
		{
			group: 'recovery',
			name: 'unwrapped center between list items',
			source: '<ul><li>a<center><li>b</li></center></li></ul>',
			ast: ['"name":"center"'],
			html: ['<center'],
		},
		{
			group: 'recovery',
			name: 'nested html element in a paragraph',
			source: '<p>a<html><p>b</p></html></p>',
			ast: ['"name":"html"'],
			html: ['<html'],
		},
		{
			group: 'text',
			name: 'link-shaped literal text beside a real javascript link',
			source: '<p>[x](javascript:alert(1)) <a href="javascript:alert(2)">linked</a></p>',
			ast: ['"name":"href"'],
			html: ['href='],
		},
	]
}

/**
 * Builds encoded forms of every hard-banned URL scheme.
 *
 * @returns Direct, numeric, hexadecimal, and multiply encoded scheme values
 */
export function buildEncodedHTMLSchemeCorpus(): readonly string[] {
	const values: string[] = []
	for (const scheme of ['javascript', 'data', 'vbscript', 'file']) {
		const first = scheme.codePointAt(0)
		if (first === undefined) continue
		const rest = scheme.slice(1)
		const decimal = `&#${first};${rest}:payload`
		const hexadecimal = `&#x${first.toString(16)};${rest}:payload`
		values.push(
			`${scheme}:payload`,
			decimal,
			hexadecimal,
			`&amp;${decimal.slice(1)}`,
			`&amp;amp;${hexadecimal.slice(1)}`,
		)
	}
	return values
}

/** Describes one entity-obfuscated URL and the exact value the HTML security floor may retain. */
export interface HTMLEntityURLCase {
	/** The behavior-specific case name. */
	readonly name: string
	/** The URL before entity decoding. */
	readonly source: string
	/** The href value a parse and the floor retain; absence means the attribute is removed. */
	readonly value?: string
}

/**
 * Builds the entity-obfuscated URL corpus that exercises every reviewed scheme character.
 *
 * @returns Named controls, separators, nesting, mixed references, one allowed URL, and
 * every hard-banned scheme
 */
export function buildHTMLEntityURLCorpus(): readonly HTMLEntityURLCase[] {
	return [
		{ name: 'named colon', source: 'javascript&colon;alert(1)' },
		{ name: 'named tab', source: 'java&Tab;script&colon;x' },
		{ name: 'named newline', source: 'java&NewLine;script&colon;x' },
		{ name: 'named slashes', source: '&sol;&sol;host' },
		{ name: 'mixed named slashes', source: '&bsol;&sol;host' },
		{ name: 'double encoded colon', source: 'javascript&amp;colon;x' },
		{ name: 'mixed numeric and named', source: 'java&#115;cript&colon;x' },
		{
			name: 'allowed named HTTPS',
			source: 'https&colon;&sol;&sol;host',
			value: 'https://host',
		},
		{ name: 'named javascript', source: 'javascript&colon;payload' },
		{ name: 'named data', source: 'data&colon;payload' },
		{ name: 'named vbscript', source: 'vbscript&colon;payload' },
		{ name: 'named file', source: 'file&colon;&sol;&sol;&sol;tmp' },
	]
}

// ── URL-safety corpus ────────────────────────────────────────────────────────
//
// The floor `sanitizeURL` enforces, enumerated as data: judge a copy without codepoints ≤ U+0020
// and U+007F–U+009F, refuse any two-character protocol-relative prefix drawn from `/`
// and `\`, extract an ASCII scheme, enforce an allowlist, and keep relative / anchor /
// scheme-less values (guides/html.md § The sanitize floor states the rules this
// corpus pins). Every vector carries its disposition, so a reader can see the whole
// floor in one list instead of inferring it from scattered assertions, and one group's
// vectors can be extended without touching the assertions that consume them.
//
// `controls` / `case` / `relative` / `kept` / `schemes` are the floor itself. `entities`
// and `escaping` are the two rules that follow from WHERE this sanitizer sits: it runs on
// the AST, before `renderHTML` serializes, so it judges a value with its character references
// decoded and leaves a surviving value unescaped for the serializer. Both have
// named tests in helpers.test.ts. `verbatim` holds the values kept without the judged edits.

/** Describes one adversarial URL and the value this package's sanitizer may retain. */
export interface URLSafetyCase {
	/** The threat family, used to inventory corpus coverage. */
	readonly group: string
	/** The behavior-specific case name. */
	readonly name: string
	/** The raw URL handed to the sanitizer. */
	readonly source: string
	/** The retained value; absence means the URL is refused (dropped to `''`). */
	readonly value?: string
}

/**
 * Builds the URL-safety corpus for `sanitizeURL`, each vector carrying its disposition.
 *
 * @returns Control splices, case variance, protocol-relative forms, kept destinations,
 * refused schemes, entity obfuscation, unescaped survivors, and values kept as written
 */
export function buildURLSafetyCorpus(): readonly URLSafetyCase[] {
	return [
		// Controls and whitespace are stripped BEFORE the scheme is read, so a splice
		// cannot hide a scheme from the allowlist check.
		{ group: 'controls', name: 'tab-spliced scheme', source: 'java\tscript:alert(1)' },
		{ group: 'controls', name: 'newline-spliced scheme', source: 'java\nscript:alert(1)' },
		{ group: 'controls', name: 'CR-spliced scheme', source: 'java\rscript:alert(1)' },
		{ group: 'controls', name: 'DEL-spliced scheme', source: 'java\u007Fscript:alert(1)' },
		{ group: 'controls', name: 'NUL-spliced scheme', source: 'java\u0000script:alert(1)' },
		{ group: 'controls', name: 'C1-spliced scheme', source: 'java\u0085script:alert(1)' },
		{ group: 'controls', name: 'slash-spliced protocol-relative', source: '/\t/evil.dev' },
		{ group: 'controls', name: 'leading-space scheme', source: '  javascript:alert(1)' },
		{ group: 'controls', name: 'space-spliced protocol-relative', source: '/ /evil.dev' },
		{ group: 'controls', name: 'control reference alone', source: '&Tab;' },
		{ group: 'controls', name: 'C1 control alone', source: '\u0085' },
		{
			group: 'controls',
			name: 'control splitting a colon reference',
			source: 'javascript&\tcolon;alert(1)',
		},
		// The scheme comparison is case-insensitive in both directions: a dangerous
		// scheme cannot escape by case, and a safe one cannot be refused by it.
		{ group: 'case', name: 'mixed-case javascript', source: 'JaVaScRiPt:alert(1)' },
		{ group: 'case', name: 'mixed-case HTTPS', source: 'HtTpS://ok.dev', value: 'HtTpS://ok.dev' },
		// All four two-character protocol-relative prefixes inherit the embedding page's
		// scheme; a SINGLE leading `/` or `\` is same-origin relative and survives.
		{ group: 'relative', name: 'double slash', source: '//evil.dev' },
		{ group: 'relative', name: 'double backslash', source: '\\\\evil.dev' },
		{ group: 'relative', name: 'slash backslash', source: '/\\evil.dev' },
		{ group: 'relative', name: 'backslash slash', source: '\\/evil.dev' },
		{ group: 'relative', name: 'single backslash', source: '\\evil.dev', value: '\\evil.dev' },
		{ group: 'kept', name: 'absolute path', source: '/path', value: '/path' },
		{ group: 'kept', name: 'anchor', source: '#anchor', value: '#anchor' },
		{ group: 'kept', name: 'query', source: '?q=1', value: '?q=1' },
		{ group: 'kept', name: 'mailto', source: 'mailto:a@b.dev', value: 'mailto:a@b.dev' },
		{ group: 'kept', name: 'tel', source: 'tel:+15551234', value: 'tel:+15551234' },
		{ group: 'kept', name: 'https', source: 'https://ok.dev', value: 'https://ok.dev' },
		// An empty URL has nothing to refuse and nothing to keep.
		{ group: 'kept', name: 'empty', source: '', value: '' },
		{ group: 'schemes', name: 'javascript', source: 'javascript:alert(1)' },
		{ group: 'schemes', name: 'data', source: 'data:text/html,<script>' },
		{ group: 'schemes', name: 'file', source: 'file:///etc/passwd' },
		{ group: 'schemes', name: 'vbscript', source: 'vbscript:msgbox' },
		{ group: 'schemes', name: 'unlisted scheme', source: 'ftp://host' },
		// The entity-decode pass. A sanitized value here is re-serialized and can be
		// reparsed, and a hand-built AST can defer decoding to that later parse, so
		// character references are decoded to a bounded fixpoint BEFORE the scheme is read
		// and whatever decodes to a dangerous scheme is refused. An obfuscated ALLOWED
		// scheme survives as written.
		{ group: 'entities', name: 'decimal entity scheme', source: '&#106;avascript:x' },
		{
			group: 'entities',
			name: 'double-encoded decimal scheme',
			source: '&amp;#106;avascript:x',
		},
		{
			group: 'entities',
			name: 'unlisted scheme behind a colon reference',
			source: 'foo&colon;bar',
		},
		{
			group: 'entities',
			name: 'reference without its semicolon',
			source: '&#106avascript:x',
			value: '&#106avascript:x',
		},
		{ group: 'entities', name: 'hex entity scheme', source: '&#x6a;avascript:x' },
		{ group: 'entities', name: 'named colon', source: 'javascript&colon;x' },
		{ group: 'entities', name: 'double-encoded colon', source: 'javascript&amp;colon;x' },
		{ group: 'entities', name: 'entity protocol-relative', source: '&sol;&sol;evil.dev' },
		{
			group: 'entities',
			name: 'entity-obfuscated allowed scheme',
			source: 'https&colon;&sol;&sol;ok.dev',
			value: 'https&colon;&sol;&sol;ok.dev',
		},
		// Escaping position. These values are retained UNESCAPED, because `renderHTML`'s
		// serializer — not the sanitizer — encodes every attribute value on the way out.
		{
			group: 'escaping',
			name: 'ampersand in a kept URL',
			source: 'https://ok.dev/?a=1&b=2',
			value: 'https://ok.dev/?a=1&b=2',
		},
		{
			group: 'escaping',
			name: 'quote in a kept URL',
			source: 'https://ok.dev/"onmouseover=x',
			value: 'https://ok.dev/"onmouseover=x',
		},
		// A kept value loses only its edge C0 controls and spaces, its tabs, and its line breaks.
		{ group: 'verbatim', name: 'encoded ampersand', source: 'x?b&amp;c', value: 'x?b&amp;c' },
		{ group: 'verbatim', name: 'relative inner space', source: 'a b.png', value: 'a b.png' },
		{
			group: 'verbatim',
			name: 'absolute inner space',
			source: 'https://example.test/a b',
			value: 'https://example.test/a b',
		},
		{
			group: 'verbatim',
			name: 'named reference',
			source: '/search?q=a&copy;right',
			value: '/search?q=a&copy;right',
		},
		{ group: 'verbatim', name: 'numeric reference', source: '/a?x&#38;y', value: '/a?x&#38;y' },
		{
			group: 'verbatim',
			name: 'encoded scheme in a query',
			source: '?next=&#106;avascript:x',
			value: '?next=&#106;avascript:x',
		},
		{
			group: 'verbatim',
			name: 'mailto inner space',
			source: 'mailto:a@b.dev?subject=Hello world',
			value: 'mailto:a@b.dev?subject=Hello world',
		},
		{
			group: 'verbatim',
			name: 'tel inner spaces',
			source: 'tel:+1 555 1234',
			value: 'tel:+1 555 1234',
		},
		{ group: 'verbatim', name: 'inner C1 control', source: 'a\u0085b.png', value: 'a\u0085b.png' },
		{ group: 'verbatim', name: 'inner C0 control', source: 'a\u0001b.png', value: 'a\u0001b.png' },
		{ group: 'verbatim', name: 'inner NUL', source: 'a\0b', value: 'a\0b' },
		{ group: 'verbatim', name: 'leading C1 control', source: '\u0085/x', value: '\u0085/x' },
		{
			group: 'verbatim',
			name: 'control splitting a reference',
			source: '&am\tp;x',
			value: '&amp;x',
		},
		{
			group: 'verbatim',
			name: 'edge space and line feed',
			source: ' /docs/page\n',
			value: '/docs/page',
		},
		{ group: 'verbatim', name: 'edge C0 controls', source: '\u0001/x\u001f', value: '/x' },
		{ group: 'verbatim', name: 'inner tab', source: 'a\tb.png', value: 'ab.png' },
		{ group: 'verbatim', name: 'inner line feed', source: 'a\nb.png', value: 'ab.png' },
		{ group: 'verbatim', name: 'inner carriage return', source: 'a\rb.png', value: 'ab.png' },
	]
}

/**
 * Builds every string of up to 4 URL-significant tokens.
 *
 * @returns The strings, shortest first, the empty string included
 */
export function buildURLTokenCorpus(): readonly string[] {
	const tokens = [
		'&',
		'amp;',
		'#106;',
		'colon;',
		'sol;',
		'\t',
		'\n',
		'\u0001',
		'\u0085',
		' ',
		'/',
		'\\',
		'javascript',
		'https',
		':',
		'a',
	]
	return Array.from({ length: 4 })
		.reduce<ReadonlyArray<readonly string[]>>(
			(levels) => [
				...levels,
				(levels.at(-1) ?? []).flatMap((prefix) => tokens.map((token) => `${prefix}${token}`)),
			],
			[['']],
		)
		.flat()
}

/** Lists the URL-safety corpus's threat families, in corpus order. */
export const URL_SAFETY_GROUPS: readonly string[] = Object.freeze([
	'controls',
	'case',
	'relative',
	'kept',
	'schemes',
	'entities',
	'escaping',
	'verbatim',
])

/**
 * Builds a hand-authored document deeper than the parser permits.
 *
 * @param depth - The number of nested elements
 * @returns A deep document ending in one text node
 */
export function buildDeepHTMLDocument(depth: number): HTMLDocument {
	const node = Array.from({ length: Math.max(0, Math.ceil(depth)) }).reduce<HTMLNode>(
		(child) => ({ category: 'element', name: 'div', attributes: [], children: [child] }),
		{ category: 'text', value: 'leaf' },
	)
	return { category: 'document', children: [node] }
}

/**
 * Builds a hand-authored chain of nested elements around the given nodes.
 *
 * @param depth - The number of nested elements
 * @param tail - The children of the innermost element
 * @param name - The name of each chain element
 * @returns The document holding the chain
 */
export function buildNestedHTMLDocument(
	depth: number,
	tail: readonly HTMLNode[],
	name = 'div',
): HTMLDocument {
	return Array.from({ length: depth }).reduce<HTMLDocument>(
		(inner) => ({
			category: 'document',
			children: [{ category: 'element', name, attributes: [], children: inner.children }],
		}),
		{ category: 'document', children: tail },
	)
}

/**
 * Builds a chain of nested `div` elements whose level `n` holds the text `wn`.
 *
 * @param depth - The number of nested `div` elements
 * @param cyclic - If `true`, the innermost element also holds the outermost one
 * @returns The document holding the chain
 */
export function buildWordedHTMLDocument(depth: number, cyclic = false): HTMLDocument {
	const children: HTMLNode[] = [{ category: 'text', value: `w${depth}` }]
	const innermost: ElementNode = { category: 'element', name: 'div', attributes: [], children }
	const outermost = Array.from({ length: depth - 1 }).reduce<ElementNode>(
		(child, _, index) => ({
			category: 'element',
			name: 'div',
			attributes: [],
			children: [{ category: 'text', value: `w${depth - 1 - index}` }, child],
		}),
		innermost,
	)
	if (cyclic) children.push(outermost)
	return { category: 'document', children: [outermost] }
}

/**
 * Builds an element whose two child references both point back to the element.
 *
 * @param name - The element name
 * @returns A branching cyclic element graph
 */
export function buildBranchingHTMLElement(name: string): ElementNode {
	const children: HTMLNode[] = []
	const element: ElementNode = { category: 'element', name, attributes: [], children }
	children.push(element, element)
	return element
}

/**
 * Builds an acyclic diamond graph with two references to the preceding node at each level.
 *
 * @param depth - The number of shared element layers
 * @returns A document whose path count is exponential but whose node count is linear
 */
export function buildDiamondHTMLDocument(depth: number): HTMLDocument {
	const node = Array.from({ length: Math.max(0, Math.ceil(depth)) }).reduce<HTMLNode>(
		(child) => ({ category: 'element', name: 'span', attributes: [], children: [child, child] }),
		{ category: 'text', value: 'leaf' },
	)
	return { category: 'document', children: [node] }
}

/**
 * Builds many `pre` elements that share one comment-heavy non-code child.
 *
 * @param count - The number of `pre` elements and shared comments
 * @returns A linear-size graph that exposes repeated nested fallback walks
 */
export function buildSharedHTMLPreDocument(count: number): HTMLDocument {
	const length = Math.max(0, Math.ceil(count))
	const comments: HTMLNode[] = Array.from({ length }, (_, index) => ({
		category: 'comment',
		value: `comment-${index}`,
	}))
	const shared: ElementNode = {
		category: 'element',
		name: 'span',
		attributes: [],
		children: comments,
	}
	const children: HTMLNode[] = Array.from({ length }, () => ({
		category: 'element',
		name: 'pre',
		attributes: [],
		children: [shared],
	}))
	return { category: 'document', children }
}

/**
 * Builds one start tag containing many duplicate empty quoted attributes.
 *
 * @param count - The number of attributes
 * @returns A complete custom-element source
 */
export function buildHTMLAttributeInput(count: number): string {
	return `<x ${'a="" '.repeat(count)}></x>`
}

/**
 * Builds a mixed parser-pressure source spanning attributes, raw elements, and close soup.
 *
 * @param count - The size of each adversarial family
 * @returns One source whose total size grows linearly with count
 */
export function buildMixedHTMLInput(count: number): string {
	return (
		buildHTMLAttributeInput(count) +
		'<script></script>'.repeat(count) +
		'<x>'.repeat(count) +
		'</y>'.repeat(count)
	)
}

/**
 * Builds a deeply nested from-unknown element shape.
 *
 * @param depth - The number of nested element nodes
 * @returns A document-shaped unknown value
 */
export function buildDeepHTMLNode(depth: number): unknown {
	const node = Array.from({ length: Math.max(0, Math.ceil(depth)) }).reduce<unknown>(
		(child) => ({ category: 'element', name: 'div', attributes: [], children: [child] }),
		{ category: 'text', value: 'leaf' },
	)
	return { category: 'document', children: [node] }
}

/**
 * Builds a cyclic from-unknown element shape.
 *
 * @returns An element whose child points back to itself
 */
export function buildCyclicHTMLNode(): unknown {
	const children: unknown[] = []
	const node = { category: 'element', name: 'div', attributes: [], children }
	children.push(node)
	return node
}

/**
 * Throws from a hostile property getter.
 *
 * @returns Never
 */
export function throwHostileHTMLGetter(): never {
	throw new Error('hostile HTML getter')
}

/**
 * Builds a value whose discriminant getter throws.
 *
 * @returns The hostile from-unknown value
 */
export function buildHostileHTMLNode(): unknown {
	const node = {}
	Object.defineProperty(node, 'category', {
		enumerable: true,
		get: throwHostileHTMLGetter,
	})
	return node
}

/**
 * Builds a revoked proxy that throws on every structural read.
 *
 * @returns The revoked proxy
 */
export function buildRevokedHTMLNode(): unknown {
	const revocable = Proxy.revocable({}, {})
	revocable.revoke()
	return revocable.proxy
}

/**
 * Builds a prototype with a throwing inherited property.
 *
 * @returns The hostile prototype
 */
export function buildHostileHTMLPrototype(): object {
	const prototype = {}
	Object.defineProperty(prototype, 'poison', {
		enumerable: true,
		get: throwHostileHTMLGetter,
	})
	return prototype
}

/**
 * Builds a document whose `children` array replaces `Symbol.iterator` with one that yields its
 * entries in reverse, so a traversal that reads by index answers differently from one that
 * iterates.
 *
 * @returns A document whose root children iterate in reverse source order
 */
export function buildReversedHTMLDocument(): HTMLDocument {
	const children: HTMLNode[] = [
		{
			category: 'element',
			name: 'p',
			attributes: [],
			children: [{ category: 'text', value: 'a' }],
		},
		{ category: 'text', value: 'b' },
		{ category: 'comment', value: 'c' },
	]
	Object.defineProperty(children, Symbol.iterator, {
		value: () =>
			[...children.keys()]
				.reverse()
				.map((index) => children[index])
				.values(),
	})
	return { category: 'document', children }
}

/**
 * Builds a document whose root `children` array holds holes between its entries.
 *
 * @returns A document whose sparse children skip two positions
 */
export function buildSparseHTMLDocument(): HTMLDocument {
	const children: HTMLNode[] = []
	children[1] = { category: 'text', value: 'a' }
	children[3] = {
		category: 'element',
		name: 'b',
		attributes: [],
		children: [{ category: 'text', value: 'c' }],
	}
	children.length = 5
	return { category: 'document', children }
}

/**
 * Builds a document holding one element at two positions and one text node at two positions.
 *
 * @returns A document whose `i` element and `DONE` text each sit under two parents
 */
export function buildSharedHTMLDocument(): HTMLDocument {
	const text: HTMLNode = { category: 'text', value: 'DONE' }
	const element: ElementNode = {
		category: 'element',
		name: 'i',
		attributes: [],
		children: [{ category: 'text', value: 'mark' }],
	}
	const paragraphs = Array.from({ length: 2 }, (): HTMLNode => ({
		category: 'element',
		name: 'p',
		attributes: [],
		children: [text],
	}))
	return { category: 'document', children: [...paragraphs, element, element] }
}

/**
 * Builds the documents the spine oracles compare over: the roundtrip and sanitizer corpora,
 * and the branching, self-holding, shared-`pre`, shared, reversed-iterator, and sparse builders.
 *
 * @param deep - If `true`, the list keeps the documents that reach nesting level `MAX_DEPTH`; if
 * `false`, it holds only documents whose elements all sit above level `MAX_DEPTH`
 * @returns The documents, each in a fresh object graph
 */
export function buildHTMLSpineCorpus(deep: boolean): readonly HTMLDocument[] {
	const children: HTMLNode[] = []
	const self: ElementNode = { category: 'element', name: 'p', attributes: [], children }
	children.push(self)
	const documents: readonly HTMLDocument[] = [
		...buildHTMLRoundtripCorpus(),
		...buildHTMLSanitizerCorpus().map((entry) => parseDocument(entry.source)),
		{ category: 'document', children: [buildBranchingHTMLElement('div')] },
		{ category: 'document', children: [self] },
		buildSharedHTMLPreDocument(32),
		buildSharedHTMLDocument(),
		buildReversedHTMLDocument(),
		buildSparseHTMLDocument(),
	]
	return documents.filter(
		(document) =>
			deep ||
			foldBaselineNode(document, {
				document: (_node, levels) => Math.max(0, ...levels),
				element: (_node, levels) => 1 + Math.max(0, ...levels),
				text: () => 0,
				comment: () => 0,
				doctype: () => 0,
			}) < MAX_DEPTH,
	)
}

/**
 * Builds a handler table that logs each call and folds every node to a text that names its
 * category and its children's results.
 *
 * @param calls - The log each handler call appends its node and child results to
 * @returns A total handler table whose results expose the fold's shape
 */
export function buildRecordingHTMLHandlers(
	calls: Array<readonly [HTMLNode, readonly string[]]>,
): HTMLHandlerMap<string> {
	return {
		document: (node, children) => {
			calls.push([node, children])
			return `document(${children.join(',')})`
		},
		element: (node, children) => {
			calls.push([node, children])
			return `${node.name}(${children.join(',')})`
		},
		text: (node, children) => {
			calls.push([node, children])
			return `text:${node.value}`
		},
		comment: (node, children) => {
			calls.push([node, children])
			return `comment:${node.value}`
		},
		doctype: (node, children) => {
			calls.push([node, children])
			return `doctype:${node.name}`
		},
	}
}

/**
 * Builds a rewrite handler that logs each node and upper-cases every text node.
 *
 * @param calls - The log each handler call appends its node to
 * @returns A rewrite that replaces text and returns every other node unchanged
 */
export function buildRecordingHTMLRewrite(calls: HTMLNode[]): HTMLRewriteHandler {
	return (node) => {
		calls.push(node)
		return node.category === 'text' ? { category: 'text', value: node.value.toUpperCase() } : node
	}
}

/**
 * Builds a prune handler that logs each node, drops comments, unwraps `b`, `i`, and `span`,
 * and keeps every other node.
 *
 * @param calls - The log each handler call appends its node to
 * @returns A prune exercising the drop, unwrap, and keep arms
 */
export function buildRecordingHTMLPrune(calls: HTMLNode[]): HTMLPruneHandler {
	return (node) => {
		calls.push(node)
		if (node.category === 'comment') return []
		if (node.category === 'element' && ['b', 'i', 'span'].includes(node.name)) return node.children
		return [node]
	}
}

/**
 * Builds the nested-`div` source the D4 rows read: `depth` open `div` tags, then `tail`.
 *
 * @param depth - The number of nested `div` elements
 * @param tail - The source placed inside the innermost `div`
 * @returns The nested source, closed again
 */
export function buildNestedHTMLSource(depth: number, tail: string): string {
	return `${'<div>'.repeat(depth)}${tail}${'</div>'.repeat(depth)}`
}

/**
 * Serializes a node in the bec4eac form of `renderHTML`, the oracle its spine rewrite equals.
 *
 * @param node - The node or document to serialize
 * @returns The bec4eac serialization
 */
export function renderBaselineHTML(node: HTMLNode): string {
	const outcome = attempt(() => {
		const stack: Array<{
			readonly node: HTMLNode
			readonly depth: number
			readonly expanded: boolean
			readonly count: number
		}> = [{ node, depth: -1, expanded: false, count: 0 }]
		const values: string[] = []
		const visited = new WeakSet<object>()
		while (stack.length > 0) {
			const frame = stack.pop()
			if (frame === undefined) continue
			const current = frame.node
			if (!frame.expanded) {
				if (visited.has(current)) {
					stack.push({ ...frame, expanded: true, count: 0 })
					continue
				}
				visited.add(current)
				const children =
					frame.depth < MAX_DEPTH &&
					(current.category === 'document' ||
						(current.category === 'element' && !RAW_ELEMENTS.includes(current.name.toLowerCase())))
						? Iterator.from(current.children)
								.filter((child) => child !== undefined)
								.toArray()
						: []
				stack.push({ ...frame, expanded: true, count: children.length })
				const depth = current.category === 'document' ? 0 : frame.depth + 1
				const length = children.length
				for (const offset of Array.from({ length }).keys()) {
					const child = children[length - offset - 1]
					if (child !== undefined) stack.push({ node: child, depth, expanded: false, count: 0 })
				}
				continue
			}
			const children =
				frame.count === 0 ? [] : values.splice(values.length - frame.count, frame.count)
			const value = renderHTMLPart(current, children)
			if (stack.length === 0) return value
			values.push(value)
		}
		return ''
	})
	return outcome.success ? outcome.value : ''
}

/**
 * Renders one node in the bec4eac form of `renderHTMLPart`, the oracle its D1, D3, D7, and Q5
 * repair equals outside those rows.
 *
 * @param node - The node whose own markup to render
 * @param children - The rendered child values
 * @returns The bec4eac markup
 */
export function renderBaselineHTMLPart(node: HTMLNode, children: readonly string[]): string {
	switch (node.category) {
		case 'document':
			return children.join('')
		case 'text':
			return encodeText(node.value)
		case 'comment':
			return node.value.includes('-->') ||
				node.value.includes('--!>') ||
				node.value.startsWith('>') ||
				node.value.startsWith('->')
				? ''
				: `<!--${node.value}-->`
		case 'doctype': {
			const name = node.name.toLowerCase()
			if (!/^[a-z][a-z0-9:-]*$/.test(name)) return ''
			const publicSafe =
				node.public !== undefined && (!node.public.includes('"') || !node.public.includes("'"))
			const systemSafe =
				node.system !== undefined && (!node.system.includes('"') || !node.system.includes("'"))
			const identifiers: string[] = []
			if (publicSafe && node.public !== undefined) {
				const quote = node.public.includes('"') ? "'" : '"'
				identifiers.push(` PUBLIC ${quote}${node.public}${quote}`)
				if (systemSafe && node.system !== undefined) {
					const systemQuote = node.system.includes('"') ? "'" : '"'
					identifiers.push(` ${systemQuote}${node.system}${systemQuote}`)
				}
			} else if (systemSafe && node.system !== undefined) {
				const quote = node.system.includes('"') ? "'" : '"'
				identifiers.push(` SYSTEM ${quote}${node.system}${quote}`)
			}
			return `<!DOCTYPE ${name}${identifiers.join('')}>`
		}
		case 'element': {
			const name = node.name.toLowerCase()
			if (!/^[a-z][a-z0-9:-]*$/.test(name)) return children.join('')
			const attributes = Iterator.from(node.attributes)
				.map((attribute) => {
					const key = attribute.name.toLowerCase()
					if (key.length === 0 || /[\s=/"':<>]/.test(key)) return ''
					return attribute.value === undefined
						? ` ${key}`
						: ` ${key}="${encodeAttribute(attribute.value)}"`
				})
				.toArray()
				.join('')
			if (VOID_ELEMENTS.includes(name)) return `<${name}${attributes}>`
			if (RAW_ELEMENTS.includes(name)) {
				const body = Iterator.from(node.children)
					.filter((child): child is TextNode => child.category === 'text')
					.map((child) => child.value)
					.toArray()
					.join('')
				const lower = body.toLowerCase()
				const marker = `</${name}`
				const unsafe = Iterator.from(lower.matchAll(/</g)).some((match) => {
					if (!lower.startsWith(marker, match.index)) return false
					const boundary = lower[match.index + marker.length]
					return boundary === '>' || (boundary !== undefined && /\s/.test(boundary))
				})
				return `<${name}${attributes}>${unsafe ? '' : body}</${name}>`
			}
			return `<${name}${attributes}>${children.join('')}</${name}>`
		}
	}
}

/**
 * Projects a node in the bec4eac form of `renderText`, the oracle its Q5, D11, and P5 repair
 * equals outside those rows.
 *
 * @param node - The node or document to project
 * @returns The bec4eac plain text
 */
export function renderBaselineText(node: HTMLNode): string {
	const outcome = attempt(() => {
		const stack: Array<{
			readonly node: HTMLNode
			readonly depth: number
			readonly final: boolean
			readonly parent: ElementNode | undefined
			readonly table: ElementNode | undefined
			readonly preserved: boolean
		}> = [{ node, depth: -1, final: false, parent: undefined, table: undefined, preserved: false }]
		const segments: Array<{ readonly value: string; readonly mode: HTMLTextMode }> = []
		const visited = new WeakSet<object>()
		const tables = new WeakSet<object>()
		const rows = new WeakSet<object>()
		while (stack.length > 0) {
			const frame = stack.pop()
			if (frame === undefined) continue
			const current = frame.node
			if (frame.final) {
				if (current.category === 'element') {
					const name = current.name.toLowerCase()
					const tableRole = name === 'tr' || TABLE_CELL_ELEMENTS.includes(name)
					if (!tableRole && (BLOCK_ELEMENTS.includes(name) || name === 'br')) {
						segments.push({ value: '\n', mode: 'normal' })
					}
				}
				continue
			}
			if (visited.has(current)) continue
			visited.add(current)
			if (current.category === 'text') {
				const value = frame.preserved ? current.value : current.value.replace(/\s+/g, ' ')
				if (frame.preserved || value !== '') {
					segments.push({ value, mode: frame.preserved ? 'preserved' : 'normal' })
				}
				continue
			}
			if (current.category !== 'document' && current.category !== 'element') continue
			const name = current.category === 'element' ? current.name.toLowerCase() : undefined
			if (name !== undefined && RAW_ELEMENTS.includes(name)) continue
			const table = current.category === 'element' && name === 'table' ? current : frame.table
			const preserved = frame.preserved || name === 'pre'
			if (name === 'tr' && table !== undefined) {
				if (tables.has(table)) segments.push({ value: '\n', mode: 'row' })
				else tables.add(table)
			}
			if (
				name !== undefined &&
				TABLE_CELL_ELEMENTS.includes(name) &&
				frame.parent !== undefined &&
				frame.parent.name.toLowerCase() === 'tr'
			) {
				if (rows.has(frame.parent)) segments.push({ value: '\t', mode: 'cell' })
				else rows.add(frame.parent)
			}
			const boundary =
				name !== undefined &&
				name !== 'tr' &&
				!TABLE_CELL_ELEMENTS.includes(name) &&
				(BLOCK_ELEMENTS.includes(name) || name === 'br')
			if (boundary) segments.push({ value: '\n', mode: 'normal' })
			if (frame.depth >= MAX_DEPTH) continue
			stack.push({
				node: current,
				depth: frame.depth,
				final: true,
				parent: frame.parent,
				table,
				preserved: frame.preserved,
			})
			const depth = current.category === 'document' ? 0 : frame.depth + 1
			const length = current.children.length
			for (const offset of Array.from({ length }).keys()) {
				const child = current.children[length - offset - 1]
				if (child !== undefined) {
					stack.push({
						node: child,
						depth,
						final: false,
						parent: current.category === 'element' ? current : undefined,
						table,
						preserved,
					})
				}
			}
		}
		const starts = segments.flatMap((segment, index) =>
			segment.mode === 'normal' && segments[index - 1]?.mode === 'normal' ? [] : [index],
		)
		const grouped = starts.flatMap((start, index) => {
			const first = segments[start]
			if (first === undefined) return []
			const value = segments
				.slice(start, starts[index + 1])
				.map((segment) => segment.value)
				.join('')
			return [{ value, mode: first.mode }]
		})
		return grouped
			.map((segment, index) => {
				if (segment.mode !== 'normal') return segment.value
				const normalized = segment.value
					.replace(/[ \t]*\n[ \t]*/g, '\n')
					.replace(/\n+/g, '\n')
					.replace(/ +/g, ' ')
				const previous = grouped[index - 1]
				const following = grouped[index + 1]
				const text =
					index === 0 || previous?.mode === 'cell' || previous?.mode === 'row'
						? normalized.trimStart()
						: normalized
				return index === grouped.length - 1 ||
					following?.mode === 'cell' ||
					following?.mode === 'row'
					? text.trimEnd()
					: text
			})
			.join('')
	})
	return outcome.success ? outcome.value : ''
}

/**
 * Walks a node in the bec4eac form of `walkNodes`, the oracle its rewrite equals.
 *
 * @param node - The root node
 * @returns The bec4eac pre-order walk
 */
export function* walkBaselineNodes(node: HTMLNode): Generator<HTMLNode> {
	try {
		const stack: Array<{ readonly node: HTMLNode; readonly depth: number }> = [{ node, depth: -1 }]
		const visited = new WeakSet<object>()
		while (stack.length > 0) {
			const frame = stack.pop()
			if (frame === undefined) continue
			if (visited.has(frame.node)) continue
			visited.add(frame.node)
			yield frame.node
			if (
				frame.depth >= MAX_DEPTH ||
				(frame.node.category !== 'document' && frame.node.category !== 'element')
			) {
				continue
			}
			const depth = frame.node.category === 'document' ? 0 : frame.depth + 1
			const length = frame.node.children.length
			for (const offset of Array.from({ length }).keys()) {
				const child = frame.node.children[length - offset - 1]
				if (child !== undefined) stack.push({ node: child, depth })
			}
		}
	} catch {
		return
	}
}

/**
 * Folds a node in the bec4eac form of `foldNode`, the oracle its spine rewrite equals.
 *
 * @param node - The root node
 * @param handlers - One handler for every HTML node category
 * @returns The bec4eac folded value
 */
export function foldBaselineNode<T>(node: HTMLNode, handlers: HTMLHandlerMap<T>): T {
	const stack: Array<{
		readonly node: HTMLNode
		readonly depth: number
		readonly expanded: boolean
		readonly count: number
	}> = [{ node, depth: -1, expanded: false, count: 0 }]
	const values: T[] = []
	const visited = new WeakSet<object>()
	while (stack.length > 0) {
		const frame = stack.pop()
		if (frame === undefined) continue
		if (!frame.expanded) {
			if (visited.has(frame.node)) {
				stack.push({ ...frame, expanded: true, count: 0 })
				continue
			}
			visited.add(frame.node)
			const children =
				frame.depth < MAX_DEPTH &&
				(frame.node.category === 'document' || frame.node.category === 'element')
					? Iterator.from(frame.node.children)
							.filter((child) => child !== undefined)
							.toArray()
					: []
			stack.push({ ...frame, expanded: true, count: children.length })
			const depth = frame.node.category === 'document' ? 0 : frame.depth + 1
			const length = children.length
			for (const offset of Array.from({ length }).keys()) {
				const child = children[length - offset - 1]
				if (child !== undefined) stack.push({ node: child, depth, expanded: false, count: 0 })
			}
			continue
		}
		const children =
			frame.count === 0 ? [] : values.splice(values.length - frame.count, frame.count)
		const value =
			frame.node.category === 'document'
				? handlers.document(frame.node, children)
				: frame.node.category === 'element'
					? handlers.element(frame.node, children)
					: frame.node.category === 'text'
						? handlers.text(frame.node, children)
						: frame.node.category === 'comment'
							? handlers.comment(frame.node, children)
							: handlers.doctype(frame.node, children)
		if (stack.length === 0) return value
		values.push(value)
	}
	return handlers.document({ category: 'document', children: [] }, [])
}

/**
 * Rewrites a document in the bec4eac form of `rewriteDocument`, the oracle its spine rewrite
 * equals, with a leaf past the cap handed to the handler.
 *
 * @param document - The document to rewrite
 * @param rewrite - The bottom-up rewrite handler
 * @returns The bec4eac rewritten document and derivations
 */
export function rewriteBaselineDocument(
	document: HTMLDocument,
	rewrite: HTMLRewriteHandler,
): HTMLDerivation<HTMLDocument> {
	const origins: HTMLOrigin[] = []
	const outputs = new Map<HTMLNode, HTMLNode>()
	const outcome = attempt((): HTMLDerivation<HTMLDocument> => {
		const stack: Array<{
			readonly node: HTMLNode
			readonly depth: number
			readonly expanded: boolean
			readonly count: number
		}> = [{ node: document, depth: -1, expanded: false, count: 0 }]
		const values: HTMLNode[] = []
		const visited = new WeakSet<object>()
		while (stack.length > 0) {
			const frame = stack.pop()
			if (frame === undefined) continue
			const current = frame.node
			if (!frame.expanded) {
				if (visited.has(current)) {
					stack.push({ ...frame, expanded: true, count: 0 })
					continue
				}
				visited.add(current)
				if (current.category === 'element' && frame.depth >= MAX_DEPTH) {
					values.push(current)
					continue
				}
				const children =
					current.category === 'document' || current.category === 'element'
						? Iterator.from(current.children)
								.filter((child) => child !== undefined)
								.toArray()
						: []
				stack.push({ ...frame, expanded: true, count: children.length })
				const depth = current.category === 'document' ? 0 : frame.depth + 1
				const length = children.length
				for (const offset of Array.from({ length }).keys()) {
					const child = children[length - offset - 1]
					if (child !== undefined) stack.push({ node: child, depth, expanded: false, count: 0 })
				}
				continue
			}
			const children =
				frame.count === 0 ? [] : values.splice(values.length - frame.count, frame.count)
			const changed =
				(current.category === 'document' || current.category === 'element') &&
				(children.length !== current.children.length ||
					children.some((child, index) => child !== current.children[index]))
			const candidate: HTMLNode =
				changed && current.category === 'document'
					? { category: 'document', children }
					: changed && current.category === 'element'
						? { category: 'element', name: current.name, attributes: current.attributes, children }
						: current
			if (candidate !== current) origins.push([candidate, current])
			const rewritten = rewrite(candidate)
			const source = outputs.get(rewritten)
			if (source === undefined) outputs.set(rewritten, current)
			else if (source !== current) origins.push([rewritten, undefined])
			if (rewritten !== candidate) origins.push([rewritten, current])
			if (stack.length === 0) {
				return [
					rewritten.category === 'document'
						? rewritten
						: candidate.category === 'document'
							? candidate
							: document,
					resolveDerivations(origins),
				]
			}
			values.push(rewritten)
		}
		return [document, resolveDerivations(origins)]
	})
	return outcome.success ? outcome.value : [document, new Map()]
}

/**
 * Prunes a document in the bec4eac form of `pruneDocument`, the oracle its spine rewrite equals
 * outside the D4 rows.
 *
 * @param document - The document to rebuild
 * @param prune - The bottom-up handler mapping one node to the nodes that replace it
 * @returns The bec4eac rebuilt document and derivations
 */
export function pruneBaselineDocument(
	document: HTMLDocument,
	prune: HTMLPruneHandler,
): HTMLDerivation<HTMLDocument> {
	const origins: HTMLOrigin[] = []
	const outcome = attempt((): HTMLDerivation<HTMLDocument> => {
		const stack: Array<{
			readonly node: HTMLNode
			readonly depth: number
			readonly expanded: boolean
			readonly count: number
		}> = [{ node: document, depth: -1, expanded: false, count: 0 }]
		const results: Array<readonly HTMLNode[]> = []
		const visited = new WeakSet<object>()
		while (stack.length > 0) {
			const frame = stack.pop()
			if (frame === undefined) continue
			const current = frame.node
			if (!frame.expanded) {
				if (visited.has(current)) {
					stack.push({ ...frame, expanded: true, count: 0 })
					continue
				}
				visited.add(current)
				const children =
					frame.depth < MAX_DEPTH &&
					(current.category === 'document' || current.category === 'element')
						? Iterator.from(current.children)
								.filter((child) => child !== undefined)
								.toArray()
						: []
				stack.push({ ...frame, expanded: true, count: children.length })
				const depth = current.category === 'document' ? 0 : frame.depth + 1
				const length = children.length
				for (const offset of Array.from({ length }).keys()) {
					const child = children[length - offset - 1]
					if (child !== undefined) stack.push({ node: child, depth, expanded: false, count: 0 })
				}
				continue
			}
			const pruned =
				frame.count === 0 ? [] : results.splice(results.length - frame.count, frame.count)
			const children = Iterator.from(pruned)
				.flatMap((group) => Iterator.from(group))
				.toArray()
			const changed =
				(current.category === 'document' || current.category === 'element') &&
				(children.length !== current.children.length ||
					children.some((child, index) => child !== current.children[index]))
			const candidate: HTMLNode =
				changed && current.category === 'document'
					? { category: 'document', children }
					: changed && current.category === 'element'
						? { category: 'element', name: current.name, attributes: current.attributes, children }
						: current
			if (candidate !== current) origins.push([candidate, current])
			const replacements = prune(candidate)
			if (replacements.length === 1) {
				const replacement = replacements[0]
				const child =
					replacement !== undefined &&
					(candidate.category === 'document' || candidate.category === 'element') &&
					candidate.children.includes(replacement)
				if (replacement !== undefined && replacement !== candidate && !child) {
					origins.push([replacement, current])
				}
			}
			if (stack.length === 0) {
				const root = replacements[0]
				if (root !== undefined && root.category === 'document') {
					return [root, resolveDerivations(origins)]
				}
				const rest = Iterator.from(replacements)
					.filter((node) => node.category !== 'document')
					.toArray()
				return [{ category: 'document', children: rest }, resolveDerivations(origins)]
			}
			results.push(replacements)
		}
		return [{ category: 'document', children: [] }, resolveDerivations(origins)]
	})
	return outcome.success ? outcome.value : [{ category: 'document', children: [] }, new Map()]
}

/**
 * Joins adjacent text in the bec4eac form of `mergeText`, the oracle its rewrite deep-equals.
 *
 * @param children - The rebuilt sibling list
 * @returns A fresh list with adjacent text joined and empty text removed
 */
export function mergeBaselineText(children: readonly HTMLNode[]): readonly HTMLNode[] {
	const outcome = attempt((): readonly HTMLNode[] => {
		const nodes = Iterator.from(children)
			.filter(
				(child) => child !== undefined && (child.category !== 'text' || child.value.length > 0),
			)
			.toArray()
		const starts = nodes.flatMap((node, index) =>
			node.category === 'text' && nodes[index - 1]?.category === 'text' ? [] : [index],
		)
		return starts.flatMap((start, index): readonly HTMLNode[] => {
			const group = nodes.slice(start, starts[index + 1])
			const first = group[0]
			if (first === undefined) return []
			if (first.category !== 'text' || group.length === 1) return [first]
			return [
				{
					category: 'text',
					value: group.map((node) => (node.category === 'text' ? node.value : '')).join(''),
				},
			]
		})
	})
	return outcome.success ? outcome.value : children
}

/**
 * Collapses text whitespace in the bec4eac form of `collapseText`, the oracle its rewrite
 * deep-equals.
 *
 * @param children - The sibling list whose text children are collapsed
 * @returns A fresh collapsed list and its derivations
 */
export function collapseBaselineText(
	children: readonly HTMLNode[],
): HTMLDerivation<readonly HTMLNode[]> {
	const outcome = attempt((): HTMLDerivation<readonly HTMLNode[]> => {
		const entries = Iterator.from(children)
			.filter((child) => child !== undefined)
			.map((child): readonly [HTMLNode, HTMLNode | undefined] =>
				child.category === 'text'
					? [{ category: 'text', value: child.value.replace(/\s+/g, ' ') }, child]
					: [child, undefined],
			)
			.toArray()
		return [
			entries.map(([node]) => node),
			new Map(entries.filter(([, source]) => source !== undefined)),
		]
	})
	return outcome.success ? outcome.value : [children, new Map()]
}

/**
 * Re-roots a document in the bec4eac form of `extractRegion`, the oracle its one-walk rewrite
 * equals.
 *
 * @param document - The document to re-root
 * @param names - The candidate region element names, most specific first
 * @returns The bec4eac re-rooted document and derivations
 */
export function extractBaselineRegion(
	document: HTMLDocument,
	names: readonly string[],
): HTMLDerivation<HTMLDocument> {
	const outcome = attempt((): HTMLDerivation<HTMLDocument> => {
		for (const name of names) {
			const expected = name.toLowerCase()
			const matches = walkBaselineNodes(document)
				.filter(
					(node): node is ElementNode =>
						node.category === 'element' && node.name.toLowerCase() === expected,
				)
				.take(2)
				.toArray()
			const region = matches[0]
			if (matches.length === 1 && region !== undefined) {
				const rooted: HTMLDocument = { category: 'document', children: region.children }
				return [rooted, new Map([[rooted, region]])]
			}
		}
		return [document, new Map()]
	})
	return outcome.success ? outcome.value : [document, new Map()]
}

// ── HTML engine oracle (bec4eac) ─────────────────────────────────────────────

/** Lists the bec4eac `UNSAFE_ELEMENTS`, which lack `noembed`, `noframes`, `plaintext`, and `xmp`. */
export const BASELINE_UNSAFE_ELEMENTS: readonly string[] = Object.freeze([
	'applet',
	'base',
	'button',
	'dialog',
	'embed',
	'form',
	'frame',
	'frameset',
	'iframe',
	'input',
	'link',
	'math',
	'meta',
	'noscript',
	'object',
	'option',
	'script',
	'select',
	'style',
	'svg',
	'template',
	'textarea',
])

/** Describes a bec4eac `HTML` handle: its document and the span it resolved for each node. */
export interface HTMLBaselineHandle {
	/** Holds the handle's document. */
	readonly document: HTMLDocument
	/** Holds the span of every node the handle resolved when it was derived. */
	readonly spans: ReadonlyMap<HTMLNode, HTMLSpan>
}

/**
 * Sanitizes a URL in the bec4eac form of `sanitizeURL`: a decode fixpoint, then one strip.
 *
 * @param value - The source URL
 * @param schemes - The allowed lowercase absolute schemes
 * @returns The bec4eac decoded, control-free URL, or `''`
 */
export function sanitizeBaselineURL(
	value: string,
	schemes: ReadonlySet<string> | readonly string[],
): string {
	const outcome = attempt(() => {
		const initial = { value, stable: false }
		const passes = Array.from({ length: 8 }).reduce<typeof initial>((state) => {
			if (state.stable) return state
			const decoded = decodeEntities(state.value)
			return { value: decoded, stable: decoded === state.value }
		}, initial)
		if (!passes.stable && decodeEntities(passes.value) !== passes.value) return ''
		const cleaned = Iterator.from(passes.value)
			.filter((character) => {
				const point = character.codePointAt(0)
				return point !== undefined && point > 0x20 && !(point >= 0x7f && point <= 0x9f)
			})
			.toArray()
			.join('')
		const first = cleaned[0]
		const second = cleaned[1]
		if ((first === '/' || first === '\\') && (second === '/' || second === '\\')) return ''
		const match = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(cleaned)
		if (match === null) return cleaned
		const scheme = (match[1] ?? '').toLowerCase()
		const allowed = new Set(schemes).has(scheme)
		const refused = ['javascript', 'data', 'vbscript', 'file'].includes(scheme)
		return refused || !allowed ? '' : cleaned
	})
	return outcome.success ? outcome.value : ''
}

/**
 * Filters attributes in the bec4eac form of `sanitizeAttributes`, which folds names with
 * `toLowerCase`.
 *
 * @param node - The element whose attributes are filtered
 * @param attributes - The allowed lowercase attribute names
 * @param schemes - The allowed lowercase absolute URL schemes
 * @returns The bec4eac kept attributes, in source order
 */
export function sanitizeBaselineAttributes(
	node: ElementNode,
	attributes: ReadonlySet<string>,
	schemes: ReadonlySet<string>,
): readonly HTMLAttribute[] {
	const names = node.attributes.map((attribute) => attribute.name.toLowerCase())
	return node.attributes.flatMap((attribute, index): readonly HTMLAttribute[] => {
		const name = names[index] ?? ''
		if (names.indexOf(name) !== index) return []
		if (
			name.length === 0 ||
			/[\s"'/:<=>]/.test(name) ||
			name.startsWith('on') ||
			name === 'style' ||
			name === 'srcdoc' ||
			name === 'xmlns' ||
			!attributes.has(name)
		) {
			return []
		}
		if (name === 'align') {
			const value = attribute.value?.trim().toLowerCase()
			return value !== undefined &&
				TABLE_CELL_ELEMENTS.includes(node.name.toLowerCase()) &&
				TABLE_ALIGNMENTS.includes(value)
				? [{ name, value }]
				: []
		}
		if (!URL_ATTRIBUTES.includes(name)) {
			return [attribute.value === undefined ? { name } : { name, value: attribute.value }]
		}
		const url = sanitizeBaselineURL(attribute.value ?? '', schemes)
		return url.length > 0 ? [{ name, value: url }] : []
	})
}

/**
 * Derives a handle in the bec4eac form of `HTML#derive`, resolving every node's span at once.
 *
 * @param parent - The handle the stage starts from
 * @param document - The stage's document
 * @param derivations - The stage's derivations
 * @returns The derived handle with every span resolved
 */
export function deriveBaselineHandle(
	parent: HTMLBaselineHandle,
	document: HTMLDocument,
	derivations: ReadonlyMap<HTMLNode, HTMLNode | undefined>,
): HTMLBaselineHandle {
	const spans = new Map<HTMLNode, HTMLSpan>()
	for (const node of walkNodes(document)) {
		const source = derivations.has(node) ? derivations.get(node) : node
		const span = traceBaselineSpan(parent.spans, source, derivations, new Set())
		if (span !== undefined) spans.set(node, span)
	}
	return { document, spans }
}

/**
 * Traces one source in the bec4eac form of `HTML#traceSpan`.
 *
 * @param spans - The parent handle's spans
 * @param source - The node to trace
 * @param derivations - The stage's derivations
 * @param visited - The sources the trace has read
 * @returns The first span on the chain, or `undefined`
 */
export function traceBaselineSpan(
	spans: ReadonlyMap<HTMLNode, HTMLSpan>,
	source: HTMLNode | undefined,
	derivations: ReadonlyMap<HTMLNode, HTMLNode | undefined>,
	visited: Set<HTMLNode>,
): HTMLSpan | undefined {
	if (source === undefined || visited.has(source)) return undefined
	visited.add(source)
	return (
		spans.get(source) ?? traceBaselineSpan(spans, derivations.get(source), derivations, visited)
	)
}

/**
 * Parses a source into a handle carrying its parse spans, the oracle's root.
 *
 * @param source - The HTML source
 * @returns The handle
 */
export function parseBaselineHandle(source: string): HTMLBaselineHandle {
	const [document, spans] = parseProvenance(source)
	return { document, spans }
}

/**
 * Sanitizes a handle in the bec4eac form of `HTML.sanitize`, the oracle U4's engines equal
 * outside the D2, D7, D8, and Q3 inputs.
 *
 * @param handle - The handle to sanitize
 * @param options - The sanitize allowlists and comment policy
 * @returns The bec4eac sanitized handle
 */
export function sanitizeBaselineHTML(
	handle: HTMLBaselineHandle,
	options?: HTMLSanitizeOptions,
): HTMLBaselineHandle {
	const elements = new Set(options?.elements ?? SAFE_ELEMENTS)
	const attributes = new Set(options?.attributes ?? SAFE_ATTRIBUTES)
	const schemes = new Set(options?.schemes ?? SAFE_URL_SCHEMES)
	const comments = options?.comments ?? false
	const [document, derivations] = pruneDocument(handle.document, (node): readonly HTMLNode[] => {
		if (node.category === 'document') {
			return [{ category: 'document', children: mergeText(node.children) }]
		}
		if (node.category === 'comment') {
			if (!comments) return []
			const normalized = parseDocument(renderHTML(node)).children[0]
			return normalized?.category === 'comment' ? [normalized] : []
		}
		if (node.category === 'doctype') {
			const normalized = parseDocument(renderHTML(node)).children[0]
			return normalized?.category === 'doctype' ? [normalized] : []
		}
		if (node.category !== 'element') return [node]
		const name = node.name.toLowerCase()
		if (BASELINE_UNSAFE_ELEMENTS.includes(name)) return []
		if (!elements.has(name)) return node.children
		return [
			{
				category: 'element',
				name,
				attributes: sanitizeBaselineAttributes(node, attributes, schemes),
				children: VOID_ELEMENTS.includes(name) ? [] : mergeText(node.children),
			},
		]
	})
	return deriveBaselineHandle(handle, document, derivations)
}

/**
 * Distills a handle in the bec4eac form of `HTML.distill`, the oracle U4's engines equal
 * outside the D2, D5, D6, D7, D8, Q3, and audit question 3 and 4 inputs.
 *
 * @param handle - The handle to distill
 * @param options - The base URL and the content and boilerplate element sets
 * @returns The bec4eac distilled handle
 */
export function distillBaselineHTML(
	handle: HTMLBaselineHandle,
	options?: HTMLDistillOptions,
): HTMLBaselineHandle {
	const boilerplate = new Set(options?.boilerplate ?? BOILERPLATE_ELEMENTS)
	const elements = new Set(options?.elements ?? CONTENT_ELEMENTS)
	const base = options?.base
	const [visibleDocument, visibleDerivations] = pruneDocument(
		handle.document,
		(node): readonly HTMLNode[] => {
			if (node.category === 'document') {
				return [{ category: 'document', children: mergeText(node.children) }]
			}
			if (node.category !== 'element') return [node]
			if (boilerplate.has(node.name.toLowerCase())) return []
			if (findAttribute(node, 'hidden') !== undefined) return []
			if (findAttribute(node, 'aria-hidden')?.trim().toLowerCase() === 'true') return []
			return [
				{
					category: 'element',
					name: node.name,
					attributes: node.attributes,
					children: mergeText(node.children),
				},
			]
		},
	)
	const clean = sanitizeBaselineHTML(
		deriveBaselineHandle(handle, visibleDocument, visibleDerivations),
	)
	const [rootedDocument, regionDerivations] = extractRegion(clean.document, REGION_ELEMENTS)
	const rooted = deriveBaselineHandle(clean, rootedDocument, regionDerivations)
	const origins: HTMLOrigin[] = []
	const [contentDocument, contentDerivations] = pruneDocument(
		rooted.document,
		(node): readonly HTMLNode[] => {
			if (node.category === 'document') {
				const [children, collapsed] = collapseText(mergeText(node.children))
				origins.push(...collapsed)
				return [{ category: 'document', children }]
			}
			if (node.category === 'text') return [node]
			if (node.category !== 'element') return []
			const name = node.name.toLowerCase()
			if (!elements.has(name)) return node.children
			const merged = mergeText(node.children)
			const [content, collapsed] =
				name === 'pre' || name === 'code' ? [merged, new Map()] : collapseText(merged)
			origins.push(...collapsed)
			const childless = VOID_ELEMENTS.includes(name)
			const kept: ElementNode = {
				category: 'element',
				name,
				attributes: base === undefined ? node.attributes : resolveAttributes(node, base),
				children: childless ? [] : content,
			}
			if (!childless && matchesEmptyElement(kept)) return []
			const only = content[0]
			return content.length === 1 &&
				node.attributes.length === 0 &&
				only?.category === 'element' &&
				only.name === name
				? [only]
				: [kept]
		},
	)
	const derivations = resolveDerivations([...contentDerivations, ...new Map(origins)])
	return deriveBaselineHandle(rooted, contentDocument, derivations)
}

/**
 * Reads the span of every node of a document in walk order, the positional form two
 * structurally equal documents compare by.
 *
 * @param document - The document to walk
 * @param span - Reads one node's span
 * @returns The spans in walk order, `undefined` where a node has none
 */
export function readHTMLSpans(
	document: HTMLDocument,
	span: (node: HTMLNode) => HTMLSpan | undefined,
): ReadonlyArray<HTMLSpan | undefined> {
	return walkNodes(document)
		.map((node) => span(node))
		.toArray()
}

/**
 * Joins a unit at successive indexes until the text reaches about the requested size.
 *
 * @param unit - Writes the unit at an index
 * @param chars - The size to reach
 * @returns The joined units
 */
export function repeatHTMLUnit(unit: (index: number) => string, chars: number): string {
	return Array.from({ length: Math.ceil(chars / unit(0).length) }, (_, index) => unit(index)).join(
		'',
	)
}

/**
 * Builds the ten census shapes of the performance bar, each about the requested size.
 *
 * @param chars - The size each shape repeats its unit to reach
 * @returns Each shape's name and source, in the bar's order
 */
export function buildHTMLCensusSources(
	chars: number,
): ReadonlyArray<readonly [name: string, source: string]> {
	const depth = Math.floor(chars / 22)
	const newsletter = repeatHTMLUnit(
		(index) =>
			`<table role="presentation" width="600" style="border:0"><tr><td align="left"><img src="cid:image${index}@example.test" alt="Banner ${index}"><h2>Story ${index}</h2><p>Figures for region ${index} rose by <strong>${index % 9}%</strong>; see the <a href="https://example.test/r/${index}">report</a>.</p></td></tr></table>\n`,
		chars,
	)
	const article = repeatHTMLUnit(
		(index) =>
			`<h2 id="s${index}">Section ${index}</h2><p>The meeting on item ${index} agreed the <em>draft</em> and the <a href="/notes/${index}">notes</a>.</p><ul><li>Owner ${index}</li><li>Due ${index % 28}</li></ul><pre><code class="language-ts">const total = ${index} + 1\n</code></pre>\n`,
		chars,
	)
	return [
		[
			'newsletter',
			`<!DOCTYPE html><html><head><style>p{margin:0}</style></head><body>${newsletter}</body></html>`,
		],
		['article', `<main><article>${article}</article></main>`],
		[
			'entities',
			repeatHTMLUnit(
				(index) =>
					`<p>Caf&eacute; &amp; cr&egrave;me &#x2014; &#8364;${index} &nbsp;&lt;tag&gt; &copy; &notin; &quot;q&quot;</p>`,
				chars,
			),
		],
		[
			'attributes',
			repeatHTMLUnit(
				(index) =>
					`<div id="d${index}" class="card card-${index % 7} shadow" data-index="${index}" title="Card ${index}" lang="en" dir="ltr" aria-label="Card ${index}" hidden="">x</div>`,
				chars,
			),
		],
		['nesting', `${'<div><span>'.repeat(depth)}deep${'</span></div>'.repeat(depth)}`],
		[
			'unclosed',
			`<ul>${repeatHTMLUnit((index) => `<li>Item ${index}<p>Para ${index}`, chars)}</ul>`,
		],
		['formatting', repeatHTMLUnit((index) => `<b>bold ${index} <i>italic `, chars)],
		[
			'raw',
			`<script>${repeatHTMLUnit((index) => `var value${index} = "<div>" + ${index};\n`, chars)}</script><style>.c0{color:red}\n</style>`,
		],
		['comments', repeatHTMLUnit((index) => `<!-- note ${index} --><p>${index}</p>`, chars)],
		['text', `<p>${repeatHTMLUnit((index) => `word${index} `, chars)}</p>`],
	]
}

/**
 * Builds a document whose text nodes log every `category` read, so a test observes when a
 * handle walks them.
 *
 * @param source - The HTML source whose text nodes are wrapped
 * @returns The document and the log each wrapped `category` read appends its node to
 */
export function buildCountedHTMLDocument(source: string): {
	readonly document: HTMLDocument
	readonly reads: readonly HTMLNode[]
} {
	const reads: HTMLNode[] = []
	const [document] = rewriteDocument(parseDocument(source), (node): HTMLNode => {
		if (node.category !== 'text') return node
		const counted: TextNode = { category: 'text', value: node.value }
		Object.defineProperty(counted, 'category', {
			enumerable: true,
			get(): 'text' {
				reads.push(counted)
				return 'text'
			},
		})
		return counted
	})
	return { document, reads }
}

/**
 * Collects decoded text content from a document without recursion.
 *
 * @param document - The document to traverse
 * @returns Concatenated text-node values in source order
 */
export function extractHTMLText(document: HTMLDocument): string {
	const pending: HTMLNode[] = [...document.children].reverse()
	const text: string[] = []
	while (pending.length > 0) {
		const node = pending.pop()
		if (node === undefined) continue
		if (node.category === 'text') {
			text.push(node.value)
			continue
		}
		if (node.category !== 'document' && node.category !== 'element') continue
		const length = node.children.length
		for (const offset of Array.from({ length }).keys()) {
			const child = node.children[length - offset - 1]
			if (child !== undefined) pending.push(child)
		}
	}
	return text.join('')
}

/**
 * Detects whether any sibling list contains adjacent text nodes.
 *
 * @param document - The document to inspect
 * @returns `true` when the parser normalization invariant is violated
 */
export function hasAdjacentHTMLText(document: HTMLDocument): boolean {
	const pending: HTMLNode[] = [document]
	while (pending.length > 0) {
		const node = pending.pop()
		if (node === undefined || (node.category !== 'document' && node.category !== 'element')) {
			continue
		}
		const siblings = Iterator.from(node.children).reduce<readonly HTMLNode[]>((previous, child) => {
			if (previous.length > 1) return previous
			if (previous[0]?.category === 'text' && child.category === 'text') {
				return [previous[0], child]
			}
			pending.push(child)
			return [child]
		}, [])
		if (siblings.length > 1) return true
	}
	return false
}

/**
 * Measures the greatest element nesting depth in a document.
 *
 * @param document - The document to traverse
 * @returns The maximum element depth below the root
 */
export function measureHTMLDepth(document: HTMLDocument): number {
	const pending: Array<{ readonly node: HTMLNode; readonly depth: number }> = []
	for (const child of document.children) pending.push({ node: child, depth: 0 })
	const depths: number[] = []
	while (pending.length > 0) {
		const entry = pending.pop()
		if (entry === undefined) continue
		const depth = entry.node.category === 'element' ? entry.depth + 1 : entry.depth
		depths.push(depth)
		if (entry.node.category !== 'document' && entry.node.category !== 'element') continue
		for (const child of entry.node.children) pending.push({ node: child, depth })
	}
	return depths.reduce((maximum, depth) => Math.max(maximum, depth), 0)
}

/** Collects comment values that violate HTML comment boundary invariants. */
export function collectUnsafeCommentValues(document: HTMLDocument): readonly string[] {
	const violations: string[] = []
	for (const node of walkNodes(document)) {
		if (
			node.category === 'comment' &&
			(node.value.startsWith('>') ||
				node.value.startsWith('->') ||
				node.value.includes('-->') ||
				node.value.includes('--!>'))
		) {
			violations.push(node.value)
		}
	}
	return violations
}

/** Audits every source in a corpus for comment invariants and canonical roundtrip equality. */
export function auditCommentCorpus(sources: readonly string[]): {
	readonly invariantFailures: readonly string[]
	readonly roundtripFailures: readonly string[]
} {
	const invariantFailures: string[] = []
	const roundtripFailures: string[] = []
	for (const source of sources) {
		const document = parseDocument(source)
		for (const value of collectUnsafeCommentValues(document)) {
			invariantFailures.push(`${source}: ${value}`)
		}
		const reparsed = parseDocument(renderHTML(document))
		if (JSON.stringify(reparsed) !== JSON.stringify(document)) roundtripFailures.push(source)
	}
	return { invariantFailures, roundtripFailures }
}

/** Attempts to weaken the exported sanitizer policy collections in place. */
export function mutateHTMLPolicyCollections(): void {
	const deleteUnsafe = Reflect.get(UNSAFE_ELEMENTS, 'delete')
	const deleteURL = Reflect.get(URL_ATTRIBUTES, 'delete')
	const addElement = Reflect.get(SAFE_ELEMENTS, 'add')
	const addScheme = Reflect.get(SAFE_URL_SCHEMES, 'add')
	if (typeof deleteUnsafe === 'function') {
		Reflect.apply(deleteUnsafe, UNSAFE_ELEMENTS, ['script'])
	} else {
		const index = Reflect.apply(Array.prototype.indexOf, UNSAFE_ELEMENTS, ['script'])
		if (typeof index === 'number' && index >= 0) {
			Reflect.deleteProperty(UNSAFE_ELEMENTS, String(index))
		}
	}
	if (typeof deleteURL === 'function') {
		Reflect.apply(deleteURL, URL_ATTRIBUTES, ['href'])
	} else {
		const index = Reflect.apply(Array.prototype.indexOf, URL_ATTRIBUTES, ['href'])
		if (typeof index === 'number' && index >= 0) {
			Reflect.deleteProperty(URL_ATTRIBUTES, String(index))
		}
	}
	if (typeof addElement === 'function') Reflect.apply(addElement, SAFE_ELEMENTS, ['script'])
	if (typeof addScheme === 'function') {
		Reflect.apply(addScheme, SAFE_URL_SCHEMES, ['javascript'])
	}
}

/** Restores any mutations applied by {@link mutateHTMLPolicyCollections}. */
export function restoreHTMLPolicyCollections(): void {
	const addUnsafe = Reflect.get(UNSAFE_ELEMENTS, 'add')
	const addURL = Reflect.get(URL_ATTRIBUTES, 'add')
	const deleteElement = Reflect.get(SAFE_ELEMENTS, 'delete')
	const deleteScheme = Reflect.get(SAFE_URL_SCHEMES, 'delete')
	if (typeof addUnsafe === 'function') Reflect.apply(addUnsafe, UNSAFE_ELEMENTS, ['script'])
	if (typeof addURL === 'function') Reflect.apply(addURL, URL_ATTRIBUTES, ['href'])
	if (typeof deleteElement === 'function') {
		Reflect.apply(deleteElement, SAFE_ELEMENTS, ['script'])
	}
	if (typeof deleteScheme === 'function') {
		Reflect.apply(deleteScheme, SAFE_URL_SCHEMES, ['javascript'])
	}
}

/** Collects sorted distinct non-document node categories across a corpus. */
export function collectDocumentCategories(corpus: readonly HTMLDocument[]): readonly string[] {
	const categories = new Set<string>()
	for (const document of corpus) {
		const pending: HTMLNode[] = [...document.children]
		while (pending.length > 0) {
			const node = pending.pop()
			if (node === undefined) continue
			categories.add(node.category)
			if (node.category === 'element') pending.push(...node.children)
		}
	}
	return [...categories].sort()
}

/** Collects contiguous group headers in first-appearance order. */
export function collectContiguousGroups<T extends { readonly group: string }>(
	corpus: readonly T[],
): readonly string[] {
	const groups: string[] = []
	for (const threat of corpus) {
		if (groups.at(-1) !== threat.group) groups.push(threat.group)
	}
	return groups
}

/** Evaluates iterating a hostile allowlist and summarizes the result or error. */
export function readHostileAllowlistOutcome(allowlist: Iterable<string>): string {
	try {
		const members = [...allowlist]
		return `iterated ${members.length}`
	} catch (error) {
		if (error instanceof TypeError) return 'TypeError'
		if (error instanceof Error) return error.message
		return 'unknown'
	}
}

/** Counts distinct reachable child nodes in a DAG-shaped HTML document. */
export function countReachableHTMLNodes(document: HTMLDocument): number {
	const visited = new Set<HTMLNode>()
	const pending: HTMLNode[] = [...document.children]
	while (pending.length > 0) {
		const node = pending.pop()
		if (node === undefined || visited.has(node)) continue
		visited.add(node)
		if (node.category === 'element') pending.push(...node.children)
	}
	return visited.size
}

// ── normalizeSource oracle (bec4eac) ─────────────────────────────────────────

/** Reproduces the bec4eac `normalizeSource`, which returns a dense boundary-to-offset map. */
export function normalizeSourceOracle(html: string): readonly [string, readonly number[]] {
	const segments = [...html.matchAll(/\r\n|[\s\S]/g)].map((match) => {
		const newline = match[0] === '\r\n' || match[0] === '\r'
		return {
			value: newline ? '\n' : match[0] === '\0' ? String.fromCodePoint(0xfffd) : match[0],
			end: match.index + match[0].length,
		}
	})
	return [
		segments.map((segment) => segment.value).join(''),
		[0, ...segments.map((segment) => segment.end)],
	]
}

// ── projectSpan oracle (bec4eac) ─────────────────────────────────────────────

/** Reproduces the bec4eac `projectSpan` over a dense boundary map. */
export function projectSpanOracle(
	offsets: readonly number[],
	start: number,
	end: number,
): HTMLSpan | undefined {
	const originalStart = offsets[start]
	const originalEnd = offsets[end]
	return originalStart === undefined || originalEnd === undefined
		? undefined
		: { start: originalStart, end: originalEnd }
}

// ── lowercaseASCII oracle (bec4eac) ──────────────────────────────────────────

/** Reproduces the bec4eac `lowercaseASCII`, one callback per uppercase character. */
export function lowercaseASCIIOracle(value: string): string {
	return value.replace(/[A-Z]/g, (character) => character.toLowerCase())
}

// ── scanHTMLIndex oracle (bec4eac) ───────────────────────────────────────────

/** Reproduces the bec4eac `scanHTMLIndex` bisection. */
export function scanHTMLIndexOracle(
	start: number,
	end: number,
	accept: (index: number) => boolean,
): number {
	if (!(start < end)) return start
	if (end - start <= 1) return accept(start) ? start + 1 : start
	const middle = start + Math.ceil((end - start) / 2)
	const left = scanHTMLIndexOracle(start, middle, accept)
	return left < middle ? left : scanHTMLIndexOracle(left, end, accept)
}

// ── decodeEntities oracle (bec4eac) ──────────────────────────────────────────

/** Reproduces the bec4eac `decodeEntities`, one reduce step per character. */
export function decodeEntitiesOracle(value: string): string {
	const parts: string[] = []
	Iterator.from(value.matchAll(/[\s\S]/g)).reduce((next, match) => {
		const index = match.index
		if (index < next) return next
		if (value[index] !== '&') {
			parts.push(value[index] ?? '')
			return index + 1
		}
		if (value[index + 1] === '#') {
			const hexadecimal = value[index + 2] === 'x' || value[index + 2] === 'X'
			const radix = hexadecimal ? 16 : 10
			const digits = index + (hexadecimal ? 3 : 2)
			const end = scanHTMLIndexOracle(digits, value.length, (position) =>
				(radix === 16 ? /[0-9A-Fa-f]/ : /[0-9]/).test(value[position] ?? ''),
			)
			if (end > digits && value[end] === ';') {
				const scalar = Number.parseInt(value.slice(digits, end), radix)
				parts.push(
					isFiniteNumber(scalar) &&
						scalar > 0 &&
						scalar <= 0x10ffff &&
						!(scalar >= 0xd800 && scalar <= 0xdfff)
						? String.fromCodePoint(scalar)
						: String.fromCodePoint(0xfffd),
				)
				return end + 1
			}
			parts.push(value.slice(index, end))
			return end
		}
		const name = index + 1
		const end = scanHTMLIndexOracle(name, value.length, (position) =>
			/[A-Za-z0-9]/.test(value[position] ?? ''),
		)
		if (end > name && value[end] === ';') {
			const key = value.slice(name, end)
			const entity = Object.hasOwn(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : undefined
			parts.push(entity ?? value.slice(index, end + 1))
			return end + 1
		}
		parts.push('&')
		return index + 1
	}, 0)
	return parts.join('')
}

// ── scanAttributes oracle (bec4eac) ──────────────────────────────────────────

/** Reproduces the bec4eac `scanAttributes`, one reduce step per character, except that it reads on past a solidus and drops a malformed attribute whole. */
export function scanAttributesOracle(source: string): readonly HTMLAttribute[] {
	const attributes: HTMLAttribute[] = []
	const names = new Map<string, number>()
	Iterator.from(source.matchAll(/[\s\S]/g)).reduce((next, match) => {
		if (match.index < next) return next
		const start = scanHTMLIndexOracle(next, source.length, (index) =>
			HTML_WHITESPACE.includes(source[index] ?? ''),
		)
		if (start >= source.length) return source.length
		if (['/', '>'].includes(source[start] ?? '')) return start + 1
		const end = scanHTMLIndexOracle(start + 1, source.length, (index) => {
			const character = source[index] ?? ''
			return !HTML_WHITESPACE.includes(character) && !['=', '/', '>'].includes(character)
		})
		const name = lowercaseASCIIOracle(source.slice(start, end))
		const boundary = scanHTMLIndexOracle(end, source.length, (index) =>
			HTML_WHITESPACE.includes(source[index] ?? ''),
		)
		const assigned = source[boundary] === '='
		const valueStart = assigned
			? scanHTMLIndexOracle(boundary + 1, source.length, (index) =>
					HTML_WHITESPACE.includes(source[index] ?? ''),
				)
			: boundary
		const quote = source[valueStart]
		const quoted = assigned && (quote === '"' || quote === "'")
		const content = valueStart + (quoted ? 1 : 0)
		const finish = assigned
			? scanHTMLIndexOracle(content, source.length, (index) =>
					quoted ? source[index] !== quote : !HTML_WHITESPACE.includes(source[index] ?? ''),
				)
			: boundary
		const value =
			assigned && (quoted ? finish < source.length : finish > content)
				? decodeEntitiesOracle(source.slice(content, finish))
				: undefined
		if (!['=', '"', "'", '<'].some((character) => name.includes(character)) && !names.has(name)) {
			names.set(name, start)
			attributes.push(value === undefined ? { name } : { name, value })
		}
		return finish + (quoted && finish < source.length ? 1 : 0)
	}, 0)
	return attributes
}

// ── scanHTMLAttributeValue oracle (bec4eac) ──────────────────────────────────

/** Reproduces the bec4eac `scanHTMLAttributeValue`. */
export function scanHTMLAttributeValueOracle(
	html: string,
	start: number,
): HTMLAttributeValue | undefined {
	const quote = html[start]
	const quoted = quote === '"' || quote === "'"
	const content = start + (quoted ? 1 : 0)
	const end = scanHTMLIndexOracle(content, html.length, (index) => {
		const character = html[index]
		if (character === undefined) return false
		if (quoted ? character === quote : character === '>' || HTML_WHITESPACE.includes(character)) {
			return false
		}
		if (!quoted && ['"', "'", '<', '=', '`'].includes(character)) return false
		return (
			isHTMLCodePoint(html.codePointAt(index)) ||
			(index > content && (html.codePointAt(index - 1) ?? 0) > 0xffff)
		)
	})
	if (end >= html.length) return undefined
	if (quoted) {
		if (html[end] !== quote) return undefined
		const delimiter = html[end + 1]
		if (
			delimiter !== '>' &&
			delimiter !== '/' &&
			(delimiter === undefined || !HTML_WHITESPACE.includes(delimiter))
		) {
			return undefined
		}
		return [decodeEntitiesOracle(html.slice(content, end)), end + 1]
	}
	const delimiter = html[end]
	if (
		end === content ||
		(delimiter !== '>' && (delimiter === undefined || !HTML_WHITESPACE.includes(delimiter)))
	) {
		return undefined
	}
	return [decodeEntitiesOracle(html.slice(content, end)), end]
}

// ── parseStartTag oracle (bec4eac) ───────────────────────────────────────────

/** Reproduces the bec4eac `parseStartTag`, one step object per attribute. */
export function parseStartTagOracle(html: string, offset: number): HTMLStartTag | undefined {
	if (!isInteger(offset) || offset < 0 || html[offset] !== '<') return undefined
	const nameStart = offset + 1
	if (!/[A-Za-z]/.test(html[nameStart] ?? '')) return undefined
	const nameEnd = scanHTMLIndexOracle(nameStart, html.length, (index) =>
		/[A-Za-z0-9:-]/.test(html[index] ?? ''),
	)
	const name = lowercaseASCIIOracle(html.slice(nameStart, nameEnd))
	const steps: Array<{
		readonly next: number
		readonly separated: boolean
		readonly attribute: HTMLAttribute
	}> = []
	const names = new Map<string, number>()
	for (;;) {
		const state = steps.at(-1) ?? { next: nameEnd, separated: false }
		const boundary = html[state.next]
		if (
			boundary !== '>' &&
			boundary !== '/' &&
			!state.separated &&
			(boundary === undefined || !HTML_WHITESPACE.includes(boundary))
		) {
			return undefined
		}
		const index =
			boundary !== '>' && boundary !== '/' && !state.separated
				? scanHTMLIndexOracle(state.next, html.length, (position) =>
						HTML_WHITESPACE.includes(html[position] ?? ''),
					)
				: state.next
		const following = html[index]
		if (following === '>' || following === '/') {
			if (following === '/' && html[index + 1] !== '>') return undefined
			return {
				name,
				attributes: steps.map((step) => step.attribute),
				slashed: following === '/',
				next: index + (following === '/' ? 2 : 1),
			}
		}
		if (following === undefined) return undefined
		const end = scanHTMLIndexOracle(index, html.length, (position) => {
			const character = html[position]
			if (
				character === undefined ||
				HTML_WHITESPACE.includes(character) ||
				['=', '/', '>', '"', "'", '<'].includes(character)
			) {
				return false
			}
			return (
				isHTMLCodePoint(html.codePointAt(position)) ||
				(position > index && (html.codePointAt(position - 1) ?? 0) > 0xffff)
			)
		})
		const delimiter = html[end]
		if (
			end === index ||
			(delimiter !== undefined &&
				!HTML_WHITESPACE.includes(delimiter) &&
				delimiter !== '=' &&
				delimiter !== '/' &&
				delimiter !== '>')
		) {
			return undefined
		}
		const attributeName = lowercaseASCIIOracle(html.slice(index, end))
		if (names.has(attributeName)) return undefined
		names.set(attributeName, index)
		const valueStart = scanHTMLIndexOracle(end, html.length, (position) =>
			HTML_WHITESPACE.includes(html[position] ?? ''),
		)
		if (html[valueStart] !== '=') {
			steps.push({
				next: valueStart,
				separated: valueStart > end,
				attribute: { name: attributeName },
			})
			continue
		}
		const content = scanHTMLIndexOracle(valueStart + 1, html.length, (position) =>
			HTML_WHITESPACE.includes(html[position] ?? ''),
		)
		const scanned = scanHTMLAttributeValueOracle(html, content)
		if (scanned === undefined) return undefined
		steps.push({
			next: scanned[1],
			separated: false,
			attribute: { name: attributeName, value: scanned[0] },
		})
	}
}

// ── scanTag oracle (bec4eac) ─────────────────────────────────────────────────

/** Reproduces the bec4eac `scanTag`, one part object per attribute, except that a quotation mark opens a value only after `=` and optional white space, and a value that closes is read whole. */
export function scanTagOracle(html: string, offset: number): HTMLTag | undefined {
	if (html[offset] !== '<') return undefined
	const final = html[offset + 1] === '/'
	if (!final) {
		const parsed = parseStartTagOracle(html, offset)
		if (parsed !== undefined) {
			return { name: parsed.name, attributes: parsed.attributes, final: false, next: parsed.next }
		}
	}
	const start = offset + (final ? 2 : 1)
	if (!/[A-Za-z]/.test(html[start] ?? '')) return undefined
	const attributesStart = scanHTMLIndexOracle(start, html.length, (index) =>
		/[A-Za-z0-9:-]/.test(html[index] ?? ''),
	)
	const name = lowercaseASCIIOracle(html.slice(start, attributesStart))
	const parts: Array<{ readonly next: number; readonly value: string }> = []
	for (;;) {
		const index = parts.at(-1)?.next ?? attributesStart
		if (!(index < html.length)) return undefined
		const character = html[index]
		if (character === '>') {
			const source = parts.map((part) => part.value).join('')
			const trailing = scanHTMLIndexOracle(0, source.length, (position) =>
				HTML_WHITESPACE.includes(source[source.length - position - 1] ?? ''),
			)
			const trimmed = source.slice(0, source.length - trailing)
			const attributes =
				trimmed.endsWith('/') &&
				(trimmed.length === 1 || HTML_WHITESPACE.includes(trimmed[trimmed.length - 2] ?? ''))
					? trimmed.slice(0, -1)
					: source
			return {
				name,
				attributes: final ? [] : scanAttributesOracle(attributes),
				final,
				next: index + 1,
			}
		}
		const pattern = /[\t\n\f\r /]+|[^\t\n\f\r />][^\t\n\f\r />=]*(?:[\t\n\f\r ]*(=)[\t\n\f\r ]*)?/y
		pattern.lastIndex = index
		const [text = '', assigned] = pattern.exec(html) ?? []
		const valueStart = index + text.length
		const quote = assigned === undefined ? undefined : html[valueStart]
		if (quote !== '"' && quote !== "'") {
			const next =
				assigned === undefined
					? valueStart
					: scanHTMLIndexOracle(valueStart, html.length, (position) => {
							const value = html[position] ?? ''
							return value !== '>' && !HTML_WHITESPACE.includes(value)
						})
			parts.push({ next, value: html.slice(index, next) })
			continue
		}
		const closed = /(["'])(?:(?!\1)[^])*\1(?=[\t\n\f\r />])|"[^"<]*"|'[^'<]*'|"[^">]*"|'[^'>]*'/y
		closed.lastIndex = valueStart
		if (closed.test(html)) {
			parts.push({ next: closed.lastIndex, value: html.slice(index, closed.lastIndex) })
			continue
		}
		const open = /([^>]*)>/y
		open.lastIndex = valueStart
		const [, value] = open.exec(html) ?? []
		if (value === undefined) return undefined
		const source = [...parts.map((part) => part.value), text, value].join('')
		return {
			name,
			attributes: final ? [] : scanAttributesOracle(source),
			final,
			next: open.lastIndex,
		}
	}
}

// ── scanDoctype oracle (bec4eac) ─────────────────────────────────────────────

/** Reproduces the bec4eac `scanDoctype`, which skips a `>` inside a quoted identifier, except that a quotation mark opens only where an identifier starts. */
export function scanDoctypeOracle(html: string, offset: number): HTMLScan<DoctypeNode> | undefined {
	if (!isInteger(offset) || lowercaseASCIIOracle(html.slice(offset, offset + 9)) !== '<!doctype') {
		return undefined
	}
	const boundary = html[offset + 9]
	if (boundary !== undefined && boundary !== '>' && !HTML_WHITESPACE.includes(boundary)) {
		return undefined
	}
	const steps: Array<{ readonly value: string; readonly quote: string | undefined }> = []
	const close = Iterator.from(html.slice(offset + 9).matchAll(/[\s\S]/g)).find((match) => {
		const quote = steps.at(-1)?.quote
		const character = match[0]
		if (quote === undefined && character === '>') return true
		const opener =
			(character === '"' || character === "'") &&
			/^[\t\n\f\r ]+[^\t\n\f\r ]+[\t\n\f\r ]+(?:system|public(?:[\t\n\f\r ]*(?:"[^"]*"|'[^']*'))?)[\t\n\f\r ]*$/i.test(
				steps.map((step) => step.value).join(''),
			)
				? character
				: undefined
		const following = quote === undefined ? opener : character === quote ? undefined : quote
		steps.push({ value: character, quote: following })
		return false
	})
	if (close === undefined) return undefined
	const end = offset + 9 + close.index
	const body = steps.map((step) => step.value).join('')
	const nameStart = scanHTMLIndexOracle(0, body.length, (index) =>
		HTML_WHITESPACE.includes(body[index] ?? ''),
	)
	const nameEnd = scanHTMLIndexOracle(nameStart, body.length, (index) => {
		return !HTML_WHITESPACE.includes(body[index] ?? '')
	})
	const name = lowercaseASCIIOracle(body.slice(nameStart, nameEnd))
	if (name.length === 0) return undefined
	const keywordStart = scanHTMLIndexOracle(nameEnd, body.length, (index) =>
		HTML_WHITESPACE.includes(body[index] ?? ''),
	)
	const keywordEnd = scanHTMLIndexOracle(keywordStart, body.length, (index) =>
		/[A-Za-z]/.test(body[index] ?? ''),
	)
	const keyword = lowercaseASCIIOracle(body.slice(keywordStart, keywordEnd))
	const start = scanHTMLIndexOracle(keywordEnd, body.length, (index) =>
		HTML_WHITESPACE.includes(body[index] ?? ''),
	)
	const quote = body[start]
	const quoted = quote === '"' || quote === "'"
	const identifierEnd = quoted
		? scanHTMLIndexOracle(start + 1, body.length, (index) => body[index] !== quote)
		: start
	const identifier =
		quoted && identifierEnd < body.length ? body.slice(start + 1, identifierEnd) : undefined
	const publicIdentifier = keyword === 'public' ? identifier : undefined
	const systemStart =
		publicIdentifier === undefined
			? start
			: scanHTMLIndexOracle(identifierEnd + 1, body.length, (index) =>
					HTML_WHITESPACE.includes(body[index] ?? ''),
				)
	const systemQuote = body[systemStart]
	const systemQuoted = systemQuote === '"' || systemQuote === "'"
	const systemEnd = systemQuoted
		? scanHTMLIndexOracle(systemStart + 1, body.length, (index) => body[index] !== systemQuote)
		: systemStart
	const systemIdentifier =
		keyword === 'system'
			? identifier
			: publicIdentifier !== undefined && systemQuoted && systemEnd < body.length
				? body.slice(systemStart + 1, systemEnd)
				: undefined
	const node: DoctypeNode = {
		category: 'doctype',
		name,
		...(publicIdentifier === undefined ? {} : { public: publicIdentifier }),
		...(systemIdentifier === undefined ? {} : { system: systemIdentifier }),
	}
	return { node, next: end + 1 }
}

// ── scanRawText oracle (bec4eac) ─────────────────────────────────────────────

/** Reproduces the bec4eac `scanRawText`, which closes only before `>` or whitespace, except that `scanTagOracle` ends the close tag. */
export function scanRawTextOracle(
	html: string,
	offset: number,
	name: string,
	entities = false,
): HTMLRawText {
	const marker = `</${lowercaseASCIIOracle(name)}`
	const attempts: Array<{
		readonly next: number
		readonly span: HTMLSpan | undefined
		readonly closed?: boolean
	}> = []
	if (offset < html.length) {
		const start = Math.max(0, Math.trunc(offset))
		for (const match of html.slice(start).matchAll(/</g)) {
			const candidate = start + match.index
			const next = attempts.at(-1)?.next ?? start
			if (candidate < next) continue
			if (lowercaseASCIIOracle(html.slice(candidate, candidate + marker.length)) !== marker) {
				attempts.push({ next: candidate + 1, span: undefined })
				continue
			}
			const boundary = html[candidate + marker.length]
			if (boundary !== '>' && (boundary === undefined || !HTML_WHITESPACE.includes(boundary))) {
				attempts.push({ next: candidate + marker.length, span: undefined })
				continue
			}
			const tag = scanTagOracle(html, candidate)
			attempts.push({
				next: tag?.next ?? html.length,
				span: { start: offset, end: candidate },
				closed: tag !== undefined,
			})
			break
		}
	}
	const found = attempts.find((entry) => entry.span !== undefined)
	const span = found?.span ?? { start: offset, end: html.length }
	const value = html.slice(offset, span.end)
	return {
		node: { category: 'text', value: entities ? decodeEntitiesOracle(value) : value },
		span,
		next: found?.next ?? html.length,
		closed: found?.closed ?? false,
	}
}

// ── parseProvenance oracle (bec4eac) ─────────────────────────────────────────

/** Reproduces the bec4eac `HTMLParse` walk over the bec4eac tokenizer oracles, except that a named tag with no end ends the walk. */
export class HTMLParseOracle {
	readonly #source: string
	readonly #offsets: readonly number[]
	readonly #spans = new Map<HTMLNode, HTMLSpan>()
	readonly #children: HTMLNode[] = []
	readonly #siblings: HTMLNode[][] = [this.#children]
	readonly #stack: Array<{
		readonly name: string
		readonly children: HTMLNode[]
		readonly element?: ElementNode
		readonly start: number
	}> = []
	readonly #stackPositions = new Map<string, number[]>()
	readonly #overflow: string[] = []
	readonly #overflowPositions = new Map<string, number[]>()
	readonly #result: HTMLParseResult
	#index = 0

	constructor(html: string) {
		const [source, offsets] = normalizeSourceOracle(html)
		this.#source = source
		this.#offsets = offsets
		this.#stack.push({ name: '', children: this.#children, start: 0 })
		while (this.#index < this.#source.length) {
			const tokenStart = this.#index
			const parent = this.#stack[this.#stack.length - 1]
			if (parent === undefined) break
			if (this.#source[this.#index] !== '<') {
				const next = this.#source.indexOf('<', this.#index)
				const end = next < 0 ? this.#source.length : next
				const value = decodeEntitiesOracle(this.#source.slice(this.#index, end))
				if (value.length > 0) {
					const node: TextNode = { category: 'text', value }
					parent.children.push(node)
					const span = projectSpanOracle(this.#offsets, this.#index, end)
					if (span !== undefined) this.#spans.set(node, span)
				}
				this.#index = end
				continue
			}
			if (this.#source.startsWith('<!--', this.#index)) {
				const comment = scanComment(this.#source, this.#index)
				if (comment !== undefined) {
					parent.children.push(comment.node)
					const span = projectSpanOracle(this.#offsets, this.#index, comment.next)
					if (span !== undefined) this.#spans.set(comment.node, span)
					this.#index = comment.next
					continue
				}
			}
			if (lowercaseASCIIOracle(this.#source.slice(this.#index, this.#index + 9)) === '<!doctype') {
				const doctype = scanDoctypeOracle(this.#source, this.#index)
				if (doctype !== undefined) {
					parent.children.push(doctype.node)
					const span = projectSpanOracle(this.#offsets, this.#index, doctype.next)
					if (span !== undefined) this.#spans.set(doctype.node, span)
					this.#index = doctype.next
					continue
				}
				if (this.#source.indexOf('>', this.#index + 2) < 0) {
					this.#index = this.#source.length
					continue
				}
			}
			if (
				this.#source.startsWith('<!', this.#index) ||
				this.#source.startsWith('<?', this.#index)
			) {
				const comment = scanComment(this.#source, this.#index)
				if (comment !== undefined) {
					parent.children.push(comment.node)
					const span = projectSpanOracle(this.#offsets, this.#index, comment.next)
					if (span !== undefined) this.#spans.set(comment.node, span)
					this.#index = comment.next
					continue
				}
			}
			const marker = this.#source[this.#index + 1]
			const tagLike =
				/[A-Za-z]/.test(marker ?? '') || marker === '/' || marker === '!' || marker === '?'
			if (!tagLike) {
				const node: TextNode = { category: 'text', value: '<' }
				parent.children.push(node)
				const span = projectSpanOracle(this.#offsets, this.#index, this.#index + 1)
				if (span !== undefined) this.#spans.set(node, span)
				this.#index += 1
				continue
			}
			const tag = scanTagOracle(this.#source, this.#index)
			if (tag === undefined) {
				const nameless = /<\/(?![A-Za-z])[^>]*>/y
				nameless.lastIndex = this.#index
				if (!nameless.test(this.#source)) break
				this.#index = nameless.lastIndex
				continue
			}
			this.#index = tag.next
			if (tag.final && VOID_ELEMENTS.includes(tag.name)) continue
			const [stackTarget, overflowTarget] = this.#target(tag)
			while (this.#overflow.length > overflowTarget) {
				const removed = this.#overflow.pop()
				if (removed === undefined) continue
				const positions = this.#overflowPositions.get(removed)
				positions?.pop()
				if (positions?.length === 0) this.#overflowPositions.delete(removed)
			}
			while (this.#stack.length > stackTarget) {
				const removed = this.#stack.pop()
				if (removed === undefined) continue
				if (removed.element !== undefined) {
					const end = tag.final && removed.name === tag.name ? tag.next : tokenStart
					const span = projectSpanOracle(this.#offsets, removed.start, end)
					if (span !== undefined) this.#spans.set(removed.element, span)
				}
				const positions = this.#stackPositions.get(removed.name)
				positions?.pop()
				if (positions?.length === 0) this.#stackPositions.delete(removed.name)
			}
			if (tag.final) continue
			const current = this.#stack[this.#stack.length - 1]
			if (current === undefined) break
			if (RAW_ELEMENTS.includes(tag.name) || LITERAL_ELEMENTS.includes(tag.name)) {
				const raw = scanRawTextOracle(
					this.#source,
					this.#index,
					tag.name,
					LITERAL_ELEMENTS.includes(tag.name),
				)
				if (this.#stack.length <= MAX_DEPTH) {
					const element: ElementNode = {
						category: 'element',
						name: tag.name,
						attributes: tag.attributes,
						children: [raw.node],
					}
					current.children.push(element)
					const rawSpan = projectSpanOracle(this.#offsets, raw.span.start, raw.span.end)
					if (rawSpan !== undefined) this.#spans.set(raw.node, rawSpan)
					const elementSpan = projectSpanOracle(this.#offsets, tokenStart, raw.next)
					if (elementSpan !== undefined) this.#spans.set(element, elementSpan)
				} else {
					current.children.push(raw.node)
					const rawSpan = projectSpanOracle(this.#offsets, raw.span.start, raw.span.end)
					if (rawSpan !== undefined) this.#spans.set(raw.node, rawSpan)
				}
				this.#index = raw.next
				continue
			}
			if (VOID_ELEMENTS.includes(tag.name)) {
				if (this.#stack.length <= MAX_DEPTH) {
					const element: ElementNode = {
						category: 'element',
						name: tag.name,
						attributes: tag.attributes,
						children: [],
					}
					current.children.push(element)
					const span = projectSpanOracle(this.#offsets, tokenStart, tag.next)
					if (span !== undefined) this.#spans.set(element, span)
				}
				continue
			}
			if (this.#stack.length > MAX_DEPTH) {
				const positions = this.#overflowPositions.get(tag.name)
				if (positions === undefined) {
					this.#overflowPositions.set(tag.name, [this.#overflow.length])
				} else {
					positions.push(this.#overflow.length)
				}
				this.#overflow.push(tag.name)
				continue
			}
			const elementChildren: HTMLNode[] = []
			const element: ElementNode = {
				category: 'element',
				name: tag.name,
				attributes: tag.attributes,
				children: elementChildren,
			}
			current.children.push(element)
			this.#siblings.push(elementChildren)
			const positions = this.#stackPositions.get(tag.name)
			if (positions === undefined) {
				this.#stackPositions.set(tag.name, [this.#stack.length])
			} else {
				positions.push(this.#stack.length)
			}
			this.#stack.push({ name: tag.name, children: elementChildren, element, start: tokenStart })
		}
		while (this.#stack.length > 1) {
			const removed = this.#stack.pop()
			if (removed?.element !== undefined) {
				const span = projectSpanOracle(this.#offsets, removed.start, this.#source.length)
				if (span !== undefined) this.#spans.set(removed.element, span)
			}
		}
		for (const siblings of this.#siblings) this.#coalesce(siblings)
		const document: HTMLDocument = { category: 'document', children: this.#children }
		const span = projectSpanOracle(this.#offsets, 0, this.#source.length)
		if (span !== undefined) this.#spans.set(document, span)
		this.#result = [document, this.#spans]
	}

	get result(): HTMLParseResult {
		return this.#result
	}

	#target(tag: HTMLTag): readonly [stack: number, overflow: number] {
		const match = tag.final
			? findOpenPosition(this.#stackPositions, this.#overflowPositions, tag.name)
			: this.#implied(tag.name)
		if (match === undefined) return [this.#stack.length, this.#overflow.length]
		return match.overflow ? [this.#stack.length, match.position] : [match.position, 0]
	}

	#implied(name: string): HTMLOpenPosition | undefined {
		const candidates = Object.entries(IMPLIED_CLOSERS)
			.flatMap(([open, closers]) => {
				if (!closers.includes(name)) return []
				const match = findOpenPosition(this.#stackPositions, this.#overflowPositions, open)
				return match === undefined ? [] : [{ name: open, ...match }]
			})
			.sort(
				(left, right) =>
					projectDepth(right.overflow, right.position, this.#stack.length) -
					projectDepth(left.overflow, left.position, this.#stack.length),
			)
		return candidates.reduce<HTMLOpenPosition | undefined>((previous, candidate) => {
			const depth = projectDepth(candidate.overflow, candidate.position, this.#stack.length)
			const barriers = Object.hasOwn(IMPLIED_BARRIERS, candidate.name)
				? IMPLIED_BARRIERS[candidate.name]
				: undefined
			const blocked = barriers?.some((barrier) => {
				const match = findOpenPosition(this.#stackPositions, this.#overflowPositions, barrier)
				return (
					match !== undefined &&
					projectDepth(match.overflow, match.position, this.#stack.length) > depth
				)
			})
			return blocked ? previous : candidate
		}, undefined)
	}

	#coalesce(siblings: HTMLNode[]): void {
		const starts = siblings.flatMap((sibling, index) =>
			sibling.category === 'text' && siblings[index - 1]?.category === 'text' ? [] : [index],
		)
		const merged = starts.map((start, position): HTMLNode => {
			const nodes = siblings.slice(start, starts[position + 1])
			const first = nodes[0]
			if (first === undefined) throw new Error('Missing parsed sibling')
			if (first.category !== 'text') return first
			const text = nodes.filter((node): node is TextNode => node.category === 'text')
			const node: TextNode = { category: 'text', value: text.map((child) => child.value).join('') }
			const last = text[text.length - 1]
			const origin = this.#spans.get(first)?.start
			const end = last === undefined ? undefined : this.#spans.get(last)?.end
			if (origin !== undefined && end !== undefined) {
				this.#spans.set(node, { start: origin, end })
			}
			for (const child of text) this.#spans.delete(child)
			return node
		})
		for (const [index, node] of merged.entries()) siblings[index] = node
		siblings.length = merged.length
	}
}

/** Parses through the bec4eac walk, the oracle the parse differential compares against. */
export function parseProvenanceOracle(html: string): HTMLParseResult {
	return new HTMLParseOracle(html).result
}

// ── Parse differential corpora ───────────────────────────────────────────────

/**
 * Builds the parse differential's source corpus: the `buildHTMLRoundtripCorpus` sources, then
 * repeated quoted-`>` tags, the CRLF shifts, and implied closes in depth overflow.
 *
 * @returns Source strings for the parse differential
 */
export function buildHTMLDifferentialSources(): readonly string[] {
	return [
		'',
		'plain text &amp; entities',
		'<!DOCTYPE html><main><article><h1>Title</h1><p>Lead <strong>bold</strong>.</p></article></main>',
		'<html lang=en><head><title>A &amp; B</title></head><body><nav>Menu</nav><main><p>Body<br>line</p></main></body></html>',
		'<p>a<br>b</br>c<img src=x></p>',
		'<script>if (a < b) &amp;<style>x</style></SCRIPT><style><b>&copy;</b></style>',
		'<title>&lt;b&gt;&amp;</TITLE><textarea>&copy;</textarea>',
		'<ul><li>a<li>b</ul>',
		'<dl><dt>a<dd>b<dt>c</dl>',
		'<select><option>a<option>b<optgroup><option>c</select>',
		'<ruby><rt>a<rp>b<rt>c</ruby>',
		'<p>one<div>two</div><table><tr><td>x<td>y<tr><th>z</table>',
		'<table><thead><tr><th align=" RIGHT ">Head</th></tr></thead><tbody><tr><td align="left">Cell</td></tr></tbody></table>',
		'<b><i>x</b>y</i>',
		'</p>kept</unknown>',
		'<my-widget data-x=1>hello</my-widget>',
		'<DIV ID=first id=second CLASS="x">x</DIV>',
		'<div disabled title="oops><p>safe</p>',
		'1 < 2 <<x',
		'<?work?><!ENTITY x><![CDATA[a<b]]>',
		'<!--a--b-->',
		'<!--a---->',
		'<!--one--two--three-->',
		'<!-->x-->',
		'<!--->x-->',
		'<!--a--!>tail',
		'a<!--open',
		'<div>kept<span',
		buildDeepHTMLInput(MAX_DEPTH + 20, 'deep text'),
		'<p>a\r\nb\rc\0d</p>',
		'before<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "legacy.dtd">after',
		'<a>one<b>two</a>three</b><custom>four',
		'<script>unterminated <b>&amp;',
		'<p title="a&#13;b">a&#13;b</p><pre>&#13;pre</pre><pre>&#13;&#10;pre</pre>',
		"<a '>'".repeat(40),
		'<a ">"'.repeat(40),
		"<a 'x'>".repeat(40),
		'</ ><a>',
		'<a "x</ ><b>c',
		'a\r\n\r\nb\r\r\n<p\r\nclass=x>c\r\n</p>',
		`${'<div>'.repeat(MAX_DEPTH + 4)}<p>a<p>b<li>c<li>d<dt>e<dd>f${'</div>'.repeat(MAX_DEPTH + 4)}`,
		`${'<div>'.repeat(MAX_DEPTH - 2)}<ul><li>a<p>b<li>c<button><p>d<li>e`,
		`<li>${'<span>'.repeat(MAX_DEPTH - 1)}<tr><td>x<tr>y</tr><li>z`,
		'<table><tr><td><p><button>x<td>y',
		'<p><b>x<div>y',
		'&#x41;&#65;&#0;&#xD800;&#1114112;&amp&amp;&unknown;&#;&#x;&;&#99999999999999999999;',
	]
}

/**
 * Reports whether a source holds a token whose answer D1, D3, Q4, or Q5 changes: a doctype
 * with a quote before its first `>`, a raw or literal close tag followed by `/`, a `head` start
 * tag, or a preformatted start tag followed by a newline, a carriage return, or a line-feed
 * reference.
 *
 * @param source - The parse input
 * @returns True if the source lies in the differential's named filter; false otherwise
 */
export function isHTMLRecoveryTrigger(source: string): boolean {
	return (
		/<!doctype[^>]*["']/i.test(source) ||
		/<\/(?:script|style|textarea|title)\//i.test(source) ||
		/<head(?:[\t\n\f\r />]|$)/i.test(source) ||
		/<(?:listing|pre|textarea)\b[^>]*>(?:\n|\r|&#0*10;|&#x0*a;|&NewLine;)/i.test(source)
	)
}

/**
 * Builds seeded start- and close-tag sequences over the `IMPLIED_CLOSERS` keys, their closers,
 * their `IMPLIED_BARRIERS` rows, `RAW_ELEMENTS`, and five void names, each tag followed by text,
 * with every second sequence nested beneath enough `div` elements to reach depth overflow.
 *
 * @param count - The number of sequences
 * @param seed - The generator seed
 * @returns The generated sources
 */
export function buildHTMLImpliedSources(count: number, seed: number): readonly string[] {
	const names = [
		...new Set([
			...Object.entries(IMPLIED_CLOSERS).flatMap(([open, closers]) => [open, ...closers]),
			...Object.values(IMPLIED_BARRIERS).flat(),
			...RAW_ELEMENTS,
			...['basefont', 'bgsound', 'frame', 'keygen', 'param'],
		]),
	]
	const random = seededRandom(seed)
	return Array.from({ length: count }, (_, index) => {
		const size = 2 + Math.floor(random() * 6)
		const tags = Array.from({ length: size }, () => {
			const name = names[Math.floor(random() * names.length)] ?? 'p'
			return random() < 0.2 ? `</${name}>x` : `<${name}>x`
		}).join('')
		return index % 2 === 0 ? tags : `${'<div>'.repeat(MAX_DEPTH - 3)}${tags}`
	})
}

/**
 * Builds the tree a source states with no depth cap: the longest run of one repeated start tag
 * is parsed shortened, and the elements it lost are added around the run's first element.
 *
 * @param source - The parse input, whose tags after the run close fewer than 9 of its elements
 * @returns The hand-built document at the source's full depth
 */
export function buildUncappedHTMLDocument(source: string): HTMLDocument {
	const run = /(<([a-z]+)>)\1{9,}/.exec(source)
	if (run === null) return parseDocument(source)
	const [text, tag = '', name = ''] = run
	const document = parseDocument(source.replace(text, tag.repeat(9)))
	const first = walkNodes(document).find(
		(node) => node.category === 'element' && node.name === name,
	)
	if (first === undefined) return document
	const [wrapper = first] = buildNestedHTMLDocument(
		text.length / tag.length - 9,
		[first],
		name,
	).children
	return rewriteDocument(document, (node) => (node === first ? wrapper : node))[0]
}

/**
 * Reports whether a tree holds, past level `MAX_DEPTH`, an element whose words the bec4eac walk
 * reads otherwise: a `BLOCK_ELEMENTS` member, a `br`, or an unsafe or metadata element.
 *
 * @param document - The uncapped tree
 * @returns True if the parse differential states the source's words by its uncapped tree
 */
export function hasRestatedHTMLOverflow(document: HTMLDocument): boolean {
	const pending: Array<{ readonly node: HTMLNode; readonly level: number }> = [
		{ node: document, level: 0 },
	]
	while (pending.length > 0) {
		const entry = pending.pop()
		if (entry === undefined) continue
		const { node, level } = entry
		if (node.category !== 'document' && node.category !== 'element') continue
		if (
			level > MAX_DEPTH &&
			node.category === 'element' &&
			(node.name === 'br' ||
				BLOCK_ELEMENTS.includes(node.name) ||
				UNSAFE_ELEMENTS.includes(node.name) ||
				METADATA_ELEMENTS.includes(node.name))
		) {
			return true
		}
		for (const child of node.children) pending.push({ node: child, level: level + 1 })
	}
	return false
}

/**
 * Builds seeded tag sequences beneath 63 `div` elements, a numbered word after most tags, over
 * ordinary, block, void, raw, literal, unsafe, and hidden elements and comments.
 *
 * @param count - The number of sequences
 * @param seed - The generator seed
 * @returns The generated sources
 */
export function buildHTMLOverflowSources(count: number, seed: number): readonly string[] {
	const units = [
		...['b', 'i', 'p', 'section', 'li', 'td', 'tr', 'svg', 'button', 'template'].flatMap((name) => [
			`<${name}>`,
			`</${name}>`,
		]),
		...['script', 'style', 'title', 'textarea', 'iframe'].map((name) => `<${name}><p>w0</${name}>`),
		'<p hidden>',
		'<b aria-hidden="true">',
		'<i style="display:none">',
		'<br>',
		'<!--w0-->',
	]
	const random = seededRandom(seed)
	return Array.from({ length: count }, () => {
		const tags = Array.from({ length: 2 + Math.floor(random() * 10) }, (_, index) => {
			const unit = units[Math.floor(random() * units.length)] ?? ''
			return random() < 0.3 ? unit : `${unit}w${index + 1}`
		})
		return `${'<div>'.repeat(MAX_DEPTH - 1)}${tags.join('')}`
	})
}

/**
 * Builds seeded sources from pieces of tags whose end a quoted value, a `<`, or the end of
 * input decides, over ordinary, raw, and literal elements.
 *
 * @param count - The number of sources
 * @param seed - The generator seed
 * @returns The generated sources
 */
export function buildHTMLTagEndSources(count: number, seed: number): readonly string[] {
	const pieces = [
		...['<p', '<a', '</p', '</a', '<style>', '<title>', '<textarea>'],
		...['</style', '</title', '</textarea', '<p hidden b="x>SECRET" ', '<a b=">" '],
		...[' a"', ' /', ' =x="', '="x', ' title="a<b>c"', " b='x<y>SECRET'", ' b="', " c='"],
		...[' hidden', 'SECRET', 'tail', '"', "'", '<', '>', '>', ' ', '/'],
	]
	const random = seededRandom(seed)
	return Array.from({ length: count }, () =>
		Array.from(
			{ length: 4 + Math.floor(random() * 10) },
			() => pieces[Math.floor(random() * pieces.length)] ?? '',
		).join(''),
	)
}

/**
 * Collects the words of an uncapped tree that the depth rule keeps: each word outside an
 * unsafe, metadata, or hidden element past level `MAX_DEPTH`.
 *
 * @param document - The uncapped tree
 * @returns The kept words in document order
 */
export function collectKeptHTMLWords(document: HTMLDocument): readonly string[] {
	const pending: Array<{ readonly node: HTMLNode; readonly level: number }> = [
		{ node: document, level: 0 },
	]
	const words: string[] = []
	while (pending.length > 0) {
		const entry = pending.pop()
		if (entry === undefined) continue
		const { node, level } = entry
		if (node.category === 'text') words.push(...(node.value.match(/w\d+/g) ?? []))
		if (node.category !== 'document' && node.category !== 'element') continue
		if (
			level > MAX_DEPTH &&
			node.category === 'element' &&
			(UNSAFE_ELEMENTS.includes(node.name) ||
				METADATA_ELEMENTS.includes(node.name) ||
				node.attributes.some((attribute) =>
					['hidden', 'aria-hidden', 'style'].includes(attribute.name),
				))
		) {
			continue
		}
		for (const child of [...node.children].reverse())
			pending.push({ node: child, level: level + 1 })
	}
	return words
}

/**
 * Projects a parse result onto its element names, nesting, and spans, with every other node
 * left out.
 *
 * @param result - The parse result
 * @returns The comparable JSON string
 */
export function describeHTMLElements(result: HTMLParseResult): string {
	const [document, spans] = result
	const outline = foldBaselineNode<string>(document, {
		document: (_node, children) => children.join(''),
		element: (node, children) => `${node.name}(${children.join('')})`,
		text: () => '',
		comment: () => '',
		doctype: () => '',
	})
	const elements = walkNodes(document).filter((node) => node.category === 'element')
	return JSON.stringify([outline, elements.map((node) => spans.get(node) ?? null).toArray()])
}

/**
 * Reports whether a parse answers a restated source: the elements and element spans of the
 * bec4eac walk, and the words of the source's uncapped tree in their order.
 *
 * @param source - A source {@link hasRestatedHTMLOverflow} accepts
 * @returns True if both readings hold
 */
export function matchesUncappedHTMLParse(source: string): boolean {
	const result = parseProvenance(source)
	return (
		describeHTMLElements(result) === describeHTMLElements(parseProvenanceOracle(source)) &&
		collapseSpace(renderText(result[0])) ===
			collapseSpace(renderText(buildUncappedHTMLDocument(source)))
	)
}

/**
 * Enumerates every string over an alphabet from length 1 through a maximum length.
 *
 * @param alphabet - The characters to combine
 * @param length - The longest string to enumerate
 * @returns Every string, shortest first
 */
export function buildHTMLAlphabetSources(alphabet: string, length: number): readonly string[] {
	return Array.from({ length }, (_, index) => index + 1).flatMap((size) =>
		Array.from({ length: alphabet.length ** size }, (_, ordinal) =>
			Array.from(
				{ length: size },
				(__, place) =>
					alphabet[Math.floor(ordinal / alphabet.length ** place) % alphabet.length] ?? '',
			).join(''),
		),
	)
}

/**
 * Projects a parse result onto a JSON string of its document and of each node's span in
 * walk order, so two parses compare without identity-keyed map lookups.
 *
 * @param result - The parse result
 * @returns The comparable JSON string
 */
export function describeHTMLParse(result: HTMLParseResult): string {
	const [document, spans] = result
	const nodes = [...walkNodes(document)]
	return JSON.stringify([document, spans.size, nodes.map((node) => spans.get(node) ?? null)])
}

// ── Parser matrix catalogs and cases ─────────────────────────────────────────

/** Lists the open-stack states the head rows of `parsers.md` read. */
export const PARSER_HEAD_STATES: readonly string[] = Object.freeze(['closed', 'open', 'barred'])

/** Lists the token events the head rows of `parsers.md` read. */
export const PARSER_HEAD_EVENTS: readonly string[] = Object.freeze([
	'metadataStart',
	'barrierStart',
	'headStart',
	'otherStart',
	'blankText',
	'contentText',
	'mixedText',
	'comment',
	'headClose',
	'barrierClose',
])

/** Lists the source leads the preformatted rows of `parsers.md` read. */
export const PARSER_FEED_LEADS: readonly string[] = Object.freeze([
	'newline',
	'reference',
	'crlf',
	'doubled',
	'plain',
	'markup',
])

/**
 * Finds the element names above the first node a predicate accepts, outermost first.
 *
 * @param document - The parsed document
 * @param accept - The predicate the sought node satisfies
 * @returns The ancestor element names, or `undefined` when no node satisfies the predicate
 */
export function findHTMLAncestors(
	document: HTMLDocument,
	accept: (node: HTMLNode) => boolean,
): readonly string[] | undefined {
	const pending = document.children.map(
		(child): readonly [node: HTMLNode, path: readonly string[]] => [child, []],
	)
	while (pending.length > 0) {
		const entry = pending.pop()
		if (entry === undefined) continue
		const [node, path] = entry
		if (accept(node)) return path
		if (node.category !== 'element') continue
		for (const child of node.children) pending.push([child, [...path, node.name]])
	}
	return undefined
}

/**
 * Reads the head state an ancestor path implies: `closed` without a `head`, `barred` when a
 * `template` sits inside the deepest `head`, and `open` otherwise.
 *
 * @param path - Ancestor element names, outermost first
 * @returns The head state
 */
export function readHTMLHeadState(path: readonly string[]): string {
	const head = path.lastIndexOf('head')
	if (head < 0) return 'closed'
	const barrier = path.lastIndexOf('template')
	return barrier > head ? 'barred' : 'open'
}

/**
 * Reads where a node with an ancestor path lands: `barrier` inside a barrier element within
 * `head`, `head` inside `head`, and `after` outside every `head`.
 *
 * @param path - Ancestor element names, outermost first
 * @returns The placement
 */
export function readHTMLPlacement(path: readonly string[]): string {
	const head = path.lastIndexOf('head')
	const barrier = path.lastIndexOf('template')
	if (barrier >= 0 && barrier > head && head >= 0) return 'barrier'
	return head >= 0 ? 'head' : 'after'
}

/**
 * Parses one head-state case and reads its state after the token and its token placement.
 *
 * @param from - The state the prefix builds
 * @param event - The token event
 * @param token - The token source
 * @returns The matrix case
 */
export function observeHTMLHeadCase(from: string, event: string, token: string): MatrixCase {
	const prefix = from === 'closed' ? '' : from === 'open' ? '<head>' : '<head><template>'
	const [document] = parseProvenance(`${prefix}${token}<meta name=probe>`)
	const probe = findHTMLAncestors(
		document,
		(node) =>
			node.category === 'element' && node.attributes.some((entry) => entry.value === 'probe'),
	)
	const blank = event === 'blankText'
	const marked = findHTMLAncestors(document, (node) => {
		if (node.category === 'element') return node.attributes.some((entry) => entry.value === 'token')
		if (node.category === 'comment') return node.value === 'token'
		return node.category === 'text' && (blank ? node.value === token : node.value.includes('token'))
	})
	const split =
		event === 'mixedText' &&
		findHTMLAncestors(document, (node) => node.category === 'text' && node.value === 'token') !==
			undefined &&
		findHTMLAncestors(document, (node) => node.category === 'text' && node.value === ' ')?.at(
			-1,
		) === 'head'
	return {
		label: `head/${from}/${event}/${token}`,
		subject: { scope: 'head', from, event },
		observed: {
			to: readHTMLHeadState(probe ?? []),
			placement: split ? 'split' : marked === undefined ? 'absent' : readHTMLPlacement(marked),
		},
	}
}

/**
 * Parses one preformatted case and reads whether its first text starts after a dropped
 * newline.
 *
 * @param element - The preformatted element name
 * @param lead - The lead kind
 * @param source - The source written directly after the start tag, before `x`
 * @returns The matrix case
 */
export function observeHTMLFeedCase(element: string, lead: string, source: string): MatrixCase {
	const [document, spans] = parseProvenance(`<${element}>${source}x</${element}>`)
	const host = document.children[0]
	const first = host?.category === 'element' ? host.children[0] : undefined
	const start = first?.category === 'text' ? spans.get(first)?.start : undefined
	return {
		label: `feed/${element}/${lead}`,
		subject: { scope: 'feed', element, lead },
		observed: {
			feed: start !== undefined && start > element.length + 2 ? 'dropped' : 'kept',
		},
	}
}

/** Collects real parse executions for every `parsers.md` subject. */
export function collectParserMatrixCases(): readonly MatrixCase[] {
	const tokens: ReadonlyArray<readonly [event: string, token: string]> = [
		['metadataStart', '<meta name=token>'],
		['metadataStart', '<link rel=token>'],
		['metadataStart', '<noscript name=token>'],
		['barrierStart', '<template name=token>'],
		['metadataStart', '<noframes name=token></noframes>'],
		['headStart', '<head name=token>'],
		['otherStart', '<p name=token>'],
		['otherStart', '<div name=token>'],
		['otherStart', '<body name=token>'],
		['blankText', ' \n\t'],
		['contentText', 'token'],
		['contentText', '&nbsp;token'],
		['mixedText', ' token'],
		['comment', '<!--token-->'],
		['headClose', '</head>'],
		['barrierClose', '</template>'],
	]
	const feeds: ReadonlyArray<readonly [lead: string, source: string]> = [
		['newline', '\n'],
		['reference', '&#10;'],
		['reference', '&NewLine;'],
		['crlf', '\r\n'],
		['doubled', '\n\n'],
		['plain', ''],
		['markup', '<!---->\n'],
	]
	return [
		...PARSER_HEAD_STATES.flatMap((from) =>
			tokens.map(([event, token]) => observeHTMLHeadCase(from, event, token)),
		),
		...PREFORMATTED_ELEMENTS.flatMap((element) =>
			feeds.map(([lead, source]) => observeHTMLFeedCase(element, lead, source)),
		),
	]
}
