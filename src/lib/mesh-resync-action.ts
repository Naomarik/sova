/**
 * The resync sheet's confirm action as a declared binding: public-links.resync (its label Resync, effects: a gateway
 * behind this host's build is brought to it, through its own confirm sheet). A press starts the same server work as
 * today (POST /api/mesh/resync/:id with { commit } through startMeshResync), says Starting… while it runs, and calls
 * onStarted after it lands. The sheet draws it through ButtonRow in src/components/MeshResyncAction.tsx.
 */
import type { ActionBinding, Transport } from "../../shared/settings-kit";
import { PUBLIC_LINKS } from "../../shared/settings/public-links";
import { startMeshResync } from "./api";
import { createAction } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { pageTransport, solidCells } from "./settings-kit/solid";

export interface MeshResyncActionProps {
  hostId: string;
  commit: string | undefined;
  onStarted(): Promise<void> | void;
}

export function makeMeshResyncAction(props: MeshResyncActionProps, transport: Transport = pageTransport, cells: Cells = solidCells): ActionBinding {
  return createAction(
    PUBLIC_LINKS["public-links.resync"],
    async () => {
      if (!props.commit) return { status: "skipped", why: "clean" };
      try {
        await startMeshResync(props.hostId, props.commit);
        await props.onStarted();
        return { status: "saved", notes: [] };
      } catch (err) {
        return { status: "failed", message: err instanceof Error ? err.message : String(err), partial: false };
      }
    },
    transport,
    cells,
    { busy: "Starting…" },
  );
}
