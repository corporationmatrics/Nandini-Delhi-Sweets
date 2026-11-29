import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChefHat,
  Cpu,
  Globe,
  Moon,
  Move,
  ShoppingBag,
  Sparkles,
  Sun,
} from 'lucide-react';
import { buildSweetShopGlobeNetwork, type GlobeNode } from '../engine/globeNetwork';
import type { BusinessState, ModuleId, ThemeMode } from '../engine/types';
import { CommerceGlobe3D } from './CommerceGlobe3D';

interface OpeningGlobeSplashProps {
  state: BusinessState;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onEnterApp: (targetModule?: ModuleId) => void;
}

const FEATURED_NODE_IDS = ['HQ-01', 'BR-A', 'BR-B', 'SUP-DAIRY', 'SUP-NUTS'] as const;

export function OpeningGlobeSplash({
  state,
  theme,
  onChangeTheme,
  onEnterApp,
}: OpeningGlobeSplashProps) {
  const network = useMemo(() => buildSweetShopGlobeNetwork(state), [state]);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('HQ-01');

  const activeNode: GlobeNode = useMemo(() => {
    return (
      network.nodes.find((n) => n.id === selectedNodeId) ??
      network.nodes[0]
    );
  }, [network.nodes, selectedNodeId]);

  const featuredNodes = useMemo(
    () =>
      FEATURED_NODE_IDS.map((id) => network.nodes.find((n) => n.id === id)).filter(
        (n): n is GlobeNode => Boolean(n)
      ),
    [network.nodes]
  );

  // Pure vibrant Matrics Studio orange canvas matching matricscorporation.com
  const canvasBackdrop =
    theme === 'studio'
      ? 'radial-gradient(circle at 50% 42%, #F86C0E 0%, #EA5804 54%, #C94302 100%)'
      : theme === 'dark'
      ? 'radial-gradient(circle at 50% 42%, #241208 0%, #120905 56%, #070302 100%)'
      : 'radial-gradient(circle at 50% 42%, #FFFBF7 0%, #F8ECE0 58%, #EEDAC9 100%)';

  const isLight = theme === 'light';
  const primaryText = isLight ? '#18100C' : '#FFFFFF';
  const secondaryText = isLight ? '#614A3D' : 'rgba(255, 241, 228, 0.8)';
  const panelBg = isLight
    ? 'rgba(255, 252, 248, 0.94)'
    : theme === 'studio'
    ? 'rgba(30, 11, 3, 0.84)'
    : 'rgba(18, 9, 5, 0.88)';
  const panelBorder = isLight
    ? 'rgba(180, 83, 9, 0.22)'
    : 'rgba(255, 210, 150, 0.22)';

  return (
    <div
      data-testid="opening-globe-splash"
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden"
      style={{
        background: canvasBackdrop,
        color: primaryText,
      }}
    >
      {/* Full-viewport 3D WebGL Globe Stage (unobstructed center, zero backdrop-filter above it) */}
      <div className="absolute inset-0">
        <CommerceGlobe3D
          network={network}
          theme={theme}
          selectedNodeId={activeNode.id}
          onSelectNode={(node) => setSelectedNodeId(node.id)}
        />
      </div>

      {/* Top Minimal Architectural Header */}
      <header className="relative z-10 flex items-center justify-between gap-4 px-5 sm:px-8 pt-5 pb-2 pointer-events-none">
        <div className="flex items-center gap-3 pointer-events-auto">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
            style={{
              backgroundColor: isLight ? '#D94E08' : 'rgba(20, 8, 2, 0.52)',
              border: `1px solid ${panelBorder}`,
              color: '#FFFFFF',
            }}
          >
            <ChefHat className="w-5 h-5" />
          </div>
          <div>
            <div className="font-display italic font-extrabold text-xl sm:text-2xl tracking-tight leading-none">
              MithaiMatrics
            </div>
            <div
              className="text-[11px] font-medium tracking-wide mt-0.5"
              style={{ color: secondaryText }}
            >
              Nandini Delhi Sweets · Commerce Network
            </div>
          </div>
        </div>

        {/* 3-Mode Studio / Light / Dark Switcher + Skip */}
        <div className="flex items-center gap-2.5 pointer-events-auto">
          <div
            role="group"
            aria-label="Theme mode"
            className="flex items-center p-1 rounded-full"
            style={{
              backgroundColor: panelBg,
              border: `1px solid ${panelBorder}`,
            }}
          >
            {(
              [
                { id: 'studio' as ThemeMode, label: 'Studio', icon: Sparkles },
                { id: 'light' as ThemeMode, label: 'Light', icon: Sun },
                { id: 'dark' as ThemeMode, label: 'Dark', icon: Moon },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTheme(opt.id)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap"
                  style={{
                    backgroundColor: active
                      ? isLight
                        ? '#D94E08'
                        : '#FFFFFF'
                      : 'transparent',
                    color: active
                      ? isLight
                        ? '#FFFFFF'
                        : '#1C0D05'
                      : primaryText,
                  }}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{opt.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onEnterApp('overview')}
            className="px-3.5 py-1.5 rounded-full text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap"
            style={{
              backgroundColor: panelBg,
              border: `1px solid ${panelBorder}`,
              color: primaryText,
            }}
          >
            Skip Intro
          </button>
        </div>
      </header>

      {/* Subtle Floating Node Inspector (top-right rail, compact so center 3D globe stays clear) */}
      <div className="relative z-10 flex-1 flex items-start justify-end px-5 sm:px-8 pt-4 pointer-events-none">
        <aside
          className="hidden md:flex flex-col gap-2.5 w-[272px] p-4 rounded-xl pointer-events-auto"
          style={{
            backgroundColor: panelBg,
            border: `1px solid ${panelBorder}`,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-mono-num text-[11px] font-bold tracking-wider uppercase"
              style={{ color: isLight ? '#C2410C' : '#FFB32C' }}
            >
              {activeNode.code} · {activeNode.role.replace('_', ' ')}
            </span>
            <Globe className="w-3.5 h-3.5 opacity-70" />
          </div>
          <div className="text-sm font-bold leading-snug">{activeNode.label}</div>
          <div className="text-xs" style={{ color: secondaryText }}>
            {activeNode.city}
          </div>
          <div
            className="pt-2.5 mt-0.5 flex items-center justify-between gap-2 text-xs"
            style={{ borderTop: `1px solid ${panelBorder}` }}
          >
            <span style={{ color: secondaryText }}>{activeNode.metricLabel}</span>
          </div>
          <div className="font-mono-num text-sm font-bold" style={{ color: isLight ? '#9A3412' : '#FFE082' }}>
            {activeNode.metricValue}
          </div>

          {/* Quick Hub Selector Tabs */}
          <div className="flex flex-wrap gap-1.5 pt-2" style={{ borderTop: `1px solid ${panelBorder}` }}>
            {featuredNodes.map((node) => {
              const selected = node.id === activeNode.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => setSelectedNodeId(node.id)}
                  className="px-2 py-1 rounded-md font-mono-num text-[10.5px] font-semibold transition-colors"
                  style={{
                    backgroundColor: selected
                      ? isLight
                        ? '#D94E08'
                        : '#FFB32C'
                      : isLight
                      ? 'rgba(217, 78, 8, 0.08)'
                      : 'rgba(255, 255, 255, 0.08)',
                    color: selected
                      ? isLight
                        ? '#FFFFFF'
                        : '#1A0B03'
                      : primaryText,
                  }}
                >
                  {node.code}
                </button>
              );
            })}
          </div>
        </aside>
      </div>

      {/* Bottom Compact Editorial Launch Dock */}
      <footer className="relative z-10 px-5 sm:px-8 pb-6 pt-2 pointer-events-none">
        <div
          className="max-w-6xl mx-auto rounded-2xl px-5 py-4 sm:px-6 sm:py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 pointer-events-auto"
          style={{
            backgroundColor: panelBg,
            border: `1px solid ${panelBorder}`,
          }}
        >
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold tracking-wider uppercase">
              <span style={{ color: isLight ? '#C2410C' : '#FFB32C' }}>
                Live Central Business Ledger
              </span>
              <span className="opacity-40">·</span>
              <span className="font-mono-num" style={{ color: secondaryText }}>
                {network.summary.branchCount} Branches
              </span>
              <span className="opacity-40">·</span>
              <span className="font-mono-num" style={{ color: secondaryText }}>
                {network.summary.totalSalesFormatted} Sales
              </span>
              <span className="opacity-40">·</span>
              <span className="font-mono-num" style={{ color: secondaryText }}>
                {network.summary.ledgerEventsCount} Ledger Events
              </span>
            </div>

            <h1 className="font-display italic font-extrabold text-2xl sm:text-3xl tracking-tight leading-tight">
              SWEET SHOP INTELLIGENCE NETWORK
            </h1>

            <div
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
              style={{ color: secondaryText }}
            >
              <span>Raw Suppliers</span>
              <span aria-hidden="true">→</span>
              <span>Central Kitchen HQ-01</span>
              <span aria-hidden="true">→</span>
              <span>Branch Transfers ({network.summary.totalTransferKg} kg)</span>
              <span aria-hidden="true">→</span>
              <span>Counter POS ({network.summary.realizedNetMarginPct}% Net Margin)</span>
              <span className="hidden sm:inline-flex items-center gap-1 ml-2 opacity-75">
                <Move className="w-3 h-3" />
                Drag globe to orbit
              </span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onEnterApp('pos')}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-full text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap"
              style={{
                border: `1px solid ${panelBorder}`,
                color: primaryText,
              }}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              Counter POS
            </button>

            <button
              type="button"
              onClick={() => onEnterApp('intelligence')}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-full text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap"
              style={{
                border: `1px solid ${panelBorder}`,
                color: primaryText,
              }}
            >
              <Cpu className="w-3.5 h-3.5" />
              AI Intelligence
            </button>

            <button
              type="button"
              data-testid="enter-command-center-btn"
              onClick={() => onEnterApp('overview')}
              className="flex items-center gap-2 px-5 py-2.5 rounded-full text-xs sm:text-sm font-bold transition-transform hover:scale-[1.01] whitespace-nowrap"
              style={{
                backgroundColor: isLight ? '#18100C' : '#FFFFFF',
                color: isLight ? '#FFFFFF' : '#1A0B03',
              }}
            >
              Enter Command Center
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
