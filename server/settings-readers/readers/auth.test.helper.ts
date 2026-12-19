// pi's credentials as Sova reads them itself (each chat's pi runtime reads the file on its own).
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "harness/pi/sign-in", names: ["storedKeyOf", "piProviderKeys", "piProviderSignIn"] },
    { module: "auth-status", names: ["readAuthStatus", "readOpenAiSignIn"] },
  ];
