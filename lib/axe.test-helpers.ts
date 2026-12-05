import axe from 'axe-core';

/** Ids of axe rules that fail in `container`. jsdom cannot measure colour contrast, so that rule is off. */
export const findAxeViolations = async (container: Element): Promise<readonly string[]> => {
  const { violations } = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
  });
  return violations.map(({ id }) => id);
};
