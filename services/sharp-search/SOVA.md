# sharp-search, as Sova builds it

The local search service behind Settings → Search's switch: a SearXNG metasearch plus a page
fetcher that gets past many bot checks without a browser. Upstream:
<https://github.com/Belluxx/sharp-search>, MIT (`LICENSE`, Copyright (c) 2026 Belluxx).

Sova never runs the author's published image and never pulls with `--pull=always`. It builds the
image itself, on this computer, from the files in this folder: the upstream source at commit
`61e50a982c8de2dcf2bd2a63996715f2042afb15` (reviewed), copied with `git archive`, only the files
the image needs.

## The one change from upstream

`Dockerfile`'s two `FROM` lines name their base images fully (`docker.io/…`, so rootless podman
needs no `registries.conf`) and pin each by its digest, so a rebuild gets the same base:

- `docker.io/denoland/deno:2.9.8@sha256:a0d88a7fcbd44f062cba2748e19df67d30290ad12aa203c7c1e0b12462c483f0`
- `docker.io/searxng/searxng:2026.11.23-a7163d091@sha256:a7fc607aa6723f5a8982105bcc5ffba4d1b9fc7c6922a31a88d6e4cba49ef12a`

Every other file is byte for byte the upstream file. `server/web/sharp-search-source.test.ts` pins
each file's sha256; the image's tag carries a hash of them all, so a changed file builds a new image
and the running container is replaced.

## Updating it

1. Review the new upstream commit.
2. `git archive <commit> Dockerfile LICENSE challenge/package.json challenge/deno.lock challenge/challenge.mjs searxng/settings.yml src/server.py src/fetch.py | tar -x -C services/sharp-search`
3. Pin the `FROM` lines by digest again (the registry's `docker-content-digest` for each tag).
4. Update the commit above, the hashes in `server/web/sharp-search-source.test.ts`, and
   `SHARP_SEARCH_COMMIT` in `server/web/local-service.ts`.

## How Sova runs it

`server/web/local-service.ts`: Docker when its daemon answers, else rootless podman. One container
named `sova-sharp-search`, adopted when it is already running with the same build, started with
`--http`, published on `127.0.0.1` only, with `--read-only --tmpfs /tmp --cap-drop ALL
--security-opt no-new-privileges --memory 512m`.
