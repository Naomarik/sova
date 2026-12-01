import { onMount, Show } from "solid-js";
import { loadPublicLinks, meshChipText, publicLinksInfo, stateChip } from "../lib/public-links";
import { MESH_HREF, meshPeers, peerReading, peerUnavailable, selfLabel, type PeerStatus } from "../lib/mesh";
import { Chip } from "./ui";
import "../extensions.css";

/** The card's one-line summary of the peers: a count, and the first host that needs attention. */
function cardSummary(peers: PeerStatus[]): { chip: string; tone?: "success" | "warn"; line: string; problem: string | null } {
  if (peers.length === 0) {
    return { chip: "This host only", line: `Only ${selfLabel()} so far. Add a peer to see and start its sessions from here.`, problem: null };
  }
  const up = peers.filter((p) => peerReading(p) === "works").length;
  const first = peers.find((p) => peerReading(p) !== "works");
  return {
    chip: `${up} of ${peers.length} up`,
    tone: up === peers.length ? "success" : "warn",
    line: `${selfLabel()} and ${peers.length} ${peers.length === 1 ? "peer" : "peers"}: ${peers.map((p) => p.label || p.id).join(", ")}.`,
    problem: first ? peerUnavailable(first) : null,
  };
}

/**
 * The landing page's Mesh section, above Extensions and in the same card: the hosts this one
 * works with, and a link to #/mesh. Shown whether or not a peer is configured: it is also where
 * the first peer gets added. A server that can't say reads as no peers.
 *
 * `data-mesh-ui` marks the one root the mesh adds to this screen (the parity check removes it and
 * compares the rest with the mesh off); its gap is the page's flex gap, so it leaves with it.
 */
export function MeshCard() {
  const summary = () => cardSummary(meshPeers());
  // The Public links chip: this host's route, read once here; Settings' saves keep it current.
  onMount(() => void loadPublicLinks());
  return (
    <section class="explain-section" aria-labelledby="mesh-section-title" data-mesh-ui>
      <h2 class="explain-section-head" id="mesh-section-title">
        Mesh
      </h2>
      <ul class="ext-grid ext-grid-full">
        <li>
          <a class="card ext-card" href={MESH_HREF}>
            <div class="ext-card-head">
              <span class="icon ext-card-icon" style={{ "--icon": "url(/icons/branch.svg)" }} aria-hidden="true" />
              <h3 class="ext-card-title">Hosts</h3>
              <Chip tone={summary().tone}>{summary().chip}</Chip>
              <Show when={meshChipText(publicLinksInfo())}>{(text) => <Chip tone={stateChip(publicLinksInfo()!.share).tone}>{text()}</Chip>}</Show>
            </div>
            <p class="ext-card-body">{summary().line}</p>
            <Show when={summary().problem}>{(problem) => <p class="ext-card-error">{problem()}</p>}</Show>
          </a>
        </li>
      </ul>
    </section>
  );
}
