# Checkbox

Which `input` elements does `sanitize` keep, and which attributes does it write on each one?

## Reading

- Each row is one rule: every non-blank condition cell must match for the row to fire.
- Blank condition cells impose no restriction on that column.
- `holds` rows describe implemented behavior verified against `'ruled'` and `'today'`.
- `owed <unit>` rows record target behavior not yet delivered; `out` rows are retired.

## Axes

| column      | part      | from                                                                                                                                                                                                                                                                 |
| ----------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| elements    | condition | `HTMLSanitizeOptions.elements`, omitted or naming `input` (`default`, `named`)                                                                                                                                                                                       |
| attributes  | condition | `HTMLSanitizeOptions.attributes`, omitted, empty, or naming `name`, `form`, `onclick`, `autofocus`, and `value` (`default`, `empty`, `widened`)                                                                                                                      |
| type        | condition | Written `type` attribute (`checkbox`, `foldedCheckbox`, `checkboxFirst`, `checkboxSecond`, `absent`, `valueless`, `blank`, `text`, `password`, `hidden`, `submit`, `image`, `file`, `radio`, `button`, `reset`, `padded`, `nullCharacter`, `kelvinSign`, `suffixed`) |
| mark        | condition | Written `checked` attribute (`checked`, `unchecked`)                                                                                                                                                                                                                 |
| letters     | condition | Part of the tag written in capital letters (`lower`, `upperElement`, `upperAttribute`, `upperBoth`)                                                                                                                                                                  |
| place       | condition | Position in the document (`paragraph`, `listItem`, `label`, `tableCell`, `unwrapped`, `removed`, `deep`): `unwrapped` is inside an element outside the allowlist, `removed` is inside an `UNSAFE_ELEMENTS` subtree, and `deep` is past `MAX_DEPTH`                   |
| disposition | outcome   | Whether the sanitized document holds the element (`kept`, `dropped`)                                                                                                                                                                                                 |
| written     | outcome   | Every attribute of the sanitized element in order: `type="checkbox" checked disabled` (`inertChecked`), `type="checkbox" disabled` (`inertUnchecked`), or no element (`absent`)                                                                                      |
| second      | outcome   | Result of a second `sanitize` with the same options against the first (`equal`)                                                                                                                                                                                      |
| reparse     | outcome   | Result of a `sanitize` after `parseDocument(renderHTML(...))` against the first (`equal`)                                                                                                                                                                            |

## Kept element

| id         | elements | type                                        | mark      | place                                                    | disposition | written        | second | reparse | why                                                                                        | state | today |
| ---------- | -------- | ------------------------------------------- | --------- | -------------------------------------------------------- | ----------- | -------------- | ------ | ------- | ------------------------------------------------------------------------------------------ | ----- | ----- |
| checkbox-1 | named    | checkbox \| foldedCheckbox \| checkboxFirst | checked   | paragraph \| listItem \| label \| tableCell \| unwrapped | kept        | inertChecked   | equal  | equal   | A named input whose first type is a checkbox is built inert with the checked mark.         | holds |       |
| checkbox-2 | named    | checkbox \| foldedCheckbox \| checkboxFirst | unchecked | paragraph \| listItem \| label \| tableCell \| unwrapped | kept        | inertUnchecked | equal  | equal   | A named input whose first type is a checkbox is built inert with no mark the source lacks. | holds |       |

## Axes that change nothing

| id         | elements | attributes       | type                                        | letters                                              | place                                                    | disposition | why                                                                                               | state | today |
| ---------- | -------- | ---------------- | ------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------- | ----- | ----- |
| checkbox-3 | named    | default \| empty | checkbox \| foldedCheckbox \| checkboxFirst |                                                      | paragraph \| listItem \| label \| tableCell \| unwrapped | kept        | A default or empty attributes allowlist removes no fixed attribute, because the element is built. | holds |       |
| checkbox-4 | named    | widened          | checkbox \| foldedCheckbox \| checkboxFirst |                                                      | paragraph \| listItem \| label \| tableCell \| unwrapped | kept        | A widened attributes allowlist adds nothing, because the built element copies no written value.   | holds |       |
| checkbox-5 | named    |                  | checkbox \| foldedCheckbox \| checkboxFirst | lower \| upperElement \| upperAttribute \| upperBoth | paragraph \| listItem \| label \| tableCell \| unwrapped | kept        | Capital letters in the element or attribute name change nothing, because a browser folds both.    | holds |       |

## Dropped element

| id          | elements | type                                                                                                              | place   | disposition | written | second | reparse | why                                                                                                            | state | today |
| ----------- | -------- | ----------------------------------------------------------------------------------------------------------------- | ------- | ----------- | ------- | ------ | ------- | -------------------------------------------------------------------------------------------------------------- | ----- | ----- |
| checkbox-6  | default  |                                                                                                                   |         | dropped     | absent  | equal  | equal   | The default elements allowlist keeps the whole floor, so every input goes.                                     | holds |       |
| checkbox-7  |          | absent \| valueless \| blank \| text \| password \| hidden \| submit \| image \| file \| radio \| button \| reset |         | dropped     | absent  | equal  | equal   | An input of any other type can hold, send, or fetch a value, so it goes whole.                                 | holds |       |
| checkbox-8  |          | checkboxSecond \| padded \| nullCharacter \| kelvinSign \| suffixed                                               |         | dropped     | absent  | equal  | equal   | A browser reads the first type with no trim and folds ASCII letters alone, so these spellings are text fields. | holds |       |
| checkbox-9  |          |                                                                                                                   | removed | dropped     | absent  | equal  | equal   | A removed subtree goes whole with the input inside it.                                                         | holds |       |
| checkbox-10 |          |                                                                                                                   | deep    | dropped     | absent  | equal  | equal   | Past the deepest level an element is read as text, and an input holds none.                                    | holds |       |
