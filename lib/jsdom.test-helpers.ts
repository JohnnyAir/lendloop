import { vi } from 'vitest';

/**
 * Stubs the layout APIs jsdom lacks and Radix and cmdk (shadcn Tooltip, Combobox) call:
 * ResizeObserver and Element.scrollIntoView. Call once at the top of a jsdom test file.
 */
export const stubJsdomLayout = () => {
  // A function declaration, unlike an arrow function, can be called with `new`.
  const ResizeObserverStub = function ResizeObserverStub() {
    return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
  };
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  // eslint-disable-next-line functional/immutable-data -- jsdom has no scrollIntoView to spy on
  Element.prototype.scrollIntoView = vi.fn();
};
