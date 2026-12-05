'use client';

import { useState, type ReactNode } from 'react';
import { useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { CATEGORIES, CONDITIONS } from '@/convex/model/validators';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { toErrorMessage } from '@/lib/app-error';
import { CATEGORY_LABELS } from './categories';
import { CONDITION_LABELS } from './conditions';
import {
  EMPTY_TOOL_FORM,
  toToolFormValues,
  validateToolForm,
  type ToolFields,
  type ToolFormErrors,
  type ToolFormValues,
} from './tool-form';

type Submission =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'saving' }>
  | Readonly<{ status: 'failed'; message: string }>;

type EditableTool = ToolFields & Readonly<{ toolId: Id<'tools'> }>;

type ToolFormSheetProps = Readonly<{
  /** The tool to edit; without it the sheet lists a new tool. */
  tool?: EditableTool;
  trigger: ReactNode;
}>;

type ToolFormProps = Readonly<{
  values: ToolFormValues;
  errors: ToolFormErrors;
  submission: Submission;
  submitLabel: string;
  onChange: (change: Partial<ToolFormValues>) => void;
  onSubmit: () => void;
}>;

/** The tool fields with their errors. Pure display: the sheet owns the state. */
const ToolForm = ({
  values,
  errors,
  submission,
  submitLabel,
  onChange,
  onSubmit,
}: ToolFormProps) => (
  <form
    noValidate
    className="flex flex-1 flex-col gap-6 overflow-y-auto px-4"
    onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}
  >
    <FieldGroup>
      <Field data-invalid={errors.name !== undefined}>
        <FieldLabel htmlFor="tool-name">Name</FieldLabel>
        <Input
          id="tool-name"
          value={values.name}
          aria-invalid={errors.name !== undefined}
          onChange={(event) => {
            onChange({ name: event.target.value });
          }}
        />
        {errors.name !== undefined && <FieldError>{errors.name}</FieldError>}
      </Field>
      <Field data-invalid={errors.category !== undefined}>
        <FieldLabel htmlFor="tool-category">Category</FieldLabel>
        <Select
          value={values.category}
          onValueChange={(category) => {
            onChange({ category });
          }}
        >
          <SelectTrigger id="tool-category" aria-invalid={errors.category !== undefined}>
            <SelectValue placeholder="Choose a category" />
          </SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((category) => (
              <SelectItem key={category} value={category}>
                {CATEGORY_LABELS[category]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors.category !== undefined && <FieldError>{errors.category}</FieldError>}
      </Field>
      <Field data-invalid={errors.condition !== undefined}>
        <FieldLabel htmlFor="tool-condition">Condition</FieldLabel>
        <Select
          value={values.condition}
          onValueChange={(condition) => {
            onChange({ condition });
          }}
        >
          <SelectTrigger id="tool-condition" aria-invalid={errors.condition !== undefined}>
            <SelectValue placeholder="Choose a condition" />
          </SelectTrigger>
          <SelectContent>
            {CONDITIONS.map((condition) => (
              <SelectItem key={condition} value={condition}>
                {CONDITION_LABELS[condition]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors.condition !== undefined && <FieldError>{errors.condition}</FieldError>}
      </Field>
      <Field data-invalid={errors.description !== undefined}>
        <FieldLabel htmlFor="tool-description">Short description</FieldLabel>
        <Textarea
          id="tool-description"
          value={values.description}
          aria-invalid={errors.description !== undefined}
          onChange={(event) => {
            onChange({ description: event.target.value });
          }}
        />
        {errors.description !== undefined && <FieldError>{errors.description}</FieldError>}
      </Field>
    </FieldGroup>
    {submission.status === 'failed' && (
      <p role="alert" className="text-sm text-destructive">
        {submission.message}
      </p>
    )}
    <SheetFooter className="px-0">
      <Button type="submit" disabled={submission.status === 'saving'}>
        {submission.status === 'saving' ? 'Saving…' : submitLabel}
      </Button>
    </SheetFooter>
  </form>
);

/**
 * A side sheet to list a new tool or edit one of the caller's own. The server checks the
 * same rules and ownership; the form only explains them early.
 */
export const ToolFormSheet = ({ tool, trigger }: ToolFormSheetProps) => {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(EMPTY_TOOL_FORM);
  const [errors, setErrors] = useState<ToolFormErrors>({});
  const [submission, setSubmission] = useState<Submission>({ status: 'idle' });

  /** Starts from the tool as it is now, so a saved or remote change is never edited back. */
  const start = () => {
    setValues(tool === undefined ? EMPTY_TOOL_FORM : toToolFormValues(tool));
    setErrors({});
    // A save still in flight keeps its state, so reopening cannot submit it twice.
    setSubmission((current) => (current.status === 'saving' ? current : { status: 'idle' }));
  };

  const submit = () => {
    if (submission.status === 'saving') return;
    const result = validateToolForm(values);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSubmission({ status: 'saving' });
    const saved =
      tool === undefined
        ? create(result.fields)
        : update({ ...result.fields, toolId: tool.toolId });
    saved.then(
      () => {
        setOpen(false);
      },
      (error: unknown) => {
        setSubmission({ status: 'failed', message: toErrorMessage(error) });
      },
    );
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) start();
        setOpen(next);
      }}
    >
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{tool === undefined ? 'List a tool' : 'Edit tool'}</SheetTitle>
          <SheetDescription>
            Neighbours see the name, category, condition and description.
          </SheetDescription>
        </SheetHeader>
        <ToolForm
          values={values}
          errors={errors}
          submission={submission}
          submitLabel={tool === undefined ? 'List tool' : 'Save changes'}
          onChange={(change) => {
            setValues((current) => ({ ...current, ...change }));
          }}
          onSubmit={submit}
        />
      </SheetContent>
    </Sheet>
  );
};
