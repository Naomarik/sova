// Shared declaration parser of the shipped read tool. No CLI invocation at import.
declare module "*/spec/core/sova-spec.mjs" {
  export function declarationSpans(body: string): { id: string; level: number; lines: [number, number] }[];
}
