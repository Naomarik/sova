// A chat's side of asking extensions before an edit (§app.extensions/edit-ask): whether anything is to be asked, the
// question, and what is told afterwards. Its own module, importing only shared/, so a chat loads no server store. In a
// chat process the socket carries it (server/chat-runtime/host.ts); a chat in the server's own process asks it directly.
import type { ChatStateMirror } from "../shared/chat-runtime";
import { PROJECT_MODE_PREFIX } from "../shared/project-modes";
import type { EditAsk, EditNote, EditReport, EditVerdict } from "../shared/edit-asks";

export interface EditAskPort {
  /** Null: no answer came, so the edit is made. */
  ask(a: EditAsk): Promise<EditVerdict | null>;
  /** True once a server took them. */
  report(r: EditReport[]): Promise<true | null>;
  /** `had`: the last note the chat's transcript holds. */
  note(sessionId: string, had: string | null): Promise<EditNote | null>;
}

/** The modes on in a chat: Sova's by their id, one an extension brings as `ext:<extension id>/<id>`, a project's or your
    own as `project:<id>`. */
export const modesOn = (m: Pick<ChatStateMirror, "mode">["mode"]): string[] => [...(m.mode === "normal" ? [] : [m.mode]), ...m.minorModes, ...(m.projectModes ?? []).map(({ id, ext }) => (ext === undefined ? `${PROJECT_MODE_PREFIX}${id}` : `ext:${ext}/${id}`))];

let asking = false;
/** Whether any extension is to be asked before an edit: the server says so, at a link and at each change. */
export const editsAsked = (): boolean => asking;
const heard = new Set<() => void>();
export const setEditsAsked = (on: boolean): void => {
  asking = on;
  for (const fn of [...heard]) fn();
};
/** The server said so (again): one is there to take what waits. Returns the unsubscribe. */
export const onEditsAsked = (fn: () => void): (() => void) => {
  heard.add(fn);
  return () => void heard.delete(fn);
};

const REPORTS_MAX = 200;

/** Reports kept until a server takes them, in order. */
export class EditReports {
  private waiting: EditReport[] = [];
  private sending = false;
  constructor(private readonly send: (r: EditReport[]) => Promise<true | null>) {}

  add(r: EditReport): void {
    this.waiting.push(r);
    if (this.waiting.length > REPORTS_MAX) this.waiting.shift();
    void this.flush();
  }

  /** Never throws; what isn't taken stays. */
  async flush(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.waiting.length) {
        const now = this.waiting.slice();
        if ((await this.send(now).catch(() => null)) !== true) return;
        this.waiting = this.waiting.filter((r) => !now.includes(r));
      }
    } finally {
      this.sending = false;
    }
  }
}
