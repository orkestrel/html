import { fileURLToPath } from 'node:url'
import {
	collectMatrixOwed,
	executeScenarios,
	scanMatrix,
	scanMatrixCases,
	scanMatrixConflicts,
	scanMatrixIdle,
	scanMatrixSilent,
	scanMatrixSpoken,
	scanMatrixTransitions,
	scanMatrixUnlisted,
} from '@orkestrel/test'
import { readMatrix } from '@orkestrel/test/server'
import { describe, expect, it } from 'vitest'
import {
	buildHTMLStreamScenarios,
	cloneHTMLMatrixWithConflictingRow,
	cloneHTMLMatrixWithDroppedRow,
	cloneHTMLMatrixWithSpokenWhy,
	collectHTMLMatrixCases,
	createHTMLStreamScenarioContext,
	HTML_DISTILL_REGIONS,
	HTML_MATRIX_DIRECTORY,
	HTML_SANITIZE_NODES,
	HTML_SPOKEN_RULES,
	HTML_STREAM_EVENTS,
	HTML_STREAM_STATES,
	HTML_SURFACES,
} from '../../setupServer.js'

const MATRIX_DIRECTORY = fileURLToPath(HTML_MATRIX_DIRECTORY)
const HTML_MATRIX = readMatrix(MATRIX_DIRECTORY, 'html')
const STREAM_GUARDS = [{ surface: 'stream' }]

describe('integration — html decision and transition matrix', () => {
	it('passes structural and static conflict scans across ruled and today views', () => {
		expect(HTML_MATRIX.rows).toHaveLength(27)
		expect(HTML_MATRIX.findings).toEqual([])
		expect(scanMatrix(HTML_MATRIX)).toEqual([])
		expect(scanMatrixConflicts(HTML_MATRIX.rows, 'ruled')).toEqual([])
		expect(scanMatrixConflicts(HTML_MATRIX.rows, 'today')).toEqual([])
		expect(collectMatrixOwed([HTML_MATRIX])).toEqual([])
	})

	it('proves HTMLStream state-event completeness, determinism, reachability, and zero sinks', () => {
		expect(
			scanMatrixTransitions(HTML_MATRIX, {
				states: HTML_STREAM_STATES,
				events: HTML_STREAM_EVENTS,
				initial: ['open'],
				terminal: ['closed'],
				guards: STREAM_GUARDS,
				time: 'ruled',
			}),
		).toEqual([])
		expect(
			scanMatrixTransitions(HTML_MATRIX, {
				states: HTML_STREAM_STATES,
				events: HTML_STREAM_EVENTS,
				initial: ['open'],
				terminal: ['closed'],
				guards: STREAM_GUARDS,
				time: 'today',
			}),
		).toEqual([])
	})

	it('covers every html surface, sanitize node, distill region, stream state, and stream event', () => {
		expect(scanMatrixUnlisted(HTML_MATRIX, 'surface', HTML_SURFACES)).toEqual([])
		expect(scanMatrixUnlisted(HTML_MATRIX, 'node', HTML_SANITIZE_NODES)).toEqual([])
		expect(scanMatrixUnlisted(HTML_MATRIX, 'region', HTML_DISTILL_REGIONS)).toEqual([])
		expect(scanMatrixUnlisted(HTML_MATRIX, 'from', HTML_STREAM_STATES)).toEqual([])
		expect(scanMatrixUnlisted(HTML_MATRIX, 'event', HTML_STREAM_EVENTS)).toEqual([])
	})

	it('matches real HTML executions with zero silent or idle rows', async () => {
		const cases = await collectHTMLMatrixCases()
		const subjects = cases.map((entry) => entry.subject)

		expect(scanMatrixCases(HTML_MATRIX, cases, 'today')).toEqual([])
		expect(scanMatrixCases(HTML_MATRIX, cases, 'ruled')).toEqual([])
		expect(scanMatrixSilent(HTML_MATRIX, subjects, 'disposition', 'today')).toEqual([])
		expect(
			scanMatrixSilent(
				HTML_MATRIX,
				subjects.filter((subject) => subject.surface !== 'stream'),
				'rendered',
				'today',
			),
		).toEqual([])
		expect(
			scanMatrixSilent(
				HTML_MATRIX,
				subjects.filter((subject) => subject.surface === 'stream'),
				'to',
				'today',
			),
		).toEqual([])
		expect(scanMatrixIdle(HTML_MATRIX, subjects, 'today')).toEqual([])
		expect(scanMatrixIdle(HTML_MATRIX, subjects, 'ruled')).toEqual([])
	})

	it('grounds every html prose rationale concept in checked condition columns', () => {
		expect(scanMatrixSpoken(HTML_MATRIX, HTML_SPOKEN_RULES)).toEqual([])
	})

	it('executes sequential HTMLStream transition scenarios without drift', async () => {
		await expect(
			executeScenarios(buildHTMLStreamScenarios(), createHTMLStreamScenarioContext),
		).resolves.toBeUndefined()
	})
})

describe('integration — html matrix planted-fault negative controls', () => {
	it('catches a dropped stream transition row through transition and case scanners', async () => {
		const mutated = cloneHTMLMatrixWithDroppedRow(HTML_MATRIX, 'html-24')
		const transitionFindings = scanMatrixTransitions(mutated, {
			states: HTML_STREAM_STATES,
			events: HTML_STREAM_EVENTS,
			initial: ['open'],
			terminal: ['closed'],
			guards: STREAM_GUARDS,
			time: 'ruled',
		})
		const caseFindings = scanMatrixCases(mutated, await collectHTMLMatrixCases(), 'today')

		expect(transitionFindings.some((finding) => finding.id.includes('open'))).toBe(true)
		expect(caseFindings.some((finding) => finding.rule === 'outcome')).toBe(true)
	})

	it('catches a planted conflicting outcome through scanMatrix', () => {
		const mutated = cloneHTMLMatrixWithConflictingRow(
			HTML_MATRIX,
			'html-6',
			'html-999',
			'disposition',
			'retained',
		)
		const findings = scanMatrix(mutated)

		expect(findings.some((finding) => finding.rule === 'conflict')).toBe(true)
	})

	it('catches an unlisted catalog value through scanMatrixUnlisted', () => {
		const findings = scanMatrixUnlisted(HTML_MATRIX, 'region', [...HTML_DISTILL_REGIONS, 'aside'])

		expect(findings.map((finding) => finding.id)).toEqual(['aside'])
	})

	it('catches an unreachable state through scanMatrixTransitions', () => {
		const findings = scanMatrixTransitions(HTML_MATRIX, {
			states: [...HTML_STREAM_STATES, 'paused'],
			events: HTML_STREAM_EVENTS,
			initial: ['open'],
			terminal: ['closed'],
			guards: STREAM_GUARDS,
			time: 'ruled',
		})

		expect(
			findings.some(
				(finding) =>
					finding.id === 'paused' && finding.detail === 'state is unreachable from initial',
			),
		).toBe(true)
	})

	it('catches a non-terminal deadlock sink through scanMatrixTransitions', () => {
		const trapped = cloneHTMLMatrixWithDroppedRow(
			cloneHTMLMatrixWithDroppedRow(HTML_MATRIX, 'html-26'),
			'html-27',
		)
		const findings = scanMatrixTransitions(trapped, {
			states: HTML_STREAM_STATES,
			events: HTML_STREAM_EVENTS,
			initial: ['open'],
			guards: STREAM_GUARDS,
			time: 'ruled',
		})

		expect(
			findings.some(
				(finding) =>
					finding.id === 'closed' &&
					finding.detail === 'reachable non-terminal state has no outgoing exit',
			),
		).toBe(true)
	})

	it('catches an ungrounded prose concept through scanMatrixSpoken', () => {
		const mutated = cloneHTMLMatrixWithSpokenWhy(
			HTML_MATRIX,
			'html-1',
			'Coalescing under a widened allowlist drops text.',
		)
		const findings = scanMatrixSpoken(mutated, HTML_SPOKEN_RULES)

		expect(
			findings.some((finding) => finding.id === 'html-1' && finding.rule === 'condition'),
		).toBe(true)
	})
})
