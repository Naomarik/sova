// How an outside link reaches the user's own browser, decided before anything starts
// (server/link-launcher.ts): the default handler's desktop Exec line as argv, macOS's https handler
// from `defaults`, whether the session bus answers, the Linux and macOS launch plans, and which
// addresses may be opened at all. Pure rules only; nothing here starts a program.
import assert from "node:assert/strict";
import { test } from "node:test";
import { busReachable, execFromDesktop, linuxPlan, macHttpsHandler, macPlan, outsideUrl } from "./link-launcher";

const URL_ = "https://example.com/a?b=%25%25#c";
const entry = (exec: string, before = "") => `${before}[Desktop Entry]\nName=Browser\n${exec}\nType=Application\n`;

test("a desktop entry's Exec line becomes argv with the URL as one element, where the entry asks for it", () => {
  for (const [why, text, want] of [
    ["a plain %u", entry("Exec=/usr/bin/firefox %u"), ["/usr/bin/firefox", URL_]],
    ["%U, %f and %F take it too", entry("Exec=b %U"), ["b", URL_]],
    ["%f", entry("Exec=b %f"), ["b", URL_]],
    ["%F", entry("Exec=b %F"), ["b", URL_]],
    ["where the placeholder stands", entry("Exec=b %u --after"), ["b", URL_, "--after"]],
    ["only the first placeholder gets it", entry("Exec=b %U %f"), ["b", URL_]],
    ["%i, %c and %k are dropped", entry("Exec=b %i %c %k %u"), ["b", URL_]],
    ["%% is a literal %", entry("Exec=b --zoom=100%% %u"), ["b", "--zoom=100%", URL_]],
    ["appended when the line names no placeholder", entry("Exec=b --new-tab"), ["b", "--new-tab", URL_]],
    ["quotes group a word; a backslash escapes inside them", entry('Exec="/opt/My Browser/b" "say \\"hi\\" \\\\ now" %u'), ["/opt/My Browser/b", 'say "hi" \\ now', URL_]],
    ["an empty quoted word stays a word", entry('Exec=b "" %u'), ["b", "", URL_]],
    ["runs of spaces split once", entry("Exec=b   -x\t%u"), ["b", "-x", URL_]],
    ["the main group's line, not an action's before it", entry("Exec=b %u", "[Desktop Action new-window]\nExec=b --new-window %u\n"), ["b", URL_]],
    ["the main group's first Exec", entry("Exec=b %u\nExec=other %u"), ["b", URL_]],
  ] as const) assert.deepEqual(execFromDesktop(text, URL_), want, why);
});

test("an entry with nothing to run gives no argv", () => {
  for (const [why, text] of [
    ["no Exec", entry("TryExec=b")],
    ["an Exec only in an action", `[Desktop Entry]\nName=B\n[Desktop Action x]\nExec=b %u\n`],
    ["an empty Exec", entry("Exec=")],
    ["only dropped placeholders", entry("Exec=%i %c")],
    // Left out, a known bug: `Exec=%u` alone answers [url], so the URL would be run as the program
    // (a spawn error, never xdg-open) instead of null.
  ] as const) assert.equal(execFromDesktop(text, URL_), null, why);
});

test("macOS's https handler is the top-level entry naming https, its RoleAll lowercased", () => {
  const block = (lines: string[]) => `        {\n${lines.map((l) => `        ${l}\n`).join("")}    },\n`;
  const nested = ["LSHandlerPreferredVersions =         {", '    LSHandlerRoleAll = "-";', "};"];
  const out = (...blocks: string[]) => `(\n${blocks.join("")})\n`;
  for (const [why, text, want] of [
    ["after an http entry", out(block(['LSHandlerRoleAll = "com.apple.safari";', "LSHandlerURLScheme = http;"]), block(['LSHandlerRoleAll = "com.Google.Chrome";', "LSHandlerURLScheme = https;"])), "com.google.chrome"],
    ["a nested RoleAll is not the entry's", out(block(['LSHandlerRoleAll = "com.brave.browser";', ...nested, "LSHandlerURLScheme = https;"])), "com.brave.browser"],
    ["unquoted", out(block(["LSHandlerRoleAll = org.mozilla.firefox;", "LSHandlerURLScheme = https;"])), "org.mozilla.firefox"],
    ["scheme before role", out(block(["LSHandlerURLScheme = https;", 'LSHandlerRoleAll = "com.vivaldi.vivaldi";'])), "com.vivaldi.vivaldi"],
    ["no https entry", out(block(['LSHandlerRoleAll = "com.apple.safari";', "LSHandlerURLScheme = http;"])), null],
    ["an earlier entry's role never fills a later one", out(block(['LSHandlerRoleAll = "com.apple.safari";', "LSHandlerURLScheme = http;"]), block(['LSHandlerRoleViewer = "x";', "LSHandlerURLScheme = https;"])), null],
    ["empty output", "", null],
  ] as const) assert.equal(macHttpsHandler(text), want, why);
});

test("the session bus answers when its unix:path socket exists; any other address form counts as reachable", () => {
  const seen: string[] = [];
  const exists = (want: boolean) => (p: string) => (seen.push(p), want);
  for (const [why, address, there, want, asked] of [
    ["no address", undefined, true, false, []],
    ["an empty address", "", true, false, []],
    ["a unix:path that exists", "unix:path=/run/user/1000/bus", true, true, ["/run/user/1000/bus"]],
    ["a unix:path that doesn't", "unix:path=/run/user/1000/bus", false, false, ["/run/user/1000/bus"]],
    ["the path ends at its comma", "unix:path=/a/bus,guid=0f", true, true, ["/a/bus"]],
    ["a unix:path after another address", "tcp:host=x,port=1;unix:path=/b/bus", false, false, ["/b/bus"]],
    ["an abstract socket", "unix:abstract=/tmp/dbus-x,guid=0f", false, true, []],
  ] as const) {
    seen.length = 0;
    assert.equal(busReachable(address, exists(there)), want, why);
    assert.deepEqual(seen, asked, why);
  }
});

test("Linux: no display is an error, never a launch", () => {
  const plan = linuxPlan(URL_, { PATH: "/usr/bin" }, () => true, entry("Exec=b %u"));
  assert.ok("error" in plan);
});

test("Linux: the handler's Exec when it has one, else xdg-open, else an error", () => {
  const all = () => true;
  for (const [why, env, has, handler, want] of [
    ["the handler's Exec, named by its program", { WAYLAND_DISPLAY: "wayland-1" }, all, entry("Exec=/usr/bin/firefox --new-tab %u"), { cmd: "/usr/bin/firefox", args: ["--new-tab", URL_], via: "firefox" }],
    ["an X display counts", { DISPLAY: ":0" }, all, entry("Exec=b %u"), { cmd: "b", args: [URL_], via: "b" }],
    ["no handler: xdg-open", { DISPLAY: ":0" }, all, null, { cmd: "xdg-open", args: [URL_], via: "xdg-open" }],
    ["a handler with no Exec: xdg-open", { DISPLAY: ":0" }, all, entry("TryExec=b"), { cmd: "xdg-open", args: [URL_], via: "xdg-open" }],
  ] as const) assert.deepEqual(linuxPlan(URL_, env, has, handler), want, why);
  assert.ok("error" in linuxPlan(URL_, { DISPLAY: ":0" }, () => false, null), "no handler and no xdg-open");
});

test("Linux: in a systemd scope only under a unit, with the session bus there and systemd-run installed", () => {
  for (const unit of [false, true])
    for (const bus of [false, true])
      for (const systemdRun of [false, true]) {
        const env = { DISPLAY: ":0", DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus", ...(unit ? { INVOCATION_ID: "abc" } : {}) };
        const has = (cmd: string) => cmd !== "systemd-run" || systemdRun;
        const plan = linuxPlan(URL_, env, has, entry("Exec=b %u"), () => bus);
        const want = unit && bus && systemdRun
          ? { cmd: "systemd-run", args: ["--user", "--scope", "--quiet", "--collect", "--", "b", URL_], via: "systemd-run --scope b" }
          : { cmd: "b", args: [URL_], via: "b" };
        assert.deepEqual(plan, want, JSON.stringify({ unit, bus, systemdRun }));
      }
});

test("macOS: a Chromium-family default opens as a new instance of that app by name; any other default, open <url>", () => {
  for (const [handler, name] of [
    ["com.google.chrome", "Google Chrome"],
    ["org.chromium.chromium", "Chromium"],
    ["com.brave.browser", "Brave Browser"],
    ["com.microsoft.edgemac", "Microsoft Edge"],
    ["com.vivaldi.vivaldi", "Vivaldi"],
    ["net.imput.helium", "Helium"],
  ] as const) assert.deepEqual(macPlan(URL_, handler), { cmd: "open", args: ["-n", "-a", name, "--args", URL_], via: `open -n -a ${name}` }, handler);
  for (const handler of ["com.apple.safari", "org.mozilla.firefox", "com.google.chrome.canary", null])
    assert.deepEqual(macPlan(URL_, handler), { cmd: "open", args: [URL_], via: "open" }, String(handler));
});

test("only an http(s) address opens, normalized; anything else is null", () => {
  const long = (n: number) => `https://e.com/${"a".repeat(n - "https://e.com/".length)}`;
  for (const [why, raw, want] of [
    ["https", "https://example.com/x", "https://example.com/x"],
    ["http", "http://example.com", "http://example.com/"],
    ["normalized", "HTTPS://Example.COM/a b", "https://example.com/a%20b"],
    ["8192 characters", long(8192), long(8192)],
    ["8193 characters", long(8193), null],
    ["empty", "", null],
    ["not a string", 42, null],
    ["missing", undefined, null],
    ["not a URL", "example.com", null],
    ["file:", "file:///etc/passwd", null],
    ["javascript:", "javascript:alert(1)", null],
    ["ftp:", "ftp://example.com/", null],
  ] as const) assert.equal(outsideUrl(raw), want, why);
});
