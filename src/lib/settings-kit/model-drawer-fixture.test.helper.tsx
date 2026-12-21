// Fixture for item 173's DOM tests (src/lib/settings-kit-worker-retry.test.ts): mounts one kit model row drawer (worker, ref,
// pick) or the fold drawer over props passed with GETTERS, as PageView does, so a reactive offer read
// (failed()/retry) or a fold's where words can be observed through the DOM shim after a signal changes.
import type { OfferRead, RowCopy } from "../../../shared/settings-kit";
import { FOLD_DRAWER } from "../../components/form/fold";
import { MODEL_PICK_ROW_DRAWER } from "../../components/form/model-pick";
import { MODEL_REF_ROW_DRAWER } from "../../components/form/model-ref";
import { MODEL_WORKER_ROW_DRAWER } from "../../components/form/model-worker";

function drawerProps(props: { field: unknown; copy?: RowCopy<any>; offer?: OfferRead }) {
  return {
    get field() {
      return props.field;
    },
    get copy() {
      return props.copy;
    },
    get values() {
      return undefined;
    },
    get offer() {
      return props.offer;
    },
  };
}

export function WorkerRowMount(props: { field: unknown; copy?: RowCopy<any>; offer?: OfferRead }) {
  return MODEL_WORKER_ROW_DRAWER(drawerProps(props) as never) as never;
}

export function RefRowMount(props: { field: unknown; copy?: RowCopy<any>; offer?: OfferRead }) {
  return MODEL_REF_ROW_DRAWER(drawerProps(props) as never) as never;
}

export function PickRowMount(props: { field: unknown; copy?: RowCopy<any>; offer?: OfferRead }) {
  return MODEL_PICK_ROW_DRAWER(drawerProps(props) as never) as never;
}

/** The fold drawer over a folded section whose where words come from a getter (PageView passes `where={where()?.word}`). */
export function FoldWhereMount(props: { where: string }) {
  return FOLD_DRAWER({
    view: { page: { screen: "alignment" }, forms: [], views: {} },
    id: "sec",
    sectionId: "sec",
    kind: "section",
    fold: { summary: "More" },
    section: { title: "Advanced", items: [] },
    get where() {
      return props.where;
    },
    renderItems: () => null,
    prefix: "sec",
  } as never) as never;
}
