// Read-state propagation: a message read in one folder is marked read in its other label folders (spec 19).

import { getAccountFolders, toLabelPath } from "./folders.js";
import { isGoogleAccount } from "./google-account.js";
import { getCachedLabels, getOrStartSearch, makeLabelKey } from "./label-service.js";
import { loadSettings } from "./settings.js";

// shortcut: read events beyond this backlog are dropped (a huge "mark all as read" is only
// partly propagated); upgrade to batching per folder if that becomes a real complaint.
const READ_SYNC_MAX_PENDING = 50;

const pending = new Set(); // label keys queued or running
const selfMarked = new Set(); // ids of copies this module marked read; their own event is ignored
let queue = Promise.resolve(); // one message at a time, so folder queries never run concurrently

function yieldToEventLoop() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** messages.onUpdated listener. Never awaited by the caller. */
export function handleMessageUpdated(message, changedProperties) {
  if (changedProperties?.read !== true) {
    return;
  }
  if (selfMarked.delete(message?.id)) {
    return;
  }
  const accountId = message?.folder?.accountId;
  const headerMessageId = message?.headerMessageId;
  if (!accountId || !headerMessageId) {
    return;
  }
  const key = makeLabelKey(accountId, headerMessageId);
  if (pending.has(key) || pending.size >= READ_SYNC_MAX_PENDING) {
    return;
  }
  pending.add(key);
  queue = queue
    .then(() => propagateRead({ key, accountId, headerMessageId, sourceFolderId: message.folder.id }))
    .catch((error) => {
      console.error("Label Chips: failed to propagate read state", error);
    })
    .finally(() => pending.delete(key));
}

async function propagateRead({ key, accountId, headerMessageId, sourceFolderId }) {
  await loadSettings();
  if (!(await isGoogleAccount(accountId))) {
    return;
  }

  // Reuse the label cache / in-flight search: for a displayed message this costs no extra scan.
  const search = () =>
    getOrStartSearch({ key, accountId, headerMessageId, currentFolderId: sourceFolderId, shouldContinue: () => true });
  // A joined search may abort (its message is no longer displayed): run our own once.
  const paths = getCachedLabels(key) ?? (await search()) ?? (await search());
  if (!paths) {
    return;
  }

  const labelPaths = new Set(paths);
  for (const folder of await getAccountFolders(accountId)) {
    if (!folder.id || folder.id === sourceFolderId || !labelPaths.has(toLabelPath(folder.path))) {
      continue;
    }
    await yieldToEventLoop();
    try {
      await markFolderCopiesRead(folder.id, headerMessageId);
    } catch (error) {
      console.error(`Label Chips: failed to mark read in folder ${folder.path}`, error);
    }
  }
}

async function markFolderCopiesRead(folderId, headerMessageId) {
  let page = await browser.messages.query({ headerMessageId, folderId });
  for (;;) {
    for (const copy of page?.messages ?? []) {
      if (copy.read !== false) {
        continue;
      }
      selfMarked.add(copy.id);
      try {
        await browser.messages.update(copy.id, { read: true });
      } catch (error) {
        selfMarked.delete(copy.id);
        throw error;
      }
    }
    if (!page?.id) {
      return;
    }
    page = await browser.messages.continueList(page.id);
  }
}
