import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';

test('getting started card guides a fresh install and can be dismissed', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost',
    pretendToBeVisual: true,
  });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom.window });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.window.document });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: dom.window.HTMLElement });
  Object.defineProperty(globalThis, 'MutationObserver', { configurable: true, value: dom.window.MutationObserver });
  Object.defineProperty(globalThis, 'getComputedStyle', {
    configurable: true,
    value: dom.window.getComputedStyle.bind(dom.window),
  });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    writable: true,
    value: true,
  });

  const { cleanup, fireEvent, render, screen, waitFor } = await import('@testing-library/react');
  const React = await import('react');
  const { MemoryRouter } = await import('react-router-dom');
  const { GettingStartedCard } = await import('../src/components/dashboard/GettingStartedCard.tsx');
  const { AuthService } = await import('../src/services/domains/auth/AuthService.ts');
  const { PermissionService } = await import('../src/services/domains/auth/PermissionService.ts');
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) __u.mustChangePassword = false; }

  const ui = () =>
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(GettingStartedCard),
    );

  const { unmount } = render(ui());

  // A fresh database has no products/customers/invoices, so every reachable
  // step renders as an actionable link.
  await waitFor(() => {
    assert.ok(screen.getByText('خطوات البدء السريع'));
  });
  const productStep = await screen.findByText('أضف أول منتج أو خدمة');
  assert.ok(productStep.closest('a'));
  assert.ok(screen.getByText('أضف أول عميل').closest('a'));
  const saleStep = screen.getByText('سجّل أول فاتورة بيع');
  assert.ok(saleStep.closest('a'));

  // Dismissal persists and hides the card.
  fireEvent.click(screen.getByLabelText('إخفاء خطوات البدء'));
  assert.equal(screen.queryByText('خطوات البدء السريع'), null);
  unmount();

  // Once dismissed the card stays hidden for later mounts.
  render(ui());
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(screen.queryByText('خطوات البدء السريع'), null);
  cleanup();
});
