/**
 * The resync sheet's confirm action: Kit's ButtonRow over the declared public-links.resync action binding
 * (src/lib/mesh-resync-action.ts), so the press that starts server work is bound to its declaration. Its own module
 * so MeshResyncSheet (on the app's first load through the host menu and host notices) loads no settings declaration or
 * kit row until the sheet opens.
 */
import { makeMeshResyncAction, type MeshResyncActionProps } from "../lib/mesh-resync-action";
import { ButtonRow } from "./form/rows";

export function MeshResyncAction(props: MeshResyncActionProps & { label: string }) {
  const action = makeMeshResyncAction(props);
  return <ButtonRow action={action} label={props.label} look="primary" />;
}
