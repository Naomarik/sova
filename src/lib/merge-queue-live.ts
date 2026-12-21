// The app's one live Merge Queue screen instance: its forms, hold, reads and actions over the page's own transport,
// Solid's signals and the app's side effects (the queue's refresh after a save or switch, the live-region announcement
// and leaving Settings for the setup chat). The component draws it, the R1 helper overrides its state, the tests build
// their own with createMergeQueueLive over a stand-in transport.
import { pageTransport, solidCells } from "./settings-kit/solid";
import { createMergeQueueLive } from "./merge-queue-screen";
import { noteMergeChanged } from "./merge-queue-client";
import { requestListRefresh } from "./list-refresh";

export const mergeQueueLive = createMergeQueueLive({
  transport: pageTransport,
  cells: solidCells,
  notify: () => {
    noteMergeChanged();
    requestListRefresh();
  },
});
