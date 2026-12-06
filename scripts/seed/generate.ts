/**
 * Builds a development seed plan: realistic neighbours (Faker, en_GB) and the tools they lend,
 * with a few requests and loans in each state. Pure: the same seed and date give the same plan.
 */
import { Faker, base, en, en_GB } from '@faker-js/faker';
import type { Category, Condition } from '../../convex/model/validators.ts';
import type { SeedPlan, SeedRequest, SeedTool, SeedUser } from '../../convex/model/seed.ts';
import { SEED_EMAIL_DOMAIN } from '../../convex/model/seed.ts';
import { addDays, type IsoDate } from '../../convex/model/time.ts';

type CatalogueItem = Readonly<{ name: string; detail: string }>;

/** Tools neighbours actually lend, with one honest detail each. */
const CATALOGUE: Readonly<Record<Category, readonly CatalogueItem[]>> = {
  power_tools: [
    { name: 'Cordless drill', detail: 'Comes with two batteries and a set of bits.' },
    { name: 'Circular saw', detail: 'Blade was replaced last spring.' },
    { name: 'Jigsaw', detail: 'Includes wood and metal blades.' },
    { name: 'Orbital sander', detail: 'Spare sanding discs in the case.' },
    { name: 'Pressure washer', detail: 'Great for patios and bikes.' },
    { name: 'Hedge trimmer', detail: 'Electric, with a 10 m extension lead.' },
    { name: 'Angle grinder', detail: 'Bring your own safety glasses.' },
  ],
  hand_tools: [
    { name: 'Socket set', detail: 'Metric and imperial, 94 pieces.' },
    { name: 'Spirit level', detail: '120 cm, still dead accurate.' },
    { name: 'Tile cutter', detail: 'Handles tiles up to 60 cm.' },
    { name: 'Stud finder', detail: 'Detects wood, metal and live wires.' },
    { name: 'Pipe wrench', detail: 'Heavy but does the job.' },
    { name: 'Wallpaper steamer', detail: 'Makes stripping a room an afternoon job.' },
  ],
  garden: [
    { name: 'Lawn mower', detail: 'Petrol, self-propelled, starts first pull.' },
    { name: 'Leaf blower', detail: 'Cordless and fairly quiet.' },
    { name: 'Wheelbarrow', detail: 'Pneumatic tyre, recently pumped.' },
    { name: 'Lawn aerator', detail: 'Rolling spikes, easy on the back.' },
    { name: 'Long-handled loppers', detail: 'Cuts branches up to 5 cm.' },
    { name: 'Garden shredder', detail: 'Turns prunings into mulch.' },
  ],
  kitchen: [
    { name: 'Stand mixer', detail: 'Dough hook, whisk and beater included.' },
    { name: 'Pasta machine', detail: 'Clamp-on, with a ravioli attachment.' },
    { name: 'Slow cooker', detail: '6.5 litres, feeds a crowd.' },
    { name: 'Ice cream maker', detail: 'Freeze the bowl the night before.' },
    { name: 'Dehydrator', detail: 'Five trays, good for fruit and herbs.' },
    { name: 'Large stock pot', detail: '20 litres, for batch cooking.' },
  ],
  camping: [
    { name: 'Four-person tent', detail: 'Pitches in ten minutes, no leaks.' },
    { name: 'Camping stove', detail: 'Two burners, gas not included.' },
    { name: 'Cool box', detail: 'Keeps things cold for two days.' },
    { name: 'Sleeping bag', detail: 'Three-season, washed after every use.' },
    { name: 'Head torch', detail: 'Rechargeable, with a red-light mode.' },
    { name: 'Folding camp chairs (pair)', detail: 'With cup holders.' },
  ],
  cleaning: [
    { name: 'Carpet cleaner', detail: 'Shampoo not included.' },
    { name: 'Wet and dry vacuum', detail: 'Handles water and sawdust.' },
    { name: 'Window vacuum', detail: 'Streak-free windows in minutes.' },
    { name: 'Steam mop', detail: 'Two washable pads.' },
  ],
  other: [
    { name: 'Folding ladder', detail: 'Reaches 3.8 m, locks in four positions.' },
    { name: 'Projector and screen', detail: 'HDMI, good for garden film nights.' },
    { name: 'Sack truck', detail: 'Folds flat, takes 200 kg.' },
    { name: 'Gazebo', detail: '3 by 3 m, with side walls.' },
    { name: 'Sewing machine', detail: 'Threaded and ready to go.' },
  ],
};

const CONDITION_NOTES: Readonly<Record<Condition, string>> = {
  new: 'Barely used.',
  good: 'Well looked after.',
  fair: 'Some scuffs, works perfectly.',
  worn: 'Well loved but reliable.',
};

const CONDITION_WEIGHTS: readonly Readonly<{ value: Condition; weight: number }>[] = [
  { value: 'new', weight: 1 },
  { value: 'good', weight: 5 },
  { value: 'fair', weight: 3 },
  { value: 'worn', weight: 1 },
];

export type SeedOptions = Readonly<{ seed: number; users: number; today: IsoDate }>;

const createFaker = (seed: number): Faker => {
  const faker = new Faker({ locale: [en_GB, en, base] });
  faker.seed(seed);
  return faker;
};

const toUser = (faker: Faker, index: number): SeedUser => {
  const firstName = faker.person.firstName();
  const lastName = faker.person.lastName();
  const local = `${firstName}.${lastName}`.toLowerCase().replace(/[^a-z0-9.]/g, '');
  return { firstName, email: `${local}.${String(index + 1)}@${SEED_EMAIL_DOMAIN}` };
};

const toTools = (faker: Faker, ownerIndex: number): readonly SeedTool[] => {
  const categories = faker.helpers.arrayElements(Object.keys(CATALOGUE) as Category[], {
    min: 1,
    max: 4,
  });
  return categories.map((category) => {
    const item = faker.helpers.arrayElement(CATALOGUE[category]);
    const condition = faker.helpers.weightedArrayElement(CONDITION_WEIGHTS);
    return {
      ownerIndex,
      name: item.name,
      category,
      condition,
      description: `${item.detail} ${CONDITION_NOTES[condition]}`,
    };
  });
};

const toDateRange = (today: IsoDate, from: number, to: number) => ({
  startDate: addDays(today, from),
  endDate: addDays(today, to),
});

/**
 * Requests for one tool from different borrowers, so the views have something to show: a
 * current or overdue loan, a past returned loan, a pending request and a declined one. Every
 * plan has them all: the first tool always gets an overdue loan and the other three requests,
 * and the second tool a current loan.
 */
const toRequests =
  (faker: Faker, { users, today }: Pick<SeedOptions, 'users' | 'today'>) =>
  (tool: SeedTool, toolIndex: number): readonly SeedRequest[] => {
    const others = faker.helpers.shuffle(
      Array.from({ length: users }, (_, index) => index).filter(
        (index) => index !== tool.ownerIndex,
      ),
    );
    const [loanBorrower, returnedBorrower, pendingBorrower, declinedBorrower] = others;
    const roll = faker.number.float();
    const always = toolIndex === 0;
    const overdue = { ...toDateRange(today, -9, -3), status: 'approved' as const };
    const current = { ...toDateRange(today, -2, 4), status: 'approved' as const };
    const loan = always
      ? overdue
      : toolIndex === 1
        ? current
        : roll < 0.08
          ? overdue
          : roll < 0.3
            ? current
            : undefined;
    const candidates = [
      loan === undefined || loanBorrower === undefined
        ? undefined
        : { ...loan, borrowerIndex: loanBorrower },
      (faker.datatype.boolean(0.3) || always) && returnedBorrower !== undefined
        ? {
            ...toDateRange(today, -30, -26),
            status: 'returned' as const,
            borrowerIndex: returnedBorrower,
          }
        : undefined,
      (faker.datatype.boolean(0.35) || always) && pendingBorrower !== undefined
        ? {
            ...toDateRange(today, 6, 9),
            status: 'pending' as const,
            borrowerIndex: pendingBorrower,
          }
        : undefined,
      (faker.datatype.boolean(0.1) || always) && declinedBorrower !== undefined
        ? {
            ...toDateRange(today, 12, 13),
            status: 'declined' as const,
            borrowerIndex: declinedBorrower,
          }
        : undefined,
    ];
    return candidates
      .filter((request) => request !== undefined)
      .map((request) => ({ ...request, toolIndex }));
  };

/** A seed plan of `users` neighbours, their tools, and requests dated around `today`. */
export const generateSeedPlan = ({ seed, users, today }: SeedOptions): SeedPlan => {
  const faker = createFaker(seed);
  const seedUsers = Array.from({ length: users }, (_, index) => toUser(faker, index));
  const tools = seedUsers.flatMap((_, index) => toTools(faker, index));
  const requests = tools.flatMap(toRequests(faker, { users, today }));
  return { users: seedUsers, tools, requests };
};
