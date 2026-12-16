# Label Chips for Gmail

[한국어](README.ko.md) | **English**

A Thunderbird extension that shows the Gmail labels of a message as chips at the top of the message body when you open a message from a Gmail/Google Workspace IMAP account.

- Install: [Thunderbird Add-ons (addons.thunderbird.net)](https://addons.thunderbird.net/addon/label-chips-for-gmail/), or search for "Label Chips for Gmail" in Thunderbird's Add-ons Manager
- Thunderbird 121 or later
- Requirements specification: [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) (Korean translation: [docs/REQUIREMENTS.ko.md](docs/REQUIREMENTS.ko.md))

## Usage

### How it works

The extension does not ask the Gmail server. Instead, it looks for the same message (the same `Message-ID`) in the folders Thunderbird has already downloaded, and shows the names of those folders as labels. As a result, **labels whose folders Thunderbird has not synchronized yet are not shown.** All Mail, Spam and Trash are not shown as labels by default (they are shown only when they are the folder you opened the message from).

- The folder you are viewing the message from is shown first as a grey chip; the other labels are shown as purple chips.
- Nothing is shown for accounts that are not Google accounts (POP3, other mail services, Local Folders).
- When you read a message in one folder, its copies in the other label folders are marked read as well, so they no longer count as unread there. Marking a message unread again is not propagated.

### Recommended setting: check all folders for new mail

By default, Thunderbird checks only the Inbox for new mail. To make labels applied by Gmail filters appear on new messages right away, use one of the following.

**Option A — all folders (recommended)**

1. Open Thunderbird **Settings → General** and click **Config Editor** at the bottom.
2. Search for `mail.server.default.check_all_folders_for_new`.
3. Set the value to `true`.
4. Restart Thunderbird.

> On accounts with many folders, checking for new mail may take longer.

**Option B — selected label folders only**

1. In the folder pane, right-click a label folder → **Properties**.
2. Turn on **When getting new messages for this account, always check this folder**.
3. Repeat for each label folder you need.

### Settings

Open **Add-ons Manager → Extensions → Label Chips for Gmail → Options**. Changes are saved immediately and take effect **the next time you open a message**, without restarting Thunderbird (chips already shown are not updated). The **Restore defaults** button saves the default value for every item. The options page is shown in Korean or Japanese when Thunderbird's UI language is one of them, and in English otherwise.

| Item | Description | Default | Notes |
|---|---|---|---|
| Exclude All Mail | Leaves All Mail (`[Gmail]/All Mail`) out of the label search. | On | When turned off, All Mail is searched every time you open a message, which can make Thunderbird slow or freeze briefly. |
| Exclude Spam | Leaves the Spam folder out of the label search. | On | |
| Exclude Trash | Leaves the Trash folder out of the label search. | On | |
| Label cache lifetime (minutes) | How long labels, once found, are shown without searching again. | 30 | Only integers from 1 to 1440 are saved. Out-of-range input shows an error and the previous value is kept. |

Copying, moving or deleting messages, receiving new mail, folder changes and changes to the four items above trigger a new search regardless of the cache lifetime. Appearance changes do not.

#### Appearance

The **Appearance** section changes how the chips look. Nothing set means the built-in look. A preview below both tabs shows the saved result.

- **General** tab: label row background, chip background and text, current folder chip background and text, font and font size.
  - Each color has a **Default** checkbox (for the label row: **Auto (follow theme)**, which follows light/dark mode). Untick it to pick a color.
  - Setting only the chip background keeps the grey current folder chip. Setting only the chip text color also applies to the current folder chip.
  - Font: the name of a font installed on this computer (e.g. `Malgun Gothic`). Letters, digits, spaces and `_ . -` only; a font that is not installed is not saved. Empty = default font.
  - Font size: 8–32 px. Empty = default (14 px).
- **Advanced** tab: shows the CSS in use (built-in style + CSS made from the General tab, read-only) and a **Custom CSS** box for your own CSS.
  - The layers apply in this order: built-in style → General tab → Custom CSS. A later layer wins for the same property, so Custom CSS beats the General tab. Changing the General tab never clears your Custom CSS.
  - Classes: `.lc-labels` (label row), `.lc-label` (chip), `.lc-label-active` (current folder chip).
  - `url(`, `@import`, `image(`, `image-set(`, `src(` and backslashes are rejected, so the message view never loads anything from the network because of this CSS. Up to 10000 characters. Saved when you leave the box.
  - Selectors are not restricted. CSS that targets the message itself (e.g. `body`) can break how mail is shown; clear the box or use **Restore defaults** to undo it.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| A new message shows only the current folder, not the labels applied by filters | The label folders have not been synchronized yet | Apply the "Recommended setting" above. For now, click the label folder once and open the message again. |
| A label just added in Gmail on the web is not shown | Same as above (the server change has not been synchronized yet) | Same as above |
| No labels are shown at all | The account was not recognized as a Google account (POP3 account, non-IMAP account, failed MX lookup for the domain) | Make sure it is an IMAP account. If it was a network problem, open the message again after 5 minutes. |
| All Mail / Spam / Trash are not shown as labels | They are excluded by default | Turn off the exclusion in the settings if you need them (All Mail can be slow). |
| A message read in one folder still shows as unread in another | That folder is excluded in the settings (All Mail / Spam / Trash), has not been synchronized yet, or more than 50 messages were marked read at once | Open that folder once, or mark the message read there. |
| Messages look wrong after editing Custom CSS | The Custom CSS affects more than the chips | Clear the Custom CSS box or press **Restore defaults**, then open the message again. |
| A font you have installed is reported as not installed | A privacy setting such as `privacy.resistFingerprinting` hides installed fonts | Turn that setting off, or leave the font empty. |
| Labels of the open message do not change | Labels already shown are refreshed only when the message is copied, moved, deleted or received in Thunderbird; folder and settings changes do not refresh them | Select another message, then open this one again. |

## Privacy

- The only network traffic is an MX lookup at `dns.google` for the **domain** of accounts that have no `[Gmail]` folder and whose address is not `gmail.com`/`googlemail.com`.
- Only the settings above are stored. The only change made to your mail is marking the other copies of a message you read as read; messages are never moved, copied or deleted, and folders are never modified.

## Build

```powershell
./deploy.ps1
```

This creates `.deploy/label-chips-<version>.xpi`.

### Uploading to addons.thunderbird.net

```powershell
pwsh ./upload-atn.ps1 -DryRun   # build and check the API key and version; uploads nothing
pwsh ./upload-atn.ps1           # build, upload as a new version, wait for validation
```

- Needs PowerShell 7 and the API key from ATN Developer Hub → Manage API Keys, stored as the user environment variables `ATN_JWT_ISSUER` and `ATN_JWT_SECRET`.
- Bump `version` in `manifest.json` first; an existing version is refused.
- ATN's API only accepts the file. Enter the release notes and the notes to reviewer on the ATN website afterwards (the script prints the link).

## Testing

Uses the built-in test runner of Node.js 22 or later (no external packages, no `package.json`).

```powershell
node --test "tests/*.test.mjs"
```

- `tests/helpers/fake-browser.mjs` emulates the Thunderbird APIs (`messages`, `folders`, `accounts`, `messageDisplay`, `tabs`, `storage`, `fetch`) in memory, and the background modules are loaded from the real files as-is.
- `tests/` is outside `extension/`, so it is not included in the xpi.
- Items that can only be checked in a real Thunderbird (injection into already-open message tabs, dark mode, sticky label row, installation) are checked manually with section 15 of the specification.

## Installing during development

Thunderbird → Add-ons and Themes → gear icon → Debug Add-ons → Load Temporary Add-on → select `extension/manifest.json`.

- After changing the code, press **Reload** on the same screen; **Inspect** opens the background console.
- A temporary add-on disappears when Thunderbird restarts, so load it again after each restart.

### Testing next to the released version

The add-on ID is fixed, so in a profile where the released version is installed the temporary add-on replaces it until Thunderbird restarts, and both share the same stored settings. To keep them apart, load the local version in a separate development profile.

Create the profile (once):

```powershell
& "C:\Program Files\Mozilla Thunderbird\thunderbird.exe" -CreateProfile dev
```

Start it alongside your normal Thunderbird:

```powershell
& "C:\Program Files\Mozilla Thunderbird\thunderbird.exe" -P dev -no-remote
```

Add a Gmail account (IMAP) to the development profile once, wait for the folders to appear, then load the temporary add-on as above.

## Acknowledgements

Inspired by [GMail Labels](https://addons.thunderbird.net/thunderbird/addon/gmail-labels/) by Łukasz Nojek (MIT License). The default chip style in `labels.css` is based on that add-on.

## License

[MIT](LICENSE)
