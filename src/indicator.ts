// Injected into the article so transfer status survives closing the popup.
(() => {
  globalThis.removeReaderIndicator?.();
  const notice = '音声を取得中…';
  const host = document.createElement('div');
  host.lang = 'ja';
  host.style.cssText = 'all:initial;position:fixed;right:12px;bottom:12px;z-index:2147483647;pointer-events:none';
  const label = document.createElement('span');
  label.setAttribute('role', 'status');
  label.textContent = notice;
  label.style.cssText = 'display:block;background:#303134;color:white;padding:4px 9px;border-radius:12px;font:12px/1.4 system-ui,sans-serif';
  host.attachShadow({mode: 'closed'}).append(label);
  // Show progress before the first transfer statistics arrive.
  document.documentElement.append(host);
  let timer: number | undefined;

  function remove() {
    clearInterval(timer);
    host.remove();
    chrome.runtime.onMessage.removeListener(update);
    globalThis.removeReaderIndicator = undefined;
  }

  function update(message: ReaderMessage) {
    if (message.target !== 'reader-indicator') {
      return;
    }
    const msg = message;
    clearInterval(timer);
    if (msg.finished) {
      remove();
      return;
    }
    if (!msg.active && !msg.waiting) {
      host.remove();
      return;
    }
    const render = () => {
      const seconds = Math.max(0, Math.ceil((msg.until - Date.now()) / 1000));
      const wait = seconds ? '・次の送信まで' + seconds + '秒' : '';
      label.textContent = notice + ' 通信中 ' + msg.active + '件・送信待ち ' + msg.waiting + '件' + wait;
    }
    render();
    if (!host.isConnected) {
      document.documentElement.append(host);
    }
    if (msg.until > Date.now()) {
      timer = setInterval(render, 1000);
    }
  }
  chrome.runtime.onMessage.addListener(update);
  globalThis.removeReaderIndicator = remove;
})();
