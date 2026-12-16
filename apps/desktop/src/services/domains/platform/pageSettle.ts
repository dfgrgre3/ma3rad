/**
 * Resolve once the page has *settled* instead of sleeping a fixed time:
 * the DOM must be quiet (no mutations) for `quietMs`, nothing may be marked
 * busy, and no loading skeleton/spinner may remain. A hard cap prevents a
 * page with a perpetual animation from hanging the whole scan.
 */
export function waitForPageSettled(
  opts: { quietMs?: number; maxMs?: number; root?: Node } = {},
): Promise<{ settled: boolean; waitedMs: number }> {
  const quietMs = opts.quietMs ?? 220;
  const maxMs = opts.maxMs ?? 5000;
  const root = opts.root ?? document.body;
  const started = performance.now();
  const isBusy = () =>
    Boolean(document.querySelector('[aria-busy="true"], [data-loading="true"], .animate-pulse, .animate-spin'));

  return new Promise((resolve) => {
    let quietTimer = 0;
    let finished = false;
    const finish = (settled: boolean) => {
      if (finished) return;
      finished = true;
      observer.disconnect();
      window.clearTimeout(quietTimer);
      window.clearTimeout(capTimer);
      resolve({ settled, waitedMs: Math.round(performance.now() - started) });
    };
    const armQuietTimer = () => {
      window.clearTimeout(quietTimer);
      quietTimer = window.setTimeout(() => {
        if (isBusy()) armQuietTimer();
        else finish(true);
      }, quietMs);
    };
    const observer = new MutationObserver(() => armQuietTimer());
    observer.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
    const capTimer = window.setTimeout(() => finish(false), maxMs);
    armQuietTimer();
  });
}
