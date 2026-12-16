// User settings: defaults and validation (spec 17.1, 17.3).
// Shared by the background page and the options page.

export const SETTINGS_KEY = "settings";

export const LABEL_CACHE_MINUTES_MIN = 1;
export const LABEL_CACHE_MINUTES_MAX = 1440;

export const FONT_SIZE_MIN = 8;
export const FONT_SIZE_MAX = 32;
export const FONT_FAMILY_MAX_LENGTH = 100;
export const CUSTOM_CSS_MAX_LENGTH = 10000;
// Tokens that could make the message document fetch something, or hide such a token (spec 17.3).
export const CUSTOM_CSS_FORBIDDEN = Object.freeze(["url(", "@import", "image(", "image-set(", "src(", "\\"]);

export const DEFAULT_SETTINGS = Object.freeze({
  excludeArchives: true,
  excludeJunk: true,
  excludeTrash: true,
  labelCacheMinutes: 30,
  // Appearance: null / "" = not set, the base stylesheet applies (spec 17.1).
  labelsBackground: null,
  labelBackground: null,
  labelColor: null,
  activeLabelBackground: null,
  activeLabelColor: null,
  fontFamily: null,
  fontSize: null,
  customCss: "",
});

/** Settings whose change affects label search results (spec 17.4). */
export const SEARCH_SETTING_KEYS = Object.freeze([
  "excludeArchives",
  "excludeJunk",
  "excludeTrash",
  "labelCacheMinutes",
]);

const VALIDATORS = {
  excludeArchives: isBoolean,
  excludeJunk: isBoolean,
  excludeTrash: isBoolean,
  labelCacheMinutes: isValidLabelCacheMinutes,
  labelsBackground: isColorOrNull,
  labelBackground: isColorOrNull,
  labelColor: isColorOrNull,
  activeLabelBackground: isColorOrNull,
  activeLabelColor: isColorOrNull,
  fontFamily: (value) => value === null || isValidFontFamily(value),
  fontSize: (value) => value === null || isValidFontSize(value),
  customCss: (value) => customCssError(value) === null,
};

function isBoolean(value) {
  return typeof value === "boolean";
}

function isColorOrNull(value) {
  return value === null || (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value));
}

/** Font name syntax only; whether it is installed is checked on the options page. */
export function isValidFontFamily(value) {
  return (
    typeof value === "string" &&
    value.length <= FONT_FAMILY_MAX_LENGTH &&
    value === value.trim() &&
    /^[\p{L}\p{N} _.-]+$/u.test(value)
  );
}

export function isValidFontSize(value) {
  return Number.isInteger(value) && value >= FONT_SIZE_MIN && value <= FONT_SIZE_MAX;
}

/** null if `value` is an acceptable custom CSS, else "type", "length" or "forbidden". */
export function customCssError(value) {
  if (typeof value !== "string") {
    return "type";
  }
  if (value.length > CUSTOM_CSS_MAX_LENGTH) {
    return "length";
  }
  const lower = value.toLowerCase();
  return CUSTOM_CSS_FORBIDDEN.some((token) => lower.includes(token)) ? "forbidden" : null;
}

export function isValidLabelCacheMinutes(value) {
  return (
    Number.isInteger(value) &&
    value >= LABEL_CACHE_MINUTES_MIN &&
    value <= LABEL_CACHE_MINUTES_MAX
  );
}

/** Returns true if `value` is a valid value for the setting `key`. */
export function isValidSetting(key, value) {
  const validate = VALIDATORS[key];
  return validate !== undefined && validate(value);
}

/**
 * Validates a stored settings object item by item. Missing or invalid items
 * fall back to their defaults; unknown keys are dropped.
 */
export function normalizeSettings(raw) {
  const result = { ...DEFAULT_SETTINGS };
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return result;
  }
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (Object.hasOwn(raw, key) && isValidSetting(key, raw[key])) {
      result[key] = raw[key];
    }
  }
  return result;
}

/** Parses an integer input in [min, max]; null if not a plain integer in range. */
function parseIntegerInRange(text, min, max) {
  const trimmed = String(text ?? "").trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  return value >= min && value <= max ? value : null;
}

/** Font size input: "" -> null (default), otherwise integer in range or undefined if invalid. */
export function parseFontSize(text) {
  if (String(text ?? "").trim() === "") {
    return null;
  }
  return parseIntegerInRange(text, FONT_SIZE_MIN, FONT_SIZE_MAX) ?? undefined;
}

const DEFAULT_ACTIVE_BACKGROUND = "rgb(131, 131, 131)";
const DEFAULT_FONT_STACK = '"Open Sans", system-ui, sans-serif';

function rule(selector, declarations) {
  const body = declarations.filter(Boolean).join(" ");
  return body ? `${selector} { ${body} }` : "";
}

/**
 * Appearance CSS layered over the base stylesheet (spec 11): generated rules,
 * then the user's custom CSS. "" when nothing is set.
 */
export function buildAppearanceCss(settings) {
  const s = settings;
  // A generated .lc-label background would override the base active background, so restate it.
  const activeBackground =
    s.activeLabelBackground ?? (s.labelBackground !== null ? DEFAULT_ACTIVE_BACKGROUND : null);
  const parts = [
    rule(".lc-labels", [s.labelsBackground !== null && `background-color: ${s.labelsBackground};`]),
    rule(".lc-label", [
      s.labelBackground !== null && `background: ${s.labelBackground};`,
      s.labelColor !== null && `color: ${s.labelColor};`,
      s.fontFamily !== null && `font-family: "${s.fontFamily}", ${DEFAULT_FONT_STACK};`,
      s.fontSize !== null && `font-size: ${s.fontSize}px;`,
    ]),
    rule(".lc-label-active", [
      activeBackground !== null && `background: ${activeBackground};`,
      s.activeLabelColor !== null && `color: ${s.activeLabelColor};`,
    ]),
    s.customCss,
  ];
  return parts.filter(Boolean).join("\n");
}

/**
 * Parses the text of the cache-minutes input. Returns the integer, or null if
 * the text is not a plain integer within range.
 */
export function parseLabelCacheMinutes(text) {
  return parseIntegerInRange(text, LABEL_CACHE_MINUTES_MIN, LABEL_CACHE_MINUTES_MAX);
}
