(function () {
  const RESULT_TYPE = 'GEMINI_VIDEO_RESULT';

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== RESULT_TYPE) return;

    window.postMessage({ type: RESULT_TYPE, payload: message.payload }, window.location.origin);
    sendResponse({ ok: true });
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.type !== 'GEMINI_VIDEO_RESULT_ACK') return;
    chrome.runtime.sendMessage({
      type: 'GEMINI_VIDEO_RESULT_ACK',
      manifestId: event.data.manifestId,
    });
  });
})();
