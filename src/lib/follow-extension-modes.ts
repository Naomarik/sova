/**
 * An open chat's mode label follows its extensions (§chat.mode-menu/extension-mode-updates). The server says a chat's
 * modes when it connects, at a switch and as a run sees them move, so nothing tells a quiet chat's page that an
 * extension went off, came back or was removed. The page's own extension list does (App's poll): when it says something
 * else than before, the chat is asked once what it has on now. No poll of its own.
 */
import { createEffect, createMemo, on, onCleanup, untrack, type Accessor } from "solid-js";
import type { ChatProjectModes, ExtensionInfo } from "../../shared/protocol";

/** The part of a chat's mode that says its project's, your and its extensions' modes. */
export const projectPart = (r: ChatProjectModes): ChatProjectModes => ({
  ...(r.project ? { project: r.project } : {}),
  ...(r.projectModes ? { projectModes: r.projectModes } : {}),
  ...(r.projectMinors ? { projectMinors: r.projectMinors } : {}),
  ...(r.shadowedMinors ? { shadowedMinors: r.shadowedMinors } : {}),
});

/** `mode` without the modes of extensions that aren't on the list; the same object when there is none. */
export function withoutGoneModes<M extends ChatProjectModes>(mode: M, list: readonly ExtensionInfo[]): M {
  const gone = new Set((mode.projectMinors ?? []).filter((m) => m.extension && !list.some((e) => e.id === m.extension!.id)).map((m) => m.id));
  if (!gone.size) return mode;
  const { projectModes, projectMinors, ...rest } = mode;
  const on = (projectModes ?? []).filter((id) => !gone.has(id));
  return { ...rest, ...(on.length ? { projectModes: on } : {}), projectMinors: projectMinors!.filter((m) => !gone.has(m.id)) } as unknown as M;
}

export function followExtensionModes<M extends ChatProjectModes>(opts: {
  /** The page's list; undefined for a chat no extension of this computer's reaches. */
  extensions: Accessor<readonly ExtensionInfo[] | undefined>;
  mode: Accessor<M | null>;
  setMode(mode: M): void;
  /** What the chat has now; rejects for one that isn't open (it says so itself when it opens). */
  read(): Promise<ChatProjectModes>;
}): void {
  const mark = createMemo(() => {
    const list = opts.extensions();
    return list && JSON.stringify(list.map((e) => [e.id, e.version ?? "", !!e.changed]));
  });
  let asked = 0;
  createEffect(
    on(mark, (now, before) => {
      if (now === undefined || before === undefined || now === before) return;
      const list = untrack(opts.extensions)!;
      const mine = ++asked;
      const was = untrack(opts.mode);
      // At once, and for a chat that is asleep the only word there is.
      const shown = was && withoutGoneModes(was, list);
      if (shown && shown !== was) opts.setMode(shown);
      opts.read().then(
        (r) => {
          const at = untrack(opts.mode);
          // What the chat said itself meanwhile is newer.
          if (mine !== asked || !at || at !== shown) return;
          const { project: _p, projectModes: _o, projectMinors: _m, shadowedMinors: _s, ...rest } = at;
          opts.setMode({ ...rest, ...projectPart(r) } as unknown as M);
        },
        () => {},
      );
    }),
  );
  onCleanup(() => void asked++);
}
