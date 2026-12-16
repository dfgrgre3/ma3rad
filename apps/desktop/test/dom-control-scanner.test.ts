import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
const w = dom.window as any;
for (const key of ['window', 'document', 'MutationObserver', 'NodeFilter', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'HTMLTableElement', 'HTMLImageElement', 'HTMLVideoElement', 'HTMLAnchorElement', 'Event', 'Node', 'Element']) {
  if (!(key in globalThis)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === 'window' ? w : w[key] ?? (globalThis as any)[key] });
  }
}

const { scanVisibleControls, countPositionalIds } = await import('../src/services/domains/platform/domControlScanner.ts');
const { applyControlOverrides, isSafeHref } = await import('../src/contexts/controlOverridesApplier.ts');
const { waitForPageSettled } = await import('../src/services/domains/platform/pageSettle.ts');

const reset = (html: string) => { document.body.innerHTML = html; };

test('shared scanner covers every control kind, ignores the scan overlay', () => {
  reset(`
    <button id="save">حفظ</button>
    <input name="customer" placeholder="العميل"/>
    <select data-control-id="status"><option value="a">أ</option></select>
    <table id="t1"><thead><tr><th data-column="name">الاسم</th></tr></thead></table>
    <a href="/x" id="lnk">رابط</a><img src="/a.png" alt="a"/>
    <section id="sec1"><h2>قسم</h2></section>
    <div data-platform-scan-overlay><button>تقدم المسح</button><input/></div>`);
  const c = scanVisibleControls(document.body, '/sales');
  assert.equal(c.route, '/sales');
  assert.deepEqual(c.buttons.map((b) => b.id), ['save']);
  assert.equal(c.inputs?.length, 1);
  assert.equal(c.inputs?.[0].id, 'customer');
  assert.equal(c.dropdowns?.[0].id, 'status');
  assert.equal(c.tables?.[0].columns[0].id, 'name');
  assert.equal(c.links?.[0].id, 'lnk');
  assert.equal(c.images?.length, 1);
  assert.equal(c.sections?.[0].id, 'sec1');
});

test('countPositionalIds flags only elements without a stable identifier', () => {
  reset('<input id="a"/><input name="b"/><input data-control-id="c"/><input/><table></table>');
  assert.equal(countPositionalIds(), 2);
});

test('applier uses the same ids as the scanner and blocks unsafe values', () => {
  reset('<input name="customer"/><a id="lnk" href="/x">x</a><table id="t1"><thead><tr><th data-column="a">A</th><th data-column="b">B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>');
  applyControlOverrides(document.body, {
    route: '/s', title: '', enabled: true, readOnly: false, buttons: [], texts: [], updatedAt: '',
    inputs: [{ id: 'customer', label: '', type: 'text', visible: true, disabled: true, readOnly: false, required: true }],
    links: [{ id: 'lnk', label: '', href: '', visible: true, disabled: false, customHref: 'javascript:alert(1)' }],
    tables: [{ id: 't1', label: '', visible: true, readOnly: false, allowAdd: true, allowDelete: true, allowEdit: true, columns: [{ id: 'b', label: 'B', visible: false, sortable: false, filterable: false }] }],
  } as any);
  const input = document.querySelector('input') as HTMLInputElement;
  assert.equal(input.disabled, true);
  assert.equal(input.required, true);
  assert.equal(document.getElementById('lnk')!.getAttribute('href'), '/x', 'javascript: href rejected');
  const cells = document.querySelectorAll('tbody td');
  assert.equal((cells[1] as HTMLElement).style.display, 'none');
  assert.equal((cells[0] as HTMLElement).style.display, '');
  assert.equal(isSafeHref('javascript:alert(1)'), false);
});

test('waitForPageSettled waits for late renders instead of a fixed delay', async () => {
  reset('<div id="root"></div>');
  const root = document.getElementById('root')!;
  // Content arrives in two bursts, 120ms apart (a fixed 180ms wait would miss the second).
  setTimeout(() => { root.innerHTML = '<span class="animate-pulse">...</span>'; }, 20);
  setTimeout(() => { root.innerHTML = '<button>جاهز</button>'; }, 140);
  const r = await waitForPageSettled({ quietMs: 80, maxMs: 2000 });
  assert.equal(r.settled, true);
  assert.ok(document.querySelector('button'), 'final content present when settled');
});

test('waitForPageSettled gives up at the cap on a perpetually busy page', async () => {
  reset('<div aria-busy="true" id="b"></div>');
  const r = await waitForPageSettled({ quietMs: 30, maxMs: 200 });
  assert.equal(r.settled, false);
  assert.ok(r.waitedMs >= 190 && r.waitedMs < 1000);
});
