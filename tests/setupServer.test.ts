import { executeScenarios } from '@orkestrel/test'
import { SAFE_ATTRIBUTES, SAFE_ELEMENTS } from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	buildCheckboxSubjects,
	buildHTMLStreamScenarios,
	CHECKBOX_AXES,
	CHECKBOX_SPOKEN_RULES,
	CHECKBOX_WIDENED_ATTRIBUTES,
	collectCheckboxMatrixCases,
	collectHTMLMatrixCases,
	createHTMLStreamScenarioContext,
	observeCheckboxCase,
	renderCheckboxSource,
	resolveCheckboxOptions,
} from './setupServer.js'

describe('html matrix verification helpers', () => {
	it('collects distinct sanitize, distill, and stream cases for html', async () => {
		const cases = await collectHTMLMatrixCases()

		expect(cases).toHaveLength(37)
	})

	it('writes the source and resolves the options one checkbox subject describes', () => {
		const subject = {
			elements: 'named',
			attributes: 'widened',
			type: 'foldedCheckbox',
			mark: 'checked',
			letters: 'upperBoth',
			place: 'listItem',
		}

		expect(renderCheckboxSource(subject)).toBe(
			'<ul><li><INPUT TYPE="ChEcKbOx" CHECKED NAME="n" FORM="f" VALUE="v" CLASS="c"' +
				' STYLE="color:red" ONCLICK="x()" FORMACTION="javascript:x" AUTOFOCUS> Weigh</li></ul>',
		)
		expect(resolveCheckboxOptions(subject)).toEqual({
			elements: [...SAFE_ELEMENTS, 'label', 'input'],
			attributes: [...SAFE_ATTRIBUTES, ...CHECKBOX_WIDENED_ATTRIBUTES],
		})
		expect(resolveCheckboxOptions({ elements: 'default', attributes: 'default' })).toEqual({})
		expect(resolveCheckboxOptions({ elements: 'default', attributes: 'empty' })).toEqual({
			attributes: [],
		})
	})

	it('refuses a checkbox subject whose type or place no table names', () => {
		expect(() => renderCheckboxSource({ type: 'planted', place: 'paragraph' })).toThrow(
			'Missing checkbox type',
		)
		expect(() => renderCheckboxSource({ type: 'checkbox', place: 'planted' })).toThrow(
			'Missing checkbox place',
		)
	})

	it('collects one checkbox case for each distinct subject, over every value of every axis', () => {
		const subjects = buildCheckboxSubjects()
		const cases = collectCheckboxMatrixCases()

		expect(cases.map((entry) => entry.subject)).toEqual(subjects)
		expect(new Set(subjects.map((subject) => Object.values(subject).join('/'))).size).toBe(
			subjects.length,
		)
		// 2 elements x 3 attributes x 20 types x 2 marks x 4 letters x 6 places, and 80 deep subjects.
		expect(subjects).toHaveLength(5840)
		expect(
			Object.entries(CHECKBOX_AXES).flatMap(([column, values]) =>
				values.filter((value) => subjects.every((subject) => subject[column] !== value)),
			),
		).toEqual([])
		expect(CHECKBOX_SPOKEN_RULES.flatMap(([, fields]) => fields)).toEqual(
			Object.keys(CHECKBOX_AXES),
		)
	}, 60_000)

	it('observes the exact attributes of a kept checkbox and the absence of a dropped one', () => {
		const subject = {
			elements: 'named',
			attributes: 'widened',
			type: 'checkbox',
			mark: 'unchecked',
			letters: 'lower',
			place: 'tableCell',
		}

		expect(observeCheckboxCase(subject).observed).toEqual({
			disposition: 'kept',
			written: 'inertUnchecked',
			second: 'equal',
			reparse: 'equal',
		})
		expect(observeCheckboxCase({ ...subject, elements: 'default' }).observed).toEqual({
			disposition: 'dropped',
			written: 'absent',
			second: 'equal',
			reparse: 'equal',
		})
	})

	it('executes sequential HTMLStream transition scenarios against fresh contexts', async () => {
		await expect(
			executeScenarios(buildHTMLStreamScenarios(), createHTMLStreamScenarioContext),
		).resolves.toBeUndefined()
	})
})
