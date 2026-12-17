// Fireworks' two API addresses (§app.fireworks-provider/us-address): the only places Sova sends a Fireworks key
// for its own checks and for the models it checked. Constants: no setting moves them and no answer names one.
export const FIREWORKS_HOSTS = { standard: "https://api.fireworks.ai", us: "https://us.api.fireworks.ai" } as const;
export type FireworksHost = keyof typeof FIREWORKS_HOSTS;

export type FireworksApi = "openai-completions" | "anthropic-messages";

/** Where a model of `api` is called on `host`, as pi's two API clients take it. */
export const fireworksBaseUrl = (host: FireworksHost, api: string): string => `${FIREWORKS_HOSTS[host]}/inference${api === "openai-completions" ? "/v1" : ""}`;
