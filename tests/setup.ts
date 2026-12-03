import type {
	ElementNode,
	HTMLDerivation,
	HTMLDocument,
	HTMLHandlerMap,
	HTMLNode,
	HTMLOrigin,
	HTMLPruneHandler,
	HTMLRewriteHandler,
} from '@src/core'
import { attempt } from '@orkestrel/contract'
import {
	MAX_DEPTH,
	RAW_ELEMENTS,
	parseDocument,
	renderHTML,
	renderHTMLPart,
	resolveDerivations,
	SAFE_ELEMENTS,
	SAFE_URL_SCHEMES,
	UNSAFE_ELEMENTS,
	URL_ATTRIBUTES,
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
	/** The decoded URL retained by the floor; absence means the attribute is removed. */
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
// The floor `sanitizeURL` enforces, enumerated as data: strip every codepoint ≤ U+0020
// and U+007F–U+009F, refuse any two-character protocol-relative prefix drawn from `/`
// and `\`, extract an ASCII scheme, enforce an allowlist, and keep relative / anchor /
// scheme-less values (guides/html.md § The sanitize floor states the rules this
// corpus pins). Every vector carries its disposition, so a reader can see the whole
// floor in one list instead of inferring it from scattered assertions, and one group's
// vectors can be extended without touching the assertions that consume them.
//
// `controls` / `case` / `relative` / `kept` / `schemes` are the floor itself. `entities`
// and `escaping` are the two rules that follow from WHERE this sanitizer sits: it runs on
// the AST, before `renderHTML` serializes, so it decodes character references before
// reading a scheme and leaves a surviving value unescaped for the serializer. Both have
// named tests in helpers.test.ts.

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
 * refused schemes, entity obfuscation, and unescaped survivors
 */
export function buildURLSafetyCorpus(): readonly URLSafetyCase[] {
	return [
		// Controls and whitespace are stripped BEFORE the scheme is read, so a splice
		// cannot hide a scheme from the allowlist check.
		{ group: 'controls', name: 'tab-spliced scheme', source: 'java\tscript:alert(1)' },
		{ group: 'controls', name: 'newline-spliced scheme', source: 'java\nscript:alert(1)' },
		{ group: 'controls', name: 'NUL-spliced scheme', source: 'java\u0000script:alert(1)' },
		{ group: 'controls', name: 'C1-spliced scheme', source: 'java\u0085script:alert(1)' },
		{ group: 'controls', name: 'slash-spliced protocol-relative', source: '/\t/evil.dev' },
		{ group: 'controls', name: 'leading-space scheme', source: '  javascript:alert(1)' },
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
		// scheme survives, decoded.
		{ group: 'entities', name: 'decimal entity scheme', source: '&#106;avascript:x' },
		{ group: 'entities', name: 'hex entity scheme', source: '&#x6a;avascript:x' },
		{ group: 'entities', name: 'named colon', source: 'javascript&colon;x' },
		{ group: 'entities', name: 'double-encoded colon', source: 'javascript&amp;colon;x' },
		{ group: 'entities', name: 'entity protocol-relative', source: '&sol;&sol;evil.dev' },
		{
			group: 'entities',
			name: 'entity-obfuscated allowed scheme',
			source: 'https&colon;&sol;&sol;ok.dev',
			value: 'https://ok.dev',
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
	]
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
 * the branching, self-holding, shared-`pre`, shared, reversed-iterator, and sparse builders,
 * and a document deeper than the cap when `deep` is set.
 *
 * @param deep - If `true`, the list keeps the documents that reach nesting level `MAX_DEPTH` and
 * ends with one deeper than the cap; if `false`, it holds only documents whose elements all sit
 * above level `MAX_DEPTH`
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
		...(deep ? [buildDeepHTMLDocument(MAX_DEPTH + 40)] : []),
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
 * equals.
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
				if (current.category !== 'document' && frame.depth >= MAX_DEPTH) {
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
