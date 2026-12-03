import { executeScenarios } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import {
	buildHTMLStreamScenarios,
	collectHTMLMatrixCases,
	createHTMLStreamScenarioContext,
} from './setupServer.js'

describe('html matrix verification helpers', () => {
	it('collects distinct sanitize, distill, and stream cases for html', async () => {
		const cases = await collectHTMLMatrixCases()

		expect(cases).toHaveLength(34)
	})

	it('executes sequential HTMLStream transition scenarios against fresh contexts', async () => {
		await expect(
			executeScenarios(buildHTMLStreamScenarios(), createHTMLStreamScenarioContext),
		).resolves.toBeUndefined()
	})
})
