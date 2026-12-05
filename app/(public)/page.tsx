import { HeroActions } from '@/features/public-tools/hero-actions';
import { PublicToolsSection } from '@/features/public-tools/public-tools-section';

const HomePage = () => (
  <>
    <section className="mx-auto flex w-full max-w-6xl flex-col items-center gap-6 px-4 py-20 text-center sm:px-6 sm:py-28">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">LendLoop</h1>
      <p className="max-w-xl text-lg text-muted-foreground sm:text-xl">
        Borrow what you need. Lend what you don&apos;t.
      </p>
      <p className="max-w-xl text-sm text-muted-foreground">
        A neighbourhood board for drills, ladders, tents and everything in between.
      </p>
      <HeroActions />
    </section>
    <section
      aria-labelledby="available-tools"
      className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-24 sm:px-6"
    >
      <h2 id="available-tools" className="text-2xl font-semibold tracking-tight">
        Available today
      </h2>
      <PublicToolsSection />
    </section>
  </>
);

export default HomePage;
