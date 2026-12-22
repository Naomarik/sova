import { createEffect, For, Match, onCleanup, onMount, Show, Switch, type JSX } from "solid-js";
import { FRONT_LABELS, type CloudflareAccountSetting, type PublicLinksInfo, type RoutedHost, type ShareGatewaySetting, type ShareRoute, type VerifyResult } from "../../shared/public-links";
import type { ActionBinding, EditorProps, FieldBinding, FormBinding, FormStatus, PartBinding, PartSpec, SaveFailure, SaveOutcome, Transport } from "../../shared/settings-kit";
import { settingsPath } from "../../shared/settings-screen-names";
import { PUBLIC_LINKS } from "../../shared/settings/public-links";
import { fetchMeshResync } from "../lib/api";
import { agoTime, relativeTime } from "../lib/format";
import { meshPeers, sessionHrefOn } from "../lib/mesh";
import { type MeshResync, resyncView } from "../lib/mesh-resync";
import { keyOf, needsCloudflared, needsTurnOn, opensAtSections, currentLine, STATE_WORDS, TURN_ON_QUESTION, type OpensAtKey, type OpensAtSetupKind } from "../lib/opens-at";
import { gatewayBehind, gatewayBehindText, gatewayResync, PIN_OF, publicLinksInfo, sourceLabel, stateChip, WEB_SERVER_FRONTS } from "../lib/public-links";
import { publicLinksForm, visitorLoggingForm } from "../lib/public-links-draft";
import { normalizeUrl } from "../lib/settings-forms/public-links";
import { ACCOUNT_PREVIEW, ACCOUNT_URL, GATEWAY_ACCEPT, GATEWAY_FRONT, GATEWAY_PORT, GATEWAY_PREVIEW, GATEWAY_URL, hostPart } from "../lib/public-links-parts";
import { PAGE } from "../lib/settings-pages/public-links";
import { createAction } from "../lib/settings-kit/actions";
import type { Cells } from "../lib/settings-kit/cells";
import { route } from "../lib/settings-kit/http";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { closeSettings } from "../lib/settings-nav";
import { copyText } from "../lib/ui-state";
import { CompositeChoice, chooseComposite, type CompositeOption } from "./form/composite-choice";
import { PageView, type MultiFormWords } from "./form/page";
import { NEEDS_WRITE_BANNER_DRAWER } from "./form/needs-write-banner";
import { ChoiceSelectRow } from "./form/choice-select";
import { NumberRow, SwitchRow, TextRow } from "./form/rows";
import { ButtonRow } from "./form/button-row";
import { MeshResyncSheet } from "./MeshResyncSheet";
import { Banner, Chip, CopyButton } from "./ui";
import { sentence } from "../lib/sentence";
import "./PublicLinksSettings.css";

/** The words each form's banners say (PUB-007, PUB-110, PUB-054): the setting's, and the visitor switches' own. */
export const PUBLIC_LINKS_WORDS: MultiFormWords = Object.assign(
  (form: FormStatus) =>
    form.label === "Visitor logging"
      ? { readFailed: "Couldn't read the public links setting.", saveFailed: "Couldn't save visitor logging." }
      : { readFailed: "Couldn't read the public links setting.", saveFailed: "Couldn't save the public links setting." },
  { readFailedPage: "Couldn't read the public links setting." },
);

type Tone = "success" | "warn" | "error" | "info";
/** The Address state chip's part, by its word (PUB-010…PUB-019). */
const CHIP_PART: Readonly<Record<string, string>> = {
  "Not listening": "not-listening",
  "Can't read setting": "unreadable",
  Starting: "starting",
  "Not turned on": "not-turned-on",
  "Needs cloudflared": "needs-cloudflared",
  "Tunnel down": "tunnel-down",
  Off: "off",
  "Not verified": "not-verified",
  Verified: "verified",
  Unreachable: "unreachable",
};
/** A route option's part, by its key (PUB-023…PUB-030). */
const optionPart = (key: OpensAtKey): string =>
  key === "web-server" ? "own-web-server" : key === "through:" ? "through-another" : key.startsWith("through:") ? "through-gateway" : key;

/** What each setup help says, and whether a setup chat can do it (PUB-032…PUB-035). */
const SETUP: Readonly<Record<OpensAtSetupKind, { title: string; body: string; part: string }>> = {
  account: {
    title: "Set up Cloudflare Account",
    body: `Make a tunnel in your Cloudflare dashboard, point your domain at this computer, then paste the address and the tunnel's token in ${settingsPath("public-links")}.`,
    part: "setup-account",
  },
  funnel: { title: "Set up Tailscale Funnel", body: `Turn on Funnel for this computer in Tailscale, then save its address in ${settingsPath("public-links")} and verify it.`, part: "setup-funnel" },
  "web-server": {
    title: "Set up your own web server",
    body: `Point your domain at this computer and have Caddy or nginx forward it to Sova's share port, then save the address in ${settingsPath("public-links")} and verify it.`,
    part: "setup-web-server",
  },
  through: {
    title: "Set up Through another computer",
    body: "Turn on public links on another of your computers on Tailscale, as its own web server. It shows up here once it offers to carry links.",
    part: "setup-through-another",
  },
};

/** A failed download as the prompt says it: a checksum mismatch in its own words, else the server's reason. */
const downloadError = (reason: string): string =>
  /checksum/i.test(reason) ? "The download didn't match its checksum, so it was deleted." : `Couldn't download cloudflared. ${sentence(reason)}`;

const asGateway = (v: unknown): ShareGatewaySetting | null => (v && typeof v === "object" ? (v as ShareGatewaySetting) : null);
const asAccount = (v: unknown): CloudflareAccountSetting | null => (v && typeof v === "object" ? (v as CloudflareAccountSetting) : null);
const viaOf = (r: unknown): string | null => (r && typeof r === "object" ? (r as { via: { nodeId: string } }).via.nodeId : null);
/** A refused or failed route answer as the action's outcome, in the screen's own words where it has them. */
const rejected = (a: { outcome: "refused" | "failed"; message: string }, words: (m: string) => string = (m) => m): SaveOutcome => ({ status: a.outcome, message: words(a.message), partial: false });
const done: SaveOutcome = { status: "saved", notes: [] };

/** The last Verify this page ran: the banner says why it failed, and how the preview host answered. */
type VerifyRun = VerifyResult & { url: string };

/** What a named state puts in place of the screen's own: an action's binding, the last Verify, an opened setup. */
export interface ScreenOverrides {
  actions?: Partial<Record<string, ActionBinding>>;
  verify?: VerifyRun;
  /** The setup help a needs-setup option opened, as picking it does (PUB-032…PUB-035). */
  setup?: OpensAtSetupKind;
}

/**
 * The screen's own parts over its two forms: the views (the address, its state and Verify; the tunnel; the token's
 * state; the front's steps; the hosts sending links here; the gateway's state), the editors (the route, the Account,
 * the gateway) and the buttons (createAction over the page's transport). What the server answered last
 * (`publicLinksInfo`, fed by the forms' every read and save) is the saved setting the facts speak of; the forms'
 * fields are the draft. Nothing is drawn until the setting is read (PUB-008).
 */
export function screenOver(forms: readonly FormBinding<any>[], t: Transport = pageTransport, o: ScreenOverrides = {}, cells: Cells = solidCells) {
  const links = forms.find((f) => f.label === "Public links")!;
  const visitors = forms.find((f) => f.label === "Visitor logging");
  const info = (): PublicLinksInfo | null => (links.loaded() ? publicLinksInfo() : null);
  const draftRoute = (): ShareRoute | undefined => links.field("public-links.route").value() as ShareRoute | undefined;
  const draftGateway = () => asGateway(links.field("public-links.gateway").value());
  const draftAccount = () => asAccount(links.field("public-links.account").value());
  const pinOf = (field: keyof typeof PIN_OF) => ((info()?.pinnedByEnv ?? []).includes(PIN_OF[field]) ? PIN_OF[field] : null);
  const reload = () => void links.load();
  /** One part of the form's composite (its declarations type a composite's value loosely: the spec says its shape). */
  const partOf = <P,>(id: "public-links.gateway" | "public-links.account", spec: PartSpec<any, P>): PartBinding<P> =>
    (links as FormBinding<any>).part(id as never, spec as never) as unknown as PartBinding<P>;

  /** Every button waits for the read, and for a save of the setting (PUB-008, PUB-069). */
  const waits = (): string | null => (!links.loaded() ? "Not read yet." : links.saving() ? "Saving the public links setting." : null);
  /** Each per-item temporary state a visit clears (a pressed action's failure, an opened setup, the last Verify). */
  const resets: (() => void)[] = [];
  /** One action's binding over the cells given, its failure kept here so leaving a route or the screen clears it. */
  const withError = (base: ActionBinding): ActionBinding => {
    const err = cells.cell<SaveFailure | null>(null);
    resets.push(() => err.set(null));
    return {
      decl: base.decl,
      press: async (ask) => {
        err.set(null);
        const out = await base.press(ask);
        if (out.status === "refused" || out.status === "failed") err.set({ message: out.message, partial: out.partial, ...(out.setting ? { setting: out.setting } : {}) });
        return out;
      },
      running: base.running,
      error: () => err.get(),
      disabled: base.disabled,
      asking: () => base.asking(),
      typed: () => base.typed(),
      input: (raw: string) => base.input(raw),
    };
  };
  const act = (id: keyof typeof PUBLIC_LINKS, run: (t: Transport) => Promise<SaveOutcome>, disabled: () => string | null = waits) =>
    o.actions?.[id] ?? withError(createAction(PUBLIC_LINKS[id] as never, run, t, cells, { disabled }));

  const lastVerify = cells.cell<VerifyRun | null>(o.verify ?? null);
  const help = cells.cell<OpensAtSetupKind | null>(o.setup ?? null);
  const touched = cells.cell(false);
  const resync = cells.cell<MeshResync | null>(null);
  const sheet = cells.cell(false);
  /** Bumped by a reset: a Verify still in flight when the route changes lands nowhere. */
  let epoch = 0;
  /** A route value's key, variant included: { via: { nodeId } } is via:<nodeId>, a marker self:<kind>, else its JSON. */
  const routeKey = (v: unknown): string => {
    if (v && typeof v === "object" && "via" in (v as object)) return `via:${(v as { via: { nodeId?: string } }).via?.nodeId ?? ""}`;
    if (v && typeof v === "object" && "self" in (v as object)) return `self:${(v as { self: string }).self}`;
    return JSON.stringify(v ?? null);
  };
  /** The route the draft last showed (PL1): the component's effect calls watchRoute on every draft change. */
  let watchedRoute = routeKey(links.field("public-links.route").value());
  /**
   * The draft changed: ONLY a real route change (value or variant) clears this visit's temporary state (the setup
   * help, a Verify result, an action's failure, the resync sheet); typing in another field leaves them (PL1).
   */
  const watchRoute = (v: unknown): void => {
    const key = routeKey(v);
    if (key === watchedRoute) return;
    watchedRoute = key;
    resetVisit();
  };
  /** Clear every per-item temporary state: an opened setup, a last Verify, a pressed action's failure, the resync sheet. */
  const resetVisit = () => {
    epoch++;
    lastVerify.set(null);
    help.set(null);
    touched.set(false);
    resync.set(null);
    sheet.set(false);
    for (const r of resets) r();
  };
  /** Verify checks the saved address: an unsaved edit is saved first (PUB-096…PUB-098). */
  const verifyBlocked = (): { why: string; part: string } | null => {
    const d = draftRoute();
    const s = info()?.file;
    if (d === "account") {
      if (s?.route !== "account") return { why: "Save the Account setting first.", part: "save-account-first" };
      return normalizeUrl(draftAccount()?.publicUrl ?? "") !== (s.account?.publicUrl ?? "") ? { why: "Save the new address first.", part: "save-address-first" } : null;
    }
    if (!s || s.route !== "self" || d !== "self") return { why: "Save the gateway setting first.", part: "save-gateway-first" };
    if (normalizeUrl(draftGateway()?.publicUrl ?? "") !== (s.gateway?.publicUrl ?? "") && !pinOf("publicUrl")) return { why: "Save the new address first.", part: "save-address-first" };
    return null;
  };
  /** Verify Address is for this host's gateway or an Account, once no saved address waits for its own Verify. */
  const verifyShown = () => !!info() && !info()!.candidate && (draftRoute() === "account" || draftRoute() === "self");
  const verify = act(
    "public-links.verify",
    async (tr) => {
      const i = info();
      const url = i?.share.publicUrl ?? (i?.file.route === "account" ? i.file.account?.publicUrl : i?.file.gateway?.publicUrl) ?? "";
      const mine = ++epoch;
      lastVerify.set(null);
      const a = await route<VerifyResult>(tr, "/api/public-links/verify", { method: "POST" });
      if (mine === epoch) lastVerify.set(a.ok ? { ...a.body, url } : { ok: false, error: a.message, url });
      reload();
      return done;
    },
    () => waits() ?? (info()?.candidate ? null : (verifyBlocked()?.why ?? null)),
  );
  const cancel =
    o.actions?.["public-links.verify#cancel"] ??
    withError(createAction({ ...PUBLIC_LINKS["public-links.verify"], id: "public-links.verify#cancel", label: "Cancel" } as never, async (tr) => {
      const a = await route<PublicLinksInfo>(tr, "/api/public-links/candidate", { method: "DELETE" });
      reload();
      return a.ok ? done : rejected(a);
    }, t, cells, { disabled: () => waits() ?? (verify.running() ? "Verifying the address." : null) }));
  const turnOn = act("public-links.turn-on", async (tr) => {
    const a = await route<PublicLinksInfo>(tr, "/api/public-links/turn-on", { method: "POST", body: {} });
    reload();
    return a.ok ? done : rejected(a);
  });
  const download = act("public-links.download", async (tr) => {
    const a = await route<unknown>(tr, "/api/public-links/cloudflared/download", { method: "POST", body: {} });
    reload();
    return a.ok ? done : rejected(a, downloadError);
  });
  const removeToken = act("public-links.remove-token", async (tr) => {
    const a = await route<{ hasToken: boolean }>(tr, "/api/public-links/account-token", { method: "DELETE" });
    reload();
    return a.ok ? done : rejected(a, (m) => `${sentence(m)} The token is unchanged.`);
  });
  /** Set Up With a Chat, one per route it can set up: a new chat, never a saved setting (PUB-037, PUB-038). */
  const setupChat = (option: "account" | "web-server" | "funnel") =>
    act("public-links.setup-chat", async (tr) => {
      const a = await route<{ path: string }>(tr, "/api/public-links/setup-chat", { method: "POST", body: { option } });
      if (!a.ok) return rejected(a, (m) => `${sentence(m)} Nothing was set up.`);
      closeSettings();
      location.hash = sessionHrefOn(null, a.body.path);
      return done;
    });
  const chats = { account: setupChat("account"), "web-server": setupChat("web-server"), funnel: setupChat("funnel") };

  /** The via gateway's Resync (PUB-109), as the host menu offers it: read once the older-gateway warning shows. */
  const resyncButton = () => {
    const r = resync.get();
    const via = info()?.share.via;
    return r && via ? gatewayResync(resyncView(r.hosts.find((h) => h.id === via), r.self)) : null;
  };
  const resyncAction = act(
    "public-links.resync",
    async () => {
      sheet.set(true);
      return done;
    },
    () => waits() ?? resyncButton()?.reason ?? null,
  );

  const viaName = () => {
    const id = viaOf(draftRoute());
    return info()?.gateways?.find((g) => g.nodeId === id)?.peer ?? info()?.share.via ?? id ?? "";
  };
  /** The saved setting routes through the gateway the form shows: the share state is about it. */
  const viaSaved = () => {
    const id = viaOf(draftRoute());
    return id !== null && viaOf(info()?.file.route) === id;
  };
  /** The draft's route is the saved one: its tunnel's state is about it (PUB-055). */
  const tunnelShown = () => {
    const d = draftRoute();
    const s = info()?.file.route;
    return (d === "quick" && s === "quick") || (d === "account" && s === "account");
  };

  /** The route the draft picks (null while an unreadable setting is untouched, PUB-044). */
  const selectedRoute = (): OpensAtKey | null => {
    const r = draftRoute();
    const i = info();
    if (r === undefined || !i || (i.broken && !touched.get())) return null;
    return keyOf({ route: r, gateway: draftGateway() ?? i.file.gateway });
  };
  /** The front a pick of Your own web server keeps: the draft's, else the saved one, else vhost (today's pick). */
  const webFront = (): "vhost" | "caddy" => {
    for (const f of [draftGateway()?.front, info()?.file.gateway?.front]) if (f && (WEB_SERVER_FRONTS as readonly string[]).includes(f)) return f as "vhost" | "caddy";
    return "vhost";
  };
  /**
   * The route field a pick writes through: Funnel, You run it and Your own web server set the gateway's front with
   * the route, as today's pick did; any pick clears this visit's temporary state and marks an unreadable setting touched.
   */
  const routeField = (f: FieldBinding<unknown>): FieldBinding<unknown> => ({
    ...f,
    pick: (v: unknown) => {
      resetVisit();
      touched.set(true);
      if (v && typeof v === "object" && "self" in (v as Record<string, unknown>)) {
        const kind = (v as { self: "funnel" | "cloudflared" | "web" }).self;
        const g = draftGateway() ?? { publicUrl: "", front: "vhost", sharePort: 4802, acceptFrom: "all" };
        f.pick("self" as never);
        links.field("public-links.gateway").pick({ ...g, front: kind === "web" ? webFront() : kind } as never);
        return;
      }
      f.pick(v as never);
    },
  });
  /** What picking a route option selects: today's pick — Free, Account, Off, Funnel, You run it, Your own web server, a gateway. */
  const routeValueFor = (key: OpensAtKey): unknown =>
    key === "free" ? "quick"
    : key === "account" ? "account"
    : key === "off" ? "off"
    : key === "funnel" ? { self: "funnel" }
    : key === "you-run-it" ? { self: "cloudflared" }
    : key === "web-server" ? { self: "web" }
    : key === "through:" ? undefined
    : { via: { nodeId: key.slice("through:".length) } };
  /**
   * The route chooser's options (PUB-023…PUB-031): a ready option picks its value; a needs-setup option opens its
   * setup help and, as today's pick did, also selects its route in the draft (never sends a request); Through with no
   * gateway offered only opens its help.
   */
  const routeOptions = (): CompositeOption<unknown>[] => {
    const i = info();
    if (!i) return [];
    return opensAtSections(i, { selected: selectedRoute(), withOff: true }).flatMap((section) =>
      section.options.map((opt) => {
      const common = {
        key: optionPart(opt.key),
        label: opt.label,
        hint: opt.hint,
        ...(opt.note ? { note: opt.note } : {}),
        group: section.title,
        ...(opt.badge ? { badge: opt.badge } : {}),
        chip: () => opt.stateWord ?? STATE_WORDS[opt.state],
        is: () => selectedRoute() === opt.key,
      };
      const value = routeValueFor(opt.key);
      if (value === undefined || (opt.state === "needs-setup" && opt.setup))
        return {
          ...common,
          opensSetup: () => {
            if (value !== undefined) routeField(links.field("public-links.route") as FieldBinding<unknown>).pick(value);
            help.set(opt.setup ?? "through");
          },
        };
      return { ...common, value };
      }),
    );
  };

  /** Pressed through the row, which asks the declaration's question first (the row's own confirm). */
  const Button = (p: { action: ActionBinding; part?: string | null; small?: boolean }) => (
    <div class="public-links-action" data-item={p.part ?? undefined}>
      <ButtonRow action={p.action} size={p.small ? "sm" : undefined} />
    </div>
  );
  /** A button whose failure has its own words under its part (`<id>#failed`). */
  const failedPart = (a: ActionBinding, id: string) => (a.error() ? `${id}#failed` : null);

  const VerifyResults = () => (
    <div class="form-stack public-links-found">
      <Show when={!verifyBlocked() && lastVerify.get()?.ok !== false && info()?.share.state === "verified" && info()?.file.verifiedAt}>
        {(at) => (
          <p class="field-hint" role="status" data-item="public-links.verify#verified">
            Verified {agoTime(at())}. {info()?.share.publicUrl} reaches this gateway.
          </p>
        )}
      </Show>
      <Show when={!verifyBlocked() && lastVerify.get()?.preview}>
        {(p) => (
          <Show
            when={p().ok}
            fallback={
              <div data-item="public-links.verify#preview-not-reaching">
                <Banner
                  tone="warn"
                  title="Preview hosts don't reach this gateway yet."
                  body={`${sentence(p().error ?? (p().status ? `It answered ${p().status}` : "No answer"))} Check the wildcard DNS record and the front, then verify again.`}
                />
              </div>
            }
          >
            <p class="field-hint" role="status" data-item="public-links.verify#preview-reaching">
              Preview hosts reach this gateway too.
            </p>
          </Show>
        )}
      </Show>
      <Show when={!verifyBlocked() && lastVerify.get() && !lastVerify.get()!.ok ? lastVerify.get() : null}>
        {(v) => (
          <div data-item="public-links.verify#unreachable">
            <Banner
              tone="error"
              title={`Couldn't reach ${v().url}.`}
              body={`${sentence(v().error ?? (v().status ? `It answered ${v().status}` : "No answer"))} Links still open on your devices. Check the front, then verify again.`}
            />
          </div>
        )}
      </Show>
    </div>
  );

  const views: Record<string, () => JSX.Element> = {
    /** The setup help a needs-setup route option opened (PUB-032…PUB-036, PUB-038, PUB-044): never picks a route. */
    "route-setup": () => (
      <Show when={info() && help.get()}>
        {(kind) => (
          <div class="opens-at-setup stack-2" role="region" aria-label={SETUP[kind()].title} data-item="public-links.route#setup-not-save">
            <div class="stack-2" data-item={`public-links.route#${SETUP[kind()].part}`}>
              <p class="opens-at-setup-title">{SETUP[kind()].title}</p>
              <p class="field-hint">{SETUP[kind()].body}</p>
            </div>
            <p class="field-hint" data-item="public-links.route#until-saved">
              Your links keep opening where they open now until you save this.
            </p>
            <Show when={kind() !== "through" ? chats[kind() as keyof typeof chats] : null}>
              {(chat) => <Button action={chat()} part={failedPart(chat(), "public-links.setup-chat")} />}
            </Show>
          </div>
        )}
      </Show>
    ),
    /** The address in force, where it comes from, and its state (PUB-009…PUB-021, PUB-056). */
    address: () => (
      <Show when={info()}>
        {(i) => {
          const chip = () => stateChip(i().share, i());
          return (
            <div class="form-stack">
              <div class="form-list">
                <div class="form-row form-row-short public-links-address" data-item="public-links.route#address">
                  <div class="form-row-text">
                    <span class="visually-hidden">Address</span>
                    <Show when={i().share.publicUrl} fallback={<span class="form-row-value">None</span>}>
                      {(u) => <span class="form-row-value text-mono">{u()}</span>}
                    </Show>
                    <Show when={i().share.publicUrl}>
                      <span class="form-row-hint" data-item="public-links.route#address-source">
                        {sourceLabel(i().share, i().pinnedByEnv)}
                      </span>
                    </Show>
                    {/* The held button names this as its description; here it is for the eye. */}
                    <Show when={verifyShown() ? verifyBlocked() : null}>
                      {(b) => (
                        <span class="form-row-hint" aria-hidden="true">
                          {b().why}
                        </span>
                      )}
                    </Show>
                  </div>
                  <div class="form-row-control">
                    <span data-item={`public-links.route#${CHIP_PART[chip().word]}`}>
                      <Chip tone={chip().tone as Tone | undefined}>{chip().word}</Chip>
                    </span>
                    <Show when={verifyShown()}>
                      <Button action={verify} small part={verifyBlocked() ? `public-links.verify#${verifyBlocked()!.part}` : null} />
                    </Show>
                  </div>
                </div>
              </div>
              <Show when={i().share.listener}>
                {(l) => (
                  <div data-item="public-links.route#port-closed">
                    <Banner
                      tone="error"
                      title="The share port isn't open."
                      body={`${l().reason} Links from this host can't be opened from outside until it is. Fix it, then save a different port or restart Sova.`}
                    />
                  </div>
                )}
              </Show>
              <Show when={i().broken}>
                <div data-item="public-links.route#unreadable">
                  <Banner tone="warn" title="Your public links setup can't be read." body={<span data-item="public-links.route#unreadable-save">Fix it or save it again in {settingsPath("public-links")}.</span>} />
                </div>
              </Show>
            </div>
          );
        }}
      </Show>
    ),
    /** A saved address waiting for its Verify (PUB-039…PUB-042). */
    candidate: () => (
      <Show when={info()?.candidate}>
        {(c) => {
          const name = () => (c().route === "account" ? "Cloudflare Account" : c().front === "funnel" ? "Tailscale Funnel" : c().front === "cloudflared" ? "your own Cloudflare tunnel" : "Your own web server");
          const error = () => (!c().failure && lastVerify.get() && !lastVerify.get()!.ok ? (lastVerify.get()!.error ?? (lastVerify.get()!.status ? `It answered ${lastVerify.get()!.status}` : "No answer")) : null);
          return (
            <div data-item="public-links.verify#waiting">
              <Banner
                tone={c().failure ? "warn" : "info"}
                title="Waiting for verification"
                body={
                  <span class="stack-2">
                    <span>
                      <code class="text-mono public-links-url">{c().publicUrl}</code> ({name()}) is saved, not in use yet. Links keep opening with {currentLine(info()!)} until it passes Verify.
                    </span>
                    <Show when={c().failure?.reason ?? error() ?? cancel.error()?.message}>
                      {(why) => (
                        <span class="field-error" data-item="public-links.verify#failed">
                          {c().failure ? "Verify failed: " : ""}
                          {sentence(why())}
                        </span>
                      )}
                    </Show>
                  </span>
                }
                action={
                  <div class="form-actions">
                    <Button action={verify} small />
                    <Button action={cancel} small />
                  </div>
                }
              />
            </div>
          );
        }}
      </Show>
    ),
    /** What Verify Address found (PUB-095…PUB-102); its button is in the address's own row. */
    verify: () => (
      <Show when={verifyShown()}>
        <VerifyResults />
      </Show>
    ),
    /** The share tunnel's state and its prompts, for the saved Free or Account route (PUB-055…PUB-064). */
    tunnel: () => (
      <Show when={tunnelShown() ? info() : null}>
        {(i) => {
          const tun = () => i().tunnel?.share;
          const chip = (): { word: string; tone?: Tone } => {
            if (needsTurnOn(i())) return { word: "Not turned on", tone: "warn" };
            switch (tun()?.state) {
              case "up":
                return { word: "Verified", tone: "success" };
              case "starting":
                return { word: "Starting", tone: "info" };
              case "needs-cloudflared":
                return { word: "Needs cloudflared", tone: "warn" };
              case "degraded":
              case "failed":
                return { word: "Tunnel down", tone: "error" };
              default:
                return { word: "Starts when you share" };
            }
          };
          const cf = () => i().tunnel?.cloudflared;
          return (
            <div class="form-stack">
              <Show when={tun()}>
                {(s) => (
                  <div class="form-list">
                    <div class="form-row form-row-short" data-item="public-links.route#tunnel">
                      <div class="form-row-text">
                        <span class="form-row-label">Tunnel</span>
                        <Show when={s().origin}>{(origin) => <span class="form-row-value text-mono">{origin()}</span>}</Show>
                        <Show when={s().epoch && s().state === "up"}>
                          <span class="form-row-hint">Since {agoTime(s().epoch!)}</span>
                        </Show>
                        <Show when={s().reason}>
                          <span class="form-row-hint">
                            <span class="visually-hidden">Why </span>
                            {s().reason}
                          </span>
                        </Show>
                      </div>
                      <div class="form-row-control" data-item="public-links.route#tunnel-state">
                        <Chip tone={chip().tone}>{chip().word}</Chip>
                      </div>
                    </div>
                  </div>
                )}
              </Show>
              <Show when={needsTurnOn(i()) || (needsCloudflared(i()) && cf())}>
              <div class="public-links-prompts" data-item="public-links.route#tunnel-prompts">
                <Switch>
                  <Match when={needsTurnOn(i())}>
                    <div data-item="public-links.turn-on#confirm">
                      <Banner tone="info" title={TURN_ON_QUESTION.title} body={TURN_ON_QUESTION.body} action={<Button action={turnOn} small />} />
                    </div>
                  </Match>
                  <Match when={needsCloudflared(i()) && cf()}>
                    {(c) => (
                      <div data-item="public-links.download#missing">
                        <Banner
                          tone="info"
                          title="Cloudflare's tunnel program isn't on this computer."
                          body={
                            <span class="stack-2 opens-at-cloudflared">
                              <Show when={c().reason}>{(r) => <span>{sentence(r())}</span>}</Show>
                              <Show
                                when={c().canDownload}
                                fallback={
                                  <span class="stack-2" data-item="public-links.download#by-hand">
                                    <span>Install cloudflared yourself, then reload this page.</span>
                                    <Show when={c().install}>{(cmd) => <code class="text-mono opens-at-install">{cmd()}</code>}</Show>
                                  </span>
                                }
                              >
                                <Show when={c().install}>
                                  {(cmd) => (
                                    <span class="cluster">
                                      <span>Or install it yourself:</span>
                                      <code class="text-mono opens-at-install">{cmd()}</code>
                                      <span data-item="public-links.download#copy-command">
                                        <CopyButton label="Copy Command" text={() => cmd()} onCopy={(x) => copyText(x, "Copied the command.")} />
                                      </span>
                                    </span>
                                  )}
                                </Show>
                              </Show>
                            </span>
                          }
                          action={
                            <Show when={c().canDownload}>
                              <Button action={download} small />
                            </Show>
                          }
                        />
                      </div>
                    )}
                  </Match>
                </Switch>
              </div>
              </Show>
            </div>
          );
        }}
      </Show>
    ),
    /** Set up the front once: stale until saved, else the saved front's steps (PUB-087…PUB-090). */
    "front-steps": () => (
      <Show when={info() && draftRoute() === "self"}>
        {(_) => {
          const guide = () => info()!.front ?? null;
          const saved = () => info()!.file;
          const stale = () => saved().route !== "self" || !guide() || draftGateway()?.front !== saved().gateway?.front;
          return (
            <section class="form-group" aria-labelledby="public-links-front-title" data-item={stale() ? "public-links.gateway#setup-after-save" : "public-links.gateway#setup-steps"}>
              <h4 class="form-legend" id="public-links-front-title">
                Set up the front once
              </h4>
              <Show when={!stale() && guide()} fallback={<p class="field-hint">Save Changes to see the step for this setting.</p>}>
                {(g) => (
                  <>
                    <p class="field-hint">
                      Anything that serves {saved().gateway?.publicUrl || "your public address"} and forwards to 127.0.0.1:{saved().gateway?.sharePort} works. Sova doesn't run this
                      step for you.
                    </p>
                    <ol class="form-list public-links-steps">
                      <For each={g().steps}>
                        {(s) => (
                          <li class="form-row form-row-short">
                            <span class="form-row-text">
                              <span class="cluster">
                                <span class="form-row-label">{s.label}</span>
                                <Show when={s.root}>
                                  <span data-item="public-links.gateway#needs-root">
                                    <Chip tone="warn">Needs root</Chip>
                                  </span>
                                </Show>
                              </span>
                            </span>
                            <span class="form-row-control" data-item="public-links.gateway#copy-step">
                              <CopyButton label="Copy Step" text={() => s.text} onCopy={(x) => copyText(x, "Copied the step.")} />
                            </span>
                            <pre class="public-links-step-text">{s.text}</pre>
                          </li>
                        )}
                      </For>
                    </ol>
                    <For each={g().notes ?? []}>{(n) => <p class="field-hint public-links-front-note">{n}</p>}</For>
                  </>
                )}
              </Show>
            </section>
          );
        }}
      </Show>
    ),
    /** Hosts sending links here, while this host is the gateway (PUB-091…PUB-094). */
    "hosts-sending": () => (
      <Show when={info() && draftRoute() === "self"}>
        <div data-item="public-links.gateway#hosts-sending">
          <Show
            when={(info()!.routed ?? []).length > 0}
            fallback={
              <p class="form-empty" data-item="public-links.gateway#hosts-sending-empty">
                No other host sends its links here yet.
              </p>
            }
          >
            <ul class="form-list public-links-hosts">
              <For each={info()!.routed ?? []}>{(h) => <RoutedRow host={h} />}</For>
            </ul>
          </Show>
        </div>
      </Show>
    ),
    /** Through another computer: the gateway must be on, and which one (PUB-103, PUB-105). */
    through: () => (
      <Show when={info() && viaOf(draftRoute()) !== null}>
        <div class="form-stack">
          <Show when={viaOf(draftRoute())}>
            <p class="field-hint" data-item="public-links.route#gateway-must-be-on">
              Links open only while {viaName()} is on. Keep a client's organization on an always-on host.
            </p>
          </Show>
          <Show when={viaOf(draftRoute()) === ""}>
            <p class="field-error" data-item="public-links.route#pick-gateway">
              Pick the gateway.
            </p>
          </Show>
        </div>
      </Show>
    ),
    /** The saved gateway's state: unreachable, asleep, older, with Resync (PUB-106…PUB-109). */
    "gateway-state": () => (
      <Show when={viaSaved() ? info()?.share : null}>
        {(sh) => {
          onMount(() => {
            if (gatewayBehind(info()))
              fetchMeshResync().then((r) => resync.set(r), () => {
                // No Resync: the warning still says what it means.
              });
          });
          return (
            <div class="form-stack">
              <Show when={(sh().warningCode === "unreachable" || sh().warningCode === "not-accepted") && sh().warning}>
                {(w) => (
                  <div data-item="public-links.route#gateway-unreachable">
                    <Banner tone="warn" title={w()} />
                  </div>
                )}
              </Show>
              <Show when={sh().warningCode === "sleeps" && sh().warning}>
                {(w) => (
                  <p class="field-hint" data-item="public-links.route#gateway-sleeping">
                    {w()}
                  </p>
                )}
              </Show>
              <Show when={gatewayBehind(info())}>
                <div data-item="public-links.route#gateway-older">
                  {/* Said only once the gateway answered, and only for no share-protocol number or a lower one (PUB-050). */}
                  <div data-item="public-links.route#older-gateway">
                    <Banner tone="warn" title={gatewayBehindText(viaName()).title} body={gatewayBehindText(viaName()).body} />
                  </div>
                  {/* Kit item 16 (a button hidden by state): shown only when the host menu has a word about the gateway. */}
                  <Show when={resyncButton() || o.actions?.["public-links.resync"]}>
                    <div class="form-actions public-links-resync">
                      <Button action={resyncAction} />
                    </div>
                  </Show>
                </div>
              </Show>
              <Show when={sheet.get() ? resync.get() : null}>
                {(r) => <MeshResyncSheet hostId={sh().via ?? ""} info={r()} onChanged={(v) => resync.set(v)} onClose={() => sheet.set(false)} />}
              </Show>
            </div>
          );
        }}
      </Show>
    ),
  };

  const editors = {
    /**
     * Where links open (PUB-022…PUB-044): the kit's choice over the route composite — the option cards carry the
     * marks. Funnel, You run it and Your own web server also set the gateway's front with the route, as today's pick.
     */
    route: (p: EditorProps<"public-links.route">) => (
      <Show when={info()}>
        {(_) => (
          <div class="opens-at">
            <CompositeChoice field={routeField(p.fields["public-links.route"])} options={routeOptions()} labelledBy="settings-public-links-where-title" />
          </div>
        )}
      </Show>
    ),
    /**
     * Cloudflare Account's addresses (PUB-065, PUB-066), two typed parts of the composite, each with its own rule; its
     * connector token, whether one is needed, and Remove Token while one is held (PUB-068…PUB-070).
     */
    account: (p: EditorProps<"public-links.account" | "public-links.account-token">) => {
      const token = p.fields["public-links.account-token"];
      const needed = () => !info()?.account?.hasToken && !String(token.value() ?? "").trim();
      return (
        <Show when={info() && draftRoute() === "account"}>
          <div class="form-stack">
            <div class="form-list">
              {/* Named by its section's heading, which says the same words (never said twice). */}
              <div role="group" class="public-links-addresses" data-item="public-links.account" aria-labelledby="settings-public-links-account-title">
                <TextRow field={partOf("public-links.account", ACCOUNT_URL)} copy={{ placeholder: "https://share.example.com" }} />
                <TextRow field={partOf("public-links.account", ACCOUNT_PREVIEW)} copy={{ placeholder: "https://*.example.com" }} />
              </div>
              <TextRow
                field={token}
                copy={
                  {
                    placeholder: "Paste the token from the Cloudflare dashboard",
                    stored: "Token saved.",
                    get notes() {
                      return needed() ? { needed: "Paste the tunnel's token first." } : {};
                    },
                  } as never
                }
              />
            </div>
            <Show when={info()!.account?.hasToken}>
              <div class="form-actions">
                <Button action={removeToken} part={failedPart(removeToken, "public-links.remove-token")} />
              </div>
            </Show>
          </div>
        </Show>
      );
    },
    /**
     * This host as a gateway (PUB-071…PUB-086): its addresses, front, port and who may send links, each a part of the
     * composite with its own rule; a part the environment pins is read-only, in the environment's words (PUB-078).
     */
    gateway: (_p: EditorProps<"public-links.gateway">) => (
      <Show when={info() && draftRoute() === "self"}>
        {(_) => {
          const accept = () => partOf("public-links.gateway", GATEWAY_ACCEPT);
          const hosts = () => {
            const rows = meshPeers().map((peer) => ({ nodeId: peer.nodeId, name: peer.label || peer.id }));
            const list = draftGateway()?.acceptFrom ?? "all";
            for (const id of list === "all" ? [] : list) if (!rows.some((r) => r.nodeId === id)) rows.push({ nodeId: id, name: id });
            return rows;
          };
          return (
            // Named by its section's heading, which says the same words (never said twice).
            <div role="group" class="form-list" data-item="public-links.gateway" aria-labelledby="settings-public-links-gateway-title">
              <TextRow field={partOf("public-links.gateway", GATEWAY_URL)} copy={{ placeholder: "https://share.example.com" }} />
              <TextRow
                field={partOf("public-links.gateway", GATEWAY_PREVIEW)}
                copy={{
                  placeholder: "https://*.example.com",
                  hint: "Optional. Preview links open each app at its own name under this domain. It needs a wildcard DNS record and certificate; the steps below say how.",
                }}
              />
              <Show when={WEB_SERVER_FRONTS.includes(draftGateway()?.front ?? "vhost")}>
                <ChoiceSelectRow
                  field={partOf("public-links.gateway", GATEWAY_FRONT)}
                  copy={{ as: "select", choices: { vhost: { label: FRONT_LABELS.vhost, part: "front-web-server" }, caddy: { label: FRONT_LABELS.caddy, part: "front-caddy" } } } as never}
                />
              </Show>
              <NumberRow field={partOf("public-links.gateway", GATEWAY_PORT)} />
              <ChoiceSelectRow
                field={accept()}
                copy={{ as: "select", choices: { all: { label: "All hosts", part: "accept-all" }, some: { label: "These hosts", part: "accept-these" } } } as never}
              />
              <Show when={accept().value() === "some"}>
                <div class="public-links-accept" data-item="public-links.gateway#accept-host">
                  <For each={hosts()}>{(h) => <SwitchRow field={partOf("public-links.gateway", hostPart(h.nodeId, h.name))} />}</For>
                </div>
              </Show>
            </div>
          );
        }}
      </Show>
    ),
  };

  const screen = {
    views,
    editors,
    actions: { "public-links.verify": verify, "public-links.turn-on": turnOn, "public-links.download": download, "public-links.remove-token": removeToken, "public-links.resync": resyncAction },
    /** The candidate's Cancel binding (its part, public-links.verify#cancel) and the three setup-chat bindings. */
    cancelVerify: cancel,
    setupChats: chats,
    /** The route chooser's field binding and options (the same the editor draws), for tests pressing its choice. */
    routeField: () => routeField(links.field("public-links.route") as FieldBinding<unknown>),
    routeOptions,
    /** Choose a route option through the kit's composite choice, as the radio's change does. */
    chooseRoute: (key: string): void => {
      const option = routeOptions().find((o) => o.key === key);
      if (!option) throw new Error(`public-links: no route option ${key}`);
      chooseComposite(routeField(links.field("public-links.route") as FieldBinding<unknown>), option);
    },
    /** Clear every per-item temporary state (a setup, a last Verify, a pressed action's failure, the resync sheet). */
    resetVisit,
    /** The draft changed: a real route change (value or variant) resets the visit; any other edit does not (PL1). */
    watchRoute,
    /** The setup help open now, or null (each visit clears it). */
    openedSetup: () => help.get(),
    /** The last Verify result this visit ran, or null (a route switch clears it). */
    lastVerifyResult: () => lastVerify.get(),
    /** The screen opens: clear the last visit's temporary state and read both forms once (PUB-008). */
    open: () => {
      resetVisit();
      return Promise.all([links.load(), ...(visitors ? [visitors.load()] : [])]).then(() => undefined);
    },
    /** The screen closes or is left: clear every per-item temporary state. */
    close: () => resetVisit(),
  };
  SCREENS.set(links, screen);
  return screen;
}

/** Each form's screen parts, by its setting's form: an editor is handed its fields only, and finds its form's parts here. */
const SCREENS = new WeakMap<object, ReturnType<typeof screenOver>>();
const screenOf = (field: { form: FormStatus }) => {
  const form = field.form as FormBinding<any>;
  return SCREENS.get(form) ?? screenOver([form]);
};

/** One host sending its links here: its name, how many, up or down (or not accepted), and its last push. Read-only. */
function RoutedRow(props: { host: RoutedHost }) {
  const h = () => props.host;
  return (
    <li class="form-row form-row-short">
      <span class="form-row-text">
        <span class="form-row-label">{h().peer ?? h().nodeId}</span>
        <span class="form-row-hint" data-item="public-links.gateway#host-links">
          {h().links === 1 ? "1 link" : `${h().links} links`} · {h().lastPushAt === null ? "Never pushed" : `Last push ${relativeTime(h().lastPushAt!)}`}
        </span>
      </span>
      <span class="form-row-control" data-item="public-links.gateway#host-state">
        <Show when={h().accepted} fallback={<Chip tone="warn">Not accepted</Chip>}>
          <Chip tone={h().up ? "success" : undefined}>{h().up ? "Up" : "Down"}</Chip>
        </Show>
      </span>
    </li>
  );
}

const SCREEN = screenOver([publicLinksForm, visitorLoggingForm]);
/** The row drawers PageView needs: Kit 50(b)'s needs-write banner for a setting whose stored setup can't be read. */
export const PUBLIC_LINKS_ROW_DRAWERS = { needsWrite: NEEDS_WRITE_BANNER_DRAWER };
/** Public links' own parts, by the page's view names. */
export const PUBLIC_LINKS_VIEWS = SCREEN.views;
/** Public links' bespoke editors, by the page's editor names: each over the form its fields come from. */
export const PUBLIC_LINKS_EDITORS = {
  route: (p: EditorProps<"public-links.route">) => screenOf(p.fields["public-links.route"]).editors.route(p),
  account: (p: EditorProps<"public-links.account" | "public-links.account-token">) => screenOf(p.fields["public-links.account"]).editors.account(p),
  gateway: (p: EditorProps<"public-links.gateway">) => screenOf(p.fields["public-links.gateway"]).editors.gateway(p),
};

/**
 * Settings → Public links (tab id `public-links`, §mesh.public/panel): where the people you send a link open it. Drawn
 * by the Settings kit from its page (src/lib/settings-pages/public-links.ts) over its two staged forms
 * (public-links-draft.ts): the address and its state with Verify Address, where links open, the chosen route's own
 * fields, the hosts sending links here and the visitor switches. Works with the mesh off, so it is its own tab. Read
 * when the tab opens (the panel is mounted only while its tab is): a clean form starts from what's saved, a form
 * holding edits keeps them and rebases on the read.
 */
export function PublicLinksSettingsSection() {
  // A real route change (value or variant), leaving the screen and closing Settings each clear the visit's temporary
  // state (a setup help, a last Verify, a pressed action's failure); typing in another field does not (PL1). The
  // dialog's close also drops the drafts (kit form reset).
  createEffect(() => SCREEN.watchRoute(publicLinksForm.field("public-links.route").value()));
  onMount(() => {
    void SCREEN.open();
  });
  onCleanup(() => SCREEN.close());
  return <PageView page={PAGE} forms={[publicLinksForm, visitorLoggingForm]} words={PUBLIC_LINKS_WORDS} views={PUBLIC_LINKS_VIEWS} editors={PUBLIC_LINKS_EDITORS} rowDrawers={PUBLIC_LINKS_ROW_DRAWERS} />;
}

