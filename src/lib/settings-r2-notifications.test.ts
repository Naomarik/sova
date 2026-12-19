// Run: pnpm test -- src/lib/settings-r2-notifications.test.ts
// Rule R2's per-setting tests for Settings → Notifications: generated from its declarations
// (shared/settings/notifications.ts) and run through Notifications' own staged form
// (src/lib/settings-forms/notifications.ts) over the in-process app, with the owner re-read from the scratch stores,
// not the GET route. No socket, no process. Quiet hours is a composite editor: its validation is hand-written in
// src/lib/settings-kit-notifications.test.ts.
// Time (R6): 2.4-2.8 s fresh; most of it is importing server/app.ts for the in-process app (testApp), shared by
// every R2 suite, plus 32 generated cases (10 settings: 9 switches and the contact box). Over the 2 s target, under
// the 5 s ceiling.
import { r2Suite } from "./settings-kit/r2.test.helper";
import { FORMS } from "./settings-forms/index";

await r2Suite("notifications", FORMS.notifications);
