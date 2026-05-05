const RESULT_TYPE = 'GEMINI_VIDEO_RESULT';
const APP_URL_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//;
const sourceTabsByManifest = new Map();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'DOWNLOAD_VIDEO_URL') {
    downloadAndRelay(message, sender.tab?.id)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === RESULT_TYPE) {
    relayToApp(message.payload, sender.tab?.id)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === 'GEMINI_VIDEO_RESULT_ACK') {
    closeSourceTab(message.manifestId);
    sendResponse({ ok: true });
  }
});

async function downloadAndRelay(message, sourceTabId) {
  const response = await fetch(message.url, { credentials: 'include' });
  if (!response.ok) {
    throw new Error(`video download failed: ${response.status}`);
  }

  const mimeType = response.headers.get('content-type') || 'video/mp4';
  if (!/^video\/|application\/octet-stream/.test(mimeType)) {
    throw new Error(`unexpected content type: ${mimeType}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const payload = {
    type: RESULT_TYPE,
    manifestId: message.manifestId,
    source: message.source || 'background',
    sourceUrl: message.url,
    mimeType,
    base64: arrayBufferToBase64(arrayBuffer),
    createdAt: new Date().toISOString(),
  };

  await relayToApp(payload, sourceTabId);
}

async function relayToApp(payload, sourceTabId) {
  if (sourceTabId) sourceTabsByManifest.set(payload.manifestId, sourceTabId);

  const tabs = await chrome.tabs.query({});
  const appTabs = tabs.filter((tab) => tab.id && tab.url && APP_URL_PATTERN.test(tab.url));
  if (appTabs.length === 0) {
    throw new Error('no MCN Fleet console tab found');
  }

  await Promise.all(appTabs.map((tab) => chrome.tabs.sendMessage(tab.id, { type: RESULT_TYPE, payload })));
}

function closeSourceTab(manifestId) {
  const tabId = sourceTabsByManifest.get(manifestId);
  if (!tabId) return;
  sourceTabsByManifest.delete(manifestId);
  chrome.tabs.remove(tabId).catch(() => undefined);
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}
