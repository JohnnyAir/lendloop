import { checkText, type TextCheck } from '@/convex/model/text';
import {
  isCategory,
  isCondition,
  TOOL_DESCRIPTION_MAX,
  TOOL_NAME_MAX,
  type Category,
  type Condition,
} from '@/convex/model/validators';

/** What the tool form holds while someone edits it. Selects start empty. */
export type ToolFormValues = Readonly<{
  name: string;
  category: string;
  condition: string;
  description: string;
}>;

export type ToolFields = Readonly<{
  name: string;
  category: Category;
  condition: Condition;
  description: string;
}>;

export type ToolFormErrors = Readonly<Partial<Record<keyof ToolFormValues, string>>>;

export type ToolFormResult =
  Readonly<{ ok: true; fields: ToolFields }> | Readonly<{ ok: false; errors: ToolFormErrors }>;

export const EMPTY_TOOL_FORM: ToolFormValues = {
  name: '',
  category: '',
  condition: '',
  description: '',
};

type TextReason = Extract<TextCheck, { ok: false }>['reason'];

const TEXT_MESSAGES: Readonly<
  Record<TextReason, (field: Readonly<{ label: string; max: number }>) => string>
> = {
  empty: ({ label }) => `Enter a ${label}.`,
  too_long: ({ max }) => `Use at most ${String(max)} characters.`,
  control_characters: () => 'Remove line breaks and special characters.',
};

/** The message for a failed `checkText`, or undefined when it passed. */
export const textMessage = (check: TextCheck, field: Readonly<{ label: string; max: number }>) =>
  check.ok ? undefined : TEXT_MESSAGES[check.reason](field);

/**
 * Checks the form with the same text rules and limits the server uses (`checkText` backs
 * `parseToolName` and `parseToolDescription`), so the form accepts exactly what `tools.create`
 * and `tools.update` accept, and says why when it does not.
 */
export const validateToolForm = (values: ToolFormValues): ToolFormResult => {
  const name = checkText(values.name, { max: TOOL_NAME_MAX });
  const description = checkText(values.description, { max: TOOL_DESCRIPTION_MAX });
  const { category, condition } = values;
  if (name.ok && description.ok && isCategory(category) && isCondition(condition)) {
    return {
      ok: true,
      fields: { name: name.value, category, condition, description: description.value },
    };
  }
  return {
    ok: false,
    errors: {
      name: textMessage(name, { label: 'name', max: TOOL_NAME_MAX }),
      category: isCategory(category) ? undefined : 'Choose a category.',
      condition: isCondition(condition) ? undefined : 'Choose a condition.',
      description: textMessage(description, {
        label: 'short description',
        max: TOOL_DESCRIPTION_MAX,
      }),
    },
  };
};

/** The form's starting values for an existing tool. */
export const toToolFormValues = ({
  name,
  category,
  condition,
  description,
}: ToolFields): ToolFormValues => ({ name, category, condition, description });
