/*
 * Docent chat widget. Paste on a website before the closing body tag:
 *   <script src="https://YOUR-DOCENT-SITE/widget.js" defer></script>
 * It adds a round button in the bottom-right corner that opens the chat in a frame.
 * The frame only loads on websites listed in Branding and embed (see proxy.ts).
 */
(function () {
  if (window.__docentWidget) return;
  window.__docentWidget = true;

  var script = document.currentScript || document.querySelector('script[src$="/widget.js"]');
  var origin = new URL(script.src, location.href).origin;

  var button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', 'Open chat');
  button.setAttribute('aria-expanded', 'false');
  button.innerHTML =
    '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  button.style.cssText =
    'position:fixed;right:20px;bottom:20px;z-index:2147483000;width:56px;height:56px;border:0;border-radius:50%;' +
    'background:#1d6b62;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;' +
    'box-shadow:0 8px 24px rgba(23,38,42,.3)';

  var frame = document.createElement('iframe');
  frame.src = origin + '/embed';
  frame.title = 'Chat';
  frame.setAttribute('loading', 'eager');
  frame.style.cssText =
    'position:fixed;z-index:2147483001;border:0;background:#fbfcf9;display:none;box-shadow:0 16px 48px rgba(23,38,42,.35)';

  // A panel on wide screens; the whole screen on phones.
  function place() {
    var phone = window.innerWidth < 640;
    frame.style.right = phone ? '0' : '20px';
    frame.style.bottom = phone ? '0' : '88px';
    frame.style.width = phone ? '100%' : '380px';
    frame.style.height = phone ? '100%' : 'min(640px, calc(100vh - 120px))';
    frame.style.borderRadius = phone ? '0' : '14px';
  }

  function setOpen(open) {
    frame.style.display = open ? 'block' : 'none';
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Close chat' : 'Open chat');
    if (window.innerWidth < 640) button.style.display = open ? 'none' : 'flex';
    if (open) frame.focus();
  }

  button.addEventListener('click', function () {
    setOpen(frame.style.display === 'none');
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && frame.style.display !== 'none') setOpen(false);
  });
  window.addEventListener('resize', place);

  // Messages from the chat frame: only trust ones from the Docent site itself.
  window.addEventListener('message', function (event) {
    if (event.origin !== origin || !event.data) return;
    if (event.data.type === 'docent:ready' && /^#[0-9a-f]{6}$/i.test(event.data.accentColor)) {
      button.style.background = event.data.accentColor;
      if (typeof event.data.name === 'string') button.setAttribute('aria-label', 'Open chat with ' + event.data.name);
    }
    if (event.data.type === 'docent:close') {
      setOpen(false);
      button.focus();
    }
  });

  place();
  document.body.appendChild(frame);
  document.body.appendChild(button);
})();
