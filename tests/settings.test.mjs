// Spec 17.1, 17.3: settings defaults and validation (shared module).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SETTINGS,
  customCssError,
  isValidSetting,
  normalizeSettings,
  parseFontSize,
  parseLabelCacheMinutes,
} from "../extension/src/shared/settings.js";

const APPEARANCE_DEFAULTS = {
  labelsBackground: null,
  labelBackground: null,
  labelColor: null,
  activeLabelBackground: null,
  activeLabelColor: null,
  fontFamily: null,
  fontSize: null,
  customCss: "",
};

test("defaults match spec 17.1", () => {
  assert.deepEqual({ ...DEFAULT_SETTINGS }, {
    excludeArchives: true,
    excludeJunk: true,
    excludeTrash: true,
    labelCacheMinutes: 30,
    ...APPEARANCE_DEFAULTS,
  });
  assert.ok(Object.isFrozen(DEFAULT_SETTINGS));
});

test("missing or non-object stored value gives all defaults", () => {
  for (const raw of [undefined, null, 42, "x", [], [true]]) {
    assert.deepEqual(normalizeSettings(raw), { ...DEFAULT_SETTINGS }, String(raw));
  }
});

test("invalid items fall back individually; valid items are kept; unknown keys dropped", () => {
  const result = normalizeSettings({
    excludeArchives: false,
    excludeJunk: "no",
    excludeTrash: 0,
    labelCacheMinutes: 60,
    somethingElse: 1,
  });
  assert.deepEqual(result, {
    excludeArchives: false,
    excludeJunk: true,
    excludeTrash: true,
    labelCacheMinutes: 60,
    ...APPEARANCE_DEFAULTS,
  });
});

test("labelCacheMinutes must be an integer in 1..1440", () => {
  for (const ok of [1, 30, 1440]) assert.ok(isValidSetting("labelCacheMinutes", ok), String(ok));
  for (const bad of [0, 1441, -5, 1.5, "30", NaN, Infinity, null]) {
    assert.ok(!isValidSetting("labelCacheMinutes", bad), String(bad));
    assert.equal(normalizeSettings({ labelCacheMinutes: bad }).labelCacheMinutes, 30);
  }
});

test("unknown setting key is never valid", () => {
  assert.ok(!isValidSetting("other", true));
});

test("normalize does not read inherited properties", () => {
  const raw = Object.create({ excludeTrash: false });
  assert.equal(normalizeSettings(raw).excludeTrash, true);
});

test("parseLabelCacheMinutes accepts plain integers in range only", () => {
  assert.equal(parseLabelCacheMinutes("1"), 1);
  assert.equal(parseLabelCacheMinutes(" 1440 "), 1440);
  assert.equal(parseLabelCacheMinutes("007"), 7);
  for (const bad of ["", "0", "1441", "1.5", "1e2", "-3", "+3", "abc", null, undefined]) {
    assert.equal(parseLabelCacheMinutes(bad), null, String(bad));
  }
});

const COLOR_KEYS = ["labelsBackground", "labelBackground", "labelColor", "activeLabelBackground", "activeLabelColor"];

test("colors are null or #rrggbb", () => {
  for (const key of COLOR_KEYS) {
    for (const ok of [null, "#aabbcc", "#AABBCC", "#012345"]) assert.ok(isValidSetting(key, ok), `${key} ${ok}`);
    for (const bad of ["#abc", "red", "rgb(1, 2, 3)", "#aabbccdd", "aabbcc", "", undefined, 0]) {
      assert.ok(!isValidSetting(key, bad), `${key} ${bad}`);
      assert.equal(normalizeSettings({ [key]: bad })[key], null);
    }
  }
});

test("font family: letters, digits, space, _ . - only; 1-100 chars; no outer spaces", () => {
  for (const ok of [null, "Arial", "Malgun Gothic", "맑은 고딕", "Noto_Sans-JP 2.0", "x".repeat(100)]) {
    assert.ok(isValidSetting("fontFamily", ok), String(ok));
  }
  for (const bad of ["", " Arial", "Arial ", 'Arial"; color: red', "A,B", "A;B", "A{B}", "A'B", "A\\B", "x".repeat(101), 3]) {
    assert.ok(!isValidSetting("fontFamily", bad), String(bad));
  }
});

test("font size is null or an integer in 8..32", () => {
  for (const ok of [null, 8, 14, 32]) assert.ok(isValidSetting("fontSize", ok), String(ok));
  for (const bad of [7, 33, 1.5, "14", NaN]) assert.ok(!isValidSetting("fontSize", bad), String(bad));
  assert.equal(parseFontSize(""), null);
  assert.equal(parseFontSize(" 16 "), 16);
  for (const bad of ["7", "33", "1.5", "abc", "-8"]) assert.equal(parseFontSize(bad), undefined, bad);
});

test("custom CSS rejects tokens that fetch resources, escapes, and over-long text", () => {
  assert.equal(customCssError(""), null);
  assert.equal(customCssError(".lc-label { border: 1px solid red; }"), null);
  assert.equal(customCssError("x".repeat(10000)), null);
  assert.equal(customCssError("x".repeat(10001)), "length");
  assert.equal(customCssError(null), "type");
  for (const bad of ["a{background:URL(x)}", "@IMPORT 'x';", "a{background:Image-Set('x' 1x)}", "a{background:image('x')}", "a{background:src('x')}", "a{content:'\\75 rl('}"]) {
    assert.equal(customCssError(bad), "forbidden", bad);
    assert.equal(normalizeSettings({ customCss: bad }).customCss, "");
  }
});
