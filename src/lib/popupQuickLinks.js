export const MAX_POPUP_QUICK_LINKS = 4;
export const MAX_RECENT_QUICK_LINK_IDS = 50;
export const RECENT_QUICK_LINKS_STORAGE_KEY = "recentQuickLinkIds";

/**
 * 统计当前已启用且固定到弹窗的快速链接数量。
 */
export function countPinnedQuickLinks(links) {
  if (!Array.isArray(links)) return 0;
  return links.filter((link) => link && link.enabled !== false && link.pinnedInPopup === true).length;
}

/**
 * 判断指定链接当前是否允许被固定（已固定的允许取消；未固定的需未达上限且处于启用状态）。
 */
export function canPinQuickLink(links, linkId, limit = MAX_POPUP_QUICK_LINKS) {
  if (!Array.isArray(links) || !linkId) return false;
  const target = links.find((link) => link?.id === linkId);
  if (!target || target.enabled === false) return false;
  if (target.pinnedInPopup === true) return true;
  return countPinnedQuickLinks(links) < limit;
}

/**
 * 切换指定链接的弹窗固定状态。
 * - 已固定 -> 取消固定（清除 pinnedInPopup 与 pinnedAt）
 * - 未固定且未满上限 -> 固定并记录 pinnedAt
 * - 已满上限或链接已禁用 -> 保持原数组不变
 */
export function toggleQuickLinkPin(links, linkId, options = {}) {
  const { limit = MAX_POPUP_QUICK_LINKS, now = Date.now() } = options;
  if (!Array.isArray(links) || !linkId) return links;

  const target = links.find((link) => link?.id === linkId);
  if (!target) return links;

  if (target.pinnedInPopup === true) {
    return links.map((link) => {
      if (link.id !== linkId) return link;
      const next = { ...link };
      delete next.pinnedInPopup;
      delete next.pinnedAt;
      return next;
    });
  }

  if (target.enabled === false) return links;
  if (countPinnedQuickLinks(links) >= limit) return links;

  return links.map((link) =>
    link.id === linkId
      ? {
          ...link,
          pinnedInPopup: true,
          pinnedAt: now,
        }
      : link
  );
}

/**
 * 切换链接启用状态；禁用时同步取消弹窗固定，避免隐藏链接占用固定槽位。
 */
export function setQuickLinkEnabled(links, linkId, enabled) {
  if (!Array.isArray(links) || !linkId) return links;

  return links.map((link) => {
    if (link.id !== linkId) return link;
    if (enabled) {
      return { ...link, enabled: true };
    }
    const next = { ...link, enabled: false };
    delete next.pinnedInPopup;
    delete next.pinnedAt;
    return next;
  });
}

/**
 * 将最新点击的链接 ID 放到列表最前，去重并截断。
 */
export function prependRecentQuickLinkId(recentIds, linkId, maxItems = MAX_RECENT_QUICK_LINK_IDS) {
  if (typeof linkId !== "string" || !linkId) {
    return Array.isArray(recentIds) ? recentIds : [];
  }
  const base = Array.isArray(recentIds)
    ? recentIds.filter((id) => typeof id === "string" && id && id !== linkId)
    : [];
  return [linkId, ...base].slice(0, maxItems);
}

/**
 * 从 localStorage 读取最近点击的快速链接 ID 列表。
 */
export function readRecentQuickLinkIds() {
  try {
    const raw = localStorage.getItem(RECENT_QUICK_LINKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id) => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

/**
 * 同步记录一次快速链接点击（使用 localStorage，确保在 <a> 页面跳转前可靠落盘）。
 */
export function recordQuickLinkUse(linkId) {
  if (typeof linkId !== "string" || !linkId) return [];
  const next = prependRecentQuickLinkId(readRecentQuickLinkIds(), linkId);
  try {
    localStorage.setItem(RECENT_QUICK_LINKS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore quota or storage errors */
  }
  return next;
}

/**
 * 为 Popup 选出最多 limit（默认 4）个快速链接：
 * 1. 已固定的链接优先（按 pinnedAt 升序，缺失时按原列表顺序）
 * 2. 剩余槽位按最近使用顺序（recentIds）补齐
 * 3. 若仍不足，按原列表顺序用剩余已启用链接兜底
 */
export function selectPopupQuickLinks(links, recentIds = [], limit = MAX_POPUP_QUICK_LINKS) {
  if (!Array.isArray(links) || limit <= 0) return [];

  const enabledLinks = links.filter((link) => link && link.enabled !== false);
  if (enabledLinks.length === 0) return [];

  const indexMap = new Map();
  const enabledById = new Map();
  enabledLinks.forEach((link, index) => {
    indexMap.set(link.id, index);
    enabledById.set(link.id, link);
  });

  const pinned = enabledLinks
    .filter((link) => link.pinnedInPopup === true)
    .sort((a, b) => {
      const aTime = typeof a.pinnedAt === "number" && Number.isFinite(a.pinnedAt) ? a.pinnedAt : -1;
      const bTime = typeof b.pinnedAt === "number" && Number.isFinite(b.pinnedAt) ? b.pinnedAt : -1;
      if (aTime !== bTime) return aTime - bTime;
      return (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0);
    });

  const result = [];
  const pickedIds = new Set();

  for (const link of pinned) {
    if (result.length >= limit) break;
    if (pickedIds.has(link.id)) continue;
    pickedIds.add(link.id);
    result.push(link);
  }

  if (result.length < limit && Array.isArray(recentIds)) {
    for (const id of recentIds) {
      if (result.length >= limit) break;
      if (pickedIds.has(id)) continue;
      const link = enabledById.get(id);
      if (!link) continue;
      pickedIds.add(id);
      result.push(link);
    }
  }

  if (result.length < limit) {
    for (const link of enabledLinks) {
      if (result.length >= limit) break;
      if (pickedIds.has(link.id)) continue;
      pickedIds.add(link.id);
      result.push(link);
    }
  }

  return result;
}
