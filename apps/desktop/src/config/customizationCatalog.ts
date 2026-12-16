/**
 * Unified customization catalog — types shared by the local ERP and the
 * platform control plane.
 *
 * Two things are deliberately kept separate here:
 *  - `terminology` overrides: rename a business term (العملاء ← العملاء المحتمليين)
 *    at any configuration scope (tenant / company / branch / device / user).
 *  - `custom pages`: fully administrator-defined pages (label, group, icon,
 *    content blocks) that are appended to the hard-coded route manifest at
 *    runtime. Custom pages render through the generic DynamicPage component —
 *    no source code change is required to add one.
 *
 * All persistence lives in the local SQLite database (see migration 286) so
 * it survives restarts, is included in backups and is replicated by sync.
 */

import type { ConfigurationScopeType } from './configurationScopes';

export type CustomizationDomain = 'terminology' | 'page' | 'text';

export interface CustomizationEntry {
  /** Domain of the customization. */
  domain: CustomizationDomain;
  /** Terminology key, page path or text key. */
  key: string;
  /** Configuration scope that owns this entry ('organization' = local global). */
  scopeType: ConfigurationScopeType | 'organization';
  /** Scope identifier (company/branch/device/user id, tenant id, or ''). */
  scopeId: string;
  /** Arabic display label / replacement text. */
  value: string;
}

export interface CustomPageBlock {
  id: string;
  kind: 'heading' | 'paragraph' | 'metric' | 'link' | 'table';
  label: string;
  value: string;
  note?: string;
}

export interface CustomPage {
  id: string;
  /** Route path, e.g. `/custom/exhibition-report`. Always starts with `/custom/`. */
  path: string;
  label: string;
  groupId: string;
  icon: string;
  description: string;
  /** JSON-encoded CustomPageBlock[] in storage, parsed by the service. */
  blocks: CustomPageBlock[];
  enabled: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export const CUSTOM_PAGE_PATH_PREFIX = '/custom/';

export function normalizeCustomPagePath(path: string): string {
  const trimmed = String(path || '').trim();
  if (!trimmed) return '';
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withSlash.startsWith(CUSTOM_PAGE_PATH_PREFIX)
    ? withSlash
    : `${CUSTOM_PAGE_PATH_PREFIX}${withSlash.replace(/^\/+/, '')}`;
}

export const CUSTOM_PAGE_GROUP_LABEL = 'صفحات مخصصة';

/** Default empty blocks used when an administrator creates a page. */
export function emptyCustomPageBlocks(): CustomPageBlock[] {
  return [{ id: 'intro', kind: 'paragraph', label: 'نبذة', value: '' }];
}
