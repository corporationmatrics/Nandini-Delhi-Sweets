import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout, NAV_MODULES } from './components/Layout';
import { OverviewView } from './components/OverviewView';
import type { ThermalPrintRequest } from './components/ThermalPrinterModal';
import { FirebaseAuthProvider, useFirebaseAuth } from './contexts/FirebaseAuthContext';
import { canRoleAccessModule } from './engine/firestoreValidation';
import {
  isEditableEventTarget,
  isMacPlatform,
  resolveGlobalHotkey,
} from './engine/hotkeys';
import type { ForecastScenario, ModuleId } from './engine/types';
import { useBusinessStore } from './hooks/useBusinessStore';
import { useThermalPrinter } from './hooks/useThermalPrinter';

const OpeningGlobeSplash = lazy(() =>
  import('./components/OpeningGlobeSplash').then((m) => ({ default: m.OpeningGlobeSplash }))
);
const CustomerStorefrontView = lazy(() =>
  import('./components/CustomerStorefrontView').then((m) => ({ default: m.CustomerStorefrontView }))
);
const SalesPosView = lazy(() =>
  import('./components/SalesPosView').then((m) => ({ default: m.SalesPosView }))
);
const RecipeBomView = lazy(() =>
  import('./components/RecipeBomView').then((m) => ({ default: m.RecipeBomView }))
);
const ProductionView = lazy(() =>
  import('./components/ProductionView').then((m) => ({ default: m.ProductionView }))
);
const RawMaterialsView = lazy(() =>
  import('./components/RawMaterialsView').then((m) => ({ default: m.RawMaterialsView }))
);
const FinishedGoodsView = lazy(() =>
  import('./components/FinishedGoodsView').then((m) => ({ default: m.FinishedGoodsView }))
);
const BranchTransfersView = lazy(() =>
  import('./components/BranchTransfersView').then((m) => ({ default: m.BranchTransfersView }))
);
const CostProfitView = lazy(() =>
  import('./components/CostProfitView').then((m) => ({ default: m.CostProfitView }))
);
const MarketingView = lazy(() =>
  import('./components/MarketingView').then((m) => ({ default: m.MarketingView }))
);
const FinanceLedgerView = lazy(() =>
  import('./components/FinanceLedgerView').then((m) => ({ default: m.FinanceLedgerView }))
);
const IntelligenceView = lazy(() =>
  import('./components/IntelligenceView').then((m) => ({ default: m.IntelligenceView }))
);
const ShopSettingsView = lazy(() =>
  import('./components/ShopSettingsView').then((m) => ({ default: m.ShopSettingsView }))
);
const ThermalPrinterModal = lazy(() =>
  import('./components/ThermalPrinterModal').then((m) => ({ default: m.ThermalPrinterModal }))
);
const StaffRolesModal = lazy(() =>
  import('./components/StaffRolesModal').then((m) => ({ default: m.StaffRolesModal }))
);
const QuickSwitcherModal = lazy(() =>
  import('./components/QuickSwitcherModal').then((m) => ({ default: m.QuickSwitcherModal }))
);

const OPENING_GLOBE_STORAGE_KEY = 'mithai_opening_globe_seen';

function shouldOpenStorefrontInitially(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('view') === 'store' || params.get('storefront') === '1';
}

function shouldShowOpeningGlobeInitially(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('globe') === '1';
}

function ViewLoadingFallback({ label = 'Loading module…' }: { label?: string }) {
  return (
    <div
      className="min-h-[260px] rounded-xl border flex flex-col items-center justify-center gap-3 p-8 text-xs"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-muted)',
      }}
    >
      <div
        className="w-6 h-6 rounded-full border-2 border-t-transparent animate-spin"
        style={{ borderColor: 'var(--accent-primary)', borderTopColor: 'transparent' }}
      />
      <span className="font-medium">{label}</span>
    </div>
  );
}

function MithaiMatricsApp() {
  const {
    user,
    staffProfile,
    shopAuthContext,
    role,
    isSigningIn,
    isBootstrappedOwner,
    authError,
    signInWithGoogle,
    signOutUser,
    clearAuthError,
  } = useFirebaseAuth();

  const [syncError, setSyncError] = useState<string | null>(null);
  const store = useBusinessStore({
    shopAuthContext,
    role,
    isBootstrappedOwner,
    onSyncError: setSyncError,
  });
  const printer = useThermalPrinter();

  const [showStorefront, setShowStorefront] = useState<boolean>(shouldOpenStorefrontInitially);
  const [showOpeningGlobe, setShowOpeningGlobe] = useState<boolean>(
    shouldShowOpeningGlobeInitially
  );
  const [activeModule, setActiveModule] = useState<ModuleId>('overview');
  const [forecastScenario, setForecastScenario] = useState<ForecastScenario>('weekday');
  const [activePrintRequest, setActivePrintRequest] = useState<ThermalPrintRequest | null>(null);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [hotkeyToast, setHotkeyToast] = useState<{ label: string; shortcut: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Enforce role-based route boundaries when signed in as Cashier or Halwai
  useEffect(() => {
    if (role && !canRoleAccessModule(role, activeModule)) {
      setActiveModule('overview');
    }
  }, [role, activeModule]);

  // Keep 80mm thermal printer header & UPI QR in sync with Real-Shop Settings
  useEffect(() => {
    const nextShopName = store.state.firmName || 'Nandini Delhi Sweets';
    const nextGstin = store.state.shopGstin || '';
    const nextFssai = store.state.fssaiNo || '';
    const nextUpi = store.state.upiVpa || '';
    if (
      printer.settings.shopName !== nextShopName ||
      printer.settings.gstin !== nextGstin ||
      printer.settings.fssaiNo !== nextFssai ||
      printer.settings.upiVpa !== nextUpi
    ) {
      printer.updateSettings({
        shopName: nextShopName,
        gstin: nextGstin,
        fssaiNo: nextFssai,
        upiVpa: nextUpi,
      });
    }
  }, [
    store.state.firmName,
    store.state.shopGstin,
    store.state.fssaiNo,
    store.state.upiVpa,
    printer.settings.shopName,
    printer.settings.gstin,
    printer.settings.fssaiNo,
    printer.settings.upiVpa,
    printer.updateSettings,
  ]);

  const handleSelectModule = useCallback(
    (target: ModuleId) => {
      if (role && !canRoleAccessModule(role, target)) {
        setActiveModule('overview');
        return;
      }
      setActiveModule(target);
    },
    [role]
  );

  const flashHotkeyToast = useCallback((moduleId: ModuleId, shortcut: string) => {
    const nav = NAV_MODULES.find((m) => m.id === moduleId);
    setHotkeyToast({
      label: nav ? `${nav.num} ${nav.label}` : moduleId,
      shortcut,
    });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setHotkeyToast(null);
      toastTimerRef.current = null;
    }, 1500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Global keyboard shortcuts for instant switching across POS, Production, Finance & all ERP modules
  useEffect(() => {
    if (showStorefront) return;
    const mac = isMacPlatform();
    const onKeyDown = (e: KeyboardEvent) => {
      const action = resolveGlobalHotkey(e, {
        isEditableTarget: isEditableEventTarget(e.target),
        role,
        isMac: mac,
        isOverlayOpen:
          quickSwitcherOpen || Boolean(activePrintRequest) || staffModalOpen || showOpeningGlobe,
      });
      if (!action) return;

      e.preventDefault();
      if (action.type === 'TOGGLE_QUICK_SWITCHER') {
        setQuickSwitcherOpen((prev) => !prev);
        return;
      }
      if (action.type === 'CLOSE_OVERLAY') {
        if (quickSwitcherOpen) setQuickSwitcherOpen(false);
        else if (activePrintRequest) setActivePrintRequest(null);
        else if (staffModalOpen) setStaffModalOpen(false);
        else if (showOpeningGlobe) setShowOpeningGlobe(false);
        return;
      }
      if (action.type === 'NAVIGATE_MODULE') {
        setQuickSwitcherOpen(false);
        setShowOpeningGlobe(false);
        handleSelectModule(action.moduleId);
        flashHotkeyToast(action.moduleId, action.shortcutLabel);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showStorefront,
    role,
    quickSwitcherOpen,
    activePrintRequest,
    staffModalOpen,
    showOpeningGlobe,
    handleSelectModule,
    flashHotkeyToast,
  ]);

  const handleEnterFromGlobe = (targetModule?: ModuleId) => {
    try {
      window.sessionStorage.setItem(OPENING_GLOBE_STORAGE_KEY, '1');
    } catch {
      // Ignore storage access errors
    }
    if (targetModule && canRoleAccessModule(role, targetModule)) {
      setActiveModule(targetModule);
    }
    setShowOpeningGlobe(false);
  };

  if (showStorefront) {
    return (
      <Suspense fallback={<ViewLoadingFallback label="Opening Customer Website…" />}>
        <CustomerStorefrontView
          state={store.state}
          theme={store.theme}
          onChangeTheme={store.setTheme}
          onOpenStaffErp={() => setShowStorefront(false)}
          onSubmitOrder={store.submitStorefrontOrder}
        />
      </Suspense>
    );
  }

  if (showOpeningGlobe) {
    return (
      <Suspense fallback={<ViewLoadingFallback label="Loading MithaiMatrics Network…" />}>
        <OpeningGlobeSplash
          state={store.state}
          theme={store.theme}
          onChangeTheme={store.setTheme}
          onEnterApp={handleEnterFromGlobe}
        />
      </Suspense>
    );
  }

  const awaitingOwnerActivation = Boolean(user && (!staffProfile || !staffProfile.active));

  return (
    <Layout
      activeModule={activeModule}
      onSelectModule={handleSelectModule}
      theme={store.theme}
      onChangeTheme={store.setTheme}
      onResetDemo={store.resetDemoData}
      onOpenGlobe={() => setShowOpeningGlobe(true)}
      onOpenStorefront={() => setShowStorefront(true)}
      branchesCount={store.state.branches.length}
      firmName={store.state.firmName}
      role={role}
      staffProfile={staffProfile}
      signedInUserName={user?.displayName || user?.email || null}
      isSigningIn={isSigningIn}
      onSignIn={signInWithGoogle}
      onSignOut={signOutUser}
      onOpenStaffRoles={() => setStaffModalOpen(true)}
      onOpenQuickSwitcher={() => setQuickSwitcherOpen(true)}
    >
      {(authError || syncError) && (
        <div className="mb-4 p-3 rounded-xl border text-xs flex items-center justify-between gap-3 bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300">
          <span className="truncate">{authError || syncError}</span>
          <button
            type="button"
            onClick={() => {
              clearAuthError();
              setSyncError(null);
            }}
            className="font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {awaitingOwnerActivation && user && (
        <div
          className="mb-5 p-4 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-3"
          style={{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <div>
            <div className="font-bold text-sm">Staff Account Awaiting Owner Activation</div>
            <p className="mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Share your Staff UID <code className="font-mono-num font-bold">{user.uid}</code> with your Shop Owner to activate Cashier or Halwai cloud access. You can browse local demo data in the meantime.
            </p>
          </div>
        </div>
      )}

      <Suspense fallback={<ViewLoadingFallback />}>
        {activeModule === 'overview' && (
          <OverviewView
            state={store.state}
            theme={store.theme}
            onNavigate={handleSelectModule}
            onOpenGlobe={() => setShowOpeningGlobe(true)}
          />
        )}

        {activeModule === 'pos' && (
          <SalesPosView
            state={store.state}
            staffProfile={staffProfile}
            onNavigate={handleSelectModule}
            onRecordSale={store.recordSale}
            onAddBulkOrder={store.addBulkOrder}
            onUpdateBulkOrderStatus={store.updateBulkOrderStatus}
            onSetTaxScheme={store.setTaxScheme}
            onUpdateStorefrontOrderStatus={store.updateStorefrontOrderStatus}
            onUpdateStorefrontOrderPaymentStatus={store.updateStorefrontOrderPaymentStatus}
            printer={printer}
            onOpenThermalPreview={setActivePrintRequest}
          />
        )}

        {activeModule === 'recipes' && (
          <RecipeBomView
            state={store.state}
            onUpdateRecipe={store.updateRecipe}
            onToggleRecipeLock={store.toggleRecipeLock}
            onCreateProductAndRecipe={store.createProductAndRecipe}
          />
        )}

        {activeModule === 'production' && (
          <ProductionView
            state={store.state}
            scenario={forecastScenario}
            onChangeScenario={setForecastScenario}
            onRecordBatch={store.recordProductionBatch}
            onReviewBatch={store.reviewProductionBatch}
            printer={printer}
            onOpenThermalPreview={setActivePrintRequest}
          />
        )}

        {activeModule === 'raw-materials' && (
          <RawMaterialsView
            state={store.state}
            scenario={forecastScenario}
            onRecordGRN={store.recordPurchaseGRN}
            onAddGwala={store.addGwala}
            onRecordMilkDelivery={store.recordMilkDelivery}
            onRecordGwalaPayout={store.recordGwalaPayout}
          />
        )}

        {activeModule === 'finished-goods' && (
          <FinishedGoodsView
            state={store.state}
            onRecordWastageOrReturn={store.recordWastageOrReturn}
            printer={printer}
            onOpenThermalPreview={setActivePrintRequest}
          />
        )}

        {activeModule === 'transfers' && (
          <BranchTransfersView
            state={store.state}
            onCreateRequest={store.createTransferRequest}
            onApproveDispatch={store.approveAndDispatchTransfer}
            onConfirmReceipt={store.confirmTransferReceipt}
            printer={printer}
            onOpenThermalPreview={setActivePrintRequest}
          />
        )}

        {activeModule === 'profitability' && <CostProfitView state={store.state} />}

        {activeModule === 'marketing' && (
          <MarketingView state={store.state} onAddCampaign={store.addCampaign} />
        )}

        {activeModule === 'finance' && (
          <FinanceLedgerView
            state={store.state}
            onAddExpense={store.addExpense}
            onRecordShiftClosing={store.recordShiftClosing}
            onRecordUdhaarPayment={store.recordUdhaarPayment}
            onSetTaxScheme={store.setTaxScheme}
            onAddBranch={store.addBranch}
            printer={printer}
            onOpenThermalPreview={setActivePrintRequest}
          />
        )}

        {activeModule === 'intelligence' && (
          <IntelligenceView
            state={store.state}
            scenario={forecastScenario}
            onNavigate={handleSelectModule}
          />
        )}

        {activeModule === 'settings' && (
          <ShopSettingsView
            state={store.state}
            onUpdateShopProfile={store.updateShopProfile}
            onAddBranch={store.addBranch}
            onUpdateBranch={store.updateBranch}
            onDeleteBranch={store.deleteBranch}
            onUpdateProduct={store.updateProduct}
            onDeleteProduct={store.deleteProduct}
            onAddRawMaterial={store.addRawMaterial}
            onUpdateRawMaterial={store.updateRawMaterial}
            onDeleteRawMaterial={store.deleteRawMaterial}
            onAddSupplier={store.addSupplier}
            onUpdateSupplier={store.updateSupplier}
            onDeleteSupplier={store.deleteSupplier}
            onUpdateGwala={store.updateGwala}
            onDeleteGwala={store.deleteGwala}
            onRecordOpeningStock={store.recordOpeningStock}
            onClearSampleData={store.clearSampleDataForGoLive}
            onResetDemoData={store.resetDemoData}
            onUpsertStaffInvite={store.upsertStaffInvite}
            onDeleteStaffInvite={store.deleteStaffInvite}
            onPublishPublicCatalog={store.publishPublicCatalog}
            onOpenStorefront={() => setShowStorefront(true)}
            onNavigate={handleSelectModule}
          />
        )}
      </Suspense>

      {activePrintRequest && (
        <Suspense fallback={null}>
          <ThermalPrinterModal
            request={activePrintRequest}
            printer={printer}
            onClose={() => setActivePrintRequest(null)}
          />
        </Suspense>
      )}

      {role === 'owner' && user && staffModalOpen && (
        <Suspense fallback={null}>
          <StaffRolesModal
            open={staffModalOpen}
            ownerUid={user.uid}
            branches={store.state.branches}
            onInviteByEmail={(params) => {
              store.upsertStaffInvite({
                ...params,
                invitedBy: user.displayName || user.email || 'Shop Owner',
              });
            }}
            onClose={() => setStaffModalOpen(false)}
          />
        </Suspense>
      )}
      {quickSwitcherOpen && (
        <Suspense fallback={null}>
          <QuickSwitcherModal
            open={quickSwitcherOpen}
            activeModule={activeModule}
            role={role}
            onSelectModule={handleSelectModule}
            onOpenStorefront={() => setShowStorefront(true)}
            onOpenGlobe={() => setShowOpeningGlobe(true)}
            onClose={() => setQuickSwitcherOpen(false)}
          />
        </Suspense>
      )}

      {hotkeyToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="hotkey-toast"
          className="fixed bottom-5 right-5 z-50 px-3.5 py-2 rounded-xl border shadow-lg flex items-center gap-2.5 text-xs font-semibold pointer-events-none"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <kbd
            className="font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-primary)',
            }}
          >
            {hotkeyToast.shortcut}
          </kbd>
          <span>{hotkeyToast.label}</span>
        </div>
      )}
    </Layout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FirebaseAuthProvider>
        <MithaiMatricsApp />
      </FirebaseAuthProvider>
    </ErrorBoundary>
  );
}
