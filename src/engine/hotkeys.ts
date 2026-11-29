import { canRoleAccessModule, type StaffRole } from './firestoreValidation';
import type { ModuleId } from './types';

export interface ModuleHotkeyBinding {
  moduleId: ModuleId;
  /** Physical KeyboardEvent.code (works reliably on macOS Option + key where e.key mutates) */
  code: string;
  /** Fallback key value (lowercase) for synthetic/legacy events without e.code */
  key: string;
  /** Compact display label shown in sidebar & Quick Switcher */
  keyLabel: string;
  /** Search keywords for Ctrl/Cmd+K quick-jump filtering */
  keywords: string[];
  /** Highlighted in primary quick-switch strip */
  isPrimary?: boolean;
}

export const MODULE_HOTKEYS: readonly ModuleHotkeyBinding[] = [
  {
    moduleId: 'overview',
    code: 'Digit0',
    key: '0',
    keyLabel: '0',
    keywords: ['command', 'center', 'home', 'dashboard', 'overview', 'kpi'],
    isPrimary: true,
  },
  {
    moduleId: 'pos',
    code: 'Digit1',
    key: '1',
    keyLabel: '1',
    keywords: ['pos', 'sales', 'billing', 'counter', 'invoice', 'upi', 'barcode', 'scale'],
    isPrimary: true,
  },
  {
    moduleId: 'recipes',
    code: 'Digit2',
    key: '2',
    keyLabel: '2',
    keywords: ['recipe', 'bom', 'formula', 'ingredients', 'costing'],
  },
  {
    moduleId: 'production',
    code: 'Digit3',
    key: '3',
    keyLabel: '3',
    keywords: ['production', 'batch', 'halwai', 'kitchen', 'yield', 'forecast'],
    isPrimary: true,
  },
  {
    moduleId: 'raw-materials',
    code: 'Digit4',
    key: '4',
    keyLabel: '4',
    keywords: ['raw', 'materials', 'purchase', 'grn', 'milk', 'gwala', 'supplier', 'stock'],
  },
  {
    moduleId: 'finished-goods',
    code: 'Digit5',
    key: '5',
    keyLabel: '5',
    keywords: ['finished', 'goods', 'expiry', 'freshness', 'wastage', 'fefo', 'lots'],
  },
  {
    moduleId: 'transfers',
    code: 'Digit6',
    key: '6',
    keyLabel: '6',
    keywords: ['branch', 'transfers', 'dispatch', 'manifest', 'transit'],
  },
  {
    moduleId: 'profitability',
    code: 'Digit7',
    key: '7',
    keyLabel: '7',
    keywords: ['cost', 'profit', 'margin', 'abc', 'xyz', 'matrix', 'pnl'],
  },
  {
    moduleId: 'marketing',
    code: 'Digit8',
    key: '8',
    keyLabel: '8',
    keywords: ['marketing', 'roi', 'campaigns', 'offers', 'festival'],
  },
  {
    moduleId: 'finance',
    code: 'Digit9',
    key: '9',
    keyLabel: '9',
    keywords: ['finance', 'ledger', 'udhaar', 'credit', 'gst', 'cash', 'tally', 'expense', 'shift'],
    isPrimary: true,
  },
  {
    moduleId: 'intelligence',
    code: 'KeyA',
    key: 'a',
    keyLabel: 'A',
    keywords: ['ai', 'intelligence', 'advisor', 'hindi', 'voice', 'charts'],
  },
  {
    moduleId: 'settings',
    code: 'KeyS',
    key: 's',
    keyLabel: 'S',
    keywords: ['settings', 'setup', 'gstin', 'fssai', 'staff', 'go-live', 'branches'],
  },
];

/** Mnemonic Alt+Letter aliases for quick counter switching */
export const MNEMONIC_MODULE_ALIASES: ReadonlyArray<{
  code: string;
  key: string;
  moduleId: ModuleId;
  label: string;
}> = [
  { code: 'KeyP', key: 'p', moduleId: 'production', label: 'P' },
  { code: 'KeyF', key: 'f', moduleId: 'finance', label: 'F' },
  { code: 'KeyB', key: 'b', moduleId: 'pos', label: 'B' },
];

export type GlobalHotkeyAction =
  | { type: 'NAVIGATE_MODULE'; moduleId: ModuleId; shortcutLabel: string }
  | { type: 'TOGGLE_QUICK_SWITCHER' }
  | { type: 'CLOSE_OVERLAY' };

export interface HotkeyEventLike {
  key: string;
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  const tag = el.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}

export function formatShortcut(keyLabel: string, mac = isMacPlatform()): string {
  return mac ? `⌥${keyLabel}` : `Alt+${keyLabel}`;
}

export function formatQuickSwitcherShortcut(mac = isMacPlatform()): string {
  return mac ? '⌘K' : 'Ctrl+K';
}

export function getHotkeyForModule(moduleId: ModuleId): ModuleHotkeyBinding | undefined {
  return MODULE_HOTKEYS.find((item) => item.moduleId === moduleId);
}

/**
 * Pure hotkey resolver.
 * - Ctrl/Cmd + K toggles the Quick Switcher everywhere (even from inputs).
 * - Escape closes open overlays.
 * - Alt + 0..9 / Alt + A / Alt + S / Alt + B (POS) / Alt + P (Production) / Alt + F (Finance)
 *   switch directly to the target module when not typing in an input field and permitted by staff role.
 * - '?' (outside inputs) opens the Quick Switcher / Hotkey Guide.
 * - Never triggers on plain unmodified keys so USB/Bluetooth barcode scanners stay 100% unaffected.
 */
export function resolveGlobalHotkey(
  e: HotkeyEventLike,
  options: {
    isEditableTarget: boolean;
    role: StaffRole | null;
    isMac?: boolean;
    isOverlayOpen?: boolean;
  }
): GlobalHotkeyAction | null {
  if (e.repeat) return null;

  const keyLower = (e.key || '').toLowerCase();
  const code = e.code || '';
  const mac = options.isMac ?? false;

  // 1. Escape closes overlays
  if (e.key === 'Escape' && options.isOverlayOpen) {
    return { type: 'CLOSE_OVERLAY' };
  }

  // 2. Ctrl+K / Cmd+K toggles Quick Switcher anywhere
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (code === 'KeyK' || keyLower === 'k')) {
    return { type: 'TOGGLE_QUICK_SWITCHER' };
  }

  // Never intercept typing inside inputs/textareas/selects
  if (options.isEditableTarget) {
    return null;
  }

  // 3. '?' or Alt+/ opens Quick Switcher & Hotkey Reference
  if (
    (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') ||
    (e.altKey && !e.ctrlKey && !e.metaKey && (code === 'Slash' || e.key === '/'))
  ) {
    return { type: 'TOGGLE_QUICK_SWITCHER' };
  }

  // 4. Alt + <key> direct module switch (never fires on plain barcode scans)
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    const primary = MODULE_HOTKEYS.find(
      (b) => (code && b.code === code) || (!code && b.key === keyLower) || b.key === keyLower
    );
    if (primary && canRoleAccessModule(options.role, primary.moduleId)) {
      return {
        type: 'NAVIGATE_MODULE',
        moduleId: primary.moduleId,
        shortcutLabel: formatShortcut(primary.keyLabel, mac),
      };
    }

    const alias = MNEMONIC_MODULE_ALIASES.find(
      (a) => (code && a.code === code) || (!code && a.key === keyLower) || a.key === keyLower
    );
    if (alias && canRoleAccessModule(options.role, alias.moduleId)) {
      return {
        type: 'NAVIGATE_MODULE',
        moduleId: alias.moduleId,
        shortcutLabel: formatShortcut(alias.label, mac),
      };
    }
  }

  return null;
}
