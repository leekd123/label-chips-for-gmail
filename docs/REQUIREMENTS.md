# Label Chips for Gmail (Thunderbird extension) — Requirements Specification

[한국어](REQUIREMENTS.ko.md) | **English**

Target version: 0.3.1
This document specifies the extension so it can be implemented from scratch. It describes both the behavior users observe and the internal rules needed to guarantee that behavior.
`[Required]` marks items that must be followed; `[Free]` marks items left to the implementer. Behavior rules without a mark are treated as `[Required]`.

---

## 1. Product overview

- When a message from a Gmail/Google Workspace **IMAP** account is opened, the Gmail labels of that message are shown as chips at the very top of the message body.
- Gmail labels appear as folders in Thunderbird. The extension therefore finds "the folders that contain a message with the same `Message-ID`" and shows those folder paths as labels.
- Nothing is shown for accounts that are not Google accounts.
- When a message becomes read in one folder, its unread copies in the other label folders are marked read too (section 19).
- Some behavior can be changed on the options page (section 17). There is no other UI, such as toolbar buttons.

## 2. Packaging / manifest

| Item | Value |
|---|---|
| `manifest_version` | `2` |
| `name` | `Label Chips for Gmail` |
| `description` | `Shows Gmail labels at the top of each message` |
| `author` | `leekd123` |
| `version` | `0.3.1` |
| `default_locale` | `en` — options page text lives in `_locales/en`, `_locales/ko` and `_locales/ja` (17.2) |
| `browser_specific_settings.gecko.id` | `label-chips-for-gmail@leekd123` (must not change after the first release — changing it makes it a different extension) |
| `browser_specific_settings.gecko.strict_min_version` | `121.0` (uses `folders.query`, `MailFolder.id`, and `folderId` in `messages.query`; `messagesPerPage` is TB 120+) |
| `icons` | `images/icon-32.png`, `icon-48.png`, `icon-64.png` (32/48/64 px PNG, newly made) |
| `background` | `{ "page": "src/background.html" }` — a **background page** rather than a script list, so that ES modules can be used |
| `options_ui` | `{ "page": "src/options/options.html" }` — shown in the extension's options tab in the Add-ons Manager |
| `permissions` | `messagesModify`, `messagesRead`, `messagesUpdate`, `accountsRead`, `storage`, `*://dns.google/*` |

What each permission is for:

- `messagesModify`: `messageDisplayScripts.register`, and `tabs.executeScript/insertCSS` on already-open message tabs (injecting the script/CSS into the message display document)
- `messagesRead`: `messageDisplay.getDisplayedMessage`, `messages.query/continueList/abortList`, `messages.onMoved/onCopied/onDeleted/onNewMailReceived/onUpdated`
- `messagesUpdate`: `messages.update` — used only to set `read: true` on other copies of a message (section 19)
- `accountsRead`: `accounts.get`, `folders.query`, `folders.on*`
- `*://dns.google/*`: DNS-over-HTTPS calls from the background page

- `storage`: storing user settings (`storage.local`) and detecting changes (`storage.onChanged`). No data other than settings is stored.

No other permissions are needed. (`i18n`, used for the options page text, needs no permission.)

Project structure:

```
label-chips/                 repository root
  extension/                 extension source (the contents of this folder become the xpi as-is)
    manifest.json
    _locales/              options page text (en, ko, ja)
    images/
    src/
      background.html        background page (loads ES modules)
      background/            background modules
      content/               message display script and CSS
      options/               options page (HTML/JS/CSS)
  docs/REQUIREMENTS.md
  deploy.ps1
  README.md
```

Build (`deploy.ps1`, PowerShell): zip the **contents** of `extension/` (not the folder itself; `manifest.json` is at the archive root) and save it as `.deploy/label-chips-<manifest.version>.xpi`. Paths are resolved relative to the script location (`$PSScriptRoot`) so it works from any working directory; `.deploy` is created if missing, and an existing file with the same name is overwritten. The version is read from `manifest.json`. `.deploy/` is listed in gitignore.

## 3. Components

```
Background page (persistent; all state in memory)
 ├─ Request handler      : handles getLabels requests from the content script, per-tab state, appearance CSS insertion
 ├─ Label service        : label cache, sharing of in-flight searches, invalidation
 ├─ Label search         : queries label folders one at a time
 ├─ Read sync            : marks the other copies of a message read when one copy is read
 ├─ Label folder list    : account folder cache, search target filter, [Gmail] folder detection
 ├─ Google account check : [Gmail] folder → mail domain → MX lookup
 ├─ Settings             : loads and validates stored settings, detects changes, builds the appearance CSS
 └─ TTL/LRU cache
Message display script (injected every time a message is displayed)
 └─ getLabels request → renders the response into the DOM
Options page (options_ui)
 └─ shows and saves settings
```

How modules are split is `[Free]`. The behavior rules below are `[Required]`.

## 4. Message protocol (content ↔ background)

- Request: `browser.runtime.sendMessage({ command: "getLabels" })`. No arguments. The background decides which message it is about from `sender.tab.id`.
- Response: `{ labels: Array<{ path: string, active: boolean }> }`
  - `path`: the folder path with its single leading `/` removed (e.g. `INBOX`, `[Gmail]/Sent Mail`, `Work/ProjectA`). The raw `MailFolder.path`, not a localized name.
  - `active`: `true` if this is the folder of the currently displayed message.
- "Nothing to show" is always `{ labels: [] }`.
- The `onMessage` listener returns `undefined` when `message?.command !== "getLabels"` (leaving it to other listeners), and otherwise **returns a Promise**. Exceptions during processing are logged with `console.error` and answered with `{ labels: [] }` (no rejection reaches the caller).

## 5. Request flow (`getLabels`)

Per-tab state `tabStates: Map<tabId, { requestId: number, displayedKey: string|null }>`.

0. Wait until settings have finished loading (17.4). Loading happens only once at startup, so later requests pass through without delay.
1. If `tabId` is `undefined`/`null`, return `{labels: []}`.
2. If there is no state for the tab, create `{requestId: 0, displayedKey: null}`. Increment `requestId` by 1 and remember it as this request's number.
   - **Stale check**: `tabStates.get(tabId)?.requestId !== my number` (a new request arrived for the same tab, or the tab was closed).
3. Call `messageDisplay.getDisplayedMessage(tabId)`. If stale afterwards, return `{labels: []}`.
4. If `messageHeader.folder.accountId` or `messageHeader.headerMessageId` is missing, set `displayedKey = null` and return `{labels: []}`. (e.g. .eml files, messages without a folder)
5. `key = "${accountId}_${headerMessageId}"`, `currentPath = label path of the current folder`. Record `displayedKey = key`.
   - `messageHeader.id` must not be used in the key. Each folder copy has a different id, so the cache could not be shared.
6. If the label cache has `key` (including an empty array), build the response immediately (section 7) **without the Google account check**.
7. If `isGoogleAccount(accountId)` is `false`, or the request is stale after the check, return `{labels: []}`.
8. Run the label search (section 8). The continue condition is "`key` is still the `displayedKey` of **any tab**".
9. If stale, return `{labels: []}`. If the search result is `null` (aborted) but the request is not stale — this is the case of moving to another message and back, joining a search that had already decided to abort — run step 8 again **once only**. If that result is also `null`, or the request is stale afterwards, return `{labels: []}`; otherwise build the response.
10. Appearance CSS: right before returning a response whose `labels` is not empty (steps 6 and 9), if the appearance CSS (17.5) of the current settings is not `""`, call `tabs.insertCSS(tabId, { code })` and wait for it, so the chips are never drawn in the base look first.
    - A failure is logged with `console.error` and the response is sent unchanged (section 13). There is no stale check after the call; a document without chips is not affected by it.
    - If the CSS is `""`, `insertCSS` is not called.
    - The CSS may be inserted more than once into the same document (e.g. the chip refresh in 9.3). That is allowed: the same content gives the same result, and after a settings change the later insertion wins.

On `tabs.onRemoved`, delete the state for that `tabId`.

## 6. Google account detection

`isGoogleAccount(accountId): Promise<boolean>`

Order of checks (result is `true` / `false` / `null` = undetermined):

1. If the account's folder list (the cached list from section 9) contains any folder whose path matches the regular expression `^\/\[(Gmail|Google Mail)\](\/|$)`, return `true`. No network lookup. If the folder query fails, only log it and go to the next step.
2. `accounts.get(accountId)`. If it fails or there is no account, `null`.
3. If `account.type !== "imap"`, `false`.
4. Collect the lowercase domain after `@` from the `email` of every identity of the account (deduplicated). If `gmail.com` or `googlemail.com` is among them, `true`.
5. Look up MX for the remaining domains **one by one, in order**. If any is Google, return `true` immediately. If every domain is definitely not Google, `false`; if any was undetermined, `null`. (No domains → `false`.)

MX lookup:

- `GET https://dns.google/resolve?name=<encodeURIComponent(domain)>&type=MX`
- Timeout 2000 ms (abort with `AbortController`; always clear the timer)
- If the HTTP response is not ok, `null`. On exception/timeout, log and return `null`.
- `true` if any entry in `Answer[]` is a Google MX.
  - Check: take `answer.data` (e.g. `"10 aspmx.l.google.com."`), trim → split on whitespace and take the **last token** → lowercase → remove a trailing `.` → does it end with `.google.com` or `.googlemail.com`? (No value → `false`.)
- Otherwise `false` if `Status` is `0` (NOERROR) or `3` (NXDOMAIN), and `null` for any other value.

Caching (in memory, per accountId):

| Result | Cached value | Lifetime |
|---|---|---|
| `true` | `true` | Indefinitely (for the session) |
| `false` | `false` | 24 hours |
| `null` | `false` | 5 minutes (retried afterwards) |

- While a check for the same account is in progress, **share the same Promise** (no duplicate lookups). When it finishes, remove it from the in-progress list whether it succeeded or failed.

## 7. Building the response

Input: list of label paths `paths`, current folder path `currentPath`.

- If `currentPath` is not empty: `[currentPath, ...the rest of paths without currentPath (original order kept)]`
- If it is empty: `paths` as-is
- For each item, `active = (path === currentPath)`

As a result:

- The current folder is **always first** and shown in grey (active), even if it is an excluded folder (Trash/Spam/All Mail).
- The order of the rest is the folder order returned by `folders.query`.
- The cache stores only the "list of paths"; `active` is recomputed on every request (because several copies of the same message share the cache).
- A message in a Google account always shows at least the current folder chip, even without other labels.

## 8. Label search

### 8.1 Folders to search

Folders of the account that satisfy **all** of the following:

- `folder.id` is present
- none of `isRoot`, `isVirtual`, `isTag`, `isUnified`
- `specialUse` contains no **excluded** value. The excluded values are those turned on in the settings (section 17); by default all of `archives`, `junk` and `trash`.
  - `archives` = Gmail All Mail (`[Gmail]/All Mail`). It contains every message, so it is the most expensive to scan and is excluded by default.
  - Inbox, Sent, Drafts, Starred, Important, etc. are **included**.

### 8.2 Query conditions

- `headerMessageId`: the `headerMessageId` of the displayed message
- `folderId`: the id of the target folder — **never query the whole account; always one folder at a time**
- `messagesPerPage: 1` — so that the first page is returned as soon as the first match is found. With the default (100), a folder with only one match returns only after the scan finishes or one second passes, and early termination (8.3) does not work.
- No date conditions (`fromDate`/`toDate`). `messages.query` walks every header in the folder and compares the conditions one by one, so a date condition does not reduce the amount scanned; and copies with the same `Message-ID` also have the same date, so the result is unaffected.

### 8.3 Procedure

Walk the target folders in order:

1. If the folder is the current folder (`folder.id === messageHeader.folder.id`), add it to the result without a query and move on. (No yield and no abort check either.)
2. If the loop index is greater than 0, **yield to the event loop** with `setTimeout(0)`.
3. Check the continue condition. If `false`, abort the whole search and return `null` (partial results are discarded).
4. Run `messages.query({...conditions, folderId})`.
   - If the result page has one or more messages, the folder "contains" the message. If `page.id` is present, call `messages.abortList(page.id)` to stop the rest of the list (ignore a missing API or a failure; do not wait for it).
   - If there are no messages and `page.id` is present, fetch the next page with `messages.continueList(page.id)` and **repeat** the same check. A page with messages means "contains" (with `abortList` as above); an empty page without `page.id` means "does not contain".
5. If the query for a folder throws, log it with `console.error`, skip only that folder and continue.

Returns: the label paths of the folders that contain the message (in folder order), or `null` if aborted.

### 8.4 Limits of the search

`messages.query` searches only the **local folder data Thunderbird has already synchronized**, not the Gmail server. Copies in label folders that have not been synchronized yet are not found. This limit is mitigated by the new-mail invalidation in 9.3 and the recommended Thunderbird setting in section 16 (checking all folders for new mail).

## 9. Caches

All caches are **memory only** and are reset when Thunderbird restarts. Persistent storage (`storage.local`) holds only user settings.

### 9.1 Common cache behavior (TTL + LRU)

- Creation options: default TTL (default: infinite), maximum size (default: unlimited). A per-entry TTL can be given to `set`.
- `get`: `undefined` if missing. If expired (`now >= expiresAt`), delete it and return `undefined`. If valid, **only update the LRU order** and return the value — **the expiry time is not extended**.
- `set`: first delete the same key; if the size is at or above the maximum, evict the least recently used entries, then store. `expiresAt = now + ttl`.
- Provides `delete` and `clear`.

### 9.2 Cache list

| Cache | Key | Value | TTL | Max entries |
|---|---|---|---|---|
| Labels | `accountId_headerMessageId` | label paths `string[]` | setting (default 30 min) | 1000 (LRU) |
| Folder list | `accountId` | full result of `folders.query({accountId})` | 10 min | unlimited |
| Google account | `accountId` | `boolean` | table in section 6 | unlimited |

- The folder list cache stores the unfiltered original, shared by the label folder filter and `[Gmail]` detection.
- The label cache stores **only completed search results**. Aborted searches (`null`) and results of invalidated searches are not stored.

### 9.3 Invalidation

Adding, removing or moving a label in Gmail appears in Thunderbird as copying, moving or deleting between folders.

| Event | Action |
|---|---|
| `messages.onMoved(original, moved)` | Per-message invalidation for every message in both lists |
| `messages.onCopied(original, copied)` | Per-message invalidation for every message in both lists |
| `messages.onDeleted(list)` | Per-message invalidation for every message in the list |
| `messages.onNewMailReceived(folder, messages)` — registered with `addListener(listener, true)` | Per-message invalidation for every message in `messages` |
| `folders.onCreated / onDeleted / onRenamed / onMoved` | Clear the whole folder list cache + clear the whole label cache + mark all in-flight searches as cancelled |
| Change to a search setting (`storage.onChanged`) | Clear the whole label cache + mark all in-flight searches as cancelled (17.4). Appearance-only changes do nothing |

- Message lists may be paginated. While `page.id` is present, walk to the end with `messages.continueList`. Exceptions while walking are only logged. Listeners do not wait for this work.
- **Per-message invalidation** (`accountId` = `message.folder?.accountId`, `headerMessageId`; ignore the message if either is missing):
  1. Delete that key from the label cache
  2. If a search for that key is in progress, mark it "cancelled" and remove it from the in-progress list
- Cancelled searches are **not forcibly stopped**. They keep running and return their result to the requests already waiting on them, but **do not write to the cache**. Later requests for the same message start a new search.
- Why `onNewMailReceived` is needed: a label applied by a Gmail filter on the server shows up as "new mail" in that label folder when Thunderbird synchronizes the folder. If the message was opened before that, a "no labels" result is cached; it must be removed on this event so that the next open searches again.
  - Register with the second argument `monitorAllFolders = true` (TB 121+) to watch special folders such as Sent, not just the Inbox and normal folders.
  - The extension does not force folder synchronization (there is no API for it). Synchronization itself depends on Thunderbird's settings (section 16).
- Folder event listeners are skipped if the event does not exist in the API.
- **Refresh of displayed labels**: right after each per-message invalidation, re-run the message display script with `tabs.executeScript` in every tab whose latest `getLabels` request was for that message, so the chips are searched and drawn again without reopening the message. Failures (closed tab, no displayed message) are ignored and not awaited.
- Full invalidations (folder events, settings changes) do not refresh labels already drawn on screen. Those changes appear when the message is displayed again.

## 10. Asynchronous processing / preventing UI freezes **[Core]**

Background: `messages.query` walks the target folder's messages on Thunderbird's **main thread**. Querying the whole account or a large folder at once freezes the UI. The extension cannot move the query itself to another thread, so the rules below reduce "the size of each unit of work" and "the amount of unnecessary work". All are `[Required]`.

1. **Split by folder**: always query one folder at a time with `folderId`, **sequentially** (no concurrent queries — parallelizing with `Promise.all` piles work onto the main thread).
2. **Yield between folders**: between folder queries, create a macrotask boundary with `setTimeout(0)` so UI events can be processed. (A microtask yield such as `await Promise.resolve()` has no effect.)
3. **Exclude the most expensive folders**: with the default settings, All Mail (`archives`), Spam and Trash are not queried. If the user turns an exclusion off, that folder becomes a query target, so the options page shows a performance warning (17.2).
4. **Do not query the current folder**: we already know the message is there.
5. **Early termination**: query with `messagesPerPage: 1` so the result arrives as soon as one match is found in a folder, and stop the rest of the scan with `abortList`.
6. **Per-folder cancellation**: right before each folder query, check "is this message still displayed in any tab?"; if not, give up all remaining folder queries. This prevents scans from piling up when moving quickly through messages.
   - If tab A moves on but tab B still displays the same message, continue.
   - When going A → B → A, keep sharing A's search as long as it is alive.
7. **Share in-flight searches**: if a search for the same key is in progress, share its Promise instead of starting a new one. When a search ends (success, abort or exception), remove it from the in-progress list — but do not remove a different search that was registered under the same key after an invalidation.
8. **Discard stale responses**: after every `await` (displayed message lookup, account check, search), check the tab's `requestId`; if this is not the latest request, finish with `{labels: []}`. Only when the latest request receives an aborted result (`null`) is the search started again, once (section 5 step 9).
9. **Cache first**: on a cache hit, respond immediately without the account check or a search.
10. **Network limits**: MX lookup has a 2-second timeout, is shared once per account, and is not retried for 5 minutes after a failure. Typical Gmail accounts with a `[Gmail]` folder make no network lookup at all.
11. **Non-blocking rendering**: the content script does not block message display while waiting for the response. The message body appears first and the labels are inserted when the response arrives.
12. **Non-blocking event listeners**: invalidation listeners and script registration at startup run without being awaited; failures are only logged.

Known limitation (accepted in 0.3.0): `messages.query` walks every header in a folder without an index, and a single folder query cannot be split, so a label folder with a very large number of messages can cause a brief stutter while it is queried.

## 11. Message display script (UI)

- Registration: once at background startup with `messageDisplayScripts.register({ js: [...], css: [...] })`. It is injected into the message body document every time a message is displayed (3-pane preview, message tab, separate window).
- Messages already open: `messageDisplayScripts` applies only to messages displayed **after** registration. So that chips also appear on messages already displayed right after the extension is installed, updated or re-enabled, collect tabs once with `tabs.query({})` right after registration, and inject the same CSS and JS with `tabs.insertCSS` / `tabs.executeScript` into every tab whose `type` is `mail` or `messageDisplay`.
  - An injection failure for one tab (e.g. a tab with no displayed message) is ignored and the next tab is processed. This work is not awaited.
  - To verify during implementation: check in a real Thunderbird that `tabs.executeScript` on mail tabs works with only the `messagesModify` permission. If it does not, do not implement this item and list it in the README as a known limitation (do not add permissions).
- Behavior:
  1. Send `{command: "getLabels"}`. On failure, end silently.
  2. If `labels` is missing or empty, end without touching the DOM.
  3. Inside `<div class="lc-labels">`, create a `<span class="lc-label">` for each label (`lc-label lc-label-active` if active), and set the text with `textContent = path` (no HTML insertion).
  4. Read the body's computed `margin` + `padding` for the top, right and left sides (`getComputedStyle(document.body)`) and set them on the container as the custom properties `--lc-body-top`, `--lc-body-right`, `--lc-body-left` (e.g. `8px`). Set nothing else inline, so the user's CSS can still override `margin`.
  5. If the document already has `.lc-labels` elements, remove them all (prevents duplicates when the script is injected twice into the same document).
  6. `document.body.prepend(container)` — at the very start of the body.
- Styles:

| Selector | Style |
|---|---|
| `.lc-labels` | `background-color: Canvas` (system color that follows light/dark automatically), `margin: calc(-1 * var(--lc-body-top, 0px)) calc(-1 * var(--lc-body-right, 0px)) 0 calc(-1 * var(--lc-body-left, 0px))`, `padding: 0.5rem`, `display: flex`, `flex-wrap: wrap`, `gap: 6px 10px`, `position: sticky; top: 0`, `z-index: 1000` |
| `.lc-label` | `background: rgb(155, 157, 226)`, `border-radius: 5px`, `padding: 2px 6px`, `color: white`, `font-size: 14px`, `font-family: "Open Sans", system-ui, sans-serif` |
| `.lc-label-active` | `background: rgb(131, 131, 131)` |

  - The label row stays fixed at the top of the body while scrolling.
  - The negative margin cancels the body's own spacing, so the row reaches the top, left and right window edges whether the message zeroes the body margin (most HTML mail) or keeps it (plain text). The message's own styles are not changed.
  - The class prefix `lc-` avoids conflicts with the message body's CSS.
  - The table above is the base stylesheet (`labels.css`, registered with the script). The user's appearance settings (17.1) are layered over it as `base stylesheet → generated CSS → custom CSS` (section 5 step 10, 17.5). A later layer wins for the same property.
- Label chips are display-only. They have no click behavior.

## 12. Startup (background load order)

1. Register listeners: `runtime.onMessage`, `tabs.onRemoved`, `messages.onMoved/onCopied/onDeleted/onNewMailReceived`, `folders.on*`, `messages.onUpdated` (section 19)
2. Start loading settings (not awaited, 17.4) and register the `storage.onChanged` listener
3. `messageDisplayScripts.register(...)`. Failures are only logged.
4. Inject the script/CSS into already-open message tabs (section 11). Not awaited.

## 13. Error handling principles

- No error is ever shown to the user. The background only logs with `console.error`, and the outcome falls back to "no labels" or "skip that folder".
- The content script ends without logging errors.

## 14. Non-functional requirements

- No external libraries, build tools or bundlers. Plain JS (ES modules) + CSS.
- The only external communication is the MX lookup at `dns.google`, and the only data sent is the **domain** of the account's mail address (nothing is sent for `gmail.com`/`googlemail.com` or when a `[Gmail]` folder exists).
- The only persisted data is user settings. Messages, folders and account information are not stored.
- The only modification ever made to messages is setting the read flag on other copies of a message that was read (section 19). Messages are never moved, copied, deleted or otherwise changed, and folders are never modified.

## 15. Acceptance test scenarios

| # | Situation | Expected result |
|---|---|---|
| 1 | Gmail IMAP account, open a message in INBOX (has the label `Work`) | `INBOX` (grey) then `Work` (purple) shown at the top of the body |
| 2 | Open the same message from the `Work` folder | `Work` (grey) first, then `INBOX` (purple). Cache used, no new search |
| 3 | Message without labels | Only the current folder chip |
| 4 | Open a message in Trash/Spam/All Mail | Current folder shown first in grey. These folders do not appear in other messages' label lists |
| 5 | Non-Google IMAP account, POP3 account, Local Folders | Nothing shown |
| 6 | Custom-domain Workspace account without a `[Gmail]` folder | Labels shown after the MX lookup |
| 7 | Account from #6 while offline / DNS failing | Nothing shown. Retried when opened again after 5 minutes |
| 8 | Moving quickly through messages with the arrow keys in an account with many folders | UI does not freeze. Searches for skipped messages are aborted and only the last message's labels are shown |
| 9 | Copy/move/delete a message to another folder, then open it again | Changed labels are reflected (without waiting for the 30-minute cache) |
| 10 | Create/delete/rename a folder, then open a message | Searched again based on the new folder structure |
| 11 | Open the same message in two tabs at once | The search runs only once and both tabs show the labels |
| 12 | Close the tab during a search | Remaining folder queries are aborted unless another tab displays the message |
| 13 | Dark mode | Label row background follows the message document's color scheme |
| 14 | Scrolling a long message | Label row stays fixed at the top |
| 15 | Open a message after restarting Thunderbird | Searched from scratch without cache and shown |
| 16 | Run `deploy.ps1` from another directory | `.deploy/label-chips-<version>.xpi` created and installable |
| 17 | Open a new message labeled by a Gmail filter right away from the Inbox (check-all-folders setting **off**) | Only the current folder chip (label folder not synchronized — expected behavior) |
| 18 | Right after #17, click the label folder to synchronize it, then open the message again | Labels shown without waiting 30 minutes or restarting |
| 19 | With the check-all-folders setting **on**, receive a new message labeled by a filter and open it | Labels shown. If opened before the label folder synchronized, shown when opened again |
| 20 | Settings never changed | Everything runs with the defaults (three folders excluded, 30-minute cache) |
| 21 | Turn off "Exclude Trash" in the settings, then open from another folder a message that also has a copy in Trash | The Trash path is shown as a label without restarting |
| 22 | Install (or disable and re-enable) the extension while a message is open | Chips appear without reopening the message. Only one chip row is created |
| 23 | Enter an out-of-range value on the options page | Not saved; an error is shown. The previous value stays in effect |
| 24 | Run "Restore defaults" | Every item is saved as its default and takes effect immediately |
| 25 | Restart Thunderbird | Changed settings are kept |
| 26 | Quickly go back from message A → B → A before the search finishes | A's labels are shown (not left empty) |
| 27 | Copy the open message to another label folder and keep it open | The new label chip appears without reopening the message |
| 27 | Open the options page with the Thunderbird UI in Korean, in Japanese, then in another language (e.g. English, German) | Korean text in Korean; Japanese text in Japanese; English text otherwise |
| 28 | A new message labeled by a Gmail filter is unread in INBOX and in the label folder; read it in INBOX | The label folder's unread count drops without opening that folder |
| 29 | Mark a read message as unread again | The copies in other folders are left as they are |
| 30 | Appearance settings never changed | Looks exactly like the base styles. `insertCSS` is not called |
| 31 | Set only the chip background, then open a message | Other chips use the new color; the current folder chip stays grey |
| 32 | Set only the chip text color | Both the other chips and the current folder chip use the new text color |
| 33 | Untick "Auto" for the label row background and pick a color; dark mode | The chosen color is used (it does not follow the theme). Ticking "Auto" again follows the theme |
| 34 | Enter an installed font name (e.g. `Malgun Gothic`, `맑은 고딕`) / a font that is not installed / `Arial"; color: red` | Saved and applied / not saved, "not installed" error / not saved, format error |
| 35 | Font size `7`, `33` or `1.5` | Not saved; an error is shown |
| 36 | Enter `.lc-label { border: 1px solid red; }` in Custom CSS | Saved; the preview and the next message opened show the border |
| 37 | Change the chip background in the General tab, then view the Advanced tab | The read-only CSS shows the new color; the Custom CSS is unchanged |
| 38 | Set the same property differently in the General tab and Custom CSS | The Custom CSS value is shown. The General tab shows the notice |
| 39 | Custom CSS containing `url(`, `@import`, `image-set(` or `\`, or 10,001 characters | Not saved; an error is shown |
| 40 | Custom CSS `body { display: none }`, open a message, then "Restore defaults" and open it again | The body is hidden, then shown normally |
| 41 | Change only appearance settings and reopen a message opened before | Shown in the new look from the cache, without a new search |
| 42 | Change any appearance value on the options page | The preview changes right away; the Custom CSS does not change the look of the options page itself |
| 43 | Open messages in the 3-pane view, a message tab and a separate window | All three use the same look |
| 44 | Open a plain-text message and an HTML message whose body margin is 0 | In both, the label row touches the top, left and right edges with no gap |

## 16. User manual requirements

`README.md` contains "Usage" and "Troubleshooting" sections with the content below. The wording may be polished, but no item or procedure may be omitted.

### 16.1 How it works (one paragraph)

- The extension does not ask the Gmail server; it finds the same message in the folders Thunderbird has downloaded and shows them as labels.
- Therefore **labels whose folders Thunderbird has not synchronized yet are not shown.**
- All Mail, Spam and Trash are not shown as labels (they are shown only when they are the folder currently opened).
- When a message is read in one folder, its copies in the other label folders are marked read as well. Marking a message unread again is not propagated.

### 16.2 Recommended setting: check all folders for new mail

By default Thunderbird checks only the Inbox for new mail. To make labels applied automatically by Gmail filters appear on new messages right away, set one of the following.

Option A — all folders (recommended):

1. Open the **Config Editor** at the bottom of Thunderbird **Settings → General**.
2. Search for `mail.server.default.check_all_folders_for_new`.
3. Change the value to `true`.
4. Restart Thunderbird.

Option B — selected label folders only:

1. In the folder pane, right-click the label folder → **Properties**.
2. Turn on **When getting new messages for this account, always check this folder**.
3. Repeat for each label folder needed.

Point to mention: Option A can make checking for new mail take longer on accounts with many folders.

### 16.3 Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| A new message shows only the current folder label, not the labels applied by filters | Label folders not synchronized yet | Apply 16.2. For now, click the label folder once and open the message again |
| A label just added in Gmail on the web is not shown | Same as above (server change not synchronized yet) | Same as above |
| No labels shown at all | Not recognized as a Google account (POP3 account, non-IMAP account, failed domain MX lookup) | Check that it is an IMAP account. If it was a network problem, open the message again after 5 minutes |
| All Mail/Spam/Trash not shown as labels | Excluded by default | Turn off the exclusion in the settings if needed (All Mail can be slow) |
| A message read in one folder still shows as unread in another | That folder is excluded in the settings (All Mail/Spam/Trash), has not been synchronized yet, or more than 50 messages were marked read at once | Open that folder once, or mark the message read there |
| Messages look wrong after editing Custom CSS | The Custom CSS affects more than the chips | Clear the Custom CSS or run "Restore defaults", then open the message again |
| An installed font is reported as not installed | A privacy setting such as `privacy.resistFingerprinting` hides installed fonts | Turn that setting off, or leave the font empty |
| Labels of the open message do not change | Labels already shown are refreshed only when the message is copied, moved, deleted or received in Thunderbird; folder and settings changes do not refresh them | Select another message, then open it again |

### 16.4 Settings guide

The README covers how to open the options page (Add-ons Manager → Extensions → Options) and, for each item in 17.1, its description, default and caveats. For the appearance items it also covers: the General and Advanced tabs and the preview, the layering order (17.5), the class names, the forbidden Custom CSS tokens and why they are forbidden, that changes appear the next time a message is displayed, and how to recover from Custom CSS that breaks the message view.

## 17. User settings

### 17.1 Settings

| Key | Name on screen | Type | Default | Allowed range | Affects |
|---|---|---|---|---|---|
| `excludeArchives` | Exclude All Mail | Boolean | `true` | — | 8.1 |
| `excludeJunk` | Exclude Spam | Boolean | `true` | — | 8.1 |
| `excludeTrash` | Exclude Trash | Boolean | `true` | — | 8.1 |
| `labelCacheMinutes` | Label cache lifetime (minutes) | Integer | `30` | `1`–`1440` | 9.2 |
| `labelsBackground` | Label row background | Color or `null` | `null` (auto: `Canvas`, follows the theme) | `#rrggbb` | 17.5 |
| `labelBackground` | Chip background | Color or `null` | `null` | `#rrggbb` | 17.5 |
| `labelColor` | Chip text | Color or `null` | `null` | `#rrggbb` | 17.5 |
| `activeLabelBackground` | Current folder chip background | Color or `null` | `null` | `#rrggbb` | 17.5 |
| `activeLabelColor` | Current folder chip text | Color or `null` | `null` | `#rrggbb` | 17.5 |
| `fontFamily` | Font | String or `null` | `null` | 17.3 | 17.5 |
| `fontSize` | Font size (px) | Integer or `null` | `null` | `8`–`32` | 17.5 |
| `customCss` | Custom CSS | String | `""` | 17.3 | 17.5 |

The last eight items are the **appearance** items. Their default is "not set" (`null`, or `""` for `customCss`), which means the base stylesheet (section 11) applies. Values of the base stylesheet are never copied into the settings, so a later change to the base stylesheet also reaches users who never touched these items. The label row has no text, so it has no text color item. If the current folder chip text is not set, it inherits the chip text color.

Values not in this table (the fixed constants in section 18) cannot be changed by the user.

### 17.2 Options page

- Provided through `options_ui` in the manifest. Built with HTML/JS/CSS, no framework.
- Layout:
  - "Search" section: three checkboxes for excluded folders
  - "Cache" section: label cache lifetime (number input)
  - "Appearance" section: switch between a General and an Advanced tab, and a preview below both
  - "Restore defaults" button
- Each item has a one-line description below it. The following item shows a warning:
  - Exclude All Mail: "When turned off, All Mail is searched every time you open a message, which can make Thunderbird slow or freeze briefly."
- Language: all text on the page (title, section names, item names, descriptions, warning, error, button) comes from `_locales/<lang>/messages.json` through `browser.i18n.getMessage`. Supported languages are English (`en`, `default_locale`), Korean (`ko`) and Japanese (`ja`); every locale defines the same message keys and placeholders as English; Thunderbird picks one from its UI language and falls back to English. Numbers in messages (range, default) are filled in from the constants in the shared settings module, not written into the message text. The HTML holds the English text as a fallback.
- Saving: no save button; values are saved as soon as they change (`change` event).
- Validation: if a value is not an integer or is outside the allowed range, it is not saved and an error is shown next to that input. Other items can still be saved.
- "Restore defaults" saves every item as its default and updates the screen.
- When the page opens, it reads and shows the stored values. If nothing is stored, it shows the defaults.
- Follows the light/dark color scheme.
- Appearance, General tab:
  - Each color item is a "Default" checkbox paired with `<input type="color">` (for the label row the checkbox reads "Auto (follow theme)"). Ticked: the value is `null` and the color input is disabled. Unticking enables the color input and saves the color it shows right away; it starts at the base stylesheet's color (label row: `#ffffff`).
  - Font: text input; empty = `null`. On `change` it must pass the format check and the installed check (17.3) to be saved. Otherwise it is not saved and an error is shown, with different text for "format" and "not installed".
  - Font size: number input; empty = `null`. Not an integer or out of range → not saved, error shown.
  - If `customCss` is not empty, a one-line notice says that the Custom CSS is in use and wins for the same properties.
- Appearance, Advanced tab:
  - A read-only area shows the base stylesheet (read with `fetch` from `labels.css`) followed by the CSS generated from the General tab (17.5 without `customCss`). It is updated whenever a General tab value is saved.
  - A Custom CSS `<textarea>` is validated on `change` (when focus leaves it). Invalid → not saved, error shown, with different text for forbidden tokens and length.
  - The tab choice is only a view and is not stored; the page opens on the General tab. All three layers apply whichever tab is shown.
- Preview: always visible below both tabs. Inside a **Shadow DOM**, a label row is drawn with the real classes (sample chips `INBOX` (current folder), `Work`, `Projects/Alpha`), styled with the base stylesheet plus the 17.5 CSS of the **saved** settings. Input that failed validation is never applied. The Shadow DOM keeps the Custom CSS from changing the options page itself.

### 17.3 Storage format

- Storage: `browser.storage.local`, key `settings`, value is one object with the keys from 17.1.
- Validate item by item when reading. Missing items, or items with the wrong type or range, are replaced individually with their defaults. Unknown keys are ignored.
- The validation and default logic is a module shared by the background and the options page.
- Appearance item validation:
  - Colors: `null`, or a string matching `/^#[0-9a-f]{6}$/i`.
  - Font size: `null`, or an integer from `8` to `32`.
  - Font (format only, in both the background and the options page): `null`, or a string of 1–100 characters without leading or trailing spaces that matches `/^[\p{L}\p{N} _.-]+$/u`. Quotes, backslashes, commas, semicolons and braces are not allowed, so the value can be placed inside `"…"` in the generated CSS as-is.
  - Font installed check (options page only, on input): measure the width of a fixed text mixing Latin, Hangul and kana with canvas `measureText` at `72px`; for each of `monospace`, `serif`, `sans-serif`, compare `72px "<name>", <generic>` with `72px <generic>`. If any width differs, the font is installed. `document.fonts.check()` is not used (it is always `true` for system fonts). The background does not check this; a font removed later just falls back to the default fonts.
  - Custom CSS: a string of at most 10,000 characters whose lowercased text contains none of `url(`, `@import`, `image(`, `image-set(`, `src(`, `\`. These would make the message document fetch something from the network, bypassing Thunderbird's remote content blocking, or hide such a token behind a CSS escape. CSS syntax and selectors are not checked.

### 17.4 How the background applies settings

- The background keeps the valid settings in memory, and the search and cache logic reads these in-memory values **synchronously** (storage is never read during a search).
- Load once with `storage.local.get` at startup. `getLabels` requests that arrive before loading finishes wait for it (section 5 step 0). If loading fails, log it and use the defaults.
- On `storage.onChanged` (area `local`, key `settings`), update the in-memory values. Then, only if one of the **search settings** (`excludeArchives`, `excludeJunk`, `excludeTrash`, `labelCacheMinutes`) differs from its previous value, **clear the whole label cache and mark all in-flight searches as cancelled** (the same as the full invalidation in 9.3), so no results computed with the old settings remain.
  - Appearance-only changes do not touch the cache: it stores paths only, and the appearance CSS is built from the in-memory settings for each response.
  - The folder list cache is not cleared (it stores the unfiltered original and does not depend on settings).
  - The Google account cache is not cleared either.
- Changed settings take effect **from the next time a message is opened**, without restarting. Labels already shown are not refreshed.
- The label cache lifetime used for an entry's expiry is the setting at the time the entry is stored.
- A search in progress runs to the end with the settings at its start (the target folder list is fixed when the search starts). Its result is not cached because of the cancellation mark.

### 17.5 Appearance CSS

The shared settings module builds it with a pure function `buildAppearanceCss(settings): string`, in this fixed order and format:

```css
.lc-labels { background-color: <labelsBackground>; }
.lc-label { background: <labelBackground>; color: <labelColor>; font-family: "<fontFamily>", "Open Sans", system-ui, sans-serif; font-size: <fontSize>px; }
.lc-label-active { background: <active background>; color: <activeLabelColor>; }
<customCss>
```

- Declarations for `null` items are left out; a rule with no declarations is left out; an empty `customCss` is left out. Parts are joined with a newline. With every item at its default the result is `""`.
- `<active background>` is `activeLabelBackground`; if that is `null` but `labelBackground` is set, the base active color `rgb(131, 131, 131)`; otherwise no declaration. Reason: the generated `.lc-label { background }` is inserted after the base stylesheet and would override its `.lc-label-active { background }`, so the current folder chip would lose its grey.
- Selectors are the same single classes as the base stylesheet (no extra specificity), so a Custom CSS rule with the same selector wins by order alone.
- The default font list follows the chosen font, so a missing font falls back to the base fonts.

## 18. Constants

For user setting defaults, see 17.1. The following are fixed constants the user cannot change.

| Name | Value |
|---|---|
| Label cache max entries | 1000 |
| Folder list cache TTL | 10 minutes |
| Not-Google cache TTL | 24 hours |
| Retry wait after a failed check | 5 minutes |
| DNS timeout | 2000 ms |
| Google mail domains | `gmail.com`, `googlemail.com` |
| Google MX suffixes | `.google.com`, `.googlemail.com` |
| Gmail system folder regex | see section 6 step 1 (top-level `[Gmail]` or `[Google Mail]` folder and its subfolders) |
| DoH endpoint | `https://dns.google/resolve?name=…&type=MX` |
| Read sync max backlog | 50 messages |

## 19. Read-state propagation

Gmail keeps one read state per message, but Thunderbird keeps one per folder copy and learns about the change in another folder only when it synchronizes that folder. Until then the other label folders keep showing the message as unread. The extension closes this gap locally.

- Trigger: `messages.onUpdated(message, changedProperties)` with `changedProperties.read === true`. Every other change (becoming unread, flagged, tags, junk) is ignored — propagation is **one-way, read only**.
- Ignored when `message.folder.accountId` or `headerMessageId` is missing, or when the account is not a Google account (section 6).
- Target folders: the folders that contain the message according to the label search (section 8), except the folder the event came from. The label cache and in-flight searches are shared with `getLabels` (same key); if the cache misses, a search is run with a continue condition that is always `true` and its result is cached as usual. If a joined search was aborted (`null`), one new search is run.
  - Consequence: folders excluded by the settings (by default All Mail, Spam, Trash) are not updated.
- For each target folder, in folder order: yield with `setTimeout(0)`, run `messages.query({ headerMessageId, folderId })`, walk every page, and call `messages.update(id, { read: true })` for each copy whose `read` is `false`. A failure in one folder is logged and the remaining folders continue.
- Messages are processed **one at a time** (a single queue), so these folder queries never run concurrently with each other (section 10.1).
- A message that is already queued or being processed is not queued again. When the backlog reaches the maximum (section 18), further events are dropped; this bounds the work after a bulk "mark as read".
- The `onUpdated` events caused by the extension's own `messages.update` calls are ignored (tracked by message id), so propagation never loops.
- The listener does not wait for this work; failures are only logged (section 13).
