import { createMemo, createSignal, For, onCleanup, Show, type Accessor } from "solid-js";
import type { UploadResult } from "../../shared/protocol";
import { deleteAttachment } from "../lib/api";
import {
  ACCEPTED_TYPES,
  acceptFiles,
  attachAnnouncement,
  dragHasAcceptedImage,
  pendingFrom,
  prepareAccepted,
  uploadPrepared,
  wasResized,
  type PendingImage,
  type RejectedFile,
} from "../lib/images";
import { openLightbox } from "../lib/ui-state";
import { Icon } from "./ui";

/** What a message box hands its attachments: where the images it holds are kept, and how it speaks. */
export interface AttachTarget {
  /** The session whose attachments folder the files go to. */
  path(): string;
  /** The images the box holds, and how they change. Told the path they were attached under, so an
      upload that lands after a switch still joins its own draft. */
  list(path: string): UploadResult[];
  setList(path: string, list: UploadResult[]): void;
  /** The most one image may weigh; a chat's own limit when absent. */
  maxBytes?: number;
  /** Nothing attaches now. */
  off(): boolean;
  input(): HTMLElement | undefined;
  announce(text: string): void;
}

export interface AttachControl {
  images: Accessor<PendingImage[]>;
  rejected: Accessor<RejectedFile[]>;
  /** Images still being made smaller or uploading. Send waits for them: a message names every file it shows. */
  uploading: Accessor<number>;
  /** Picker, paste and drop all come through here. */
  add(files: File[], pasted?: boolean): void;
  remove(image: PendingImage, index: number): void;
  dismiss(file: RejectedFile, index: number): void;
  /** Opens the file picker. Call it straight from the press: a phone opens one only from the gesture itself. */
  pick(): void;
  /** After a send took the images. */
  sent(): void;
  drop: Accessor<"active" | "reject" | null>;
  onDragOver(e: DragEvent): void;
  onDragLeave(e: DragEvent & { currentTarget: HTMLElement }): void;
  onDrop(e: DragEvent): void;
  /** The drawn parts' own handles. */
  refPicker(el: HTMLInputElement): void;
  refList(el: HTMLUListElement): void;
}

/** `KB` under 1 MB, rounded; otherwise one decimal. */
const size = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** One message box's image attachments: by picker, paste or drop, each uploaded the moment it is attached. */
export function createAttachments(target: AttachTarget): AttachControl {
  /** One row object per stored file, so the strip keeps its rows (and focus) as the list changes. */
  const rows = new Map<string, PendingImage>();
  const images = createMemo(() =>
    target.list(target.path()).map((a) => {
      const row = rows.get(a.path) ?? pendingFrom(a);
      rows.set(a.path, row);
      return row;
    }),
  );
  const [rejected, setRejected] = createSignal<RejectedFile[]>([]);
  const [drop, setDrop] = createSignal<"active" | "reject" | null>(null);
  const [uploading, setUploading] = createSignal(0);
  let picker: HTMLInputElement | undefined;
  let list: HTMLUListElement | undefined;
  let disposed = false;
  onCleanup(() => (disposed = true));

  /** Type and count are checked now; each accepted file is then made smaller if need be, held to the size
      limit, and uploaded, in parallel; its row appears when it lands, and the box's list then holds it. */
  const add = (files: File[], pasted = false) => {
    if (target.off() || files.length === 0) return;
    const result = acceptFiles(files, images().length + uploading(), pasted);
    if (result.rejected.length) setRejected([...rejected(), ...result.rejected]);
    // The path is fixed now: an upload that lands after a session switch still joins its own draft.
    const path = target.path();
    setUploading((n) => n + result.accepted.length);
    const ready = result.accepted.map(async (a) => {
      const prepared = await prepareAccepted(a, target.maxBytes);
      if ("reason" in prepared) {
        setUploading((n) => n - 1);
        if (!disposed) setRejected((r) => [...r, { id: a.id, name: a.name, reason: prepared.reason }]);
        return { name: a.name, reason: prepared.reason };
      }
      uploadPrepared(a, prepared, path)
        .then((stored) => target.setList(path, [...target.list(path), stored]))
        .catch(() => {
          if (disposed) return;
          setRejected((r) => [...r, { id: a.id, name: a.name, reason: "Upload failed" }]);
          target.announce(`${a.name} wasn't attached. Upload failed.`);
        })
        .finally(() => setUploading((n) => n - 1));
      return prepared;
    });
    // One announcement once every file is ready to go up (at once when none needed making smaller).
    void Promise.all(ready).then((outcomes) => {
      if (disposed) return;
      const kept = outcomes.filter((o): o is { blob: Blob; resized: boolean } => !("reason" in o));
      const refused = [...result.rejected, ...outcomes.filter((o): o is { name: string; reason: string } => "reason" in o)];
      const said = attachAnnouncement(kept.length, kept.filter((o) => o.resized).length, refused);
      if (said) target.announce(said);
    });
  };

  /** After Remove/Dismiss: the next item's button, else the previous one's, else the box. */
  const focusAfterRemoval = (index: number) =>
    queueMicrotask(() => {
      const buttons = list?.querySelectorAll<HTMLButtonElement>(".attachment .button-icon") ?? [];
      (buttons[index] ?? buttons[index - 1] ?? target.input())?.focus();
    });

  // Stray drops anywhere else must not navigate the tab to the image. Both events, or it lands anyway.
  const guard = (e: DragEvent) => {
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  };
  window.addEventListener("dragover", guard);
  window.addEventListener("drop", guard);
  onCleanup(() => {
    window.removeEventListener("dragover", guard);
    window.removeEventListener("drop", guard);
  });

  return {
    images,
    rejected,
    uploading,
    add,
    remove: (p, index) => {
      const path = target.path();
      target.setList(path, target.list(path).filter((x) => x.path !== p.path));
      rows.delete(p.path);
      // Best effort: a file left behind is only disk, and the draft no longer names it.
      void deleteAttachment(p.path).catch(() => {});
      focusAfterRemoval(index);
    },
    dismiss: (r, index) => {
      setRejected(rejected().filter((x) => x.id !== r.id));
      focusAfterRemoval(images().length + index);
    },
    pick: () => {
      if (!target.off()) picker?.click();
    },
    sent: () => {
      rows.clear();
      setRejected([]);
    },
    drop,
    onDragOver: (e) => {
      if (target.off() || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      const ok = dragHasAcceptedImage(e.dataTransfer);
      e.dataTransfer.dropEffect = ok ? "copy" : "none";
      setDrop(ok ? "active" : "reject");
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
    },
    onDrop: (e) => {
      setDrop(null);
      if (target.off() || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      add([...e.dataTransfer.files]);
    },
    refPicker: (el) => (picker = el),
    refList: (el) => (list = el),
  };
}

/** The words over a `.composer` while files are dragged onto it (its `data-drop`). */
export function AttachmentDrop(props: { attach: AttachControl }) {
  return (
    <div class="composer-drop" aria-hidden="true">
      <Show when={props.attach.drop() === "reject"} fallback={<><Icon name="image" /><span>Drop images to attach</span></>}>
        <Icon name="alert-circle" />
        <span>Only images can be attached</span>
      </Show>
    </div>
  );
}

/** The attached images above the box, each with its Remove, and the files that were refused, with why. */
export function AttachmentStrip(props: { attach: AttachControl }) {
  const a = props.attach;
  return (
    <Show when={a.images().length > 0 || a.rejected().length > 0}>
      <ul class="attachments" aria-label="Attachments" ref={a.refList}>
        <For each={a.images()}>
          {(img, i) => (
            <li class="attachment">
              <button
                type="button"
                class="attachment-thumb-button"
                aria-haspopup="dialog"
                aria-label={`View ${img.name}`}
                title={img.name}
                onClick={(e) => openLightbox([{ src: img.previewUrl, alt: `Attachment ${img.name}` }], 0, e.currentTarget)}
              >
                <img class="attachment-thumb" src={img.previewUrl} alt="attachment" />
              </button>
              <span class="attachment-text">
                <span class="attachment-name" title={img.name}>
                  {img.name}
                </span>
                <span class="attachment-meta">{/* An image handed back is known by its path alone: no size to say. */}
                  {!img.size ? "Image" : wasResized(img.path) ? `${size(img.size)} · resized` : size(img.size)}</span>
              </span>
              <button type="button" class="button button-icon" title={`Remove ${img.name}`} aria-label={`Remove ${img.name}`} onClick={() => a.remove(img, i())}>
                <Icon name="close" small />
              </button>
            </li>
          )}
        </For>
        <For each={a.rejected()}>
          {(r, i) => (
            <li class="attachment attachment-rejected">
              <span class="attachment-icon">
                <Icon name="alert-circle" />
              </span>
              <span class="attachment-text">
                <span class="attachment-name" title={r.name}>
                  {r.name}
                </span>
                <span class="attachment-meta">{r.reason}</span>
              </span>
              <button type="button" class="button button-icon" title={`Dismiss ${r.name}`} aria-label={`Dismiss ${r.name}`} onClick={() => a.dismiss(r, i())}>
                <Icon name="close" small />
              </button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/** The hidden file picker the plus opens. */
export function AttachmentPicker(props: { attach: AttachControl }) {
  return (
    <input
      ref={props.attach.refPicker}
      class="visually-hidden"
      type="file"
      multiple
      tabindex="-1"
      aria-hidden="true"
      accept={ACCEPTED_TYPES.join(",")}
      onChange={(e) => {
        props.attach.add([...(e.currentTarget.files ?? [])]);
        e.currentTarget.value = ""; // so the same file can be picked twice
      }}
    />
  );
}
