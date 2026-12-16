/**
 * Logins reserved for groups of computers (§app.claude-logins/reserved): the record's read and changes, and a
 * login's reservation, as commands any script can run. Part of the command catalogue, spread into OTHER_ENTRIES
 * (rules: agents/server/commands/overview.md). Pure, erasable syntax only.
 */
import type { CommandEntry, CommandParam } from "./types.ts";

const groupId: CommandParam = { type: "string", description: "The group's id: 1 to 64 letters, digits, dots, dashes or underscores", in: "path", key: "id", required: true };
const loginId: CommandParam = { type: "string", description: "The login's id (l-…)", in: "path", key: "id", required: true };

export const LOGIN_RESERVATION_ENTRIES: CommandEntry[] = [
  {
    id: "login-reservations.get",
    label: "Show Login Reservations",
    summary: "Whether logins can be reserved for groups of computers, what a linked computer in no group gets, the texts chats show, the groups (each a label and the callers in it) and which login is reserved for which group.",
    effect: "looks",
    params: {},
    route: { method: "GET", path: "/api/login-reservations" },
    sessionKey: null,
    sessionFile: "never",
    meshNeed: "sessions",
  },
  {
    id: "login-reservations.set",
    label: "Set Login Reservations",
    summary: "Turn login reservations on or off, and optionally set what a linked computer in no group gets and replace the texts chats show and the whole list of groups. Off, nobody uses a reserved login until they are on again or it is unreserved. A group dropped from the list leaves its logins reserved and unused until it is listed again or they are unreserved; a caller may be in one group only.",
    effect: "changes",
    params: {
      on: { type: "boolean", description: "Reservations on (true) or off (false)", in: "body", required: true },
      "unlisted-peers": { type: "string", enum: ["refuse", "unreserved"], description: "What a linked computer in no group gets while on: no Claude login (refuse), or the logins nobody reserved (unreserved). Left out, it stays as it is", in: "body", key: "unlistedPeers" },
      texts: { type: "json", description: "Optional texts {noLogin, limited, signIn, off}, plain text of at most 200 characters each", in: "body" },
      groups: { type: "json", description: "Optional list of groups [{id, label, callers}], replacing the current list", in: "body" },
    },
    route: { method: "PUT", path: "/api/login-reservations" },
    sessionKey: null,
    sessionFile: "never",
    meshNeed: "admin",
  },
  {
    id: "login-reservations.group.set",
    label: "Set Reservation Group",
    summary: "Add a group of computers, or replace one: its label and the callers in it (peer:<node id>, operator or ext:<id>). A caller may be in one group only.",
    effect: "changes",
    params: {
      group: groupId,
      label: { type: "string", description: "The group's name, at most 80 characters", in: "body", required: true },
      callers: { type: "list", description: "The callers in the group; at most 512 in all groups together", in: "body", required: true },
    },
    route: { method: "PUT", path: "/api/login-reservations/groups/:id" },
    sessionKey: null,
    sessionFile: "never",
    meshNeed: "admin",
  },
  {
    id: "login-reservations.group.delete",
    label: "Delete Reservation Group",
    summary: "Remove a group. The logins reserved for it stay reserved and nobody uses them, until a group with the same id is added again, the computer that moved one here takes it back, or they are unreserved.",
    effect: "changes",
    params: { group: groupId },
    route: { method: "DELETE", path: "/api/login-reservations/groups/:id" },
    sessionKey: null,
    sessionFile: "never",
    meshNeed: "admin",
  },
  {
    id: "login-reservations.login.reserve",
    label: "Reserve Login for Group",
    summary: "Reserve a Claude login on this computer for a listed group: only chats its computers start use it. Its project and organization choices go back to No preference.",
    effect: "changes",
    params: { login: loginId, group: { type: "string", description: "A listed group's id", in: "body", required: true } },
    route: { method: "PUT", path: "/api/claude/accounts/:id/reservation" },
    sessionKey: null,
    sessionFile: "never",
    meshNeed: "admin",
  },
  {
    id: "login-reservations.login.unreserve",
    label: "Unreserve Login",
    summary: "Make a reserved Claude login on this computer an ordinary one again, usable by everyone here; also one whose group was removed.",
    effect: "changes",
    params: { login: loginId },
    route: { method: "PUT", path: "/api/claude/accounts/:id/reservation", fixed: { group: null } },
    sessionKey: null,
    sessionFile: "never",
    meshNeed: "admin",
  },
];
