import type { HTMLDocument, HTMLParseResult } from './types.js'
import { HTMLParse } from './HTMLParse.js'

/**
 * Parses an HTML string into a total, depth-bounded document AST - a page and a bare
 * fragment are the same shape.
 *
 * @remarks
 * Parsing is total: malformed markup recovers per the package's documented recovery table
 * instead of throwing, so there is no error path to handle. An exhausted heap
 * ends the process, as does a run past the host's array length. The result never
 * carries two adjacent text siblings, which is what keeps a document equal to its own
 * reparsed serialization.
 *
 * @param html - The HTML page or fragment source
 * @returns The parsed document; malformed input recovers without throwing
 *
 * @example
 * ```ts
 * import { parseDocument, renderHTML } from '@orkestrel/html'
 *
 * renderHTML(parseDocument('<p>One<p>Two')) // '<p>One</p><p>Two</p>'
 * ```
 */
export function parseDocument(html: string): HTMLDocument {
	return new HTMLParse(html, { traced: false }).result[0]
}

/**
 * Parses an HTML string with original-input node regions.
 *
 * @remarks
 * This is the single document walk that turns source into an AST; `parseDocument` runs the
 * same walk and records no span. The returned map is operation-owned, and a node with no
 * single source has no entry. When the walk records more spans than the host holds in one
 * collection - one for each element, comment, and doctype, one for each text piece before
 * adjacent pieces merge, and one for the document - the map is empty and the document is
 * complete.
 *
 * @param html - The HTML page or fragment source
 * @returns The parsed document and its operation-owned spans
 *
 * @example
 * ```ts
 * import { parseProvenance } from '@orkestrel/html'
 *
 * const [document, spans] = parseProvenance('<p>One</p>\r\n<p>Two</p>')
 * const second = document.children[2]
 * second === undefined ? undefined : spans.get(second) // { start: 12, end: 22 }
 * ```
 */
export function parseProvenance(html: string): HTMLParseResult {
	return new HTMLParse(html).result
}
