// Spec 19 (read-state propagation) through the real background wiring (main.js).
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { installFakeBrowser, settle, uniqueId } from "./helpers/fake-browser.mjs";

const fake = installFakeBrowser();
await import("../extension/src/background/main.js");
await settle();

const onMessage = fake.browser.runtime.onMessage.listeners[0].fn;
const getLabels = (tabId) => onMessage({ command: "getLabels" }, { tab: { id: tabId } });
const newTab = () => Number(uniqueId("")) + 1000;
const updatedPaths = (account) =>
  fake.world.calls.update.map((u) => {
    assert.equal(u.read, true);
    return u.folderId.slice(account.accountId.length + 1);
  });

beforeEach((t) => {
  for (const list of Object.values(fake.world.calls)) list.length = 0;
  t.mock.method(console, "error", () => {});
});

function unreadEverywhere(account, paths) {
  const id = fake.addMessage(account, paths);
  fake.markUnread(account, paths, id);
  return id;
}

test("reading a message marks its unread copies in other label folders read", async () => {
  const account = fake.addAccount();
  const id = unreadEverywhere(account, ["/INBOX", "/업무", "/개인", "/[Gmail]/All Mail"]);
  fake.readIn(account, "/INBOX", id);
  await settle();
  assert.deepEqual(updatedPaths(account), ["/업무", "/개인"], "not the source folder, not excluded All Mail");
  assert.equal(fake.world.maxActiveQueries, 1, "folder queries stay sequential");
});

test("copies that are already read are not updated", async () => {
  const account = fake.addAccount();
  const id = fake.addMessage(account, ["/INBOX", "/업무", "/개인"]);
  fake.markUnread(account, ["/INBOX", "/개인"], id);
  fake.readIn(account, "/INBOX", id);
  await settle();
  assert.deepEqual(updatedPaths(account), ["/개인"]);
});

test("the events caused by its own updates do not start another pass", async () => {
  const account = fake.addAccount();
  const id = unreadEverywhere(account, ["/INBOX", "/업무"]);
  fake.readIn(account, "/INBOX", id);
  await settle();
  assert.equal(fake.world.calls.update.length, 1);
  // Label search: 업무, [Gmail], Sent Mail, 개인 (INBOX is the source). Marking: 업무 only.
  // A second pass would add one more query on 업무.
  assert.equal(fake.queriesFor(id).length, 5);
});

test("a displayed message reuses the label cache instead of searching again", async () => {
  const account = fake.addAccount();
  const id = unreadEverywhere(account, ["/INBOX", "/업무"]);
  const tab = newTab();
  fake.display(tab, account, "/INBOX", id);
  await getLabels(tab);
  fake.world.calls.query.length = 0;
  fake.readIn(account, "/INBOX", id);
  await settle();
  assert.deepEqual(updatedPaths(account), ["/업무"]);
  assert.deepEqual(
    fake.queriesFor(id).map((q) => q.folderId),
    [account.folder("/업무").id],
    "only the labeled folder is queried",
  );
});

test("changes other than becoming read are ignored", async () => {
  const account = fake.addAccount();
  const id = unreadEverywhere(account, ["/INBOX", "/업무"]);
  const header = fake.headerFor(account.folder("/INBOX"), id);
  fake.browser.messages.onUpdated.fire(header, { read: false });
  fake.browser.messages.onUpdated.fire(header, { flagged: true });
  fake.browser.messages.onUpdated.fire({ id: 1 }, { read: true });
  await settle();
  assert.equal(fake.world.calls.update.length, 0);
  assert.equal(fake.queriesFor(id).length, 0);
});

test("non-Google accounts are left alone", async () => {
  const account = fake.addAccount({ type: "pop3", folders: [{ path: "/Inbox" }, { path: "/Work" }] });
  const id = unreadEverywhere(account, ["/Inbox", "/Work"]);
  fake.readIn(account, "/Inbox", id);
  await settle();
  assert.equal(fake.world.calls.update.length, 0);
  assert.equal(fake.queriesFor(id).length, 0);
});

test("a failed update in one folder does not stop the others or later messages", async () => {
  const account = fake.addAccount();
  fake.world.failingUpdates.add(account.folder("/업무").id);
  const first = unreadEverywhere(account, ["/INBOX", "/업무", "/개인"]);
  const second = unreadEverywhere(account, ["/INBOX", "/개인"]);
  fake.readIn(account, "/INBOX", first);
  fake.readIn(account, "/INBOX", second);
  await settle(60);
  assert.deepEqual(updatedPaths(account), ["/업무", "/개인", "/개인"]);
  assert.ok(!fake.world.unread.get(account.folder("/개인").id).has(first));
  assert.ok(!fake.world.unread.get(account.folder("/개인").id).has(second));
});

test("a burst of read events beyond the backlog limit is dropped, and later reads still work", async () => {
  const account = fake.addAccount();
  const ids = Array.from({ length: 60 }, () => unreadEverywhere(account, ["/INBOX", "/업무"]));
  for (const id of ids) fake.readIn(account, "/INBOX", id);
  await settle(600);
  assert.equal(fake.world.calls.update.length, 50);

  fake.world.calls.update.length = 0;
  fake.readIn(account, "/INBOX", unreadEverywhere(account, ["/INBOX", "/업무"]));
  await settle();
  assert.equal(fake.world.calls.update.length, 1);
});
