import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import {
	appendMatrixConflict,
	collectMatrixOwed,
	dropMatrixRow,
	executeScenarios,
	replaceMatrixObserved,
	replaceMatrixWhy,
	resolveMatrix,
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
import { createHTML } from '@src/core'
import { describe, expect, it } from 'vitest'
import { parseBaselineHandle, sanitizeBaselineHTML } from '../../setup.js'
import {
	buildCheckboxSubjects,
	buildHTMLStreamScenarios,
	CHECKBOX_AXES,
	CHECKBOX_SPOKEN_RULES,
	collectCheckboxMatrixCases,
	collectHTMLMatrixCases,
	createHTMLStreamScenarioContext,
	HTML_DISTILL_REGIONS,
	HTML_MATRIX_DIRECTORY,
	HTML_SANITIZE_NODES,
	HTML_SPOKEN_RULES,
	HTML_STREAM_EVENTS,
	HTML_STREAM_STATES,
	HTML_SURFACES,
	observeCheckboxCase,
	renderCheckboxSource,
	resolveCheckboxOptions,
} from '../../setupServer.js'

const MATRIX_DIRECTORY = fileURLToPath(HTML_MATRIX_DIRECTORY)
const HTML_MATRIX = readMatrix(MATRIX_DIRECTORY, 'html')
const CHECKBOX_MATRIX = readMatrix(MATRIX_DIRECTORY, 'checkbox')
const STREAM_GUARDS = [{ surface: 'stream' }]

describe('integration — html decision and transition matrix', () => {
	it('passes structural and static conflict scans across ruled and today views', () => {
		expect(HTML_MATRIX.rows).toHaveLength(36)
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

describe('integration — checkbox decision matrix', () => {
	it('passes structural, conflict, and owed scans', () => {
		expect(CHECKBOX_MATRIX.rows).toHaveLength(10)
		expect(CHECKBOX_MATRIX.findings).toEqual([])
		expect(scanMatrix(CHECKBOX_MATRIX)).toEqual([])
		expect(scanMatrixConflicts(CHECKBOX_MATRIX.rows, 'ruled')).toEqual([])
		expect(scanMatrixConflicts(CHECKBOX_MATRIX.rows, 'today')).toEqual([])
		expect(collectMatrixOwed([CHECKBOX_MATRIX])).toEqual([])
	})

	it('covers every value of every condition column', () => {
		const columns = CHECKBOX_MATRIX.axes
			.filter((axis) => axis.part === 'condition')
			.map((axis) => axis.column)
		expect(Object.keys(CHECKBOX_AXES)).toEqual(columns)
		expect(
			Object.entries(CHECKBOX_AXES).flatMap(([column, values]) =>
				scanMatrixUnlisted(CHECKBOX_MATRIX, column, values),
			),
		).toEqual([])
	})

	it('matches a real sanitize of every combination with zero silent or idle rows', () => {
		const cases = collectCheckboxMatrixCases()
		const subjects = cases.map((entry) => entry.subject)

		expect(scanMatrixCases(CHECKBOX_MATRIX, cases, 'today')).toEqual([])
		expect(scanMatrixCases(CHECKBOX_MATRIX, cases, 'ruled')).toEqual([])
		expect(
			['disposition', 'written', 'second', 'reparse'].flatMap((key) =>
				scanMatrixSilent(CHECKBOX_MATRIX, subjects, key, 'today'),
			),
		).toEqual([])
		expect(scanMatrixIdle(CHECKBOX_MATRIX, subjects, 'today')).toEqual([])
		expect(scanMatrixIdle(CHECKBOX_MATRIX, subjects, 'ruled')).toEqual([])
	}, 60_000)

	it('grounds every rationale concept in checked condition columns', () => {
		expect(scanMatrixSpoken(CHECKBOX_MATRIX, CHECKBOX_SPOKEN_RULES)).toEqual([])
	})

	it('equals the baseline document for every combination the matrix drops', () => {
		const dropped = buildCheckboxSubjects().filter(
			(subject) => resolveMatrix(CHECKBOX_MATRIX, subject, 'today').disposition === 'dropped',
		)
		const changed = dropped.filter((subject) => {
			const source = renderCheckboxSource(subject)
			const options = resolveCheckboxOptions(subject)
			return !isDeepStrictEqual(
				createHTML(source).sanitize(options).document,
				sanitizeBaselineHTML(parseBaselineHandle(source), options).document,
			)
		})
		expect(dropped.length).toBeGreaterThan(0)
		expect(changed).toEqual([])
	}, 60_000)

	it('catches one planted fault through each scanner', () => {
		const subjects = buildCheckboxSubjects()
		const kept = observeCheckboxCase({
			elements: 'named',
			attributes: 'default',
			type: 'checkbox',
			mark: 'checked',
			letters: 'lower',
			place: 'paragraph',
		})
		const conflicted = appendMatrixConflict(CHECKBOX_MATRIX, 'checkbox-6', 'disposition', 'kept')
		const ungrounded = replaceMatrixWhy(
			CHECKBOX_MATRIX,
			'checkbox-9',
			'A named input inside a removed subtree goes whole.',
		)

		expect(scanMatrix(conflicted).map((finding) => finding.rule)).toContain('conflict')
		expect(scanMatrixConflicts(conflicted.rows, 'ruled').length).toBeGreaterThan(0)
		expect(
			Object.entries(CHECKBOX_AXES).flatMap(([column, values]) =>
				scanMatrixUnlisted(CHECKBOX_MATRIX, column, [...values, `${column}Planted`]).map(
					(finding) => finding.id,
				),
			),
		).toEqual(Object.keys(CHECKBOX_AXES).map((column) => `${column}Planted`))
		expect(
			scanMatrixCases(CHECKBOX_MATRIX, [
				replaceMatrixObserved(kept, 'written', 'type="checkbox" name="n" disabled'),
			]).map((finding) => finding.rule),
		).toEqual(['outcome'])
		expect(
			scanMatrixSilent(dropMatrixRow(CHECKBOX_MATRIX, 'checkbox-7'), subjects, 'written').length,
		).toBeGreaterThan(0)
		expect(
			scanMatrixIdle(
				CHECKBOX_MATRIX,
				subjects.filter((subject) => subject.place !== 'deep'),
			).map((finding) => finding.id),
		).toEqual(['checkbox-10'])
		expect(
			scanMatrixSpoken(ungrounded, CHECKBOX_SPOKEN_RULES).map((finding) => finding.id),
		).toEqual(['checkbox-9'])
	})
})

describe('integration — html matrix planted-fault negative controls', () => {
	it('catches a dropped stream transition row through transition and case scanners', async () => {
		const mutated = dropMatrixRow(HTML_MATRIX, 'html-24')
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
		const mutated = appendMatrixConflict(
			HTML_MATRIX,
			'html-6',
			'disposition',
			'retained',
			'html-999',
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
		const trapped = dropMatrixRow(dropMatrixRow(HTML_MATRIX, 'html-26'), 'html-27')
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
		const mutated = replaceMatrixWhy(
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
