/** Settings → Accounts' part-binding helpers shared by the provider parts. */
import type { EditorProps, PartBinding, PartSpec } from "../../shared/settings-kit";

/** The parts bound for this screen: one spec object per part key across renders (a form refuses a second spec). */
const partSpecCache = new Map<string, PartSpec<any, any>>();

export function partOf(p: EditorProps<any>, id: string, key: string, spec: Omit<PartSpec<any, any>, "key">): PartBinding<any> {
  const ck = `${id}#${key}`;
  let s = partSpecCache.get(ck);
  if (!s) {
    s = { key, ...spec } as PartSpec<any, any>;
    partSpecCache.set(ck, s);
  }
  return p.part(id as never, s as never) as PartBinding<any>;
}

export const fieldsOf = (p: EditorProps<any>): Record<string, { value(): any; pick(v: any): void }> => p.fields as Record<string, { value(): any; pick(v: any): void }>;
