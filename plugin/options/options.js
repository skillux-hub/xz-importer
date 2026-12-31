import { getSettings, saveSettings } from "../shared/storage.js";

const form = document.getElementById("settings-form");
const message = document.getElementById("message");

const fields = {
  apiBaseUrl: document.getElementById("apiBaseUrl"),
  syncPath: document.getElementById("syncPath"),
  apiKey: document.getElementById("apiKey"),
  autoOpenPanel: document.getElementById("autoOpenPanel"),
};

function setMessage(text, kind = "") {
  message.textContent = text || "";
  message.className = kind;
}

async function load() {
  const settings = await getSettings();
  fields.apiBaseUrl.value = settings.apiBaseUrl || "http://localhost:8787";
  fields.syncPath.value = settings.syncPath || "/api/collect";
  fields.apiKey.value = settings.apiKey || "";
  fields.autoOpenPanel.checked = settings.autoOpenPanel !== false;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await saveSettings({
    apiBaseUrl: fields.apiBaseUrl.value.trim().replace(/\/+$/, ""),
    syncPath: fields.syncPath.value.trim() || "/api/collect",
    apiKey: fields.apiKey.value.trim(),
    autoOpenPanel: fields.autoOpenPanel.checked,
  });
  setMessage("设置已保存", "ok");
});

document.getElementById("btn-test").addEventListener("click", async () => {
  await saveSettings({
    apiBaseUrl: fields.apiBaseUrl.value.trim().replace(/\/+$/, ""),
    syncPath: fields.syncPath.value.trim() || "/api/collect",
    apiKey: fields.apiKey.value.trim(),
  });
  setMessage("测试中…");
  const result = await chrome.runtime.sendMessage({ type: "TEST_API" });
  if (result?.ok) {
    setMessage(`连接成功（HTTP ${result.status}）`, "ok");
  } else {
    setMessage(result?.error || "连接失败", "error");
  }
});

await load();
