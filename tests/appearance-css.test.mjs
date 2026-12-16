// Spec 11, 17.1: CSS generated from the appearance settings.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SETTINGS, buildAppearanceCss } from "../extension/src/shared/settings.js";

const css = (overrides) => buildAppearanceCss({ ...DEFAULT_SETTINGS, ...overrides });

test("nothing set gives no CSS", () => {
  assert.equal(css({}), "");
});

test("each item maps to its own declaration", () => {
  assert.equal(css({ labelsBackground: "#101010" }), ".lc-labels { background-color: #101010; }");
  assert.equal(css({ labelColor: "#202020" }), ".lc-label { color: #202020; }");
  assert.equal(css({ fontFamily: "Malgun Gothic" }), '.lc-label { font-family: "Malgun Gothic", "Open Sans", system-ui, sans-serif; }');
  assert.equal(css({ fontSize: 16 }), ".lc-label { font-size: 16px; }");
  assert.equal(css({ activeLabelBackground: "#303030" }), ".lc-label-active { background: #303030; }");
  assert.equal(css({ activeLabelColor: "#404040" }), ".lc-label-active { color: #404040; }");
});

test("a chip background alone keeps the default active background", () => {
  assert.equal(
    css({ labelBackground: "#505050" }),
    ".lc-label { background: #505050; }\n.lc-label-active { background: rgb(131, 131, 131); }",
  );
  assert.equal(
    css({ labelBackground: "#505050", activeLabelBackground: "#606060" }),
    ".lc-label { background: #505050; }\n.lc-label-active { background: #606060; }",
  );
});

test("rules come in base order and custom CSS is last", () => {
  assert.equal(
    css({ customCss: ".lc-label { border: 0; }", activeLabelColor: "#000000", labelsBackground: "#ffffff", labelColor: "#111111" }),
    [
      ".lc-labels { background-color: #ffffff; }",
      ".lc-label { color: #111111; }",
      ".lc-label-active { color: #000000; }",
      ".lc-label { border: 0; }",
    ].join("\n"),
  );
  assert.equal(css({ customCss: "a {}" }), "a {}");
});
