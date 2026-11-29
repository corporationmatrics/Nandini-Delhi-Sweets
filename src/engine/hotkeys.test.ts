import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatQuickSwitcherShortcut,
  formatShortcut,
  getHotkeyForModule,
  MODULE_HOTKEYS,
  resolveGlobalHotkey,
} from './hotkeys';

test('Alt+1, Alt+3, and Alt+9 navigate directly to POS, Production, and Finance', () => {
  const pos = resolveGlobalHotkey(
    { key: '1', code: 'Digit1', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: null, isMac: false }
  );
  assert.deepEqual(pos, {
    type: 'NAVIGATE_MODULE',
    moduleId: 'pos',
    shortcutLabel: 'Alt+1',
  });

  const prod = resolveGlobalHotkey(
    { key: '3', code: 'Digit3', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: null, isMac: false }
  );
  assert.deepEqual(prod, {
    type: 'NAVIGATE_MODULE',
    moduleId: 'production',
    shortcutLabel: 'Alt+3',
  });

  const fin = resolveGlobalHotkey(
    { key: '9', code: 'Digit9', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: null, isMac: false }
  );
  assert.deepEqual(fin, {
    type: 'NAVIGATE_MODULE',
    moduleId: 'finance',
    shortcutLabel: 'Alt+9',
  });
});

test('macOS Option+Digit/Letter resolves cleanly via e.code even when e.key produces special chars', () => {
  const macPos = resolveGlobalHotkey(
    { key: '¡', code: 'Digit1', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: 'owner', isMac: true }
  );
  assert.deepEqual(macPos, {
    type: 'NAVIGATE_MODULE',
    moduleId: 'pos',
    shortcutLabel: '⌥1',
  });

  const macProdAlias = resolveGlobalHotkey(
    { key: 'π', code: 'KeyP', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: 'owner', isMac: true }
  );
  assert.deepEqual(macProdAlias, {
    type: 'NAVIGATE_MODULE',
    moduleId: 'production',
    shortcutLabel: '⌥P',
  });

  const macFinAlias = resolveGlobalHotkey(
    { key: 'ƒ', code: 'KeyF', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: 'owner', isMac: true }
  );
  assert.deepEqual(macFinAlias, {
    type: 'NAVIGATE_MODULE',
    moduleId: 'finance',
    shortcutLabel: '⌥F',
  });
});

test('Ctrl+K / Cmd+K toggles Quick Switcher even from inputs, while Alt/plain keys ignore inputs', () => {
  const cmdK = resolveGlobalHotkey(
    { key: 'k', code: 'KeyK', altKey: false, ctrlKey: false, metaKey: true, shiftKey: false },
    { isEditableTarget: true, role: null, isMac: true }
  );
  assert.deepEqual(cmdK, { type: 'TOGGLE_QUICK_SWITCHER' });

  const altInInput = resolveGlobalHotkey(
    { key: '1', code: 'Digit1', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: true, role: null, isMac: false }
  );
  assert.equal(altInInput, null);

  // Unmodified digits (like USB barcode scanner wedge bursts) must never trigger navigation
  const barcodeDigit = resolveGlobalHotkey(
    { key: '1', code: 'Digit1', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: null, isMac: false }
  );
  assert.equal(barcodeDigit, null);
});

test('RBAC prevents restricted staff roles from jumping into unauthorized modules via hotkeys', () => {
  // Cashier can jump to POS (Alt+1), but NOT Production (Alt+3) or Finance (Alt+9)
  const cashierPos = resolveGlobalHotkey(
    { key: '1', code: 'Digit1', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: 'cashier', isMac: false }
  );
  assert.equal(cashierPos?.type, 'NAVIGATE_MODULE');
  if (cashierPos?.type === 'NAVIGATE_MODULE') {
    assert.equal(cashierPos.moduleId, 'pos');
  }

  const cashierFinance = resolveGlobalHotkey(
    { key: '9', code: 'Digit9', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: 'cashier', isMac: false }
  );
  assert.equal(cashierFinance, null);

  // Halwai can jump to Production (Alt+3) and Alt+P, but NOT POS (Alt+1)
  const halwaiProd = resolveGlobalHotkey(
    { key: 'p', code: 'KeyP', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: 'halwai', isMac: false }
  );
  assert.equal(halwaiProd?.type, 'NAVIGATE_MODULE');
  if (halwaiProd?.type === 'NAVIGATE_MODULE') {
    assert.equal(halwaiProd.moduleId, 'production');
  }

  const halwaiPos = resolveGlobalHotkey(
    { key: '1', code: 'Digit1', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false },
    { isEditableTarget: false, role: 'halwai', isMac: false }
  );
  assert.equal(halwaiPos, null);
});

test('Every module has a unique hotkey binding and clean platform formatting', () => {
  const codes = new Set(MODULE_HOTKEYS.map((b) => b.code));
  assert.equal(codes.size, MODULE_HOTKEYS.length);
  assert.equal(getHotkeyForModule('pos')?.code, 'Digit1');
  assert.equal(formatShortcut('1', false), 'Alt+1');
  assert.equal(formatShortcut('1', true), '⌥1');
  assert.equal(formatQuickSwitcherShortcut(false), 'Ctrl+K');
  assert.equal(formatQuickSwitcherShortcut(true), '⌘K');
});
