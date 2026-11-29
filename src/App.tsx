import { useEffect, useState } from 'react';
import { BranchTransfersView } from './components/BranchTransfersView';
import { CostProfitView } from './components/CostProfitView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FinanceLedgerView } from './components/FinanceLedgerView';
import { FinishedGoodsView } from './components/FinishedGoodsView';
import { IntelligenceView } from './components/IntelligenceView';
import { Layout } from './components/Layout';
import { MarketingView } from './components/MarketingView';
import { OpeningGlobeSplash } from './components/OpeningGlobeSplash';
import { OverviewView } from './components/OverviewView';
import { ProductionView } from './components/ProductionView';
import { RawMaterialsView } from './components/RawMaterialsView';
import { RecipeBomView } from './components/RecipeBomView';
import { SalesPosView } from './components/SalesPosView';
import { StaffRolesModal } from './components/StaffRolesModal';
import {
  ThermalPrinterModal,
  type ThermalPrintRequest,
} from './components/ThermalPrinterModal';
import { FirebaseAuthProvider, useFirebaseAuth } from './contexts/FirebaseAuthContext';
import { canRoleAccessModule } from './engine/firestoreValidation';
import type { ForecastScenario, ModuleId } from './engine/types';
import { useBusinessStore } from './hooks/useBusinessStore';
import { useThermalPrinter } from './hooks/useThermalPrinter';

const OPENING_GLOBE_STORAGE_KEY = 'mithai_opening_globe_seen';

function shouldShowOpeningGlobeInitially(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('autostart') === '1' || params.get('skipIntro') === '1') {
    return false;
  }
  try {
    if (window.sessionStorage.getItem(OPENING_GLOBE_STORAGE_KEY) === '1') {
      return false;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return true;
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

  const [showOpeningGlobe, setShowOpeningGlobe] = useState<boolean>(
    shouldShowOpeningGlobeInitially
  );
  const [activeModule, setActiveModule] = useState<ModuleId>('overview');
  const [forecastScenario, setForecastScenario] = useState<ForecastScenario>('weekday');
  const [activePrintRequest, setActivePrintRequest] = useState<ThermalPrintRequest | null>(null);
  const [staffModalOpen, setStaffModalOpen] = useState(false);

  // Enforce role-based route boundaries when signed in as Cashier or Halwai
  useEffect(() => {
    if (role && !canRoleAccessModule(role, activeModule)) {
      setActiveModule('overview');
    }
  }, [role, activeModule]);

  const handleSelectModule = (target: ModuleId) => {
    if (role && !canRoleAccessModule(role, target)) {
      setActiveModule('overview');
      return;
    }
    setActiveModule(target);
  };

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

  if (showOpeningGlobe) {
    return (
      <OpeningGlobeSplash
        state={store.state}
        theme={store.theme}
        onChangeTheme={store.setTheme}
        onEnterApp={handleEnterFromGlobe}
      />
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
      role={role}
      staffProfile={staffProfile}
      signedInUserName={user?.displayName || user?.email || null}
      isSigningIn={isSigningIn}
      onSignIn={signInWithGoogle}
      onSignOut={signOutUser}
      onOpenStaffRoles={() => setStaffModalOpen(true)}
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
              Share your Staff UID <code className="font-mono-num font-bold">{user.uid}</code> with the Nandini Delhi Sweets Owner to activate Cashier or Halwai cloud access. You can browse local demo data in the meantime.
            </p>
          </div>
        </div>
      )}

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
          onRecordSale={store.recordSale}
          onAddBulkOrder={store.addBulkOrder}
          onUpdateBulkOrderStatus={store.updateBulkOrderStatus}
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

      {activeModule === 'profitability' && (
        <CostProfitView state={store.state} />
      )}

      {activeModule === 'marketing' && (
        <MarketingView
          state={store.state}
          onAddCampaign={store.addCampaign}
        />
      )}

      {activeModule === 'finance' && (
        <FinanceLedgerView
          state={store.state}
          onAddExpense={store.addExpense}
          onRecordShiftClosing={store.recordShiftClosing}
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

      <ThermalPrinterModal
        request={activePrintRequest}
        printer={printer}
        onClose={() => setActivePrintRequest(null)}
      />

      {role === 'owner' && user && (
        <StaffRolesModal
          open={staffModalOpen}
          ownerUid={user.uid}
          onClose={() => setStaffModalOpen(false)}
        />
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
