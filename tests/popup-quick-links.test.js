import assert from "node:assert/strict";

import {
  MAX_POPUP_QUICK_LINKS,
  canPinQuickLink,
  countPinnedQuickLinks,
  prependRecentQuickLinkId,
  selectPopupQuickLinks,
  setQuickLinkEnabled,
  toggleQuickLinkPin,
} from "../src/lib/popupQuickLinks.js";

const makeLink = (id, overrides = {}) => ({
  id,
  name: id.toUpperCase(),
  url: `https://${id}.example.com`,
  enabled: true,
  ...overrides,
});

// --- 基础展示：> 4 个链接时不再隐藏，最多选 4 个 ---------------------------
{
  const links = [
    makeLink("a"),
    makeLink("b"),
    makeLink("c"),
    makeLink("d"),
    makeLink("e"),
    makeLink("f"),
  ];

  assert.deepEqual(
    selectPopupQuickLinks(links, []).map((l) => l.id),
    ["a", "b", "c", "d"],
    "falls back to first 4 enabled links when no pins or recent clicks exist"
  );

  assert.deepEqual(
    selectPopupQuickLinks(links.slice(0, 2), []).map((l) => l.id),
    ["a", "b"],
    "shows all enabled links when fewer than 4 exist"
  );

  assert.deepEqual(
    selectPopupQuickLinks([], ["a", "b"]),
    [],
    "returns empty array when no quick links exist"
  );
}

// --- 最近使用排序 + 原列表兜底 ---------------------------------------------
{
  const links = [
    makeLink("a"),
    makeLink("b"),
    makeLink("c"),
    makeLink("d"),
    makeLink("e"),
    makeLink("f"),
  ];

  assert.deepEqual(
    selectPopupQuickLinks(links, ["f", "d"]).map((l) => l.id),
    ["f", "d", "a", "b"],
    "orders recently clicked links first and fills remaining slots from list order"
  );

  assert.deepEqual(
    selectPopupQuickLinks(links, ["missing-id", "e", "c", "f", "b", "a"]).map((l) => l.id),
    ["e", "c", "f", "b"],
    "ignores deleted/unknown recent IDs and caps at 4 items"
  );
}

// --- 忽略禁用链接 ----------------------------------------------------------
{
  const links = [
    makeLink("a", { enabled: false }),
    makeLink("b"),
    makeLink("c", { enabled: false, pinnedInPopup: true, pinnedAt: 1 }),
    makeLink("d"),
  ];

  assert.deepEqual(
    selectPopupQuickLinks(links, ["a", "c", "d"]).map((l) => l.id),
    ["d", "b"],
    "skips disabled links even if they are pinned or in recentIds"
  );
  assert.equal(countPinnedQuickLinks(links), 0, "disabled pinned links do not count toward pin limit");
}

// --- Pin 优先 + 最近使用补位 + 4 个上限 ------------------------------------
{
  let links = [
    makeLink("a"),
    makeLink("b"),
    makeLink("c"),
    makeLink("d"),
    makeLink("e"),
    makeLink("f"),
  ];

  links = toggleQuickLinkPin(links, "e", { now: 100 });
  links = toggleQuickLinkPin(links, "b", { now: 200 });

  assert.equal(countPinnedQuickLinks(links), 2);
  assert.deepEqual(
    selectPopupQuickLinks(links, ["f", "b", "d", "a"]).map((l) => l.id),
    ["e", "b", "f", "d"],
    "places pinned links first in pin order, deduplicating against recent links"
  );

  // Pin 第 3、4 个
  links = toggleQuickLinkPin(links, "c", { now: 300 });
  links = toggleQuickLinkPin(links, "a", { now: 400 });
  assert.equal(countPinnedQuickLinks(links), MAX_POPUP_QUICK_LINKS);
  assert.equal(canPinQuickLink(links, "f"), false, "cannot pin a 5th link once 4 are pinned");
  assert.equal(canPinQuickLink(links, "e"), true, "can still toggle off an already pinned link");

  // 尝试 Pin 第 5 个时保持不变
  const blocked = toggleQuickLinkPin(links, "f", { now: 500 });
  assert.equal(blocked, links, "attempting to pin past the 4-item limit returns original array");
  assert.deepEqual(
    selectPopupQuickLinks(blocked, ["f", "d"]).map((l) => l.id),
    ["e", "b", "c", "a"]
  );

  // 取消一个 Pin 后可立即再 Pin 新的，且属性被干净清除
  const unpinned = toggleQuickLinkPin(links, "b");
  const unpinnedItem = unpinned.find((l) => l.id === "b");
  assert.equal("pinnedInPopup" in unpinnedItem, false, "unpinning removes pinnedInPopup");
  assert.equal("pinnedAt" in unpinnedItem, false, "unpinning removes pinnedAt");
  assert.equal(canPinQuickLink(unpinned, "f"), true);

  const repinned = toggleQuickLinkPin(unpinned, "f", { now: 600 });
  assert.deepEqual(
    selectPopupQuickLinks(repinned, ["d"]).map((l) => l.id),
    ["e", "c", "a", "f"]
  );
}

// --- 禁用已 Pin 链接时自动释放槽位 -----------------------------------------
{
  let links = [makeLink("a"), makeLink("b")];
  links = toggleQuickLinkPin(links, "a", { now: 100 });
  assert.equal(countPinnedQuickLinks(links), 1);

  const disabled = setQuickLinkEnabled(links, "a", false);
  const itemA = disabled.find((l) => l.id === "a");
  assert.equal(itemA.enabled, false);
  assert.equal("pinnedInPopup" in itemA, false, "disabling a link clears pinnedInPopup");
  assert.equal("pinnedAt" in itemA, false, "disabling a link clears pinnedAt");
  assert.equal(countPinnedQuickLinks(disabled), 0);
  assert.equal(canPinQuickLink(disabled, "a"), false, "disabled link cannot be pinned");
}

// --- prependRecentQuickLinkId 去重与截断 -----------------------------------
{
  assert.deepEqual(
    prependRecentQuickLinkId(["b", "a", "c"], "a"),
    ["a", "b", "c"],
    "moves clicked link to the front without duplicating"
  );
  assert.deepEqual(
    prependRecentQuickLinkId(["a", "b", "c"], "d", 3),
    ["d", "a", "b"],
    "caps recent list to maxItems"
  );
}

console.log("[PASS] popup quick links tests");
