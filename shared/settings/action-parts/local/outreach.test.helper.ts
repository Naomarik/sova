// Reviewed: buttons on this screen's settings' or actions' parts that change only the page, by item id.
export const LOCAL_PARTS: Readonly<Record<string, string>> = {
  "OUT-012": "src/components/OutreachSettings.tsx: Manage shows a saved sender without making it the default",
  "OUT-013": "src/components/OutreachSettings.tsx: Remove Number drops a number not yet saved from the form",
  "OUT-017": "src/components/OutreachSettings.tsx: Add a Number shows the add form",
  "OUT-021": "src/components/OutreachSettings.tsx: Add Number puts the number in the form's draft; Save Changes saves it (the setting's save)",
  "OUT-022": "src/components/OutreachSettings.tsx: Cancel leaves the add form",
  "OUT-029": "src/components/OutreachSettings.tsx: Remove Number takes the number out of the form's draft; Save Changes saves it (the setting's save)",
  "OUT-050": "src/components/OutreachSettings.tsx: Cancel declines the blocked reconnect's question",
  "OUT-057": "src/components/OutreachSettings.tsx: Use a Pairing Code Instead shows the phone number form",
  "OUT-061": "src/components/OutreachSettings.tsx: Cancel goes back to the QR code",
  "OUT-070": "src/components/OutreachSettings.tsx: Unlink This Number opens the warning; its Unlink unlinks",
  "OUT-074": "src/components/OutreachSettings.tsx: Cancel declines the unlink; nothing is sent",
};
