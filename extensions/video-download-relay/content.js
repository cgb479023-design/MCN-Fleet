(function () {
  const RESULT_TYPE = 'GEMINI_VIDEO_RESULT';
  const CANDIDATE_TYPE = 'GEMINI_VIDEO_CANDIDATE';
  const POLL_INTERVAL_MS = 2000;
  const MAX_WAIT_MS = 15 * 60 * 1000;
  const HISTORY_POLL_AFTER_MS = 90 * 1000;
  const candidateUrls = new Set();

  const manifestId =
    new URLSearchParams(window.location.search).get('manifestId') ||
    new URLSearchParams(window.location.search).get('jobId') ||
    new URLSearchParams(window.location.search).get('promptId') ||
    `extension-${Date.now()}`;

  injectPageHook();
  startPolling();

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.type !== CANDIDATE_TYPE) return;
    queueCandidate(event.data.url, event.data.source || 'page');
  });

  function injectPageHook() {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('page_hook.js');
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
  }

  function startPolling() {
    const startedAt = Date.now();
    const timer = window.setInterval(async () => {
      for (const candidate of collectDomCandidates()) {
        queueCandidate(candidate.url, candidate.source);
      }

      if (Date.now() - startedAt > HISTORY_POLL_AFTER_MS) {
        for (const candidate of await collectHistoryCandidates()) {
          queueCandidate(candidate.url, candidate.source);
        }
      }

      if (Date.now() - startedAt > MAX_WAIT_MS) {
        window.clearInterval(timer);
      }
    }, POLL_INTERVAL_MS);
  }

  function collectDomCandidates() {
    const candidates = [];
    document.querySelectorAll('video[src], video source[src], a[href], [data-url], [data-src]').forEach((el) => {
      const url =
        el.getAttribute('src') ||
        el.getAttribute('href') ||
        el.getAttribute('data-url') ||
        el.getAttribute('data-src');
      if (isMediaLikeUrl(url)) candidates.push({ url: absoluteUrl(url), source: 'dom' });
    });
    return candidates;
  }

  async function collectHistoryCandidates() {
    const urls = ['/history', '/library', '/my-creations', '/dashboard'];
    const candidates = [];
    for (const path of urls) {
      try {
        const response = await fetch(new URL(path, window.location.origin), { credentials: 'include' });
        if (!response.ok) continue;
        const html = await response.text();
        for (const url of extractMediaUrls(html)) {
          candidates.push({ url: absoluteUrl(url), source: 'history' });
        }
      } catch {
        // History recovery is opportunistic.
      }
    }
    return candidates;
  }

  function extractMediaUrls(text) {
    const matches = text.match(/https?:\/\/[^"'<>]+(?:\.mp4|\.webm|videoplayback|video|cdn)[^"'<>]*/gi);
    return matches || [];
  }

  function queueCandidate(url, source) {
    const normalizedUrl = absoluteUrl(url);
    if (!isMediaLikeUrl(normalizedUrl) || candidateUrls.has(normalizedUrl)) return;
    candidateUrls.add(normalizedUrl);
    resolveCandidate(normalizedUrl, source);
  }

  async function resolveCandidate(url, source) {
    try {
      if (url.startsWith('blob:')) {
        const payload = await blobUrlToPayload(url, source);
        await chrome.runtime.sendMessage({ type: RESULT_TYPE, payload, sourceTabId: null });
        return;
      }

      await chrome.runtime.sendMessage({
        type: 'DOWNLOAD_VIDEO_URL',
        manifestId,
        url,
        source,
      });
    } catch (error) {
      console.warn('[MCN Relay] candidate resolution failed', error);
    }
  }

  async function blobUrlToPayload(url, source) {
    const response = await fetch(url);
    const blob = await response.blob();
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read video blob'));
      reader.onloadend = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
    const [meta, base64] = String(dataUrl).split(',');
    return {
      type: RESULT_TYPE,
      manifestId,
      source,
      sourceUrl: url,
      mimeType: meta.match(/^data:([^;]+);base64$/)?.[1] || blob.type || 'video/mp4',
      base64,
      createdAt: new Date().toISOString(),
    };
  }

  function absoluteUrl(url) {
    if (!url) return '';
    if (url.startsWith('blob:') || url.startsWith('http')) return url;
    try {
      return new URL(url, window.location.href).href;
    } catch {
      return '';
    }
  }

  function isMediaLikeUrl(url) {
    return !!url && /blob:|\.mp4|\.webm|videoplayback|video|cdn/i.test(url);
  }
})();
