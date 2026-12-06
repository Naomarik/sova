FROM --platform=$BUILDPLATFORM docker.io/denoland/deno:2.9.8@sha256:a0d88a7fcbd44f062cba2748e19df67d30290ad12aa203c7c1e0b12462c483f0 AS challenge
ARG TARGETARCH
WORKDIR /build
COPY challenge/package.json challenge/deno.lock challenge/challenge.mjs ./
RUN case "$TARGETARCH" in \
      amd64) target=x86_64-unknown-linux-gnu ;; \
      arm64) target=aarch64-unknown-linux-gnu ;; \
      *) echo "unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac \
 && deno install --frozen \
 && deno compile --frozen --no-prompt --target "$target" --allow-env=WS_NO_BUFFER_UTIL,WS_NO_UTF_8_VALIDATE --output challenge challenge.mjs

FROM docker.io/searxng/searxng:2026.11.23-a7163d091@sha256:a7fc607aa6723f5a8982105bcc5ffba4d1b9fc7c6922a31a88d6e4cba49ef12a
LABEL io.modelcontextprotocol.server.name="io.github.Belluxx/sharp-search"
COPY --from=challenge /build/challenge /app/challenge
COPY --chown=searxng:searxng searxng/settings.yml /etc/searxng/settings.yml
COPY src/server.py src/fetch.py /app/
USER searxng
ENTRYPOINT ["/usr/local/searxng/.venv/bin/python", "/app/server.py"]
