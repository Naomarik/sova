// Types of runtime.mjs for the TypeScript tests that import it (jiti is the installed pi's, untyped here).
/** The installed pi package's directory. */
export const packageDir: string;
/** This extension's folder. */
export const root: string;
/** The installed pi's CLI entry. */
export const cli: string;
/** A jiti instance resolving pi's packages to the installed copy. */
export const jiti: { import(id: string): Promise<unknown> };
