const paths = {
  clock: 'M12 2a10 10 0 1 0 .01 0z M12 6v6l4 2',
  book: 'M3 5c4-1 6 0 9 2 3-2 5-3 9-2v14c-4-1-6 0-9 2-3-2-5-3-9-2z M12 7v14',
  compass: 'M12 2a10 10 0 1 0 .01 0z M16.5 7.5l-3 6-6 3 3-6z',
  chart: 'M3 4v16h18 M7 15v-4 M12 15V7 M17 15v-6',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4 21v-2a8 8 0 0 1 16 0v2',
  layers: 'm12 3 9 5-9 5-9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  chevron: 'm6 9 6 6 6-6',
  board: 'M3 4h18v14H3z M8 21l4-3 4 3',
  expand: 'M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5',
  minus: 'M5 12h14',
  plus: 'M5 12h14 M12 5v14',
  fit: 'M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5 M8 9h8v6H8z',
  hand: 'M8 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7h-1c-2.5 0-4-1.3-5.5-3.3L3.7 14a1.6 1.6 0 0 1 2.4-2z',
  shrink: 'M3 8h5V3 M21 8h-5V3 M8 21v-5H3 M16 21v-5h5',
  pen: 'm3 21 4.8-1.2L20.2 7.4a2 2 0 0 0 0-2.8l-.8-.8a2 2 0 0 0-2.8 0L4.2 16.2z M14.6 5.8l3.6 3.6',
  eraser: 'm4 13 8.5-8.5a2 2 0 0 1 2.8 0l4.2 4.2a2 2 0 0 1 0 2.8L11 20H8z M7 10l7 7 M12 20h9',
  undo: 'M8 5 3 10l5 5 M4 10h10a6 6 0 0 1 0 12',
  redo: 'm16 5 5 5-5 5 M20 10H10a6 6 0 0 0 0 12',
  trash: 'M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  box: 'M3 4h18v16H3z M7 12l3 3 7-7',
  keyboard: 'M2 5h20v14H2z M5 9h1m3 0h1m3 0h1m3 0h1 M5 12h1m3 0h1m3 0h1m3 0h1 M7 15h10',
  check: 'm4 12 5 5L20 6',
  spark: 'm10 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2z M19 2l.8 2.2L22 5l-2.2.8L19 8l-.8-2.2L16 5l2.2-.8z',
  bulb: 'M8 15c-1-2-3-3-3-6a7 7 0 1 1 14 0c0 3-2 4-3 6l-1 2H9z M9 20h6 M10.5 22h3',
  close: 'm5 5 14 14 M19 5 5 19',
};
export function fillIcons(root = document) {
  for (const icon of root.querySelectorAll('i[data-icon]')) {
    const path = paths[icon.dataset.icon];
    if (path)
      icon.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="' +
        path +
        '"/></svg>';
  }
}
export const $ = (id) => document.getElementById(id);
export function escapeHtml(value) {
  const span = document.createElement('span');
  span.textContent = String(value ?? '');
  return span.innerHTML;
}
let toastTimer;
export function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 4500);
}
export function showDialog(kicker, title, body) {
  $('dialog-content').innerHTML =
    '<div class="dialog-kicker">' +
    escapeHtml(kicker) +
    '</div><h2 id="dialog-title">' +
    escapeHtml(title) +
    '</h2>' +
    body;
  fillIcons($('dialog-content'));
  if (!$('dialog').open) $('dialog').showModal();
}
let sdkRequest;
export function loadSdk() {
  if (globalThis.puter?.auth && globalThis.puter?.ai) return Promise.resolve();
  if (!sdkRequest)
    sdkRequest = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const fail = () => {
        clearTimeout(timer);
        script.remove();
        sdkRequest = null;
        reject(new Error('Puter could not connect. Check your connection and try again.'));
      };
      const timer = setTimeout(fail, 20000);
      script.src = 'https://js.puter.com/v2/';
      script.async = true;
      script.referrerPolicy = 'strict-origin-when-cross-origin';
      script.onload = () => {
        clearTimeout(timer);
        if (globalThis.puter?.auth) resolve();
        else fail();
      };
      script.onerror = fail;
      document.head.append(script);
    });
  return sdkRequest;
}
