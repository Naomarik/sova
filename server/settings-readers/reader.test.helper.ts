/** Each store's owner readers: a module under server/ (or a pi-config path) and the functions that hand its values out, or an access pattern for a parsed object's key. */
export type Reader = { module: string; names: string[] } | { access: RegExp; key?: string };
