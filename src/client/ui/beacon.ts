/**
 * The earliest proof that an entry point started executing. It imports
 * nothing, so it runs before React and every other module: if this reaches the
 * server log, the page's script was downloaded and started. If it never
 * arrives, the page itself was not served.
 *
 * Fire and forget. Nothing is stored; the server only writes it to its log.
 */
const send = (event: string): void => {
  fetch('/api/client-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, entry: 'script-start' }),
    keepalive: true,
  }).catch(() => undefined);
};

/** Reports once at script start and once more when the whole window has loaded. */
export function beacon(event: string): void {
  send(`${event}-script-start`);
  if (document.readyState === 'complete') send(`${event}-window-load`);
  else window.addEventListener('load', () => send(`${event}-window-load`));
}
