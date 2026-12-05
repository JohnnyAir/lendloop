import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Merges Tailwind class names, letting later classes win over conflicting earlier ones. */
export const cn = (...inputs: readonly ClassValue[]): string => twMerge(clsx(inputs));
