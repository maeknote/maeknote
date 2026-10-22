// Activity prelude for HTML pages embedded in the app's preview iframe.
//
// The renderer tells the page whether it is the visible preview with
// `{ type: 'maek:preview-activity', active }`. While inactive (or while the app
// window is hidden), recurring *function* `setInterval` callbacks are skipped.
// Nothing else changes: `setTimeout` (including debounced saves), string
// intervals, requestAnimationFrame, network requests, permissions and the page
// API keep their normal behaviour, and DOM / application state is preserved.
// Pages can listen for the `maek:preview-activity` window event to pause more.
//
// The prelude does nothing in a top-level browser window (standalone pages).

export const PREVIEW_ACTIVITY_MESSAGE = 'maek:preview-activity'
export const PREVIEW_READY_MESSAGE = 'maek:preview-ready'

const activityScript = String.raw`<script data-maek-preview-runtime>
(() => {
  if (window.parent === window) return;
  // Active until the app says otherwise, so a lost message never freezes a page.
  let active = true;
  const nativeSetInterval = window.setInterval.bind(window);
  window.setInterval = function (callback, delay, ...args) {
    if (typeof callback !== 'function') return nativeSetInterval(callback, delay, ...args);
    return nativeSetInterval(() => {
      if (active && !document.hidden) callback.apply(window, args);
    }, delay);
  };
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const data = event.data;
    if (!data || data.type !== '${PREVIEW_ACTIVITY_MESSAGE}' || typeof data.active !== 'boolean') return;
    if (active === data.active) return;
    active = data.active;
    window.dispatchEvent(new CustomEvent('${PREVIEW_ACTIVITY_MESSAGE}', { detail: { active } }));
  });
  window.parent.postMessage({ type: '${PREVIEW_READY_MESSAGE}' }, '*');
})();
</script>`

/** Inserts the prelude before any page script (right after `<head>` when present). */
export function withPreviewActivity(html: string): string {
  if (/<head(?:\s[^>]*)?>/i.test(html))
    return html.replace(/<head(?:\s[^>]*)?>/i, (head) => head + activityScript)
  if (/<!doctype[^>]*>/i.test(html))
    return html.replace(/<!doctype[^>]*>/i, (doctype) => doctype + activityScript)
  return activityScript + html
}
