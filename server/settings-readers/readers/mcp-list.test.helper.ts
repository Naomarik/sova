// A chat's list and a server's start read the list, its row and its approvals from these modules.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [{ module: "mcp/config", names: ["readComputerList", "readMcpFile"] }];
