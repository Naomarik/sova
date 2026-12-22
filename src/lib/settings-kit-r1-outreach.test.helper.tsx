import type { OutreachInfo, SenderEntry, SenderStatus } from "../../shared/outreach";
import type { ButtonBinding, FormBinding, PartBinding, PartSpec, Transport } from "../../shared/settings-kit";
import type { R1State } from "./settings-kit/r1.test.helper";
import {
  noteOutreachInfo,
  noteOutreachSenders,
  setAcceptHeld,
  setAdding,
  setCodeEntry,
  setLastRead,
  setLinkError,
  setLinkView,
  setPhoneError,
  setUnlinked,
} from "./outreach";
import { labelPart, NEW_NAME, NEW_SOCKET, SENDER_PHONE } from "./outreach-parts";
import { openOutreach } from "./outreach-screen";
import type { OutreachPausedIds, OutreachStagedIds } from "./settings-forms/outreach";
import { pageTransport } from "./settings-kit/solid";
import { OUTREACH_ACTIONS, OUTREACH_EDITORS, OUTREACH_VIEWS, OUTREACH_WORDS, screenOver } from "../components/OutreachSettings";

export { OUTREACH_ACTIONS, OUTREACH_EDITORS, OUTREACH_VIEWS, OUTREACH_WORDS };

/**
 * Settings → Outreach's named states for rule R1's render check (src/lib/settings-kit-r1-outreach.test.ts): each
 * draws the parts the kit's own states don't reach — a sender's state and facts, every link and unlink stage, the
 * add form, the accept-from mode, the duplicate-number lines and the save failure of the staged form (composites
 * only, so the kit's own failed save cannot dirty it; the state makes the fake form's write refuse).
 */

const OFF_FILE = { version: 1 as const, sender: "off" as const, acceptFrom: [] as string[], paused: false };
const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);

const info = (p: Partial<OutreachInfo> = {}): OutreachInfo => ({
  file: OFF_FILE,
  sender: { state: "off" },
  protected: [],
  sandboxWarning: null,
  peers: [],
  ...p,
});

const entry = (id: string, where: "local" | "peer", label: string, status: SenderStatus, extra: Partial<SenderEntry> = {}): SenderEntry => ({
  id,
  where,
  label,
  status,
  chosen: false,
  ...extra,
});
const LOCAL = (status: SenderStatus = { state: "open" }) => entry("local", "local", "This host", status);
const OFFICE = (status: SenderStatus = { state: "open" }) => entry("local:office", "local", "office", status, { socket: "/srv/wa/office/sender.sock" });
const PEER = (status: SenderStatus = { state: "open" }) => entry("peer:nDESK", "peer", "Desk", status, { nodeId: "nDESK" });

interface StateParts {
  info?: Partial<OutreachInfo>;
  senders?: { list?: SenderEntry[]; loading?: boolean; error?: string | null };
  setup?: (forms: readonly FormBinding<any>[]) => void | Promise<void>;
  /** The transport this state's screen reads and its buttons press (default: the page's). */
  transport?: Transport;
  /** Press the real action bindings after the setup (to put one running or failed, as the screen does). */
  press?: (sc: ReturnType<typeof screenOver>) => void | Promise<void>;
}

/** A transport that never answers POST `path`: the button stays running, as while the server has not answered. */
const hangPost = (path: string): Transport => (_p, init) => (init?.method === "POST" ? new Promise<Response>(() => {}) : Promise.reject(new Error("r1 state: no unexpected request")));
/** A transport that refuses POST `path` with the server's words. */
const failPost = (path: string, message: string): Transport => (_p, init) => {
  if (init?.method === "POST") return Promise.resolve(Response.json({ error: message }, { status: 400 }));
  return Promise.reject(new Error("r1 state: no unexpected request"));
};
const pressTrue = () => Promise.resolve(true);
/** An ask that never answers: leaves the Kit confirm open for the state's HTML. */
const askWaiting = () => new Promise<boolean>(() => {});
/** A gate ask answered with the exact word: runs the action (so it shows running on a hung transport). */
const askUnlink = () => Promise.resolve({ yes: true, options: {}, typed: "UNLINK" });

function state(shows: readonly string[], p: StateParts = {}): R1State {
  return {
    shows,
    async enter({ forms }) {
      openOutreach();
      setLastRead(new Date(T0).toISOString());
      noteOutreachInfo(info(p.info));
      noteOutreachSenders({ list: [], loading: false, error: null, ...(p.senders ?? {}) });
      await p.setup?.(forms);
      const sc = screenOver(forms, p.transport ?? pageTransport);
      await p.press?.(sc);
      const active = Object.fromEntries(Object.entries(sc.actions).filter(([, a]) => a.running() || a.asking() !== null));
      return { views: sc.views, ...(Object.keys(active).length ? { actions: active as Record<string, ButtonBinding> } : {}) };
    },
  };
}

const isStaged = (f: FormBinding<any>): f is FormBinding<OutreachStagedIds> => f.label === "Outreach";
const isPaused = (f: FormBinding<any>): f is FormBinding<OutreachPausedIds> => f.label === "Pause all sending";
const stagedOf = (forms: readonly FormBinding<any>[]): FormBinding<OutreachStagedIds> => forms.find(isStaged)!;
const pausedOf = (forms: readonly FormBinding<any>[]): FormBinding<OutreachPausedIds> => forms.find(isPaused)!;
const pick = (forms: readonly FormBinding<any>[], id: OutreachStagedIds, value: unknown): void => stagedOf(forms).field(id).pick(value);
const partOf = <P,>(forms: readonly FormBinding<any>[], id: OutreachStagedIds, spec: PartSpec<unknown, P>): PartBinding<P> => stagedOf(forms).part(id, spec);

const OPEN_LOCAL: Partial<OutreachInfo> = { selected: "local", sender: { state: "open", me: "…400" } };
const UNPAIRED_LOCAL: Partial<OutreachInfo> = { selected: "local", sender: { state: "unpaired" } };

export const OUTREACH_STATES: Readonly<Record<string, R1State>> = {
  "default this host": state(
    [
      "outreach.sender",
      "outreach.sender#row",
      "outreach.sender#this-host",
      "outreach.sender#number",
      "outreach.sender#peer",
      "outreach.sender#off",
      "outreach.sender#manage",
      "outreach.sender#state-connected",
      "outreach.sender#phone-number",
      "outreach.sender#sends-used",
      "outreach.pause-sender",
      "outreach.check",
      "outreach.numbers#add",
    ],
    {
      info: {
        ...OPEN_LOCAL,
        sender: { state: "open", me: "…400", usage: { hour: 1, day: 4 }, limits: { gapS: 3, perHour: 20, perDay: 60 } },
        peers: [{ nodeId: "nDESK", label: "Desk" }],
      },
      senders: { list: [LOCAL({ state: "open", me: "…400" }), OFFICE(), PEER()] },
      setup: (forms) => {
        pick(forms, "outreach.sender", { local: {} });
        pick(forms, "outreach.numbers", [{ id: "office", socket: "/srv/wa/office/sender.sock" }]);
      },
    },
  ),

  "file ignored": state(["outreach.sender#file-ignored"], {
    info: { problem: 'labels: unknown key "x"', sender: { state: "off" } },
    senders: { list: [LOCAL()] },
  }),

  "selected unreachable": state(["outreach.sender#state-unreachable", "outreach.sender#not-answering"], {
    info: { selected: "local", sender: { state: "unreachable" } },
    senders: { list: [LOCAL({ state: "unreachable" })] },
  }),

  "missing sender": state(["outreach.sender#not-answering"], {
    info: { selected: "local", sender: { state: "open", me: "…400" } },
    senders: { list: [LOCAL({ state: "open", me: "…400" }), OFFICE({ state: "unreachable" }), PEER({ state: "unreachable" })] },
    setup: (forms) => pick(forms, "outreach.numbers", [{ id: "office", socket: "/srv/wa/office/sender.sock" }]),
  }),

  "added pending": state(["outreach.numbers#pending", "outreach.numbers#remove-unsaved"], {
    info: { sender: { state: "off" } },
    senders: { list: [LOCAL()] },
    setup: (forms) => pick(forms, "outreach.numbers", [{ id: "sales", socket: "/srv/wa/sales/sender.sock" }]),
  }),

  "senders unreadable": state(["outreach.sender#list-unreadable"], {
    info: { sender: { state: "off" } },
    senders: { list: [], error: "The Sova server isn't reachable." },
  }),

  "loading senders": state(["frame:outreach#loading"], {
    info: { sender: { state: "off" } },
    senders: { list: [], loading: true },
  }),

  "duplicate number names": state(["outreach.numbers#same-name"], {
    info: { sender: { state: "off" } },
    senders: { list: [] },
    setup: (forms) =>
      pick(forms, "outreach.numbers", [
        { id: "sales", socket: "/srv/wa/a.sock" },
        { id: "sales", socket: "/srv/wa/b.sock" },
      ]),
  }),

  "duplicate number sockets": state(["outreach.numbers#same-socket"], {
    info: { sender: { state: "off" } },
    senders: { list: [] },
    setup: (forms) =>
      pick(forms, "outreach.numbers", [
        { id: "a", socket: "/srv/wa/a.sock" },
        { id: "b", socket: "/srv/wa/a.sock" },
      ]),
  }),

  "add form open": state(["outreach.numbers", "outreach.numbers#about", "outreach.numbers#stage", "outreach.numbers#cancel"], {
    info: { sender: { state: "off" } },
    senders: { list: [LOCAL()] },
    setup: (forms) => {
      setAdding(true);
      partOf(forms, "outreach.numbers", NEW_NAME).input("sales");
      partOf(forms, "outreach.numbers", NEW_SOCKET).input("/srv/wa/sales/sender.sock");
    },
  }),

  "add form invalid": state(["outreach.numbers", "outreach.numbers#stage", "outreach.numbers#cancel"], {
    info: { sender: { state: "off" } },
    senders: { list: [LOCAL()] },
    setup: (forms) => {
      setAdding(true);
      partOf(forms, "outreach.numbers", NEW_NAME).input("Sales!");
      partOf(forms, "outreach.numbers", NEW_SOCKET).input("relative.sock");
    },
  }),

  "label invalid": state(["outreach.labels"], {
    info: { selected: "local", sender: { state: "open", me: "…400" } },
    senders: { list: [LOCAL()] },
    setup: (forms) => {
      partOf(forms, "outreach.labels", labelPart("local")).input("Call 5550001234");
    },
  }),

  "default removed": state(["outreach.sender#default-removed"], {
    info: { sender: { state: "off" } },
    senders: { list: [] },
    setup: (forms) => pick(forms, "outreach.sender", { number: { id: "sales" } }),
  }),

  "manage added number": state(["outreach.labels", "outreach.numbers#remove"], {
    info: { selected: "local:office", sender: { state: "open", me: "…456" } },
    senders: { list: [LOCAL(), OFFICE()] },
    setup: (forms) => pick(forms, "outreach.numbers", [{ id: "office", socket: "/srv/wa/office/sender.sock" }]),
  }),

  "default added number": state(["outreach.numbers#remove-default"], {
    info: { selected: "local:office", sender: { state: "open", me: "…456" } },
    senders: { list: [LOCAL(), OFFICE()] },
    setup: (forms) => {
      pick(forms, "outreach.sender", { number: { id: "office" } });
      pick(forms, "outreach.numbers", [{ id: "office", socket: "/srv/wa/office/sender.sock" }]);
    },
  }),

  "state off": state(["outreach.sender#state-off"], { info: { sender: { state: "off" } }, senders: { list: [LOCAL()] } }),

  "state paused": state(["outreach.sender#state-paused", "outreach.pause-sender#resume"], {
    info: { selected: "local", sender: { state: "open", paused: true, me: "…400" } },
    senders: { list: [LOCAL()] },
  }),

  "state reconnecting": state(["outreach.sender#state-reconnecting"], {
    info: { selected: "local", sender: { state: "connecting", retryAt: new Date(Date.now() + 600_000).toISOString(), why: "The connection closed." } },
    senders: { list: [LOCAL()] },
  }),

  "state connecting": state(["outreach.sender#state-connecting"], {
    info: { selected: "local", sender: { state: "connecting" } },
    senders: { list: [LOCAL()] },
  }),

  "state not paired": state(
    ["outreach.sender#state-not-paired", "outreach.link-phone", "outreach.link-phone#pairing-code"],
    { info: UNPAIRED_LOCAL, senders: { list: [LOCAL({ state: "unpaired" })] } },
  ),

  "state logged out": state(["outreach.sender#state-logged-out", "outreach.unlink#open"], {
    info: { selected: "local", sender: { state: "logged-out" } },
    senders: { list: [LOCAL()] },
  }),

  "state replaced": state(["outreach.sender#state-replaced"], {
    info: { selected: "local", sender: { state: "replaced" } },
    senders: { list: [LOCAL()] },
  }),

  "state blocked": state(["outreach.sender#state-blocked", "outreach.reconnect", "outreach.pause-sender#resume"], {
    info: { selected: "local", sender: { state: "blocked", why: "WhatsApp refused this account (403).", paused: true } },
    senders: { list: [LOCAL()] },
  }),

  "state blocked confirm": state(["outreach.reconnect", "outreach.reconnect#confirm", "outreach.reconnect#anyway", "outreach.reconnect#cancel"], {
    info: { selected: "local", sender: { state: "blocked", why: "WhatsApp refused this account (403).", paused: true } },
    senders: { list: [LOCAL()] },
    press: (sc) => {
      void sc.actions["outreach.reconnect"]!.press(askWaiting);
    },
  }),

  "state down": state(
    [
      "outreach.sender#state-down",
      "outreach.reconnect",
      "outreach.sender#since",
      "outreach.sender#phone-number",
      "outreach.sender#sends-used",
      "outreach.sender#reconnects-used",
      "outreach.unlink#open",
    ],
    {
      info: {
        selected: "local",
        sender: {
          state: "down",
          why: "The sender stopped.",
          since: new Date(T0 - 600_000).toISOString(),
          me: "…123",
          usage: { hour: 1, day: 4 },
          limits: { gapS: 3, perHour: 20, perDay: 60 },
          reconnects: { hour: 3, day: 3, perHour: 3, perDay: 10 },
        },
      },
      senders: { list: [LOCAL()] },
    },
  ),

  "reconnect running": state(["outreach.reconnect"], {
    info: { selected: "local", sender: { state: "down", why: "The sender stopped." } },
    senders: { list: [LOCAL()] },
    transport: hangPost("/api/outreach/sender/reconnect"),
    press: (sc) => {
      void sc.actions["outreach.reconnect"]!.press(pressTrue);
    },
  }),

  "start sender": state(["outreach.start-sender", "outreach.sender#state-unreachable", "outreach.sender#not-answering"], {
    info: {
      selected: "local",
      sender: { state: "unreachable", why: "no process answers its socket." },
      unit: { name: "sova-whatsapp.service", active: "inactive" },
    },
    senders: { list: [LOCAL({ state: "unreachable" })] },
  }),

  "start running": state(["outreach.start-sender"], {
    info: {
      selected: "local",
      sender: { state: "unreachable", why: "no process answers its socket." },
      unit: { name: "sova-whatsapp.service", active: "inactive" },
    },
    senders: { list: [LOCAL({ state: "unreachable" })] },
    transport: hangPost("/api/outreach/sender/start"),
    press: (sc) => {
      void sc.actions["outreach.start-sender"]!.press(pressTrue);
    },
  }),

  "control failed": state(["outreach.sender#control-failed", "outreach.start-sender"], {
    info: {
      selected: "local",
      sender: { state: "unreachable", why: "no process answers its socket." },
      unit: { name: "sova-whatsapp.service", active: "inactive" },
    },
    senders: { list: [LOCAL({ state: "unreachable" })] },
    transport: failPost("/api/outreach/sender/start", "Sova can't start this sender: it has no systemd user unit here."),
    press: async (sc) => {
      await sc.actions["outreach.start-sender"]!.press(pressTrue);
    },
  }),

  "link starting": state(["outreach.link-phone", "outreach.link-phone#pairing-code"], {
    info: UNPAIRED_LOCAL,
    senders: { list: [LOCAL({ state: "unpaired" })] },
    transport: hangPost("/api/outreach/sender/link"),
    press: (sc) => {
      void sc.actions["outreach.link-phone"]!.press(pressTrue);
    },
  }),

  "pairing code form": state(["outreach.link-phone#input", "outreach.link-phone#get-code", "outreach.link-phone#cancel-code"], {
    info: UNPAIRED_LOCAL,
    senders: { list: [LOCAL({ state: "unpaired" })] },
    setup: (forms) => {
      setCodeEntry(true);
      partOf(forms, "outreach.sender", SENDER_PHONE).input("15550001234");
    },
  }),

  "pairing code invalid": state(["outreach.sender#link-phone#problems", "outreach.link-phone#input"], {
    info: UNPAIRED_LOCAL,
    senders: { list: [LOCAL({ state: "unpaired" })] },
    setup: (forms) => {
      setCodeEntry(true);
      partOf(forms, "outreach.sender", SENDER_PHONE).input("555");
      setPhoneError("Country code first, digits only: 7 to 15.");
    },
  }),

  "pairing code asking": state(["outreach.link-phone#get-code"], {
    info: UNPAIRED_LOCAL,
    senders: { list: [LOCAL({ state: "unpaired" })] },
    setup: (forms) => {
      setCodeEntry(true);
      partOf(forms, "outreach.sender", SENDER_PHONE).input("15550001234");
    },
    transport: hangPost("/api/outreach/sender/link"),
    press: (sc) => {
      void sc.actions["outreach.link-phone#get-code"]!.press(pressTrue);
    },
  }),

  "code waiting": state(
    ["outreach.sender#state-linking", "outreach.link-phone#code", "outreach.link-phone#how", "outreach.link-phone#private", "outreach.link-phone#cancel"],
    {
      info: { selected: "local", sender: { state: "linking" } },
      senders: { list: [LOCAL({ state: "linking" })] },
      setup: () => {
        setLinkView({ phase: "waiting", mode: "code" });
      },
    },
  ),

  "code ready": state(["outreach.link-phone#code", "outreach.link-phone#how"], {
    info: { selected: "local", sender: { state: "linking" } },
    senders: { list: [LOCAL({ state: "linking" })] },
    setup: () => {
        setLinkView({ phase: "waiting", mode: "code", code: "12345678", phoneTail: "234" });
      },
  }),

  "qr waiting": state(["outreach.link-phone#qr", "outreach.link-phone#how", "outreach.link-phone#private"], {
    info: { selected: "local", sender: { state: "linking" } },
    senders: { list: [LOCAL({ state: "linking" })] },
    setup: () => {
        setLinkView({ phase: "waiting", mode: "qr" });
      },
  }),

  "qr ready": state(["outreach.link-phone#qr"], {
    info: { selected: "local", sender: { state: "linking" } },
    senders: { list: [LOCAL({ state: "linking" })] },
    setup: () => {
        setLinkView({ phase: "waiting", mode: "qr", qr: "2@abcdefghijklmnop" });
      },
  }),

  linked: state(["outreach.link-phone#linked"], {
    info: { selected: "local", sender: { state: "open", me: "…123" } },
    senders: { list: [LOCAL()] },
    setup: () => {
        setLinkView({ phase: "linked", me: "…123" });
      },
  }),

  "link ended stopped": state(["outreach.link-phone#stopped", "outreach.link-phone#try-again"], {
    info: UNPAIRED_LOCAL,
    senders: { list: [LOCAL({ state: "unpaired" })] },
    setup: () => {
        setLinkView({ phase: "ended", mode: "qr" });
      },
  }),

  "link ended reason": state(["outreach.link-phone#stopped"], {
    info: UNPAIRED_LOCAL,
    senders: { list: [LOCAL({ state: "unpaired" })] },
    setup: () => {
        setLinkView({ phase: "ended", mode: "qr", why: "The QR code expired before the phone scanned it." });
      },
  }),

  "link failed": state(["outreach.link-phone#failed", "outreach.link-phone"], {
    info: UNPAIRED_LOCAL,
    senders: { list: [LOCAL({ state: "unpaired" })] },
    setup: () => {
        setLinkError("The sender didn't answer.");
      },
  }),

  "unlink confirm": state(["outreach.unlink#confirm", "outreach.unlink#input", "outreach.unlink", "outreach.unlink#cancel"], {
    info: { selected: "local", sender: { state: "open", me: "…123" } },
    senders: { list: [LOCAL()] },
    press: (sc) => {
      void sc.actions["outreach.unlink"]!.press(askWaiting);
    },
  }),

  "unlink ready": state(["outreach.unlink", "outreach.unlink#confirm", "outreach.unlink#input"], {
    info: { selected: "local", sender: { state: "open", me: "…123" } },
    senders: { list: [LOCAL()] },
    press: (sc) => {
      void sc.actions["outreach.unlink"]!.press(askWaiting);
      sc.actions["outreach.unlink"]!.input("UNLINK");
    },
  }),

  unlinking: state(["outreach.unlink"], {
    info: { selected: "local", sender: { state: "open", me: "…123" } },
    senders: { list: [LOCAL()] },
    transport: hangPost("/api/outreach/sender/unlink"),
    press: (sc) => {
      void sc.actions["outreach.unlink"]!.press(askUnlink);
    },
  }),

  unlinked: state(["outreach.unlink#unlinked"], {
    info: { selected: "local", sender: { state: "open", me: "…123" } },
    senders: { list: [LOCAL()] },
    setup: () => {
        setUnlinked("The number is unlinked.");
      },
  }),

  "accept mixed": state(["outreach.accept-from", "outreach.accept-from#mode#none", "outreach.accept-from#mode#some", "outreach.accept-from#mode#all", "outreach.accept-from#peer"], {
    info: { ...OPEN_LOCAL, peers: [{ nodeId: "nDESK", label: "Desk" }, { nodeId: "nOTHER", label: "Other" }] },
    senders: { list: [LOCAL()] },
    setup: (forms) => {
      pick(forms, "outreach.sender", { local: {} });
      pick(forms, "outreach.accept-from", ["nDESK"]);
    },
  }),

  "accept held": state(["outreach.accept-from", "outreach.accept-from#mode#some", "outreach.accept-from#peer"], {
    info: { ...OPEN_LOCAL, peers: [{ nodeId: "nDESK", label: "Desk" }] },
    senders: { list: [LOCAL()] },
    setup: (forms) => {
      pick(forms, "outreach.sender", { local: {} });
      pick(forms, "outreach.accept-from", []);
      setAcceptHeld("[]");
    },
  }),

  "accept all": state(["outreach.accept-from", "outreach.accept-from#mode#all"], {
    info: { ...OPEN_LOCAL, peers: [{ nodeId: "nDESK", label: "Desk" }, { nodeId: "nOTHER", label: "Other" }] },
    senders: { list: [LOCAL()] },
    setup: (forms) => {
      pick(forms, "outreach.sender", { local: {} });
      pick(forms, "outreach.accept-from", "all");
    },
  }),

  "pause failed": state(["outreach.paused#failed"], {
    info: { sender: { state: "off" } },
    setup: async (forms) => {
      const paused = pausedOf(forms);
      (paused.spec as { write: unknown }).write = async () => ({ ok: false, outcome: "failed", message: "The pause didn't save.", partial: false });
      paused.field("outreach.paused").pick(true);
      await paused.save();
    },
  }),

  "protected paths": state(["outreach.sender#protected-paths", "outreach.sender#history-warning"], {
    info: { ...OPEN_LOCAL, protected: ["/srv/wa/auth", "/home/me/.ssh"] },
    senders: { list: [LOCAL()] },
  }),

  "sandbox warning": state(["outreach.sender#sandbox"], {
    info: { ...OPEN_LOCAL, sandboxWarning: "Sandboxed agents can still read /srv/wa/auth: add it to \"hidden\" in the sandbox policy. Only the Overseer's file tools are kept out of it now." },
    senders: { list: [LOCAL()] },
  }),

  "outreach save failed": state(["frame:outreach#save-error"], {
    info: { sender: { state: "off" } },
    senders: { list: [] },
    setup: async (forms) => {
      const staged = stagedOf(forms);
      (staged.spec as { write: unknown }).write = async () => ({ ok: false, outcome: "failed", message: "The server didn't answer.", partial: false });
      partOf(forms, "outreach.labels", labelPart("local")).input("Office");
      await staged.save();
    },
  }),

  // Last, so the state left behind after R1's named states is the plain read one (no panel open, no sender selected).
  "history note": state(["outreach.sender#history-warning"], {
    info: { sender: { state: "off" } },
    senders: { list: [] },
  }),
};
