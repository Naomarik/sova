/** A host's id in the mesh: the slug in `/peer/<id>/`, and what a page names a linked computer by. The one rule the
    server's peers list and the page's checks share. */
export const PEER_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
