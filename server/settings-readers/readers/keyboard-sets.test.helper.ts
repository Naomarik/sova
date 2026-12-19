// The keyboard sets: GET and PUT read them through the owner's own routes alone.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [{ module: "keybindings", names: ["readKeyboardSets", "writeKeyboardSets", "parseKeyboardSetsFile", "keyboardSetsPath"] }];
