/**
 * @typedef {{
 *   id: string;
 *   title: string;
 *   url: string;
 *   type: "history" | "bookmark";
 *   visitCount?: number;
 *   typedCount?: number;
 *   lastVisitTime?: number;
 *   score?: number;
 * }} SuggestionLike
 */

const PROTOCOL_PREFIX = /^https?:\/\//i;
const WWW_PREFIX = /^www\./i;
const MAX_SUGGESTIONS = 10;
const TOKEN_SEPARATOR_PATTERN = /[^\p{L}\p{N}]+/gu;
const WHITESPACE_PATTERN = /\s+/g;

export const normalizeQuery = (text) => text.trim().toLowerCase();

export const normalizeUrlForMatch = (url) =>
  url.toLowerCase().replace(PROTOCOL_PREFIX, "").replace(WWW_PREFIX, "");

export const normalizeLooseText = (text) =>
  normalizeQuery(String(text || "").replace(TOKEN_SEPARATOR_PATTERN, " "))
    .replace(WHITESPACE_PATTERN, " ")
    .trim();

export const getSearchQueryVariants = (query) => {
  const normalizedQuery = normalizeQuery(String(query || ""));
  if (!normalizedQuery) return [];

  const variants = [];
  const addVariant = (value) => {
    const normalizedValue = normalizeQuery(String(value || ""));
    if (!normalizedValue || variants.includes(normalizedValue)) return;
    variants.push(normalizedValue);
  };

  addVariant(normalizedQuery);
  if (normalizedQuery.includes(" ")) {
    const looseQuery = normalizeLooseText(normalizedQuery);
    if (looseQuery !== normalizedQuery) {
      addVariant(looseQuery);
    }
    addVariant(looseQuery.replace(WHITESPACE_PATTERN, "-"));
    addVariant(looseQuery.replace(WHITESPACE_PATTERN, ""));
  }

  return variants;
};

export const getInlineCompletionText = (url) => {
  try {
    const parsed = new URL(url);
    return parsed.host.toLowerCase().replace(WWW_PREFIX, "");
  } catch {
    const normalizedUrl = normalizeUrlForMatch(url);
    const authority = normalizedUrl.split(/[/?#]/, 1)[0];
    const atIndex = authority.lastIndexOf("@");
    return atIndex >= 0 ? authority.slice(atIndex + 1) : authority;
  }
};

const getHostnamePrefixMatch = (normalizedQuery, url) => {
  if (!normalizedQuery) return null;

  const hostname = getInlineCompletionText(url);
  if (!hostname) return null;

  const normalizedHostname = hostname.toLowerCase();
  if (normalizedHostname.startsWith(normalizedQuery)) {
    return { matchType: "host-prefix", startIndex: 0, hostname };
  }

  let cursor = 0;
  for (const label of hostname.split(".")) {
    if (label.toLowerCase().startsWith(normalizedQuery)) {
      return { matchType: "label-prefix", startIndex: cursor, hostname };
    }
    cursor += label.length + 1;
  }

  return null;
};

const hasHostnamePrefixMatch = (normalizedQuery, url) =>
  getHostnamePrefixMatch(normalizedQuery, url) !== null;

const getHostnameMatchPriority = (normalizedQuery, url) => {
  const match = getHostnamePrefixMatch(normalizedQuery, url);
  if (match?.matchType === "host-prefix") return 2;
  if (match?.matchType === "label-prefix") return 1;
  return 0;
};

export const shouldUseFallbackPool = (query) => {
  const normalizedQuery = normalizeQuery(query);
  if (!normalizedQuery) return false;
  return normalizedQuery.length <= 3
    || normalizedQuery.includes(".")
    || normalizedQuery.includes(" ");
};

const isLocalHostnameForDefaultScheme = (hostname) => {
  const lower = hostname.toLowerCase();
  if (lower === "localhost" || lower === "::1" || lower === "[::1]") return true;

  const match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;

  const octets = match.slice(1).map((value) => Number(value));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;

  const [a, b] = octets;
  return (
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31)
  );
};

const parseInlineCandidateUrl = (url) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname) {
      return null;
    }

    const defaultProtocol = isLocalHostnameForDefaultScheme(parsed.hostname) ? "http:" : "https:";
    return {
      targetUrl: `${parsed.origin}/`,
      committedText:
        parsed.protocol === defaultProtocol
          ? parsed.host
          : `${parsed.protocol}//${parsed.host}`,
    };
  } catch {
    return null;
  }
};

export const getInlineCompletionCandidate = (query, url) => {
  const normalizedQuery = normalizeQuery(query);
  if (!normalizedQuery || /\s/.test(query)) return null;

  const parsedTarget = parseInlineCandidateUrl(url);
  if (!parsedTarget) return null;

  const match = getHostnamePrefixMatch(normalizedQuery, url);
  if (!match) return null;

  const matchedPreviewBase =
    match.matchType === "host-prefix"
      ? match.hostname
      : match.hostname.slice(match.startIndex);

  if (matchedPreviewBase.length <= normalizedQuery.length) {
    return null;
  }

  const previewText = `${query}${matchedPreviewBase.slice(normalizedQuery.length)}`;

  return {
    previewText,
    committedText: parsedTarget.committedText,
    targetUrl: parsedTarget.targetUrl,
    matchType: match.matchType,
  };
};

export const resolveSubmissionValue = ({
  currentValue,
  selectedSuggestionUrl = null,
  inlineCompletion = null,
}) => {
  if (selectedSuggestionUrl) {
    return selectedSuggestionUrl;
  }

  if (
    inlineCompletion?.targetUrl &&
    (
      inlineCompletion.previewText === currentValue ||
      inlineCompletion.committedText === currentValue
    )
  ) {
    return inlineCompletion.targetUrl;
  }

  return currentValue;
};

export const matchesSuggestion = (normalizedQuery, item) => {
  if (!normalizedQuery) return false;

  const title = item.title.toLowerCase();
  const rawUrl = item.url.toLowerCase();
  const normalizedUrl = normalizeUrlForMatch(item.url);
  const shouldUseLooseMatching = normalizedQuery.includes(" ");
  const looseQuery = shouldUseLooseMatching ? normalizeLooseText(normalizedQuery) : "";
  const looseTitle = shouldUseLooseMatching ? normalizeLooseText(item.title) : "";
  const looseRawUrl = shouldUseLooseMatching ? normalizeLooseText(item.url) : "";
  const looseNormalizedUrl = shouldUseLooseMatching ? normalizeLooseText(normalizedUrl) : "";

  return (
    hasHostnamePrefixMatch(normalizedQuery, item.url) ||
    title.includes(normalizedQuery) ||
    rawUrl.includes(normalizedQuery) ||
    normalizedUrl.includes(normalizedQuery) ||
    (
      shouldUseLooseMatching &&
      (
        looseTitle.includes(looseQuery) ||
        looseRawUrl.includes(looseQuery) ||
        looseNormalizedUrl.includes(looseQuery)
      )
    )
  );
};

const getRecencyBoost = (lastVisitTime) => {
  if (!lastVisitTime) return 0;

  const ageInDays = (Date.now() - lastVisitTime) / (1000 * 60 * 60 * 24);
  if (ageInDays <= 1) return 45;
  if (ageInDays <= 7) return 35;
  if (ageInDays <= 30) return 22;
  if (ageInDays <= 90) return 10;
  return 0;
};

export const scoreSuggestion = (normalizedQuery, item) => {
  const title = item.title.toLowerCase();
  const rawUrl = item.url.toLowerCase();
  const normalizedUrl = normalizeUrlForMatch(item.url);
  const shouldUseLooseMatching = normalizedQuery.includes(" ");
  const looseQuery = shouldUseLooseMatching ? normalizeLooseText(normalizedQuery) : "";
  const looseTitle = shouldUseLooseMatching ? normalizeLooseText(item.title) : "";
  const looseNormalizedUrl = shouldUseLooseMatching ? normalizeLooseText(normalizedUrl) : "";
  const hostnameMatch = getHostnamePrefixMatch(normalizedQuery, item.url);

  let score = 0;

  if (hostnameMatch?.matchType === "host-prefix") score += 140;
  else if (hostnameMatch?.matchType === "label-prefix") score += 115;
  else if (rawUrl.startsWith(normalizedQuery)) score += 110;
  else if (normalizedUrl.includes(normalizedQuery)) score += 45;
  else if (shouldUseLooseMatching && looseNormalizedUrl.startsWith(looseQuery)) score += 60;
  else if (shouldUseLooseMatching && looseNormalizedUrl.includes(looseQuery)) score += 35;

  if (title.startsWith(normalizedQuery)) score += 80;
  else if (title.includes(normalizedQuery)) score += 30;
  else if (shouldUseLooseMatching && looseTitle.startsWith(looseQuery)) score += 65;
  else if (shouldUseLooseMatching && looseTitle.includes(looseQuery)) score += 25;

  if (item.type === "bookmark") score += 35;

  score += Math.min((item.typedCount || 0) * 10, 80);
  score += Math.min(Math.log2((item.visitCount || 0) + 1) * 12, 60);
  score += getRecencyBoost(item.lastVisitTime);

  return score;
};

/**
 * @param {string} query
 * @param {SuggestionLike[]} items
 * @returns {SuggestionLike[]}
 */
export const rankSuggestions = (query, items) => {
  const normalizedQuery = normalizeQuery(query);
  const bestByUrl = new Map();

  for (const item of items) {
    if (!matchesSuggestion(normalizedQuery, item)) continue;

    const score = scoreSuggestion(normalizedQuery, item);
    const rankedItem = {
      ...item,
      score,
      matchPriority: getHostnameMatchPriority(normalizedQuery, item.url),
    };
    const dedupeKey = item.url.toLowerCase();
    const existing = bestByUrl.get(dedupeKey);

    if (
      !existing ||
      (existing.matchPriority || 0) < rankedItem.matchPriority ||
      (
        (existing.matchPriority || 0) === rankedItem.matchPriority &&
        (existing.score || 0) < score
      )
    ) {
      bestByUrl.set(dedupeKey, rankedItem);
    }
  }

  return [...bestByUrl.values()]
    .sort(
      (a, b) =>
        (b.matchPriority || 0) - (a.matchPriority || 0) ||
        (b.score || 0) - (a.score || 0) ||
        (b.typedCount || 0) - (a.typedCount || 0) ||
        (b.visitCount || 0) - (a.visitCount || 0) ||
        (b.lastVisitTime || 0) - (a.lastVisitTime || 0)
    )
    .slice(0, MAX_SUGGESTIONS);
};

