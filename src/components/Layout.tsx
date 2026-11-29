import React, { useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  ChefHat,
  Cpu,
  Factory,
  Globe,
  Keyboard,
  Landmark,
  LayoutDashboard,
  LogIn,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  PackageCheck,
  RotateCcw,
  Settings,
  ShoppingBag,
  Sparkles,
  Sun,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import {
  canRoleAccessModule,
  ROLE_META,
  type StaffMember,
  type StaffRole,
} from '../engine/firestoreValidation';
import {
  formatQuickSwitcherShortcut,
  formatShortcut,
  getHotkeyForModule,
  isMacPlatform,
} from '../engine/hotkeys';
import type { ModuleId, ThemeMode } from '../engine/types';

export interface NavItem {
  id: ModuleId;
  num: string;
  label: string;
  shortDesc: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
}

export const NAV_MODULES: NavItem[] = [
  { id: 'overview', num: '00', label: 'Command Center', shortDesc: 'Central intelligence', icon: LayoutDashboard },
  { id: 'pos', num: '01', label: 'Sales & POS', shortDesc: 'Counter, orders, billing', icon: ShoppingBag },
  { id: 'recipes', num: '02', label: 'Recipe & BOM', shortDesc: 'Ingredients & costing', icon: BookOpen },
  { id: 'production', num: '03', label: 'Production', shortDesc: 'Planning, batches, yield', icon: Factory },
  { id: 'raw-materials', num: '04', label: 'Raw Materials', shortDesc: 'Purchasing & stock', icon: Warehouse },
  { id: 'finished-goods', num: '05', label: 'Finished Goods', shortDesc: 'Batch stock & expiry', icon: PackageCheck },
  { id: 'transfers', num: '06', label: 'Branch Transfers', shortDesc: 'Dispatch & reconciliation', icon: ArrowLeftRight },
  { id: 'profitability', num: '07', label: 'Cost & Profit', shortDesc: 'Product & branch margins', icon: BarChart3 },
  { id: 'marketing', num: '08', label: 'Marketing ROI', shortDesc: 'Offers & incremental lift', icon: Megaphone },
  { id: 'finance', num: '09', label: 'Finance & Ledger', shortDesc: 'Cash, GST & audit trail', icon: Landmark },
  { id: 'intelligence', num: '10', label: 'AI Intelligence', shortDesc: 'Forecasts & Hindi advisor', icon: Cpu },
  { id: 'settings', num: '11', label: 'Shop Setup', shortDesc: 'GST, UPI, stock & go-live', icon: Settings },
];

interface LayoutProps {
  activeModule: ModuleId;
  onSelectModule: (id: ModuleId) => void;
  theme: ThemeMode;
  onChangeTheme: (t: ThemeMode) => void;
  onResetDemo: () => void;
  onOpenGlobe?: () => void;
  onOpenStorefront?: () => void;
  branchesCount?: number;
  firmName?: string;
  role?: StaffRole | null;
  staffProfile?: StaffMember | null;
  signedInUserName?: string | null;
  isSigningIn?: boolean;
  onSignIn?: () => void;
  onSignOut?: () => void;
  onOpenStaffRoles?: () => void;
  onOpenQuickSwitcher?: () => void;
  children: React.ReactNode;
}

export function Layout({
  activeModule,
  onSelectModule,
  theme,
  onChangeTheme,
  onResetDemo,
  onOpenGlobe,
  onOpenStorefront,
  branchesCount = 3,
  firmName = 'Nandini Delhi Sweets',
  role = null,
  staffProfile = null,
  signedInUserName = null,
  isSigningIn = false,
  onSignIn,
  onSignOut,
  onOpenStaffRoles,
  onOpenQuickSwitcher,
  children,
}: LayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isMac = isMacPlatform();

  const visibleNavModules = NAV_MODULES.filter((item) => canRoleAccessModule(role, item.id));
  const currentNav = visibleNavModules.find((m) => m.id === activeModule) ?? NAV_MODULES[0];

  const handleNavClick = (id: ModuleId) => {
    onSelectModule(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex" style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Architectural Sidebar (Matrics Saffron in Studio, Crisp White in Light, Obsidian in Dark) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[264px] flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 shrink-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{
          background: 'var(--bg-sidebar)',
          borderRight: '1px solid var(--sidebar-border)',
          color: 'var(--sidebar-text)',
        }}
      >
        {/* Brand Wordmark (Matrics Dynamic Italic Style) */}
        <div
          className="h-16 px-5 flex items-center justify-between shrink-0"
          style={{ borderBottom: '1px solid var(--sidebar-border)' }}
        >
          <button
            type="button"
            onClick={() => handleNavClick('overview')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded"
          >
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
              style={{
                backgroundColor: theme === 'studio' ? 'rgba(20, 10, 4, 0.25)' : 'var(--accent-primary)',
                color: '#FFFFFF',
              }}
            >
              <ChefHat className="w-4.5 h-4.5" />
            </div>
            <span className="font-display italic font-extrabold text-[20px] tracking-tight whitespace-nowrap">
              MithaiMatrics
            </span>
          </button>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-md opacity-80 hover:opacity-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Modules (Filtered by Staff Role when signed in) */}
        <nav aria-label="ERP Modules" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNavModules.map((item) => {
            const Icon = item.icon;
            const isActive = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
                style={{
                  backgroundColor: isActive ? 'var(--bg-sidebar-active)' : 'transparent',
                  color:
                    isActive && theme === 'light'
                      ? 'var(--accent-primary)'
                      : 'var(--sidebar-text)',
                }}
              >
                <span
                  className="font-mono-num text-[11px] font-semibold w-5 shrink-0 opacity-75"
                  style={{
                    color:
                      isActive && theme === 'light'
                        ? 'var(--accent-primary)'
                        : 'var(--sidebar-text-muted)',
                  }}
                >
                  {item.num}
                </span>
                <Icon className="w-4 h-4 shrink-0 opacity-90" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold leading-tight truncate whitespace-nowrap">
                    {item.label}
                  </div>
                  <div
                    className="text-[11px] leading-tight truncate mt-0.5"
                    style={{ color: 'var(--sidebar-text-muted)' }}
                  >
                    {item.shortDesc}
                  </div>
                </div>
                {(() => {
                  const binding = getHotkeyForModule(item.id);
                  if (!binding) return null;
                  return (
                    <kbd
                      className="hidden lg:inline-block font-mono-num text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 opacity-65"
                      style={{
                        backgroundColor:
                          theme === 'studio'
                            ? 'rgba(20, 10, 4, 0.22)'
                            : theme === 'light'
                            ? 'rgba(24, 24, 27, 0.06)'
                            : 'rgba(255, 255, 255, 0.08)',
                        color:
                          isActive && theme === 'light'
                            ? 'var(--accent-primary)'
                            : 'var(--sidebar-text)',
                      }}
                    >
                      {formatShortcut(binding.keyLabel, isMac)}
                    </kbd>
                  );
                })()}
              </button>
            );
          })}
        </nav>

        {/* Footer: Account, Staff Roles, Storefront, Globe & Reset */}
        <div
          className="px-4 py-3.5 shrink-0 space-y-2"
          style={{ borderTop: '1px solid var(--sidebar-border)' }}
        >
          <div className="text-[11.5px] leading-snug" style={{ color: 'var(--sidebar-text-muted)' }}>
            {firmName} · {branchesCount} {branchesCount === 1 ? 'Branch' : 'Branches'}
          </div>

          {signedInUserName ? (
            <div
              className="p-2.5 rounded-lg space-y-2"
              style={{
                backgroundColor:
                  theme === 'studio'
                    ? 'rgba(20, 10, 4, 0.24)'
                    : theme === 'light'
                    ? 'rgba(24, 24, 27, 0.04)'
                    : 'rgba(255, 255, 255, 0.06)',
                border: '1px solid var(--sidebar-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold truncate">{staffProfile?.displayName || signedInUserName}</span>
                {role && (
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0"
                    style={{
                      backgroundColor: theme === 'studio' ? 'rgba(255,255,255,0.18)' : 'var(--accent-primary)',
                      color: '#FFFFFF',
                    }}
                  >
                    {ROLE_META[role].label}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {role === 'owner' && onOpenStaffRoles && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenStaffRoles();
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1 rounded text-[11px] font-semibold"
                    style={{
                      border: '1px solid var(--sidebar-border)',
                      color: 'var(--sidebar-text)',
                    }}
                  >
                    <Users className="w-3 h-3" />
                    <span>Staff</span>
                  </button>
                )}
                {onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium opacity-85 hover:opacity-100"
                    style={{
                      border: '1px solid var(--sidebar-border)',
                      color: 'var(--sidebar-text)',
                    }}
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Sign Out</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            onSignIn && (
              <button
                type="button"
                disabled={isSigningIn}
                onClick={onSignIn}
                className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-md text-xs font-semibold transition-opacity opacity-95 hover:opacity-100 disabled:opacity-60"
                style={{
                  backgroundColor:
                    theme === 'studio'
                      ? '#140A05'
                      : 'var(--accent-primary)',
                  color: '#FFFFFF',
                }}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{isSigningIn ? 'Signing in…' : 'Sign in with Google'}</span>
              </button>
            )
          )}

          {onOpenStorefront && (
            <button
              type="button"
              data-testid="sidebar-open-storefront-btn"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenStorefront();
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-md text-xs font-semibold transition-opacity opacity-95 hover:opacity-100 cursor-pointer"
              style={{
                backgroundColor:
                  theme === 'studio'
                    ? 'rgba(255, 255, 255, 0.14)'
                    : 'var(--bg-surface-muted)',
                border: '1px solid var(--sidebar-border)',
                color: 'var(--sidebar-text)',
              }}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Customer Website</span>
            </button>
          )}

          {onOpenGlobe && (
            <button
              type="button"
              data-testid="sidebar-open-globe-btn"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenGlobe();
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-md text-xs font-semibold transition-opacity opacity-95 hover:opacity-100"
              style={{
                backgroundColor:
                  theme === 'studio'
                    ? 'rgba(20, 10, 4, 0.3)'
                    : theme === 'light'
                    ? 'rgba(219, 83, 25, 0.1)'
                    : 'rgba(246, 114, 14, 0.18)',
                border: '1px solid var(--sidebar-border)',
                color: theme === 'light' ? 'var(--accent-primary)' : 'var(--sidebar-text)',
              }}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>3D Network Globe</span>
            </button>
          )}
          {(!role || role === 'owner') && (
            <button
              type="button"
              onClick={onResetDemo}
              className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-opacity opacity-85 hover:opacity-100"
              style={{
                border: '1px solid var(--sidebar-border)',
                color: 'var(--sidebar-text)',
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Ledger Data</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Top Header Bar (Breadcrumb left — Theme Switch + Primary Action right) */}
        <header
          className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 backdrop-blur-md"
          style={{
            backgroundColor: 'var(--bg-header)',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          {/* Zone 1: Menu toggle (mobile) + Contextual Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border shrink-0"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                Central ERP
              </span>
              <span className="hidden sm:inline" style={{ color: 'var(--text-muted)' }} aria-hidden="true">
                /
              </span>
              <span className="font-mono-num text-xs font-semibold shrink-0" style={{ color: 'var(--accent-primary)' }}>
                {currentNav.num}
              </span>
              <h1 className="font-display font-bold text-base sm:text-lg truncate whitespace-nowrap">
                {currentNav.label}
              </h1>
            </div>
          </div>

          {/* Zone 2 & 3: Quick Switcher Hotkey + Matrics 3-Mode Theme Switcher + Single Primary CTA */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {onOpenQuickSwitcher && (
              <button
                type="button"
                onClick={onOpenQuickSwitcher}
                data-testid="open-quick-switcher-btn"
                title="Quick switch modules & keyboard shortcuts"
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors hover:opacity-90 whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: 'var(--bg-surface-muted)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Keyboard className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                <span>Jump</span>
                <kbd
                  className="font-mono-num text-[10px] font-semibold px-1.5 py-0.5 rounded border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {formatQuickSwitcherShortcut(isMac)}
                </kbd>
              </button>
            )}
            <div
              role="group"
              aria-label="Theme mode"
              className="hidden sm:flex items-center p-1 rounded-full border"
              style={{
                backgroundColor: 'var(--bg-surface-muted)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {(
                [
                  { id: 'studio', label: 'Studio', icon: Sparkles },
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'dark', label: 'Dark', icon: Moon },
                ] as const
              ).map(({ id, label, icon: ThemeIcon }) => {
                const active = theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChangeTheme(id)}
                    aria-pressed={active}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                    style={
                      active
                        ? {
                            backgroundColor: id === 'studio' ? '#F6720E' : id === 'dark' ? '#FFFFFF' : '#18181B',
                            color: id === 'dark' ? '#140A05' : '#FFFFFF',
                          }
                        : { color: 'var(--text-muted)' }
                    }
                  >
                    <ThemeIcon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onSelectModule(activeModule === 'pos' ? 'intelligence' : 'pos')}
              className="matrics-cta px-3.5 sm:px-4 py-2 rounded-full text-xs font-semibold tracking-wide whitespace-nowrap shrink-0"
            >
              {activeModule === 'pos' ? (
                <>
                  <span className="sm:hidden">AI</span>
                  <span className="hidden sm:inline">Ask AI Advisor</span>
                </>
              ) : (
                <>
                  <span className="sm:hidden">POS</span>
                  <span className="hidden sm:inline">Open Counter POS</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Mobile Theme Bar (only on small screens) */}
        <div
          className="sm:hidden px-4 py-2 flex items-center justify-between gap-2 border-b"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}
        >
          <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Theme
          </span>
          <div className="flex items-center gap-1">
            {(['studio', 'light', 'dark'] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-label={`Mobile ${id} theme`}
                onClick={() => onChangeTheme(id)}
                className="px-2.5 py-1 rounded-full text-xs font-semibold capitalize"
                style={
                  theme === id
                    ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                {id}
              </button>
            ))}
          </div>
        </div>

        {/* Viewport Workspace */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
