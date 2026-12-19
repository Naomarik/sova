// This browser's look: the modules that open its localStorage keys (the page's own modules, read through no server reader).
// The key's own definition, and every import of it (pi's theme has a THEME_KEY of its own, a symbol: not this one).
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [{ access: /\bTHEME_KEY = "sova:theme"|import\s*\{[^}]*\bTHEME_KEY\b[^}]*\}\s*from\s*["'][^"']*\/theme(-prepaint)?["']/ }];
