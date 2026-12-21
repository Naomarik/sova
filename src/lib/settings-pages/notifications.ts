import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Notifications' page (shared/settings-kit/page.ts), as its brief places the 37 inventory items
 * (settings-parallel/briefs/notifications.md): This device, Devices, Delivery and Quiet hours, in that order. Labels,
 * rules and defaults are the declarations' (shared/settings/notifications.ts); every hint is today's wording (the old
 * src/components/PushSettings.tsx); J gives the section order and the headings. The when-line prints nothing (ruling
 * 8): each section says where and how it saves through the frame's derived scope.
 *
 * - This device (NOT-005…NOT-013): the browser's support, permission and subscription state, with Enable / Turn Off —
 *   the screen's own view, the buttons kit ButtonRows over the declared actions.
 * - Devices (NOT-014…NOT-019): the registered devices, their last try, Remove and Send Test — the screen's own view.
 * - Delivery (NOT-020…NOT-030): the switch, the contact address and the eight kinds' switches under Events.
 * - Quiet hours (NOT-031…NOT-034, NOT-036): the composite's editor (switch, From, To, validation) and Stored in with
 *   Copy Path.
 *
 * Settled by the main chat's rulings: the screen is titled Notifications; NOT-001 is the frame's way in (FRAME_DRAWS);
 * NOT-003/004, NOT-014, NOT-035 and NOT-036 are the frame's or the kit's own marks as the coordinator's parity check
 * lists them. No J sample content (host "atlas", "Enabled", "no others yet", "Test sent at …").
 */
export const PAGE = {
  screen: "notifications",
  intro: "Sova can notify your phone when a session needs you, even with Sova closed.",
  sections: [
    {
      id: "this-device",
      title: "This device",
      items: [
        {
          view: "this-device",
          parts: [
            "notifications.enable-device#home-screen",
            "notifications.enable-device#insecure",
            "notifications.enable-device#dev-server",
            "notifications.enable-device#unsupported",
            "notifications.enable-device#blocked",
            "notifications.enable-device#failed",
            "notifications.this-device#block",
          ],
          facts: ["notifications.this-device"],
          actions: ["notifications.enable-device", "notifications.disable-device"],
        },
      ],
    },
    {
      id: "other-devices",
      title: "Devices",
      items: [
        {
          view: "devices",
          parts: [
            "frame:notifications#empty",
            "notifications.devices#last-failed",
            "notifications.send-test#result",
            "notifications.devices#block",
          ],
          facts: ["notifications.devices"],
          actions: ["notifications.remove-device", "notifications.send-test"],
        },
      ],
    },
    {
      id: "delivery",
      title: "Delivery",
      items: [
        {
          row: "notifications.enabled",
          copy: { hint: "Off, nothing is sent to any device. Send Test still works." },
        },
        {
          row: "notifications.contact",
          copy: {
            hint: "A mailto: address or https:// URL for whoever runs this server. Push services require one, and nothing is sent without it.",
            placeholder: "mailto:you@example.com",
          },
        },
        {
          group: "Events",
          items: [
            { row: "notifications.needs-input", copy: { hint: "A dialog is open." } },
            { row: "notifications.open-questions", copy: { hint: "An alignment has questions waiting on your answer." } },
            { row: "notifications.error", copy: { hint: "The last turn stopped with an error." } },
            { row: "notifications.baton", copy: { hint: "A baton session waits on you." } },
            { row: "notifications.worker-error", copy: { hint: "A subagent ended in an error." } },
            { row: "notifications.playbook-review", copy: { hint: "A playbook run proposes a change to approve and merge." } },
            { row: "notifications.whatsapp-down", copy: { hint: "WhatsApp sending stopped and needs you: down, logged out, blocked, or the sender unreachable." } },
            { row: "notifications.owner-outage", copy: { hint: "An organization's owner tells the Project Assistant their app is down." } },
          ],
        },
      ],
    },
    {
      id: "quiet-hours",
      title: "Quiet hours",
      items: [
        {
          editor: "quiet-hours",
          settings: ["notifications.quiet-hours"],
          copy: { hint: "This server's clock. What arrives during quiet hours is never sent, not even later." },
        },
        { view: "stored-in", parts: ["frame:notifications#stored-in"] },
      ],
    },
  ],
} as const satisfies Page<"notifications">;
