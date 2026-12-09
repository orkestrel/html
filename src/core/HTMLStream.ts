import type { HTMLNode, HTMLStreamInterface } from './types.js'
import { pinMembers } from '@orkestrel/contract'

/**
 * Owns the indexed cursor of one shallow document stream.
 *
 * @remarks
 * The stream enqueues one node per `pull` and closes after the last one, so a slow
 * consumer's backpressure holds and no node is read ahead of demand.
 *
 * @example
 * ```ts
 * import { HTMLStream, parseDocument } from '@orkestrel/html'
 *
 * const stream = new HTMLStream(parseDocument('<h1>Title</h1><p>Body</p>').children).result
 * for await (const node of stream) node.category // 'element', then 'element'
 * ```
 */
export class HTMLStream implements HTMLStreamInterface {
	readonly #children: readonly HTMLNode[]
	readonly #result: ReadableStream<HTMLNode>
	#index = 0

	constructor(children: readonly HTMLNode[]) {
		this.#children = children
		this.#result = new ReadableStream<HTMLNode>({
			pull: (controller) => this.#pull(controller),
		})
	}

	/** Exposes the stream over the children, in their order. */
	get result(): ReadableStream<HTMLNode> {
		return this.#result
	}

	#pull(controller: ReadableStreamDefaultController<HTMLNode>): void {
		const node = this.#children[this.#index]
		if (node === undefined) {
			controller.close()
			return
		}
		controller.enqueue(node)
		this.#index += 1
	}

	static {
		pinMembers(HTMLStream.prototype, 'HTMLStream')
	}
}
