export const DEFAULT_SETTINGS = {
  apiBaseUrl: "http://localhost:8787",
  apiKey: "",
  syncPath: "/api/collect",
  autoOpenPanel: true,
  currencyFallback: "USD",
  // 加价已迁移到本地库「同步规则」，扩展侧保留字段仅兼容旧配置
  markupPercent: 0,
  defaultStatus: "ready",
};

export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(partial) {
  const next = { ...(await getSettings()), ...partial };
  await chrome.storage.sync.set(next);
  return next;
}

export async function getHistory(limit = 50) {
  const { history = [] } = await chrome.storage.local.get({ history: [] });
  return history.slice(0, limit);
}

export async function pushHistory(item) {
  const history = await getHistory(200);
  const next = [
    {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      syncedAt: new Date().toISOString(),
      ...item,
    },
    ...history,
  ].slice(0, 200);
  await chrome.storage.local.set({ history: next });
  return next;
}
