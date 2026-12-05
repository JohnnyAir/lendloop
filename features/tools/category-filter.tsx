import { CATEGORIES, isCategory, type Category } from '@/convex/model/validators';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { CATEGORY_LABELS } from './categories';

const ALL = 'all';

type CategoryFilterProps = Readonly<{
  value: Category | undefined;
  onChange: (category: Category | undefined) => void;
}>;

/** Chooses one category, or all of them. */
export const CategoryFilter = ({ value, onChange }: CategoryFilterProps) => (
  <ToggleGroup
    type="single"
    variant="outline"
    size="sm"
    aria-label="Filter by category"
    className="flex-wrap"
    value={value ?? ALL}
    onValueChange={(next) => {
      // Radix sends '' when the pressed item is clicked again; keep the current choice.
      if (next === '') return;
      onChange(isCategory(next) ? next : undefined);
    }}
  >
    <ToggleGroupItem value={ALL}>All</ToggleGroupItem>
    {CATEGORIES.map((category) => (
      <ToggleGroupItem key={category} value={category}>
        {CATEGORY_LABELS[category]}
      </ToggleGroupItem>
    ))}
  </ToggleGroup>
);
