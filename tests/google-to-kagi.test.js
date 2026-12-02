import assert from "node:assert/strict";

globalThis.__QTN_TEST__ = true;
await import("../content/google-to-kagi.js");

const api = globalThis.__QTN_googleToKagi;

assert.ok(api, "Expected __QTN_googleToKagi to be defined in test mode");

assert.equal(typeof api.isGoogleLikeHostname, "function");
assert.equal(typeof api.isGoogleSearchLikeUrl, "function");
assert.equal(typeof api.getQueryFromUrl, "function");
assert.equal(typeof api.buildKagiSearchUrl, "function");
assert.equal(typeof api.normalizeEngines, "function");
assert.equal(typeof api.pickCurrentEngineId, "function");
assert.equal(typeof api.buildEngineSearchUrl, "function");
assert.equal(typeof api.resolveToolbarEnabled, "function");
assert.equal(typeof api.computeSearchBarRowBounds, "function");
assert.equal(typeof api.computeToolbarPlacement, "function");
assert.equal(typeof api.isOwnedMutationRecord, "function");

// Hostname matching: accept Google Web Search domains only (root or www.<root>)
assert.equal(api.isGoogleLikeHostname("www.google.com"), true);
assert.equal(api.isGoogleLikeHostname("google.com"), true);
assert.equal(api.isGoogleLikeHostname("www.google.co.jp"), true);
assert.equal(api.isGoogleLikeHostname("google.com.hk"), true);
assert.equal(api.isGoogleLikeHostname("www.google.co.uk"), true);
assert.equal(api.isGoogleLikeHostname("www.google.com.tw"), true);
assert.equal(api.isGoogleLikeHostname("www.google.de"), true);

// Hostname matching: reject Scholar, other Google apps, and spoofed hosts
assert.equal(api.isGoogleLikeHostname("scholar.google.com"), false);
assert.equal(api.isGoogleLikeHostname("www.scholar.google.com"), false);
assert.equal(api.isGoogleLikeHostname("mail.google.com"), false);
assert.equal(api.isGoogleLikeHostname("maps.google.com"), false);
assert.equal(api.isGoogleLikeHostname("docs.google.com"), false);
assert.equal(api.isGoogleLikeHostname("translate.google.com"), false);
assert.equal(api.isGoogleLikeHostname("play.google.com"), false);
assert.equal(api.isGoogleLikeHostname("books.google.com"), false);
assert.equal(api.isGoogleLikeHostname("google.example.com"), false);
assert.equal(api.isGoogleLikeHostname("www.google.com.evil.org"), false);
assert.equal(api.isGoogleLikeHostname("www.www.google.com"), false);
assert.equal(api.isGoogleLikeHostname("google.com."), false);
assert.equal(api.isGoogleLikeHostname("www.bing.com"), false);

// URL matching: require http/https, eligible host, exact /search path, non-empty q
assert.equal(api.isGoogleSearchLikeUrl("https://www.google.com/search?q=hello"), true);
assert.equal(api.isGoogleSearchLikeUrl("https://www.google.co.jp/search?q=hello"), true);
assert.equal(api.isGoogleSearchLikeUrl("https://www.google.com/search?q=hello&tbm=isch"), true);
assert.equal(api.isGoogleSearchLikeUrl("https://www.google.com/search?q=hello&udm=2"), true);
assert.equal(
  api.isGoogleSearchLikeUrl(
    "https://scholar.google.com/scholar?hl=en&as_sdt=0%2C5&q=digital+citizenship+education&oq="
  ),
  false
);
assert.equal(api.isGoogleSearchLikeUrl("https://www.google.com/?q=hello"), false);
assert.equal(api.isGoogleSearchLikeUrl("https://www.google.com/webhp?q=hello"), false);
assert.equal(api.isGoogleSearchLikeUrl("https://www.google.com/search/about?q=hello"), false);
assert.equal(api.isGoogleSearchLikeUrl("https://www.google.com/search?hl=en"), false);
assert.equal(api.isGoogleSearchLikeUrl("https://www.google.com/search?q="), false);
assert.equal(api.isGoogleSearchLikeUrl("https://www.google.com/search?q=%20%20"), false);
assert.equal(api.isGoogleSearchLikeUrl("ftp://www.google.com/search?q=hello"), false);

// Query parsing and URL builders
assert.equal(api.getQueryFromUrl("https://www.google.com/search?q=hello%20world"), "hello world");
assert.equal(api.getQueryFromUrl("https://www.google.com/search?q=%E4%B8%AD%E6%96%87"), "中文");
assert.equal(api.buildKagiSearchUrl("a&b"), "https://kagi.com/search?q=a%26b");
assert.equal(api.getQueryFromUrl("https://www.google.com/search?q="), null);

assert.equal(
  api.buildEngineSearchUrl(
    { id: "kagi-assistant", name: "Kagi Assistant", url: "https://kagi.com/assistant", isAI: true },
    "hello"
  ),
  "https://kagi.com/assistant?q=hello&internet=true"
);
assert.equal(
  api.buildEngineSearchUrl({ id: "custom", name: "Custom", url: "https://example.com/search?q=" }, "a b"),
  "https://example.com/search?q=a%20b"
);
assert.equal(
  api.buildEngineSearchUrl({ id: "custom", name: "Custom", url: "https://example.com/search?q=%s" }, "a b"),
  "https://example.com/search?q=a%20b"
);
assert.equal(
  api.buildEngineSearchUrl({ id: "custom", name: "Custom", url: "example.com/search?q=" }, "a b"),
  "https://example.com/search?q=a%20b"
);
assert.equal(
  api.buildEngineSearchUrl({ id: "custom", name: "Custom", url: "https://example.com/search?q=" }, ""),
  null
);

const normalized = api.normalizeEngines([{ id: "x", name: "X", url: "https://x.com/?q=", enabled: true }]);
assert.equal(normalized.length, 1);
assert.equal(api.pickCurrentEngineId(normalized, "missing"), "x");

// Search bar row bounds: include adjacent submit/auxiliary controls even when form expands with suggestions
const inputRect = { left: 160, right: 560, top: 20, bottom: 56, width: 400, height: 36 };
const expandedFormRect = { left: 150, right: 700, top: 16, bottom: 380, width: 550, height: 364 };
const fullHeaderRect = { left: 0, right: 1400, top: 0, bottom: 64, width: 1400, height: 64 };
const submitButtonRect = { left: 620, right: 668, top: 20, bottom: 56, width: 48, height: 36 };
const unrelatedBottomButton = { left: 620, right: 668, top: 240, bottom: 276, width: 48, height: 36 };

const rowBounds = api.computeSearchBarRowBounds(
  inputRect,
  [expandedFormRect, fullHeaderRect],
  [submitButtonRect, unrelatedBottomButton],
  1440
);
assert.deepEqual(rowBounds, {
  left: 160,
  right: 668,
  top: 20,
  bottom: 56,
  width: 508,
  height: 36,
});

// RTL row bounds: mirror control allowance so buttons >80px left of input are included
const rtlInputRect = { left: 500, right: 900, top: 20, bottom: 56, width: 400, height: 36 };
const rtlSubmitButtonRect = { left: 370, right: 418, top: 20, bottom: 56, width: 48, height: 36 };
const rtlRowBounds = api.computeSearchBarRowBounds(
  rtlInputRect,
  [{ left: 360, right: 910, top: 16, bottom: 380, width: 550, height: 364 }],
  [rtlSubmitButtonRect],
  1440,
  true
);
assert.deepEqual(rtlRowBounds, {
  left: 370,
  right: 900,
  top: 20,
  bottom: 56,
  width: 530,
  height: 36,
});

// Toolbar placement: fits cleanly in LTR
const ltrPlacement = api.computeToolbarPlacement(
  rowBounds,
  { width: 220, height: 36 },
  { width: 1440, height: 900 },
  { margin: 10, minEdge: 4, isRtl: false }
);
assert.deepEqual(ltrPlacement, { visible: true, left: 678, top: 20 });

// Toolbar placement: hides rather than overlapping search bar when horizontal space is insufficient
const tightPlacement = api.computeToolbarPlacement(
  rowBounds,
  { width: 220, height: 36 },
  { width: 850, height: 900 },
  { margin: 10, minEdge: 4, isRtl: false }
);
assert.equal(tightPlacement.visible, false);

// Toolbar placement: hides when search bar scrolls above or below viewport (never clamps into view)
const scrolledUpPlacement = api.computeToolbarPlacement(
  { left: 160, right: 668, top: -40, bottom: -4, width: 508, height: 36 },
  { width: 220, height: 36 },
  { width: 1440, height: 900 },
  { margin: 10, minEdge: 4, isRtl: false }
);
assert.equal(scrolledUpPlacement.visible, false);

const scrolledDownPlacement = api.computeToolbarPlacement(
  { left: 160, right: 668, top: 910, bottom: 946, width: 508, height: 36 },
  { width: 220, height: 36 },
  { width: 1440, height: 900 },
  { margin: 10, minEdge: 4, isRtl: false }
);
assert.equal(scrolledDownPlacement.visible, false);

// Toolbar placement: RTL places to the left and hides if clipped
const rtlPlacement = api.computeToolbarPlacement(
  { left: 400, right: 900, top: 20, bottom: 56, width: 500, height: 36 },
  { width: 220, height: 36 },
  { width: 1440, height: 900 },
  { margin: 10, minEdge: 4, isRtl: true }
);
assert.deepEqual(rtlPlacement, { visible: true, left: 170, top: 20 });

const rtlClippedPlacement = api.computeToolbarPlacement(
  { left: 120, right: 620, top: 20, bottom: 56, width: 500, height: 36 },
  { width: 220, height: 36 },
  { width: 1440, height: 900 },
  { margin: 10, minEdge: 4, isRtl: true }
);
assert.equal(rtlClippedPlacement.visible, false);

// Owned mutation filtering: prevents observer feedback loops
const fakeToolbarNode = { nodeType: 1, id: "qtn-engine-toolbar", closest: () => null };
const fakeButtonNode = { nodeType: 1, id: "qtn-engine-button", closest: (sel) => (sel === "#qtn-engine-toolbar" ? fakeToolbarNode : null) };
const fakeStyleNode = { nodeType: 1, id: "qtn-engine-style", closest: () => null };
const fakeExternalNode = { nodeType: 1, id: "search-results", closest: () => null };

assert.equal(api.isOwnedMutationRecord({ target: fakeButtonNode, addedNodes: [], removedNodes: [] }), true);
assert.equal(api.isOwnedMutationRecord({ target: fakeExternalNode, addedNodes: [fakeStyleNode], removedNodes: [] }), true);
assert.equal(api.isOwnedMutationRecord({ target: fakeExternalNode, addedNodes: [fakeExternalNode], removedNodes: [] }), false);

// Toggle resolution and storage lifecycle (including startup race protection)
assert.equal(api.resolveToolbarEnabled(undefined), true);
assert.equal(api.resolveToolbarEnabled(true), true);
assert.equal(api.resolveToolbarEnabled(false), false);

let pendingGetResolve = null;
globalThis.chrome = {
  storage: {
    sync: {
      get(_keys, callback) {
        pendingGetResolve = callback;
      },
      set(_values, callback) {
        callback?.();
      },
    },
  },
};

// Case 1: Disabled on initial load -> stays inactive
api.engineState.settingsLoaded = false;
api.engineState.toolbarEnabled = false;
api.runtimeState.active = false;
const loadDisabled = api.loadEngineStateFromStorage();
pendingGetResolve({ googleSearchToolbarEnabled: false, currentSearchEngine: "kagi" });
await loadDisabled;
assert.equal(api.engineState.settingsLoaded, true);
assert.equal(api.engineState.toolbarEnabled, false);
assert.equal(api.runtimeState.active, false);
assert.equal(api.engineState.currentEngineId, "kagi");

// Case 2: Live enable/disable/reset via handleStorageChanges
api.handleStorageChanges({ googleSearchToolbarEnabled: { newValue: true } }, "sync");
assert.equal(api.engineState.toolbarEnabled, true);
assert.equal(api.runtimeState.active, true);

api.handleStorageChanges({ googleSearchToolbarEnabled: { newValue: false } }, "sync");
assert.equal(api.engineState.toolbarEnabled, false);
assert.equal(api.runtimeState.active, false);

// Removing key (reset) defaults back to enabled
api.handleStorageChanges({ googleSearchToolbarEnabled: { oldValue: false } }, "sync");
assert.equal(api.engineState.toolbarEnabled, true);
assert.equal(api.runtimeState.active, true);

// Case 3: Partial onChanged during in-flight initial load must not strand settingsLoaded=false
// and newer disabled change during in-flight load must not be overwritten by stale initial read
api.engineState.settingsLoaded = false;
api.engineState.toolbarEnabled = false;
api.runtimeState.active = false;
const loadRaced = api.loadEngineStateFromStorage();
api.handleStorageChanges({ currentSearchEngine: { newValue: "bing" } }, "sync");
api.handleStorageChanges({ googleSearchToolbarEnabled: { newValue: false } }, "sync");
pendingGetResolve({ googleSearchToolbarEnabled: true, currentSearchEngine: "google" });
await loadRaced;
assert.equal(api.engineState.settingsLoaded, true);
assert.equal(api.engineState.currentEngineId, "bing");
assert.equal(api.engineState.toolbarEnabled, false);
assert.equal(api.runtimeState.active, false);

// Case 4: DOM-backed lifecycle verification (zero startup flash, no duplicate listeners, clean teardown)
{
  class FakeElement {
    constructor(tagName) {
      this.tagName = tagName.toUpperCase();
      this.nodeType = 1;
      this.id = "";
      this.name = "";
      this.value = "";
      this.textContent = "";
      this.style = {};
      this.dataset = {};
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.isConnected = false;
      this._rect = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
      this._classes = new Set();
      this.classList = {
        add: (c) => this._classes.add(c),
        remove: (c) => this._classes.delete(c),
        contains: (c) => this._classes.has(c),
        toggle: (c, force) => {
          const next = force === undefined ? !this._classes.has(c) : Boolean(force);
          if (next) this._classes.add(c);
          else this._classes.delete(c);
          return next;
        },
      };
    }
    appendChild(child) {
      child.parentElement = this;
      child.isConnected = this.isConnected;
      this.children.push(child);
      return child;
    }
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
      }
      this.parentElement = null;
      this.isConnected = false;
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
    }
    getAttribute(k) {
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    hasAttribute(k) {
      return this.attributes.has(k);
    }
    removeAttribute(k) {
      this.attributes.delete(k);
    }
    addEventListener() {}
    removeEventListener() {}
    getBoundingClientRect() {
      return this._rect;
    }
    closest() {
      return null;
    }
    querySelector(selector) {
      if (!selector.startsWith("#")) return null;
      const targetId = selector.slice(1);
      const visit = (node) => {
        if (node.id === targetId) return node;
        for (const child of node.children) {
          const found = visit(child);
          if (found) return found;
        }
        return null;
      };
      return visit(this);
    }
    querySelectorAll() {
      return [];
    }
  }
  class FakeSelectElement extends FakeElement {
    constructor() {
      super("select");
    }
  }

  const rootEl = new FakeElement("html");
  rootEl.isConnected = true;
  const bodyEl = new FakeElement("body");
  bodyEl.isConnected = true;
  rootEl.appendChild(bodyEl);

  const searchInput = new FakeElement("input");
  searchInput.name = "q";
  searchInput.value = "test";
  searchInput._rect = { left: 160, right: 560, top: 20, bottom: 56, width: 400, height: 36 };
  bodyEl.appendChild(searchInput);

  let observerInstances = 0;
  let observerDisconnects = 0;
  let resizeDisconnects = 0;
  const windowListeners = new Map();
  const docListeners = new Map();
  let cancelledRafs = 0;
  let nextRafId = 1;

  globalThis.Element = FakeElement;
  globalThis.HTMLSelectElement = FakeSelectElement;
  globalThis.HTMLInputElement = FakeElement;
  globalThis.HTMLTextAreaElement = FakeElement;
  globalThis.MutationObserver = class {
    constructor() {
      observerInstances += 1;
    }
    observe() {}
    disconnect() {
      observerDisconnects += 1;
    }
  };
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {
      resizeDisconnects += 1;
    }
  };
  globalThis.requestAnimationFrame = () => nextRafId++;
  globalThis.cancelAnimationFrame = () => {
    cancelledRafs += 1;
  };
  globalThis.location = { href: "https://www.google.com/search?q=test", hostname: "www.google.com" };
  globalThis.history = { pushState() {}, replaceState() {} };
  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 900,
    getComputedStyle: () => ({
      display: "block",
      visibility: "visible",
      opacity: "1",
      direction: "ltr",
      backgroundColor: "rgb(255, 255, 255)",
      color: "rgb(32, 33, 36)",
    }),
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      windowListeners.get(type)?.delete(fn);
    },
  };
  globalThis.document = {
    documentElement: rootEl,
    body: bodyEl,
    activeElement: null,
    createElement(tag) {
      const el = tag.toLowerCase() === "select" ? new FakeSelectElement() : new FakeElement(tag);
      if (tag.toLowerCase() === "div") {
        el._rect = { left: 0, right: 220, top: 0, bottom: 36, width: 220, height: 36 };
      }
      return el;
    },
    getElementById(id) {
      return rootEl.querySelector(`#${id}`);
    },
    querySelectorAll(sel) {
      return sel.includes('name="q"') ? [searchInput] : [];
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
  };

  // Initial disabled load: zero style, zero toolbar, zero observers/listeners
  api.engineState.settingsLoaded = false;
  api.engineState.toolbarEnabled = false;
  api.runtimeState.active = false;
  const disabledLoad = api.loadEngineStateFromStorage();
  pendingGetResolve({ googleSearchToolbarEnabled: false });
  await disabledLoad;
  assert.equal(document.getElementById("qtn-engine-toolbar"), null);
  assert.equal(document.getElementById("qtn-engine-style"), null);
  assert.equal(observerInstances, 0);

  // Enable live: mounts style + toolbar + 1 observer + listeners
  api.handleStorageChanges({ googleSearchToolbarEnabled: { newValue: true } }, "sync");
  assert.ok(document.getElementById("qtn-engine-style"), "Expected style to be mounted");
  const mountedToolbar = document.getElementById("qtn-engine-toolbar");
  assert.ok(mountedToolbar, "Expected toolbar to be mounted");
  assert.equal(mountedToolbar.style.visibility, "visible");
  assert.equal(observerInstances, 1);
  assert.equal(windowListeners.get("scroll")?.size, 1);
  assert.equal(docListeners.get("input")?.size, 1);

  // Repeated enable does not duplicate observers or listeners
  api.handleStorageChanges({ googleSearchToolbarEnabled: { newValue: true } }, "sync");
  assert.equal(observerInstances, 1);
  assert.equal(windowListeners.get("scroll")?.size, 1);

  // Disable live: removes toolbar + style, disconnects observers, removes listeners, cancels pending rAF
  api.runtimeState.rafId = 99;
  api.handleStorageChanges({ googleSearchToolbarEnabled: { newValue: false } }, "sync");
  assert.equal(document.getElementById("qtn-engine-toolbar"), null);
  assert.equal(document.getElementById("qtn-engine-style"), null);
  assert.equal(observerDisconnects, 1);
  assert.ok(resizeDisconnects >= 1);
  assert.equal(cancelledRafs, 1);
  assert.equal(windowListeners.get("scroll")?.size, 0);
  assert.equal(docListeners.get("input")?.size, 0);

  delete globalThis.Element;
  delete globalThis.HTMLSelectElement;
  delete globalThis.HTMLInputElement;
  delete globalThis.HTMLTextAreaElement;
  delete globalThis.MutationObserver;
  delete globalThis.ResizeObserver;
  delete globalThis.requestAnimationFrame;
  delete globalThis.cancelAnimationFrame;
  delete globalThis.location;
  delete globalThis.history;
  delete globalThis.window;
  delete globalThis.document;
}

delete globalThis.chrome;

console.log("[PASS] google-to-kagi tests");
