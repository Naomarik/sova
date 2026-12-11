// The session feed's `merge_queue` frame is a project's whole queue view (hundreds of KB on a busy queue). A queue
// publishes its view again on things that may leave it unchanged (a branch summary read again, a republish): a view
// equal to the last one sent for its project, apart from when it was read (`at`), isn't sent again.
import type { MergeQueueView } from "../../shared/merge-queue";

export class ViewRepeats {
  private readonly last = new Map<string, string>();

  /** True when `view` says nothing the last view sent for its project didn't (it is then not sent). */
  repeats(view: MergeQueueView): boolean {
    const { at: _at, ...rest } = view;
    const key = JSON.stringify(rest);
    if (this.last.get(view.project) === key) return true;
    this.last.set(view.project, key);
    return false;
  }
}
