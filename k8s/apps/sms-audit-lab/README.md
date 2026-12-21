# SMS

A dependency-free, mobile-first local messaging workspace built with vanilla HTML,
CSS, and JavaScript. No build step, backend, database, external fonts, CDNs, or
network messaging. Conversation data is generated from the user-supplied
SMS Backup & Restore XML, not the former test dataset.

## Run locally

Start the preview from the repository root.

```sh
cd k8s/apps/sms-audit-lab
python3 -m http.server 8080 --bind 127.0.0.1
```

Open **http://localhost:8080**. Do not open the HTML as a `file://` URL:
service workers require a secure context (localhost is allowed).
The server listens only on this computer's loopback interface.

## Preview and use

- The app opens to a scrollable conversation list.
  Search filters sender names and message previews. The profile button opens
  app information, and the floating button creates a local conversation.
  Unread rows are bold with blue counters. Timestamps show the local time for
  today, the weekday for the previous six calendar days, and the month and day
  for older or future dates. Rows remain sorted by newest timestamp.
- Open a conversation to view its history. The header back arrow and Android
  system Back return to the list; browser Forward reopens the conversation.
  The list retains its scroll position, and opening a conversation scrolls to
  its latest message. Opening an unread conversation marks it read locally.
- Tap the sender name or avatar in the conversation header to open Contact
  Details. Its identity and avatar come from the selected conversation, including
  saved or newly created contacts. Back returns to the same conversation and
  restores its scroll position and draft; browser Forward reopens the details.
  The details header contains only its back arrow. Call, Add contact, Search,
  the six settings rows, and Create group open informational previews only:
  no phone calls, contact changes, SMS, reports, or device settings are triggered.
  The participant section shows the one other participant in the conversation.
- The warm, dark conversation fills the viewport, with no imitation Android
  status/navigation bars. The header and composer stay in place; only history
  scrolls. Imported messages use their original backup timestamps, displayed
  in the browser's local time zone.
- Write a message and press the arrow or Enter to add a local outgoing
  message. The waveform changes to a send arrow when you type. Shift+Enter
  inserts a newline. Messages are limited to 2,000 characters.
- Tap the circled **plus** for a fictional incoming message. The emoji button
  inserts a smile; the image button inserts a fictional attachment description.
  The waveform opens a dialog to add a voice placeholder. No files are uploaded,
  no microphone is accessed, and no audio is recorded.
- The phone button explains that no real call can be placed and does not open
  another app.
- Local changes are saved in this browser's localStorage, not sent anywhere.
  Storage uses `sms-audit-lab.backup.<XML SHA-256>.correction-1`. On first load
  with the new key, the app can migrate saved conversations from the earlier
  key for the same primary XML. It applies the manual message correction to
  the migrated copy and preserves the earlier key. Reloading the same backup
  preserves local changes. A different primary XML uses its own storage key.
  New source conversations and missing source messages are merged by stable ID
  into that backup's saved data once, preserving local messages and read counts.
  Drafts remain available while switching conversations, but are not saved
  after closing the app. Imported URLs remain inert text.
- Open the **three-dot menu** for details, install, or **Reset conversation**.
  Reset requires confirmation and restores only the current conversation's
  starter history (or empties a newly created conversation).
- If storage fails, an explicit error appears and the new message is not added.
  Invalid stored data is protected from overwrite until you explicitly reset it.
- History initially scrolls to the latest message. Scroll upward to reveal the
  floating down arrow. Tap it to return to the bottom (smoothly unless reduced
  motion is requested).
- Resize to 360, 384, 412, or 480 CSS pixels to preview common Samsung-style
  mobile layouts. The app also supports landscape, safe areas, and desktop.

## PWA and offline testing

1. Load the app online once. Offline status is available in the three-dot menu,
   not in the conversation layout.
2. In Chromium DevTools, check **Application > Manifest** for the app name,
   standalone display, start URL, scope, and 192/512 PNG icons.
3. Check **Application > Service workers** for an activated `sw.js` controlling
   this origin. The first activation claims the open page.
4. Set the browser to offline in DevTools, then reload. The shell and
   `messages.json` history should load from Cache Storage; messages should still
   work through localStorage. When available, `conversations.json` is cached too.
5. Return online before requesting an install or testing a new app version.

Use **Install app** in the three-dot menu when the browser offers it, or the browser's
install/add-to-home-screen menu. Installed Android launches request standalone
display. Install availability and UI depend on the browser and its policies.
Android hardware installation is not emulated by desktop responsive preview.

**Android localhost:** A phone's localhost refers to the phone, not this computer.
To test on a USB-debuggable Android device without changing the loopback binding,
use `adb reverse tcp:8080 tcp:8080` (if Android Platform Tools are already
available), then open `http://localhost:8080` in its browser. Do not expose this
preview server publicly. No SMS permission is used or needed.

The service worker caches the listed app assets, including imported message
data in both JSON files. It does not intercept external requests. To release local asset changes, bump
`CACHE_NAME` in [sw.js](./sw.js), then close all app tabs/windows and reopen.
Alternatively, unregister the worker and clear its Cache Storage in DevTools.
The current cache is `sms-audit-lab-shell-v14`. If an older UI is still
open, reload once to download the update, close all app tabs/windows so the
waiting worker can activate, and reopen. Saved messages are not cleared.
Clearing localStorage separately deletes messages. Origins such as `localhost`
and `127.0.0.1` have separate storage and service worker registrations.

If `conversations.json` is missing, the app displays a notice and uses the
complete imported data in `messages.json`; the service worker still installs.
If both files are present, they must describe the same backup. Offline mode
requires HTTPS or localhost.

The Kubernetes bundle requires both JSON files. Kustomize embeds them in a
ConfigMap that Nginx serves as static assets. Use fictional data for
deployments. [Kustomization](./kustomization.yaml) · [Deployment](./deployment.yaml)

## Deploy with Kustomize

Work in a separate copy of the app directory. Remove the private
`supplemental-backup.xml` and `additional-messages.json` from that copy before
running the importer with a fictional XML backup. Otherwise the importer
includes those records too. Verify that **both** generated JSON files contain
only fictional data and bump `CACHE_NAME` in [sw.js](./sw.js).

Run these commands from the sanitized directory. Replace `demo` with an
existing namespace in the target cluster.

```sh
kubectl kustomize . >/dev/null
kubectl -n demo apply -k .
kubectl -n demo rollout status deployment/sms-audit-lab
kubectl -n demo get ingress sms-audit-lab
```

The [Kustomization](./kustomization.yaml) generates the ConfigMap referenced
by the Nginx Deployment. Reapply with `-k` after changing assets. Check that
`sms-audit.apps.home` resolves to Traefik and serves trusted HTTPS before
testing installation and offline use. The manifests provide no access control.

## Import a backup

The supplied XML remains the source of truth for imported history: 961
messages (548 SMS and 413 text MMS) across 16 exact sender addresses. Text,
line breaks, duplicate records, direction, contact names, timestamps (including
milliseconds), and unread incoming counts are preserved. No phone-number
normalization merges different addresses. SMIL layout parts are not messages;
this backup contains no media attachments.

The primary XML has no records from `38656`. The later pasted XML supplies
15 records for that sender. Its messaging fields (address, date, direction,
read status, contact name, and body) are retained in
[supplemental-backup.xml](./supplemental-backup.xml); unused transport metadata
is omitted. Both exports are imported without changing the primary XML.
Supplemental message IDs include their source fingerprint to avoid collisions
with primary-export IDs. Identical texts at different source records are retained.

One separately requested incoming message is kept in
[additional-messages.json](./additional-messages.json), with the corrected
timestamp 30 November 2026 at 15:04 UTC (16:04 Europe/Paris). Its timestamp is
user-chosen, not a verified delivery time; it does not schedule a real message.
The combined data has 977 messages in 17 conversations; `38656` contains the
15 supplemental XML records followed by this addition.

Keep the primary XML outside the served app directory. Run the importer and
its tests from the app directory.

```sh
python3 import_backup.py /path/to/your/sms-backup.xml
python3 -m unittest test_import_backup.py
```

Then bump the cache version in [sw.js](./sw.js), reload online to fetch the
update, close all app tabs/windows, and reopen. A changed XML selects a new
browser storage key automatically; no manual localStorage deletion is needed.
The importer automatically includes the supplemental XML and additional-messages file when present
and never edits the XML. Unsupported message directions, attachment
types, participant layouts, and invalid records stop conversion instead of
silently dropping messages. Local composer actions still create only local
messages; reset restores the selected conversation's imported history.

## Files

- [index.html](./index.html): accessible app structure and dialogs.
- [style.css](./style.css): responsive dark UI with system fonts.
- [app.js](./app.js): safe DOM rendering, local persistence, install and SW setup.
- [conversations.json](./conversations.json): XML-derived conversations with `id`,
  `sender`, `avatarType`, `avatarColor`, `avatarInitial`, `lastMessage`,
  `timestamp`, `unreadCount`, and `messages`. Each message has an `id`, sender,
  content, ISO 8601 datetime, direction, and its stored status. Imported records
  have `simulated: false`, `read`, and `transport` (`sms` or `mms`); local additions
  retain `simulated: true`. Each conversation also retains its source `address`.
- [messages.json](./messages.json): a `source` object containing the XML SHA-256
  and separate XML/additional/total record counts, plus the same complete `conversations` array. This required
  file supplies the fallback history and the source-specific storage identity.
- [import_backup.py](./import_backup.py): standard-library-only XML converter.
- [supplemental-backup.xml](./supplemental-backup.xml): messaging fields from the
  later user-supplied export for `38656`, included at conversion time. No
  deployment-manifest changes are needed because the app reads generated JSON,
  not this source file.
- [additional-messages.json](./additional-messages.json): user-supplied additions
  with stable IDs and time-zone-qualified timestamps. They are marked
  `simulated: true` and `transport: "manual"` in generated data. This file is
  used at conversion time. Regenerate both JSON files and bump the service
  worker cache when additions change.
- [test_import_backup.py](./test_import_backup.py): focused converter tests
  using fictional records, not private backup contents.
- [manifest.webmanifest](./manifest.webmanifest): standalone app identity.
- [sw.js](./sw.js): versioned offline app-shell cache.
- [icons/](./icons/): original, locally generated PNG icons with maskable padding.

## Platform references

- [MDN: Using service workers](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers)
  documents localhost secure contexts, install-time caching, activation, and
  `clients.claim()`.
- [MDN: Web app manifest reference](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference)
  documents app identity, icons, scope, start URL, and standalone display.
- [MDN: Element.scrollTo](https://developer.mozilla.org/en-US/docs/Web/API/Element/scrollTo)
  documents scrolling the history element without moving the surrounding UI.
- [MDN: Working with the History API](https://developer.mozilla.org/en-US/docs/Web/API/History_API/Working_with_the_History_API)
  documents `pushState()`, `replaceState()`, and `popstate` for back/forward navigation.
- [MDN: Intl.DateTimeFormat](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat)
  documents locale-sensitive time, weekday, and date formatting.

This is a UI sandbox, not an SMS client or security auditing tool. The
user-provided messages and contact information are stored in plaintext in both
JSON files, the offline cache, and potentially localStorage. None is encrypted.
Treat the backup-derived files in the repository as private. Keep the preview
on loopback and use fictional data in shared copies and any deployments.
Clearing browser data does not delete the JSON files on disk.
