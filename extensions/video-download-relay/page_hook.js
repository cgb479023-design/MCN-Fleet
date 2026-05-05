(function () {
  const MESSAGE_TYPE = 'GEMINI_VIDEO_CANDIDATE';
  const mediaUrlPattern = /(https?:\/\/[^\s"'<>]+(?:\.mp4|\.webm|videoplayback|video|cdn)[^\s"'<>]*)/gi;
  const seen = new Set();

  function emit(url, source) {
    if (!url || seen.has(url)) return;
    seen.add(url);
    window.postMessage({ type: MESSAGE_TYPE, url, source }, '*');
  }

  function scanText(value, source) {
    if (typeof value !== 'string') return;
    for (const match of value.matchAll(mediaUrlPattern)) {
      emit(match[1], source);
    }
  }

  function wrapConsole(level) {
    const original = console[level];
    console[level] = function (...args) {
      for (const arg of args) {
        try {
          scanText(typeof arg === 'string' ? arg : JSON.stringify(arg), `console:${level}`);
        } catch {
          scanText(String(arg), `console:${level}`);
        }
      }
      return original.apply(this, args);
    };
  }

  ['log', 'warn', 'error', 'debug', 'info'].forEach(wrapConsole);

  const originalFetch = window.fetch;
  window.fetch = async function (...args) {
    const requestUrl = typeof args[0] === 'string' ? args[0] : args[0]?.url;
    scanText(requestUrl, 'fetch');
    const response = await originalFetch.apply(this, args);
    scanText(response.url, 'fetch:response');
    return response;
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    scanText(String(url || ''), 'xhr');
    return originalOpen.call(this, method, url, ...rest);
  };

  if ('PerformanceObserver' in window) {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        scanText(entry.name, 'resource');
      }
    });
    observer.observe({ entryTypes: ['resource'] });
  }
})();
