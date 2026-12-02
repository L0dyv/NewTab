/**
 * Content script: Google Web Search results -> custom engine quick search.
 *
 * Test hook:
 * - In Node tests, set `globalThis.__QTN_TEST__ = true` before importing this file.
 * - Helpers are exposed as `globalThis.__QTN_googleToKagi`.
 */

const STORAGE_KEY_ENGINES = "searchEngines";
const STORAGE_KEY_CURRENT_ENGINE = "currentSearchEngine";
const STORAGE_KEY_TOOLBAR_ENABLED = "googleSearchToolbarEnabled";
const GOOGLE_QUERY_FIELD_SELECTOR = 'input[name="q"], textarea[name="q"]';
const SEARCH_ROW_CONTROL_SELECTOR = 'button, input[type="submit"], [role="button"]';

const KAGI_SEARCH_BASE = "https://kagi.com/search?q=";
const KAGI_ASSISTANT_BASE = "https://kagi.com/assistant";

const TOOLBAR_ID = "qtn-engine-toolbar";
const ENGINE_SELECT_ID = "qtn-engine-select";
const ENGINE_BUTTON_ID = "qtn-engine-button";
const ENGINE_STYLE_ID = "qtn-engine-style";
const DISABLED_CLASS = "qtn-engine--disabled";
const DARK_THEME_CLASS = "qtn-engine--dark";
const TOOLBAR_MARGIN = 10;
const MIN_VIEWPORT_EDGE = 4;

// Curated official Google Search domain suffixes (from google.com/supported_domains).
const GOOGLE_SEARCH_DOMAIN_SUFFIXES = new Set(
  [
    "com",
    "ad", "ae", "com.af", "com.ag", "com.ai", "al", "am", "co.ao", "com.ar", "as", "at", "com.au", "az",
    "ba", "com.bd", "be", "bf", "bg", "com.bh", "bi", "bj", "com.bn", "com.bo", "com.br", "bs", "bt", "co.bw", "by", "com.bz",
    "ca", "cd", "cf", "cg", "ch", "ci", "co.ck", "cl", "cm", "cn", "com.co", "co.cr", "com.cu", "cv", "com.cy", "cz",
    "de", "dj", "dk", "dm", "com.do", "dz", "com.ec", "ee", "com.eg", "es", "com.et", "fi", "com.fj", "fm", "fr",
    "ga", "ge", "gg", "com.gh", "com.gi", "gl", "gm", "gr", "com.gt", "gy", "com.hk", "hn", "hr", "ht", "hu", "co.id", "ie", "co.il", "im", "co.in", "iq", "is", "it",
    "je", "com.jm", "jo", "co.jp", "co.ke", "com.kh", "ki", "kg", "co.kr", "com.kw", "kz", "la", "com.lb", "li", "lk", "co.ls", "lt", "lu", "lv", "com.ly", "co.ma", "md", "me", "mg", "mk", "ml", "com.mm", "mn", "com.mt", "mu", "mv", "mw", "com.mx", "com.my", "co.mz",
    "com.na", "com.ng", "com.ni", "ne", "nl", "no", "com.np", "nr", "nu", "co.nz", "com.om", "com.pa", "com.pe", "com.pg", "com.ph", "com.pk", "pl", "pn", "com.pr", "ps", "pt", "com.py", "com.qa", "ro", "ru", "rw",
    "com.sa", "com.sb", "sc", "se", "com.sg", "sh", "si", "sk", "com.sl", "sn", "so", "sm", "sr", "st", "com.sv", "com.tj", "co.th", "com.tr", "tt", "com.tw", "co.tz", "com.ua", "co.ug", "co.uk", "us", "com.uy", "co.uz", "com.vc", "co.ve", "co.vi", "com.vn", "vu", "co.za", "co.zm", "co.zw",
  ]
);

const FALLBACK_ENGINES = [
  { id: "google", name: "Google", url: "https://www.google.com/search?q=", isDefault: true, enabled: true },
  { id: "bing", name: "Bing", url: "https://www.bing.com/search?q=", enabled: true },
  { id: "duckduckgo", name: "DuckDuckGo", url: "https://duckduckgo.com/?q=", enabled: true },
  { id: "brave", name: "Brave", url: "https://search.brave.com/search?q=", enabled: true },
  { id: "kagi", name: "Kagi", url: "https://kagi.com/search?q=", enabled: true },
  { id: "kagi-assistant", name: "Kagi Assistant", url: "https://kagi.com/assistant", isAI: true, enabled: true },
];

const engineState = {
  engines: FALLBACK_ENGINES.map((engine) => ({ ...engine })),
  currentEngineId: "google",
  toolbarEnabled: false,
  settingsLoaded: false,
  keyVersions: {
    engines: 0,
    current: 0,
    enabled: 0,
  },
};

const runtimeState = {
  active: false,
  historyPatched: false,
  rafId: null,
  timerId: null,
  observer: null,
  resizeObserver: null,
  observedAnchor: null,
  onInput: null,
  onFocus: null,
  onPopState: null,
  onResize: null,
  onScroll: null,
};

let scheduleEnsure = () => {
  ensureEngineToolbar();
};

function resolveToolbarEnabled(rawValue) {
  return rawValue !== false;
}

function isGoogleLikeHostname(hostname) {
  if (typeof hostname !== "string" || hostname.length === 0) return false;
  const trimmed = hostname.trim().toLowerCase();
  if (!trimmed || trimmed.endsWith(".") || trimmed.includes("..")) return false;

  const withoutWww = trimmed.startsWith("www.") ? trimmed.slice(4) : trimmed;
  if (!withoutWww.startsWith("google.")) return false;

  const suffix = withoutWww.slice("google.".length);
  return GOOGLE_SEARCH_DOMAIN_SUFFIXES.has(suffix);
}

function getQueryFromUrl(urlString) {
  try {
    const url = new URL(urlString);
    const query = url.searchParams.get("q");
    const trimmed = (query ?? "").trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

function isGoogleSearchLikeUrl(urlString) {
  try {
    const url = new URL(urlString);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    if (!isGoogleLikeHostname(url.hostname)) return false;
    if (url.pathname !== "/search") return false;
    return getQueryFromUrl(urlString) !== null;
  } catch {
    return false;
  }
}

function buildKagiSearchUrl(query) {
  return `${KAGI_SEARCH_BASE}${encodeURIComponent(query)}`;
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function hasChromeStorageSync() {
  try {
    return typeof chrome !== "undefined" && !!chrome.storage?.sync;
  } catch {
    return false;
  }
}

function storageGet(keys) {
  return new Promise((resolve) => {
    if (!hasChromeStorageSync()) {
      resolve({});
      return;
    }

    try {
      chrome.storage.sync.get(keys, (items) => {
        resolve(items ?? {});
      });
    } catch {
      resolve({});
    }
  });
}

function storageSet(values) {
  return new Promise((resolve) => {
    if (!hasChromeStorageSync()) {
      resolve();
      return;
    }

    try {
      chrome.storage.sync.set(values, () => {
        resolve();
      });
    } catch {
      resolve();
    }
  });
}

function ensureProtocol(urlString) {
  if (!isNonEmptyString(urlString)) return "";
  const trimmed = urlString.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function normalizeEngines(rawEngines) {
  const source = Array.isArray(rawEngines) && rawEngines.length > 0 ? rawEngines : FALLBACK_ENGINES;
  const normalized = [];

  for (const raw of source) {
    if (!raw || typeof raw !== "object") continue;

    const id = isNonEmptyString(raw.id) ? raw.id.trim() : "";
    const name = isNonEmptyString(raw.name) ? raw.name.trim() : "";
    const url = isNonEmptyString(raw.url) ? raw.url.trim() : "";
    if (!id || !name || !url) continue;

    normalized.push({
      id,
      name,
      url,
      enabled: raw.enabled !== false,
      isDefault: raw.isDefault === true,
      isAI: raw.isAI === true || id === "kagi-assistant",
    });
  }

  if (normalized.length === 0) {
    return FALLBACK_ENGINES.map((engine) => ({ ...engine }));
  }

  if (!normalized.some((engine) => engine.isDefault)) {
    const google = normalized.find((engine) => engine.id === "google");
    if (google) google.isDefault = true;
    else normalized[0].isDefault = true;
  }

  return normalized;
}

function getEnabledEngines(engines) {
  return (Array.isArray(engines) ? engines : []).filter((engine) => engine.enabled !== false);
}

function pickCurrentEngineId(engines, requestedId) {
  const enabled = getEnabledEngines(engines);
  if (enabled.length === 0) return "google";

  const requested = isNonEmptyString(requestedId) ? requestedId.trim() : "";
  if (requested && enabled.some((engine) => engine.id === requested)) return requested;

  const defaultEngine = enabled.find((engine) => engine.isDefault) ?? enabled[0];
  return defaultEngine?.id ?? "google";
}

function buildEngineSearchUrl(engine, query) {
  if (!engine || typeof engine !== "object") return null;

  const trimmed = (query ?? "").trim();
  if (trimmed.length === 0) return null;

  const encodedQuery = encodeURIComponent(trimmed);
  if (engine.isAI === true || engine.id === "kagi-assistant") {
    const params = new URLSearchParams({
      q: trimmed,
      internet: "true",
    });
    return `${KAGI_ASSISTANT_BASE}?${params.toString()}`;
  }

  const template = ensureProtocol(engine.url);
  if (!template) return null;

  const merged = template.includes("%s")
    ? template.replace(/%s/g, encodedQuery)
    : `${template}${encodedQuery}`;

  try {
    return new URL(merged).toString();
  } catch {
    return null;
  }
}

function isOwnedToolbarNode(node) {
  if (!node) return false;
  const element = node.nodeType === 1 ? node : node.parentElement;
  if (!element) return false;
  if (element.id === TOOLBAR_ID || element.id === ENGINE_STYLE_ID) return true;
  return typeof element.closest === "function" && !!element.closest(`#${TOOLBAR_ID}`);
}

function isOwnedMutationRecord(record) {
  if (!record) return true;
  if (isOwnedToolbarNode(record.target)) return true;

  const added = Array.from(record.addedNodes ?? []);
  const removed = Array.from(record.removedNodes ?? []);
  if (added.length === 0 && removed.length === 0) return false;

  return [...added, ...removed].every((node) => isOwnedToolbarNode(node));
}

function isElementVisible(element) {
  if (!element || !(element instanceof Element)) return false;
  if (element.isConnected === false) return false;

  const style = window.getComputedStyle(element);
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    style.visibility === "collapse" ||
    Number(style.opacity) === 0
  ) {
    return false;
  }

  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function findVisibleSearchInput() {
  const inputs = Array.from(document.querySelectorAll(GOOGLE_QUERY_FIELD_SELECTOR));
  if (inputs.length === 0) return null;
  return inputs.find((input) => isElementVisible(input)) ?? null;
}

function rectsOverlapVertically(a, b, tolerance = 12) {
  return a.bottom >= b.top - tolerance && a.top <= b.bottom + tolerance;
}

function computeSearchBarRowBounds(inputRect, containerRects, controlRects, viewportWidth, isRtl = false) {
  if (!inputRect || inputRect.width <= 0 || inputRect.height <= 0) return null;

  const maxRowHeight = Math.max(inputRect.height * 2.8, 72);
  const minRowHeight = inputRect.height * 0.8;
  const maxContainerWidth = Math.min(
    Math.max(inputRect.width + 260, 760),
    viewportWidth > 0 ? viewportWidth * 0.85 : Number.POSITIVE_INFINITY
  );

  let left = inputRect.left;
  let right = inputRect.right;
  let top = inputRect.top;
  let bottom = inputRect.bottom;
  let bestContainerSpan = -1;

  for (const rect of containerRects) {
    if (!rect || rect.width <= 0 || rect.height <= 0) continue;
    const enclosesInputX = rect.left <= inputRect.left + 2 && rect.right >= inputRect.right - 2;
    const enclosesInputY = rect.top <= inputRect.top + 4 && rect.bottom >= inputRect.bottom - 4;
    const singleRowHeight = rect.height >= minRowHeight && rect.height <= maxRowHeight;
    const widthOk = rect.width <= maxContainerWidth;

    if (enclosesInputX && enclosesInputY && singleRowHeight && widthOk) {
      const span = rect.right - rect.left;
      if (span > bestContainerSpan) {
        bestContainerSpan = span;
        left = rect.left;
        right = rect.right;
        top = rect.top;
        bottom = rect.bottom;
      }
    }
  }

  const minControlLeft = isRtl ? inputRect.left - 260 : inputRect.left - 80;
  const maxControlRight = isRtl ? inputRect.right + 80 : inputRect.right + 260;

  for (const ctrlRect of controlRects) {
    if (!ctrlRect || ctrlRect.width <= 0 || ctrlRect.height <= 0) continue;
    if (ctrlRect.height > maxRowHeight) continue;
    if (!rectsOverlapVertically(ctrlRect, inputRect, 12)) continue;
    if (ctrlRect.left < minControlLeft || ctrlRect.right > maxControlRight) continue;

    left = Math.min(left, ctrlRect.left);
    right = Math.max(right, ctrlRect.right);
    top = Math.min(top, ctrlRect.top);
    bottom = Math.max(bottom, ctrlRect.bottom);
  }

  return {
    left,
    right,
    top,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

function findToolbarAnchor() {
  const input = findVisibleSearchInput();
  if (!input) return null;

  const inputRect = input.getBoundingClientRect();
  const scope = input.closest("form") ?? input.closest('[role="search"]') ?? input.parentElement;

  const candidateSet = new Set();
  const explicitCandidates = [
    input.closest('[role="combobox"]'),
    input.closest('[role="search"]'),
    input.closest("form"),
  ];
  for (const el of explicitCandidates) {
    if (el && el !== document.body && el !== document.documentElement) {
      candidateSet.add(el);
    }
  }

  let cursor = input.parentElement;
  for (let depth = 0; depth < 6 && cursor && cursor !== document.body && cursor !== document.documentElement; depth += 1) {
    candidateSet.add(cursor);
    if (cursor === scope) break;
    cursor = cursor.parentElement;
  }

  const containerRects = [];
  let themeAnchor = input;
  let widestSpan = -1;

  for (const element of candidateSet) {
    if (!isElementVisible(element)) continue;
    const rect = element.getBoundingClientRect();
    containerRects.push(rect);
    const maxRowHeight = Math.max(inputRect.height * 2.8, 72);
    if (
      rect.height >= inputRect.height * 0.8 &&
      rect.height <= maxRowHeight &&
      rect.width <= Math.min(Math.max(inputRect.width + 260, 760), window.innerWidth * 0.85) &&
      rect.width > widestSpan
    ) {
      widestSpan = rect.width;
      themeAnchor = element;
    }
  }

  const controlRects = [];
  if (scope && typeof scope.querySelectorAll === "function") {
    const controls = Array.from(scope.querySelectorAll(SEARCH_ROW_CONTROL_SELECTOR));
    for (const control of controls) {
      if (isOwnedToolbarNode(control)) continue;
      if (!isElementVisible(control)) continue;
      controlRects.push(control.getBoundingClientRect());
    }
  }

  const direction = window.getComputedStyle(themeAnchor).direction || window.getComputedStyle(document.documentElement).direction;
  const isRtl = direction === "rtl";

  const bounds = computeSearchBarRowBounds(inputRect, containerRects, controlRects, window.innerWidth, isRtl);
  if (!bounds) return null;

  return {
    element: themeAnchor,
    bounds,
    isRtl,
  };
}

function computeToolbarPlacement(anchorRect, toolbarSize, viewport, options = {}) {
  const margin = options.margin ?? TOOLBAR_MARGIN;
  const minEdge = options.minEdge ?? MIN_VIEWPORT_EDGE;
  const isRtl = options.isRtl === true;

  if (!anchorRect || !toolbarSize || !viewport) {
    return { visible: false, left: 0, top: 0 };
  }

  if (
    anchorRect.width <= 0 ||
    anchorRect.height <= 0 ||
    toolbarSize.width <= 0 ||
    toolbarSize.height <= 0 ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return { visible: false, left: 0, top: 0 };
  }

  // Hide when the search row itself leaves the viewport; never clamp offscreen anchors into view.
  if (
    anchorRect.bottom <= minEdge ||
    anchorRect.top >= viewport.height - minEdge ||
    anchorRect.right <= minEdge ||
    anchorRect.left >= viewport.width - minEdge
  ) {
    return { visible: false, left: 0, top: 0 };
  }

  const top = anchorRect.top + (anchorRect.height - toolbarSize.height) / 2;
  if (top < minEdge || top + toolbarSize.height > viewport.height - minEdge) {
    return { visible: false, left: 0, top: 0 };
  }

  const left = isRtl
    ? anchorRect.left - margin - toolbarSize.width
    : anchorRect.right + margin;

  // Never shift the toolbar back over the search bar when viewport space is insufficient.
  if (left < margin || left + toolbarSize.width > viewport.width - margin) {
    return { visible: false, left: 0, top: 0 };
  }

  return {
    visible: true,
    left: Math.round(left),
    top: Math.round(top),
  };
}

function parseColorChannels(colorText) {
  if (!isNonEmptyString(colorText)) return null;
  const match = colorText.match(/rgba?\(([^)]+)\)/i);
  if (!match) return null;

  const parts = match[1]
    .split(/[,\s/]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 3) return null;

  const rgb = parts.slice(0, 3).map((part) => Number(part));
  if (rgb.some((value) => Number.isNaN(value))) return null;
  const alpha = parts[3] === undefined ? 1 : Number(parts[3]);
  if (Number.isNaN(alpha)) return null;

  return {
    r: Math.max(0, Math.min(255, rgb[0])),
    g: Math.max(0, Math.min(255, rgb[1])),
    b: Math.max(0, Math.min(255, rgb[2])),
    a: Math.max(0, Math.min(1, alpha)),
  };
}

function inferDarkFromColor(colorText) {
  const channels = parseColorChannels(colorText);
  if (!channels || channels.a < 0.06) return null;

  const luminance = (0.2126 * channels.r + 0.7152 * channels.g + 0.0722 * channels.b) / 255;
  return luminance < 0.5;
}

function readThemeSignalFromElement(element) {
  if (!element || !(element instanceof Element)) return null;
  const style = window.getComputedStyle(element);

  const byBackground = inferDarkFromColor(style.backgroundColor);
  if (byBackground !== null) return byBackground;

  const byTextColor = inferDarkFromColor(style.color);
  if (byTextColor !== null) return !byTextColor;

  return null;
}

function readExplicitThemeSignal() {
  const candidates = [
    document.documentElement?.getAttribute("data-theme"),
    document.body?.getAttribute("data-theme"),
    document.documentElement?.getAttribute("data-darkmode"),
    document.body?.getAttribute("data-darkmode"),
    document.documentElement?.getAttribute("color-scheme"),
    document.body?.getAttribute("color-scheme"),
  ];

  for (const raw of candidates) {
    if (!isNonEmptyString(raw)) continue;
    const value = raw.trim().toLowerCase();
    if (value === "1" || value === "true" || value.includes("dark")) return true;
    if (value === "0" || value === "false" || value.includes("light")) return false;
  }

  if (document.documentElement.classList.contains("dark") || document.body?.classList.contains("dark")) return true;
  if (document.documentElement.classList.contains("light") || document.body?.classList.contains("light")) return false;

  return null;
}

function inferGoogleSearchDarkTheme(anchorElement) {
  const explicit = readExplicitThemeSignal();
  if (explicit !== null) return explicit;

  const input = findVisibleSearchInput();
  const candidates = [
    anchorElement,
    input?.closest('[role="combobox"]'),
    input,
    input?.closest("form"),
    document.body,
    document.documentElement,
  ].filter(Boolean);

  for (const element of candidates) {
    const signal = readThemeSignalFromElement(element);
    if (signal !== null) return signal;
  }

  try {
    return !!window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
  } catch {
    return false;
  }
}

function syncToolbarTheme(toolbar, anchorElement) {
  if (!toolbar) return;
  const isDark = inferGoogleSearchDarkTheme(anchorElement);
  const currentlyDark = toolbar.classList.contains(DARK_THEME_CLASS);
  if (currentlyDark !== isDark) {
    toolbar.classList.toggle(DARK_THEME_CLASS, isDark);
  }
}

function getCurrentQuery() {
  // URL is the source of truth for Google search result pages.
  const fromUrl = getQueryFromUrl(location.href);
  if (fromUrl) return fromUrl;

  const input = findVisibleSearchInput();
  const value = typeof input?.value === "string" ? input.value.trim() : "";
  return value.length > 0 ? value : null;
}

function ensureStyle() {
  if (document.getElementById(ENGINE_STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = ENGINE_STYLE_ID;
  style.textContent = `
#${TOOLBAR_ID}{
  position:fixed;
  z-index:2147483647;
  display:inline-flex;
  align-items:center;
  gap:8px;
  pointer-events:none;
}
#${ENGINE_SELECT_ID}{
  height:36px;
  max-width:180px;
  padding:0 12px;
  border:1px solid rgba(60,64,67,.3);
  border-radius:18px;
  background:#fff;
  color:#202124;
  font:500 14px/1 Arial,sans-serif;
  box-shadow:0 1px 3px rgba(60,64,67,.2);
  pointer-events:auto;
}
#${ENGINE_BUTTON_ID}{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  min-width:80px;
  height:36px;
  padding:0 14px;
  border:1px solid rgba(60,64,67,.3);
  border-radius:18px;
  background:#fff;
  color:#1a73e8;
  font:500 14px/1 Arial,sans-serif;
  text-decoration:none;
  cursor:pointer;
  user-select:none;
  box-shadow:0 1px 3px rgba(60,64,67,.2);
  pointer-events:auto;
}
#${ENGINE_BUTTON_ID}:hover{background:rgba(60,64,67,.08);}
#${ENGINE_BUTTON_ID}:active{background:rgba(60,64,67,.12);}
#${ENGINE_BUTTON_ID}.${DISABLED_CLASS}{
  opacity:.5;
  cursor:not-allowed;
  pointer-events:none;
}
#${TOOLBAR_ID}.${DARK_THEME_CLASS} #${ENGINE_SELECT_ID}{
  background:#202124;
  color:#e8eaed;
  border-color:rgba(232,234,237,.25);
  box-shadow:0 1px 3px rgba(0,0,0,.45);
}
#${TOOLBAR_ID}.${DARK_THEME_CLASS} #${ENGINE_BUTTON_ID}{
  background:#202124;
  color:#8ab4f8;
  border-color:rgba(232,234,237,.25);
  box-shadow:0 1px 3px rgba(0,0,0,.45);
}
  `.trim();

  document.documentElement.appendChild(style);
}

function createToolbar() {
  const toolbar = document.createElement("div");
  toolbar.id = TOOLBAR_ID;
  toolbar.style.visibility = "hidden";

  const select = document.createElement("select");
  select.id = ENGINE_SELECT_ID;
  select.setAttribute("aria-label", "Search engine");
  select.addEventListener("change", async (event) => {
    const next = String(event.target?.value ?? "");
    if (!next) return;

    const picked = pickCurrentEngineId(engineState.engines, next);
    if (picked === engineState.currentEngineId) return;

    engineState.currentEngineId = picked;
    engineState.keyVersions.current += 1;
    await storageSet({ [STORAGE_KEY_CURRENT_ENGINE]: picked });
    scheduleEnsure();
  });

  const button = document.createElement("a");
  button.id = ENGINE_BUTTON_ID;
  button.textContent = "Search";
  button.setAttribute("target", "_blank");
  button.setAttribute("rel", "noopener noreferrer");
  button.addEventListener("click", (event) => {
    if (button.classList.contains(DISABLED_CLASS)) {
      event.preventDefault();
    }
  });

  toolbar.appendChild(select);
  toolbar.appendChild(button);
  return toolbar;
}

function getOrCreateToolbar() {
  return document.getElementById(TOOLBAR_ID) ?? createToolbar();
}

function removeToolbar(removeStyle = false) {
  if (typeof document === "undefined") return;
  document.getElementById(TOOLBAR_ID)?.remove?.();
  if (removeStyle) {
    document.getElementById(ENGINE_STYLE_ID)?.remove?.();
  }
}

function hideToolbar(toolbar) {
  if (!toolbar) return;
  if (toolbar.style.visibility !== "hidden") {
    toolbar.style.visibility = "hidden";
  }
  if (toolbar.getAttribute("aria-hidden") !== "true") {
    toolbar.setAttribute("aria-hidden", "true");
  }
}

function placeToolbar(toolbar, anchor) {
  if (!toolbar || !anchor || !anchor.bounds) {
    hideToolbar(toolbar);
    return;
  }

  if (!toolbar.isConnected && document.body) {
    toolbar.style.visibility = "hidden";
    document.body.appendChild(toolbar);
  }

  const toolbarRect = toolbar.getBoundingClientRect();
  const toolbarSize = {
    width: toolbarRect.width,
    height: toolbarRect.height,
  };
  const viewport = {
    width: window.innerWidth,
    height: window.innerHeight,
  };

  const placement = computeToolbarPlacement(anchor.bounds, toolbarSize, viewport, {
    margin: TOOLBAR_MARGIN,
    minEdge: MIN_VIEWPORT_EDGE,
    isRtl: anchor.isRtl,
  });

  if (!placement.visible) {
    hideToolbar(toolbar);
    return;
  }

  const nextLeft = `${placement.left}px`;
  const nextTop = `${placement.top}px`;
  if (toolbar.style.left !== nextLeft) {
    toolbar.style.left = nextLeft;
  }
  if (toolbar.style.top !== nextTop) {
    toolbar.style.top = nextTop;
  }
  if (toolbar.hasAttribute("aria-hidden")) {
    toolbar.removeAttribute("aria-hidden");
  }
  if (toolbar.style.visibility !== "visible") {
    toolbar.style.visibility = "visible";
  }
}

function renderEngineSelect(toolbar) {
  const select = toolbar.querySelector(`#${ENGINE_SELECT_ID}`);
  if (!(select instanceof HTMLSelectElement)) return null;

  const enabled = getEnabledEngines(engineState.engines);
  const engines = enabled.length > 0 ? enabled : getEnabledEngines(FALLBACK_ENGINES);
  if (engines.length === 0) return null;

  const selectedId = pickCurrentEngineId(engines, engineState.currentEngineId);
  const signature = engines.map((engine) => `${engine.id}:${engine.name}`).join("|");
  const isFocused = document.activeElement === select;

  if (!isFocused && select.dataset.signature !== signature) {
    select.textContent = "";
    for (const engine of engines) {
      const option = document.createElement("option");
      option.value = engine.id;
      option.textContent = engine.name;
      select.appendChild(option);
    }
    select.dataset.signature = signature;
  }

  if (!isFocused && select.value !== selectedId) {
    select.value = selectedId;
  }

  const effectiveId = isFocused && isNonEmptyString(select.value) ? select.value : selectedId;
  const selectedEngine = engines.find((engine) => engine.id === effectiveId) ?? engines[0];
  if (!isFocused) {
    engineState.currentEngineId = selectedEngine.id;
  }
  return selectedEngine;
}

function setAttributeIfChanged(element, name, value) {
  if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}

function removeAttributeIfPresent(element, name) {
  if (element.hasAttribute(name)) {
    element.removeAttribute(name);
  }
}

function updateToolbarButton(toolbar, selectedEngine) {
  const button = toolbar.querySelector(`#${ENGINE_BUTTON_ID}`);
  if (!button) return;

  const query = getCurrentQuery();
  const targetUrl = selectedEngine ? buildEngineSearchUrl(selectedEngine, query ?? "") : null;
  const nextLabel = selectedEngine ? `To ${selectedEngine.name}` : "Search";

  if (button.textContent !== nextLabel) {
    button.textContent = nextLabel;
  }

  if (targetUrl) {
    if (button.classList.contains(DISABLED_CLASS)) {
      button.classList.remove(DISABLED_CLASS);
    }
    removeAttributeIfPresent(button, "aria-disabled");
    setAttributeIfChanged(button, "href", targetUrl);
    setAttributeIfChanged(button, "title", `Search "${query}" with ${selectedEngine.name}`);
  } else {
    if (!button.classList.contains(DISABLED_CLASS)) {
      button.classList.add(DISABLED_CLASS);
    }
    setAttributeIfChanged(button, "aria-disabled", "true");
    removeAttributeIfPresent(button, "href");
    setAttributeIfChanged(button, "title", "No search query found");
  }
}

function observeAnchorResize(anchorElement) {
  if (typeof ResizeObserver === "undefined") return;
  if (!runtimeState.resizeObserver) {
    runtimeState.resizeObserver = new ResizeObserver(() => {
      scheduleEnsure();
    });
  }
  if (runtimeState.observedAnchor === anchorElement) return;

  runtimeState.resizeObserver.disconnect();
  runtimeState.observedAnchor = anchorElement;
  if (anchorElement) {
    runtimeState.resizeObserver.observe(anchorElement);
  }
}

function ensureEngineToolbar() {
  if (!engineState.settingsLoaded || !engineState.toolbarEnabled) {
    removeToolbar(true);
    return;
  }

  if (!isGoogleSearchLikeUrl(location.href)) {
    removeToolbar(false);
    observeAnchorResize(null);
    return;
  }

  const anchor = findToolbarAnchor();
  if (!anchor) {
    removeToolbar(false);
    observeAnchorResize(null);
    return;
  }

  if (!document.body) return;

  ensureStyle();

  const toolbar = getOrCreateToolbar();
  if (!toolbar.isConnected) {
    toolbar.style.visibility = "hidden";
    document.body.appendChild(toolbar);
  }

  syncToolbarTheme(toolbar, anchor.element);

  const selectedEngine = renderEngineSelect(toolbar);
  updateToolbarButton(toolbar, selectedEngine);
  placeToolbar(toolbar, anchor);
  observeAnchorResize(anchor.element);
}

function cancelScheduledEnsure() {
  if (runtimeState.rafId !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(runtimeState.rafId);
  }
  runtimeState.rafId = null;

  if (runtimeState.timerId !== null) {
    clearTimeout(runtimeState.timerId);
  }
  runtimeState.timerId = null;
}

function patchHistoryOnce() {
  if (runtimeState.historyPatched || typeof history === "undefined") return;
  runtimeState.historyPatched = true;

  const { pushState, replaceState } = history;
  history.pushState = function (...args) {
    const result = pushState.apply(this, args);
    if (runtimeState.active) scheduleEnsure();
    return result;
  };
  history.replaceState = function (...args) {
    const result = replaceState.apply(this, args);
    if (runtimeState.active) scheduleEnsure();
    return result;
  };
}

function activateToolbarRuntime() {
  if (!engineState.settingsLoaded || !engineState.toolbarEnabled) return;

  if (runtimeState.active) {
    if (typeof document !== "undefined") scheduleEnsure();
    return;
  }

  runtimeState.active = true;
  if (typeof window === "undefined" || typeof document === "undefined") return;

  patchHistoryOnce();

  if (typeof MutationObserver !== "undefined" && document.documentElement) {
    runtimeState.observer = new MutationObserver((records) => {
      if (!runtimeState.active) return;
      if (records.every((record) => isOwnedMutationRecord(record))) return;
      scheduleEnsure();
    });
    runtimeState.observer.observe(document.documentElement, { subtree: true, childList: true });
  }

  runtimeState.onInput = (event) => {
    const target = event.target;
    if (
      (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
      target.name === "q"
    ) {
      scheduleEnsure();
    }
  };
  runtimeState.onFocus = () => {
    void loadEngineStateFromStorage();
  };
  runtimeState.onPopState = () => scheduleEnsure();
  runtimeState.onResize = () => scheduleEnsure();
  runtimeState.onScroll = () => scheduleEnsure();

  document.addEventListener("input", runtimeState.onInput, true);
  window.addEventListener("focus", runtimeState.onFocus);
  window.addEventListener("popstate", runtimeState.onPopState);
  window.addEventListener("resize", runtimeState.onResize);
  window.addEventListener("scroll", runtimeState.onScroll, true);

  ensureEngineToolbar();
}

function deactivateToolbarRuntime() {
  cancelScheduledEnsure();
  runtimeState.active = false;

  if (runtimeState.observer) {
    runtimeState.observer.disconnect();
    runtimeState.observer = null;
  }

  if (runtimeState.resizeObserver) {
    runtimeState.resizeObserver.disconnect();
    runtimeState.resizeObserver = null;
    runtimeState.observedAnchor = null;
  }

  if (runtimeState.onInput) {
    document.removeEventListener("input", runtimeState.onInput, true);
    runtimeState.onInput = null;
  }
  if (runtimeState.onFocus) {
    window.removeEventListener("focus", runtimeState.onFocus);
    runtimeState.onFocus = null;
  }
  if (runtimeState.onPopState) {
    window.removeEventListener("popstate", runtimeState.onPopState);
    runtimeState.onPopState = null;
  }
  if (runtimeState.onResize) {
    window.removeEventListener("resize", runtimeState.onResize);
    runtimeState.onResize = null;
  }
  if (runtimeState.onScroll) {
    window.removeEventListener("scroll", runtimeState.onScroll, true);
    runtimeState.onScroll = null;
  }

  removeToolbar(true);
}

function applyToolbarEnabledState(enabled) {
  engineState.toolbarEnabled = enabled;
  engineState.settingsLoaded = true;
  if (enabled) {
    activateToolbarRuntime();
  } else {
    deactivateToolbarRuntime();
  }
}

async function loadEngineStateFromStorage() {
  const startVersions = {
    engines: engineState.keyVersions.engines,
    current: engineState.keyVersions.current,
    enabled: engineState.keyVersions.enabled,
  };

  const snapshot = await storageGet([
    STORAGE_KEY_ENGINES,
    STORAGE_KEY_CURRENT_ENGINE,
    STORAGE_KEY_TOOLBAR_ENABLED,
  ]);

  if (engineState.keyVersions.engines === startVersions.engines) {
    engineState.engines = normalizeEngines(snapshot[STORAGE_KEY_ENGINES]);
  }
  if (engineState.keyVersions.current === startVersions.current) {
    const current = isNonEmptyString(snapshot[STORAGE_KEY_CURRENT_ENGINE])
      ? snapshot[STORAGE_KEY_CURRENT_ENGINE]
      : "";
    engineState.currentEngineId = pickCurrentEngineId(engineState.engines, current);
  } else {
    engineState.currentEngineId = pickCurrentEngineId(engineState.engines, engineState.currentEngineId);
  }

  const nextEnabled =
    engineState.keyVersions.enabled === startVersions.enabled
      ? resolveToolbarEnabled(snapshot[STORAGE_KEY_TOOLBAR_ENABLED])
      : engineState.toolbarEnabled;

  applyToolbarEnabledState(nextEnabled);
}

function handleStorageChanges(changes, areaName) {
  if (areaName !== "sync" || !changes) return;

  const enginesChanged = Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY_ENGINES);
  const currentChanged = Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY_CURRENT_ENGINE);
  const enabledChanged = Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY_TOOLBAR_ENABLED);

  if (!enginesChanged && !currentChanged && !enabledChanged) return;

  if (enginesChanged) {
    engineState.keyVersions.engines += 1;
    engineState.engines = normalizeEngines(changes[STORAGE_KEY_ENGINES]?.newValue);
  }
  if (currentChanged) {
    engineState.keyVersions.current += 1;
    const rawCurrent = changes[STORAGE_KEY_CURRENT_ENGINE]?.newValue;
    engineState.currentEngineId = pickCurrentEngineId(
      engineState.engines,
      isNonEmptyString(rawCurrent) ? rawCurrent : ""
    );
  } else if (enginesChanged) {
    engineState.currentEngineId = pickCurrentEngineId(engineState.engines, engineState.currentEngineId);
  }

  if (enabledChanged) {
    engineState.keyVersions.enabled += 1;
    applyToolbarEnabledState(resolveToolbarEnabled(changes[STORAGE_KEY_TOOLBAR_ENABLED]?.newValue));
  } else if (engineState.settingsLoaded && engineState.toolbarEnabled) {
    scheduleEnsure();
  }
}

function start() {
  if (!isGoogleLikeHostname(location.hostname)) return;

  if (globalThis.__QTN_googleToKagiInstalled === true) return;
  globalThis.__QTN_googleToKagiInstalled = true;

  scheduleEnsure = () => {
    if (!runtimeState.active) return;
    if (runtimeState.rafId !== null || runtimeState.timerId !== null) return;

    if (typeof requestAnimationFrame === "function") {
      runtimeState.rafId = requestAnimationFrame(() => {
        runtimeState.rafId = null;
        if (!runtimeState.active) return;
        ensureEngineToolbar();
      });
    } else {
      runtimeState.timerId = setTimeout(() => {
        runtimeState.timerId = null;
        if (!runtimeState.active) return;
        ensureEngineToolbar();
      }, 16);
    }
  };

  // Register listener before initial storage read so updates during startup are never lost.
  if (typeof chrome !== "undefined" && chrome.storage?.onChanged?.addListener) {
    chrome.storage.onChanged.addListener(handleStorageChanges);
  }

  void loadEngineStateFromStorage();
}

// Expose internal helpers for unit tests only.
if (typeof globalThis !== "undefined" && globalThis.__QTN_TEST__ === true) {
  globalThis.__QTN_googleToKagi = {
    STORAGE_KEY_TOOLBAR_ENABLED,
    isGoogleLikeHostname,
    isGoogleSearchLikeUrl,
    getQueryFromUrl,
    buildKagiSearchUrl,
    normalizeEngines,
    pickCurrentEngineId,
    buildEngineSearchUrl,
    resolveToolbarEnabled,
    computeSearchBarRowBounds,
    computeToolbarPlacement,
    isOwnedMutationRecord,
    handleStorageChanges,
    loadEngineStateFromStorage,
    engineState,
    runtimeState,
  };
}

if (typeof window !== "undefined" && typeof document !== "undefined" && typeof location !== "undefined") {
  start();
}
