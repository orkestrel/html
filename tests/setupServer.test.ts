import { fileURLToPath } from 'node:url'
import { executeScenarios } from '@orkestrel/test'
import { readMatrix } from '@orkestrel/test/server'
import { describe, expect, it } from 'vitest'
import {
	buildHTMLStreamScenarios,
	cloneHTMLMatrixWithConflictingRow,
	cloneHTMLMatrixWithDroppedRow,
	cloneHTMLMatrixWithSpokenWhy,
	cloneHTMLMatrixWithTransitionTarget,
	collectHTMLMatrixCases,
	createHTMLStreamScenarioContext,
	HTML_MATRIX_DIRECTORY,
} from './setupServer.js'

describe('html matrix verification helpers', () => {
	it('collects distinct sanitize, distill, and stream cases for html', async () => {
		const cases = await collectHTMLMatrixCases()

		expect(cases).toHaveLength(28)
	})

	it('executes sequential HTMLStream transition scenarios against fresh contexts', async () => {
		await expect(
			executeScenarios(buildHTMLStreamScenarios(), createHTMLStreamScenarioContext),
		).resolves.toBeUndefined()
	})

	it('clones matrices with dropped, conflicting, retargeted, and spoken mutations without touching the original', () => {
		const matrix = readMatrix(fileURLToPath(HTML_MATRIX_DIRECTORY), 'html')
		const originalCount = matrix.rows.length
		const dropped = cloneHTMLMatrixWithDroppedRow(matrix, 'html-23')
		const conflicting = cloneHTMLMatrixWithConflictingRow(
			matrix,
			'html-6',
			'html-999',
			'disposition',
			'retained',
		)
		const retargeted = cloneHTMLMatrixWithTransitionTarget(matrix, 'html-24', 'open')
		const spoken = cloneHTMLMatrixWithSpokenWhy(matrix, 'html-1', 'Updated spoken rationale.')

		expect(matrix.rows).toHaveLength(originalCount)
		expect(dropped.rows).toHaveLength(originalCount - 1)
		expect(conflicting.rows).toHaveLength(originalCount + 1)
		expect(
			retargeted.rows
				.find((row) => row.id === 'html-24')
				?.outcomes.find((outcome) => outcome.key === 'to')?.value,
		).toBe('open')
		expect(spoken.rows.find((row) => row.id === 'html-1')?.why).toBe('Updated spoken rationale.')
	})
})
