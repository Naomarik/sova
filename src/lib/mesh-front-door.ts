import type { MeshInfoView } from "../../shared/mesh-access";

/** The address the Mesh page's Front door card names as yours ("Yours is <link>"), from the mesh state the page polls
    (GET /api/mesh): none while none is saved. */
export const yourFrontDoor = (state: Pick<MeshInfoView, "frontDoor"> | null | undefined): string | null => state?.frontDoor ?? null;
