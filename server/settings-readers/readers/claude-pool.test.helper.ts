// The pool is read through its running agent (imported as ./claude-pool or ./claude-pool/index).
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "claude-pool", names: ["poolAgent"] },
    { module: "claude-pool/index", names: ["poolAgent"] },
  ];
