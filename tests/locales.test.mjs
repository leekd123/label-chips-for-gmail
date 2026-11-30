// Spec 17.2: every locale defines the same messages and placeholders as English.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../extension/_locales/", import.meta.url);
const load = (lang) => JSON.parse(readFileSync(new URL(`${lang}/messages.json`, root), "utf8"));
const shape = (messages) =>
  Object.fromEntries(Object.entries(messages).map(([key, m]) => [key, Object.keys(m.placeholders ?? {}).sort()]));

const en = load("en");
for (const lang of readdirSync(root).filter((name) => name !== "en")) {
  test(`locale ${lang} has the same message keys and placeholders as en`, () => {
    const messages = load(lang);
    assert.deepEqual(shape(messages), shape(en));
    for (const [key, m] of Object.entries(messages)) {
      assert.ok(m.message.trim(), key);
      for (const name of Object.keys(m.placeholders ?? {})) {
        assert.ok(m.message.includes(`$${name.toUpperCase()}$`), `${key} uses $${name.toUpperCase()}$`);
      }
    }
  });
}
