import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Keyboard, Search, ShoppingBag, X } from 'lucide-react';
import { canRoleAccessModule, type StaffRole } from '../engine/firestoreValidation';
import {
  formatQuickSwitcherShortcut,
  formatShortcut,
  getHotkeyForModule,
  isMacPlatform,
  MODULE_HOTKEYS,
} from '../engine/hotkeys';
import type { ModuleId } from '../engine/types';
import { NAV_MODULES } from './Layout';

interface QuickSwitcherModalProps {
  open: boolean;
  activeModule: ModuleId;
  role: StaffRole | null;
  onSelectModule: (moduleId: ModuleId) => void;
  onOpenStorefront: () => void;
  onOpenGlobe: () => void;
  onClose: () => void;
}

interface SwitcherItem {
  id: string;
  label: string;
  description: string;
  num: string;
  shortcut: string;
  aliasHint?: string;
  keywords: string;
  isCurrent: boolean;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  onSelect: () => void;
}

export function QuickSwitcherModal({
  open,
  activeModule,
  role,
  onSelectModule,
  onOpenStorefront,
  onOpenGlobe,
  onClose,
}: QuickSwitcherModalProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mac = useMemo(() => isMacPlatform(), []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  const allItems = useMemo<SwitcherItem[]>(() => {
    const aliasByModule: Partial<Record<ModuleId, string>> = {
      pos: formatShortcut('B', mac),
      production: formatShortcut('P', mac),
      finance: formatShortcut('F', mac),
    };

    const moduleItems: SwitcherItem[] = NAV_MODULES.filter((m) =>
      canRoleAccessModule(role, m.id)
    ).map((m) => {
      const binding = getHotkeyForModule(m.id);
      return {
        id: m.id,
        label: m.label,
        description: m.shortDesc,
        num: m.num,
        shortcut: binding ? formatShortcut(binding.keyLabel, mac) : '',
        aliasHint: aliasByModule[m.id],
        keywords: `${m.num} ${m.label} ${m.shortDesc} ${(binding?.keywords ?? []).join(' ')}`.toLowerCase(),
        isCurrent: activeModule === m.id,
        icon: m.icon,
        onSelect: () => {
          onSelectModule(m.id);
          onClose();
        },
      };
    });

    const utilityItems: SwitcherItem[] = [
      {
        id: 'action-storefront',
        label: 'Customer Website & Online Orders',
        description: 'Public sweet menu, gift boxes & wedding enquiries',
        num: 'WEB',
        shortcut: '',
        keywords: 'customer website storefront menu gift box wedding online orders',
        isCurrent: false,
        icon: ShoppingBag,
        onSelect: () => {
          onClose();
          onOpenStorefront();
        },
      },
      {
        id: 'action-globe',
        label: '3D Network Globe',
        description: 'Interactive multi-branch supply chain visualization',
        num: '3D',
        shortcut: '',
        keywords: '3d network globe map supply chain branches',
        isCurrent: false,
        icon: Globe,
        onSelect: () => {
          onClose();
          onOpenGlobe();
        },
      },
    ];

    return [...moduleItems, ...utilityItems];
  }, [activeModule, mac, onClose, onOpenGlobe, onOpenStorefront, onSelectModule, role]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter((item) => item.keywords.includes(q));
  }, [allItems, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const primaryQuickBindings = useMemo(
    () =>
      MODULE_HOTKEYS.filter((b) => b.isPrimary && canRoleAccessModule(role, b.moduleId)).map((b) => {
        const nav = NAV_MODULES.find((m) => m.id === b.moduleId);
        return {
          moduleId: b.moduleId,
          label: nav?.label ?? b.moduleId,
          shortcut: formatShortcut(b.keyLabel, mac),
        };
      }),
    [mac, role]
  );

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (filteredItems.length > 0 ? (prev + 1) % filteredItems.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filteredItems.length > 0 ? (prev - 1 + filteredItems.length) % filteredItems.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredItems[selectedIndex];
      target?.onSelect();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick module switcher and keyboard shortcuts"
      data-testid="quick-switcher-modal"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/55 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[78vh]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Search Input Header */}
        <div
          className="flex items-center gap-3 px-4 py-3.5 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <Search className="w-4.5 h-4.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Jump to module (POS, Production, Finance, Udhaar, Milk, GST)…"
            className="flex-1 bg-transparent text-sm outline-none placeholder:opacity-60"
            aria-label="Search modules"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick switcher"
            className="p-1.5 rounded-lg transition-colors hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Primary Counter Hotkeys Bar */}
        {primaryQuickBindings.length > 0 && !query.trim() && (
          <div
            className="px-4 py-2.5 border-b flex flex-wrap items-center gap-2 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-surface-muted)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span className="inline-flex items-center gap-1 font-semibold mr-1" style={{ color: 'var(--text-muted)' }}>
              <Keyboard className="w-3.5 h-3.5" />
              <span>Primary:</span>
            </span>
            {primaryQuickBindings.map((item) => (
              <button
                key={item.moduleId}
                type="button"
                onClick={() => {
                  onSelectModule(item.moduleId);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border font-medium transition-colors"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <kbd
                  className="font-mono-num text-[10px] font-bold px-1 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  {item.shortcut}
                </kbd>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Filtered Module List */}
        <div className="overflow-y-auto p-2 space-y-0.5">
          {filteredItems.length === 0 ? (
            <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No accessible modules match &ldquo;{query}&rdquo;
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={item.onSelect}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors"
                  style={{
                    backgroundColor: isSelected ? 'var(--bg-surface-muted)' : 'transparent',
                    outline: isSelected ? '1px solid var(--border-strong)' : 'none',
                  }}
                >
                  <span
                    className="font-mono-num text-[11px] font-bold w-7 shrink-0"
                    style={{ color: isSelected ? 'var(--accent-primary)' : 'var(--text-muted)' }}
                  >
                    {item.num}
                  </span>
                  <Icon
                    className="w-4 h-4 shrink-0"
                    style={{ color: isSelected ? 'var(--accent-primary)' : 'var(--text-secondary)' }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-sm font-semibold flex items-center gap-2">
                      <span className="truncate">{item.label}</span>
                      {item.isCurrent && (
                        <span
                          className="text-[10px] font-mono-num uppercase font-bold px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {item.description}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.shortcut && (
                      <kbd
                        className="font-mono-num text-[11px] font-semibold px-1.5 py-0.5 rounded border"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {item.shortcut}
                      </kbd>
                    )}
                    {item.aliasHint && (
                      <kbd
                        className="font-mono-num text-[10px] font-medium px-1.5 py-0.5 rounded border hidden sm:inline"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {item.aliasHint}
                      </kbd>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div
          className="px-4 py-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-[11px]"
          style={{
            backgroundColor: 'var(--bg-surface-muted)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
            <span>Esc Close</span>
          </div>
          <div className="font-mono-num">
            Toggle: {formatQuickSwitcherShortcut(mac)} or ? · Barcode scanner safe
          </div>
        </div>
      </div>
    </div>
  );
}
