'use client';

import { useState } from 'react';
import { CheckIcon, ChevronsUpDownIcon } from 'lucide-react';
import { CATEGORIES, type Category } from '@/convex/model/validators';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { CATEGORY_LABELS } from './categories';

const ALL_LABEL = 'All categories';

const OPTIONS: readonly Readonly<{ value: Category | undefined; label: string }>[] = [
  { value: undefined, label: ALL_LABEL },
  ...CATEGORIES.map((category) => ({ value: category, label: CATEGORY_LABELS[category] })),
];

type CategoryFilterProps = Readonly<{
  value: Category | undefined;
  onChange: (category: Category | undefined) => void;
}>;

/** Chooses one category, or all of them, from a searchable list (shadcn combobox). */
export const CategoryFilter = ({ value, onChange }: CategoryFilterProps) => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label="Filter by category"
          className="w-full justify-between sm:w-56"
        >
          {value === undefined ? ALL_LABEL : CATEGORY_LABELS[value]}
          <ChevronsUpDownIcon className="opacity-50" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) p-0 sm:w-56" align="start">
        <Command>
          <CommandInput placeholder="Search categories…" />
          <CommandList>
            <CommandEmpty>No category found.</CommandEmpty>
            <CommandGroup>
              {OPTIONS.map((option) => (
                <CommandItem
                  key={option.label}
                  value={option.label}
                  onSelect={() => {
                    if (option.value !== value) onChange(option.value);
                    setOpen(false);
                  }}
                >
                  {option.label}
                  <CheckIcon
                    aria-hidden
                    className={cn('ml-auto', option.value === value ? 'opacity-100' : 'opacity-0')}
                  />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
