// Options page (spec 17.2). Saves on every change; no save button.

import {
  CUSTOM_CSS_MAX_LENGTH,
  DEFAULT_SETTINGS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  LABEL_CACHE_MINUTES_MAX,
  LABEL_CACHE_MINUTES_MIN,
  SETTINGS_KEY,
  buildAppearanceCss,
  customCssError,
  isValidFontFamily,
  normalizeSettings,
  parseFontSize,
  parseLabelCacheMinutes,
} from "../shared/settings.js";

const CHECKBOX_KEYS = ["excludeArchives", "excludeJunk", "excludeTrash"];
const MINUTES_RANGE = [String(LABEL_CACHE_MINUTES_MIN), String(LABEL_CACHE_MINUTES_MAX)];
const FONT_SIZE_RANGE = [String(FONT_SIZE_MIN), String(FONT_SIZE_MAX)];
// Color shown when "Default" is unticked: the base stylesheet's color (label row: white).
const COLOR_STARTS = {
  labelsBackground: "#ffffff",
  labelBackground: "#9b9de2",
  labelColor: "#ffffff",
  activeLabelBackground: "#838383",
  activeLabelColor: "#ffffff",
};
const COLOR_KEYS = Object.keys(COLOR_STARTS);
const BASE_CSS_URL = "/src/content/labels.css";
const FONT_TEST_TEXT = "mmmmmmmmmmlli WW 한글 かな";

let baseCss = "";
let previewStyle = null;

// Last successfully saved (or loaded) settings.
let saved = { ...DEFAULT_SETTINGS };
// Saves run one after another so a later change never loses an earlier one.
let saveQueue = Promise.resolve();

const $ = (id) => document.getElementById(id);

// Text comes from _locales via browser.i18n (Thunderbird UI language, English fallback).
// If a message is missing, the English text already in the HTML stays.
function msg(key, substitutions) {
  return browser.i18n.getMessage(key, substitutions) || "";
}

function localize() {
  document.documentElement.lang = browser.i18n.getUILanguage();
  for (const element of document.querySelectorAll("[data-i18n]")) {
    const text = msg(element.dataset.i18n);
    if (text) {
      element.textContent = text;
    }
  }
  const desc = msg("labelCacheMinutesDesc", [
    ...MINUTES_RANGE,
    String(DEFAULT_SETTINGS.labelCacheMinutes),
  ]);
  if (desc) {
    $("labelCacheMinutes-desc").textContent = desc;
  }
  const sizeDesc = msg("fontSizeDesc", FONT_SIZE_RANGE);
  if (sizeDesc) {
    $("fontSize-desc").textContent = sizeDesc;
  }
  const cssDesc = msg("customCssDesc", [String(CUSTOM_CSS_MAX_LENGTH)]);
  if (cssDesc) {
    $("customCss-desc").textContent = cssDesc;
  }
}

function render(settings) {
  for (const key of CHECKBOX_KEYS) {
    $(key).checked = settings[key];
  }
  $("labelCacheMinutes").value = String(settings.labelCacheMinutes);
  showMinutesError(false);
  for (const key of COLOR_KEYS) {
    const isDefault = settings[key] === null;
    $(`${key}-default`).checked = isDefault;
    $(key).disabled = isDefault;
    $(key).value = settings[key] ?? COLOR_STARTS[key];
  }
  $("fontFamily").value = settings.fontFamily ?? "";
  $("fontSize").value = settings.fontSize === null ? "" : String(settings.fontSize);
  $("customCss").value = settings.customCss;
  for (const id of ["fontFamily", "fontSize", "customCss"]) {
    showError(id, "");
  }
  renderAppearance(settings);
}

/** Read-only CSS, the custom-CSS notice and the preview follow the saved settings. */
function renderAppearance(settings) {
  const generated = buildAppearanceCss({ ...settings, customCss: "" });
  $("appliedCss").value = [baseCss.trim(), generated].filter(Boolean).join("\n\n");
  $("customCss-notice").hidden = settings.customCss === "";
  if (previewStyle) {
    previewStyle.textContent = `${baseCss}\n${buildAppearanceCss(settings)}`;
  }
}

function showError(id, text) {
  $(`${id}-error`).textContent = text;
  $(id).setAttribute("aria-invalid", text ? "true" : "false");
}

function showMinutesError(show) {
  $("labelCacheMinutes-error").textContent = show
    ? msg("labelCacheMinutesError", MINUTES_RANGE) ||
      `Enter a whole number from ${MINUTES_RANGE[0]} to ${MINUTES_RANGE[1]}. (Not saved)`
    : "";
  $("labelCacheMinutes").setAttribute("aria-invalid", show ? "true" : "false");
}

function enqueueSave(update) {
  saveQueue = saveQueue
    .then(async () => {
      const next = { ...saved, ...update };
      await browser.storage.local.set({ [SETTINGS_KEY]: next });
      saved = next;
      renderAppearance(saved);
    })
    .catch((error) => {
      console.error("Label Chips: failed to save settings", error);
    });
  return saveQueue;
}

/**
 * True if the font changes the measured width against at least one generic family,
 * i.e. it is installed (document.fonts.check() is always true for system fonts).
 */
function isFontInstalled(name) {
  const context = document.createElement("canvas").getContext("2d");
  const width = (font) => {
    context.font = font;
    return context.measureText(FONT_TEST_TEXT).width;
  };
  return ["monospace", "serif", "sans-serif"].some(
    (generic) => width(`72px "${name}", ${generic}`) !== width(`72px ${generic}`),
  );
}

function setupPreview() {
  const root = $("preview").attachShadow({ mode: "open" });
  previewStyle = document.createElement("style");
  const row = document.createElement("div");
  row.className = "lc-labels";
  for (const [path, active] of [["INBOX", true], ["Work", false], ["Projects/Alpha", false]]) {
    const chip = document.createElement("span");
    chip.className = active ? "lc-label lc-label-active" : "lc-label";
    chip.textContent = path;
    row.append(chip);
  }
  root.append(previewStyle, row);
}

function showMode(advanced) {
  $("panel-general").hidden = advanced;
  $("panel-advanced").hidden = !advanced;
  $("mode-general").setAttribute("aria-pressed", String(!advanced));
  $("mode-advanced").setAttribute("aria-pressed", String(advanced));
}

function initAppearance() {
  setupPreview();
  $("mode-general").addEventListener("click", () => showMode(false));
  $("mode-advanced").addEventListener("click", () => showMode(true));

  for (const key of COLOR_KEYS) {
    $(`${key}-default`).addEventListener("change", (event) => {
      const isDefault = event.target.checked;
      $(key).disabled = isDefault;
      enqueueSave({ [key]: isDefault ? null : $(key).value });
    });
    $(key).addEventListener("change", (event) => {
      enqueueSave({ [key]: event.target.value });
    });
  }

  $("fontFamily").addEventListener("change", (event) => {
    const name = event.target.value.trim();
    if (name === "") {
      showError("fontFamily", "");
      enqueueSave({ fontFamily: null });
    } else if (!isValidFontFamily(name)) {
      showError("fontFamily", msg("fontFamilyFormatError") || "Use letters, digits, spaces, _ . - only. (Not saved)");
    } else if (!isFontInstalled(name)) {
      showError("fontFamily", msg("fontFamilyMissingError") || "This font is not installed. (Not saved)");
    } else {
      showError("fontFamily", "");
      enqueueSave({ fontFamily: name });
    }
  });

  $("fontSize").addEventListener("change", (event) => {
    const value = parseFontSize(event.target.value);
    if (value === undefined) {
      showError(
        "fontSize",
        msg("fontSizeError", FONT_SIZE_RANGE) ||
          `Enter a whole number from ${FONT_SIZE_RANGE[0]} to ${FONT_SIZE_RANGE[1]}, or leave it empty. (Not saved)`,
      );
      return;
    }
    showError("fontSize", "");
    enqueueSave({ fontSize: value });
  });

  $("customCss").addEventListener("change", (event) => {
    const error = customCssError(event.target.value);
    if (error === "length") {
      showError(
        "customCss",
        msg("customCssLengthError", [String(CUSTOM_CSS_MAX_LENGTH)]) ||
          `Up to ${CUSTOM_CSS_MAX_LENGTH} characters. (Not saved)`,
      );
    } else if (error !== null) {
      showError(
        "customCss",
        msg("customCssForbiddenError") || "url(, @import, image(, image-set(, src( and backslashes are not allowed. (Not saved)",
      );
    } else {
      showError("customCss", "");
      enqueueSave({ customCss: event.target.value });
    }
  });
}

async function loadBaseCss() {
  try {
    baseCss = await (await fetch(BASE_CSS_URL)).text();
  } catch (error) {
    console.error("Label Chips: failed to read the base stylesheet", error);
  }
}

async function load() {
  try {
    const stored = await browser.storage.local.get(SETTINGS_KEY);
    saved = normalizeSettings(stored?.[SETTINGS_KEY]);
  } catch (error) {
    console.error("Label Chips: failed to load settings", error);
    saved = { ...DEFAULT_SETTINGS };
  }
  render(saved);
}

function init() {
  localize();

  for (const key of CHECKBOX_KEYS) {
    $(key).addEventListener("change", (event) => {
      enqueueSave({ [key]: event.target.checked });
    });
  }

  $("labelCacheMinutes").addEventListener("change", (event) => {
    const value = parseLabelCacheMinutes(event.target.value);
    if (value === null) {
      showMinutesError(true);
      return;
    }
    showMinutesError(false);
    enqueueSave({ labelCacheMinutes: value });
  });

  initAppearance();

  $("reset").addEventListener("click", () => {
    render(DEFAULT_SETTINGS);
    enqueueSave({ ...DEFAULT_SETTINGS });
  });

  loadBaseCss().then(load);
}

init();
