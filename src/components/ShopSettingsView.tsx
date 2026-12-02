import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChefHat,
  Copy,
  CreditCard,
  Edit3,
  ExternalLink,
  Globe,
  Mail,
  MessageCircle,
  PackagePlus,
  Plus,
  Radio,
  Receipt,
  RefreshCw,
  Rocket,
  Save,
  Search,
  ShieldCheck,
  Store,
  Trash2,
  Truck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  isValidInviteEmail,
  ROLE_META,
  type StaffBranchScope,
  type StaffRole,
} from '../engine/firestoreValidation';
import { formatINR } from '../engine/ledger';
import { buildPublicCatalogSnapshot, isValidRazorpayUrl } from '../engine/publicCatalog';
import {
  computeGoLiveReadiness,
  formatInvoiceId,
  sanitizeInvoicePrefix,
  validateFssai,
  validateGstin,
  validateUpiVpa,
  type GoLiveClearOptions,
} from '../engine/shopSetup';
import type {
  Branch,
  BranchId,
  BusinessState,
  GwalaProfile,
  ModuleId,
  Product,
  ProductCategory,
  RawMaterial,
  RawMaterialCategory,
  SaleUnit,
  StaffInviteRecord,
  Supplier,
  TaxScheme,
} from '../engine/types';
import {
  buildWhatsAppStaffInviteMessage,
  buildWhatsAppUrl,
} from '../engine/whatsappShare';
import type { ShopProfileUpdatePayload } from '../lib/firestoreRepo';

type SettingsTab = 'profile' | 'branches' | 'catalog' | 'inventory' | 'staff' | 'golive';

interface ShopSettingsViewProps {
  state: BusinessState;
  onUpdateShopProfile: (patch: ShopProfileUpdatePayload) => void;
  onAddBranch: (params: {
    name: string;
    code: string;
    location: string;
    type: Branch['type'];
    manager: string;
    dailyOverheadINR: number;
    monthlyRentINR: number;
  }) => Branch;
  onUpdateBranch: (branch: Branch) => void;
  onDeleteBranch: (branchId: BranchId) => boolean;
  onUpdateProduct: (product: Product) => void;
  onDeleteProduct: (productId: string) => void;
  onAddRawMaterial: (rm: Omit<RawMaterial, 'id'>) => RawMaterial;
  onUpdateRawMaterial: (rm: RawMaterial) => void;
  onDeleteRawMaterial: (rmId: string) => void;
  onAddSupplier: (sup: Omit<Supplier, 'id'>) => Supplier;
  onUpdateSupplier: (sup: Supplier) => void;
  onDeleteSupplier: (supId: string) => void;
  onUpdateGwala: (gwala: GwalaProfile) => void;
  onDeleteGwala: (gwalaId: string) => void;
  onRecordOpeningStock: (params: {
    itemKind: 'RAW_MATERIAL' | 'FINISHED_GOOD';
    itemId: string;
    branchId: BranchId;
    quantity: number;
    unitCostINR: number;
    note?: string;
  }) => unknown;
  onClearSampleData: (options: GoLiveClearOptions) => unknown;
  onResetDemoData: () => void;
  onUpsertStaffInvite: (params: {
    email: string;
    displayName: string;
    role: StaffInviteRecord['role'];
    branchId: StaffInviteRecord['branchId'];
    phone?: string;
    status?: StaffInviteRecord['status'];
    invitedBy?: string;
  }) => StaffInviteRecord | null;
  onDeleteStaffInvite: (inviteId: string) => void;
  onPublishPublicCatalog?: () => Promise<{
    publishedAt: string;
    synced: boolean;
    inStockCount: number;
    soldOutCount: number;
    error?: string;
  }>;
  onOpenStorefront?: () => void;
  onNavigate: (module: ModuleId) => void;
}

const PRODUCT_CATEGORIES: Array<{ value: ProductCategory; label: string }> = [
  { value: 'CHHATTISGARHI', label: 'Chhattisgarhi Special' },
  { value: 'MILK_SWEET', label: 'Milk & Khoya' },
  { value: 'CASHEW_GHEE', label: 'Cashew & Ghee' },
  { value: 'BENGALI_SYRUP', label: 'Bengali & Syrup' },
  { value: 'FESTIVE_LADOO', label: 'Festive Ladoo' },
];

const RM_CATEGORIES: RawMaterialCategory[] = [
  'DAIRY',
  'SWEETENER',
  'DRY_FRUIT',
  'FAT',
  'FLOUR_SPICE',
  'PACKAGING',
];

export const ShopSettingsView: React.FC<ShopSettingsViewProps> = ({
  state,
  onUpdateShopProfile,
  onAddBranch,
  onUpdateBranch,
  onDeleteBranch,
  onUpdateProduct,
  onDeleteProduct,
  onAddRawMaterial,
  onUpdateRawMaterial,
  onDeleteRawMaterial,
  onAddSupplier,
  onUpdateSupplier,
  onDeleteSupplier,
  onUpdateGwala,
  onDeleteGwala,
  onRecordOpeningStock,
  onClearSampleData,
  onResetDemoData,
  onUpsertStaffInvite,
  onDeleteStaffInvite,
  onPublishPublicCatalog,
  onOpenStorefront,
  onNavigate,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const [toast, setToast] = useState<string | null>(null);
  const [isPublishingCatalog, setIsPublishingCatalog] = useState(false);

  const flashToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 4000);
  };

  // Readiness report
  const readiness = useMemo(() => computeGoLiveReadiness(state), [state]);
  const rawStockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of state.ledger) {
      if (e.itemKind !== 'RAW_MATERIAL') continue;
      map.set(e.itemId, (map.get(e.itemId) ?? 0) + e.quantityDelta);
    }
    return map;
  }, [state.ledger]);
  const finishedStockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of state.ledger) {
      if (e.itemKind !== 'FINISHED_GOOD') continue;
      const key = `${e.branchId}:${e.itemId}`;
      map.set(key, (map.get(key) ?? 0) + e.quantityDelta);
    }
    return map;
  }, [state.ledger]);

  // ---------------------------------------------------------------------------
  // Tab 1: Shop Profile, GST & Invoice Numbering
  // ---------------------------------------------------------------------------
  const [firmName, setFirmName] = useState(state.firmName ?? 'Nandini Delhi Sweets');
  const [shopGstin, setShopGstin] = useState(state.shopGstin ?? '');
  const [fssaiNo, setFssaiNo] = useState(state.fssaiNo ?? '');
  const [upiVpa, setUpiVpa] = useState(state.upiVpa ?? '');
  const [razorpayPaymentLink, setRazorpayPaymentLink] = useState(state.razorpayPaymentLink ?? '');
  const [defaultAdvancePct, setDefaultAdvancePct] = useState(
    String(state.defaultAdvancePct ?? 25)
  );
  const [advanceMinOrderINR, setAdvanceMinOrderINR] = useState(
    String(state.advanceMinOrderINR ?? 1500)
  );
  const [shopPhone, setShopPhone] = useState(state.shopPhone ?? '');
  const [shopAddress, setShopAddress] = useState(state.shopAddress ?? '');
  const [taxScheme, setTaxScheme] = useState<TaxScheme>(state.taxScheme);
  const [compRate, setCompRate] = useState(String(state.compositionTaxRatePct ?? 1));
  const [invoicePrefix, setInvoicePrefix] = useState(state.invoicePrefix ?? 'NDS');
  const [nextInvoiceNumber, setNextInvoiceNumber] = useState(
    String(state.nextInvoiceNumber ?? 409)
  );
  const [profileErrors, setProfileErrors] = useState<string[]>([]);

  const catalogPreview = useMemo(() => buildPublicCatalogSnapshot(state), [state]);
  const catalogInStockCount = useMemo(
    () => catalogPreview.products.filter((p) => p.inStock).length,
    [catalogPreview]
  );
  const catalogSoldOutCount = catalogPreview.products.length - catalogInStockCount;

  useEffect(() => {
    setFirmName(state.firmName ?? '');
    setShopGstin(state.shopGstin ?? '');
    setFssaiNo(state.fssaiNo ?? '');
    setUpiVpa(state.upiVpa ?? '');
    setRazorpayPaymentLink(state.razorpayPaymentLink ?? '');
    setDefaultAdvancePct(String(state.defaultAdvancePct ?? 25));
    setAdvanceMinOrderINR(String(state.advanceMinOrderINR ?? 1500));
    setShopPhone(state.shopPhone ?? '');
    setShopAddress(state.shopAddress ?? '');
    setTaxScheme(state.taxScheme);
    setCompRate(String(state.compositionTaxRatePct ?? 1));
    setInvoicePrefix(state.invoicePrefix ?? 'NDS');
    setNextInvoiceNumber(String(state.nextInvoiceNumber ?? 409));
  }, [
    state.firmName,
    state.shopGstin,
    state.fssaiNo,
    state.upiVpa,
    state.razorpayPaymentLink,
    state.defaultAdvancePct,
    state.advanceMinOrderINR,
    state.shopPhone,
    state.shopAddress,
    state.taxScheme,
    state.compositionTaxRatePct,
    state.invoicePrefix,
    state.nextInvoiceNumber,
  ]);

  const invoicePreview = formatInvoiceId(
    invoicePrefix,
    parseInt(nextInvoiceNumber, 10) || 1,
    state.todayDate
  );

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: string[] = [];
    if (!firmName.trim()) errs.push('Shop / Firm Name is required.');
    const gstCheck = validateGstin(shopGstin);
    if (!gstCheck.valid && gstCheck.message) errs.push(gstCheck.message);
    const fssaiCheck = validateFssai(fssaiNo);
    if (!fssaiCheck.valid && fssaiCheck.message) errs.push(fssaiCheck.message);
    const upiCheck = validateUpiVpa(upiVpa);
    if (!upiCheck.valid && upiCheck.message) errs.push(upiCheck.message);
    if (razorpayPaymentLink.trim() && !isValidRazorpayUrl(razorpayPaymentLink)) {
      errs.push('Razorpay / Payment Link must be a valid HTTPS URL (e.g. https://razorpay.me/@yourshop).');
    }

    if (errs.length > 0) {
      setProfileErrors(errs);
      return;
    }

    setProfileErrors([]);
    onUpdateShopProfile({
      firmName: firmName.trim(),
      shopGstin: gstCheck.normalized,
      fssaiNo: fssaiCheck.normalized,
      upiVpa: upiCheck.normalized,
      razorpayPaymentLink: razorpayPaymentLink.trim(),
      defaultAdvancePct: Math.max(10, Math.min(100, parseInt(defaultAdvancePct, 10) || 25)),
      advanceMinOrderINR: Math.max(0, parseInt(advanceMinOrderINR, 10) || 0),
      shopPhone: shopPhone.trim(),
      shopAddress: shopAddress.trim(),
      taxScheme,
      compositionTaxRatePct: Math.max(0, Math.min(10, parseFloat(compRate) || 1)),
      invoicePrefix: sanitizeInvoicePrefix(invoicePrefix),
      nextInvoiceNumber: Math.max(1, parseInt(nextInvoiceNumber, 10) || 1),
    });
    flashToast('Shop profile, online advance rules & thermal receipt branding updated.');
  };

  const handlePublishLiveCatalog = async () => {
    if (!onPublishPublicCatalog || isPublishingCatalog) return;
    setIsPublishingCatalog(true);
    try {
      const res = await onPublishPublicCatalog();
      if (res.error) {
        flashToast(`Menu updated locally; cloud sync error: ${res.error}`);
      } else if (res.synced) {
        flashToast(
          `Published live menu to Customer Website (${res.inStockCount} in stock, ${res.soldOutCount} sold out).`
        );
      } else {
        flashToast(
          `Live menu snapshot prepared locally (${res.inStockCount} in stock, ${res.soldOutCount} sold out). Sign in as staff to sync to cloud.`
        );
      }
    } finally {
      setIsPublishingCatalog(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Tab 2: Branches (Edit / Add / Delete)
  // ---------------------------------------------------------------------------
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchCode, setNewBranchCode] = useState('');
  const [newBranchLocation, setNewBranchLocation] = useState('');
  const [newBranchType, setNewBranchType] = useState<Branch['type']>('RETAIL_BRANCH');
  const [newBranchManager, setNewBranchManager] = useState('');
  const [newBranchOverhead, setNewBranchOverhead] = useState('2200');
  const [newBranchRent, setNewBranchRent] = useState('35000');

  const handleSaveEditedBranch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBranch) return;
    onUpdateBranch(editingBranch);
    flashToast(`Branch "${editingBranch.name}" updated.`);
    setEditingBranch(null);
  };

  const handleAddNewBranch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBranchName.trim()) return;
    const created = onAddBranch({
      name: newBranchName.trim(),
      code:
        newBranchCode.trim().toUpperCase() ||
        newBranchName
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 8) ||
        'BRANCH',
      location: newBranchLocation.trim() || 'Main Market',
      type: newBranchType,
      manager: newBranchManager.trim() || 'Branch Manager',
      dailyOverheadINR: parseFloat(newBranchOverhead) || 0,
      monthlyRentINR: parseFloat(newBranchRent) || 0,
    });
    setNewBranchName('');
    setNewBranchCode('');
    setNewBranchLocation('');
    setNewBranchManager('');
    flashToast(`Added branch "${created.name}" (${created.code}).`);
  };

  // ---------------------------------------------------------------------------
  // Tab 3: Products & Recipes Onboarding
  // ---------------------------------------------------------------------------
  const [productSearch, setProductSearch] = useState('');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<string | null>(null);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return state.products;
    return state.products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.hindiName && p.hindiName.toLowerCase().includes(q)) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [state.products, productSearch]);

  const handleSaveEditedProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    onUpdateProduct(editingProduct);
    flashToast(`Updated "${editingProduct.name}" pricing & shelf-life settings.`);
    setEditingProduct(null);
  };

  // ---------------------------------------------------------------------------
  // Tab 4: Opening Stock, Raw Materials, Suppliers & Gwalas
  // ---------------------------------------------------------------------------
  const primaryBranchId = state.branches[0]?.id ?? 'MAIN';
  const [openRmId, setOpenRmId] = useState(state.rawMaterials[0]?.id ?? '');
  const [openRmBranch, setOpenRmBranch] = useState<BranchId>(primaryBranchId);
  const [openRmQty, setOpenRmQty] = useState('50');
  const [openRmCost, setOpenRmCost] = useState(
    String(state.rawMaterials[0]?.costPerUnitINR ?? 60)
  );

  const [openFgId, setOpenFgId] = useState(state.products[0]?.id ?? '');
  const [openFgBranch, setOpenFgBranch] = useState<BranchId>(primaryBranchId);
  const [openFgQty, setOpenFgQty] = useState('15');
  const [openFgCost, setOpenFgCost] = useState(
    String(Math.round((state.products[0]?.sellingPricePerKg ?? 500) * 0.55))
  );

  // Sync defaults if lists change (e.g. after clear sample data)
  useEffect(() => {
    if (!state.rawMaterials.some((r) => r.id === openRmId) && state.rawMaterials[0]) {
      setOpenRmId(state.rawMaterials[0].id);
      setOpenRmCost(String(state.rawMaterials[0].costPerUnitINR));
    }
  }, [state.rawMaterials, openRmId]);

  useEffect(() => {
    if (!state.products.some((p) => p.id === openFgId) && state.products[0]) {
      setOpenFgId(state.products[0].id);
      setOpenFgCost(String(Math.round(state.products[0].sellingPricePerKg * 0.55)));
    }
  }, [state.products, openFgId]);

  useEffect(() => {
    if (!state.branches.some((b) => b.id === openRmBranch) && state.branches[0]) {
      setOpenRmBranch(state.branches[0].id);
    }
    if (!state.branches.some((b) => b.id === openFgBranch) && state.branches[0]) {
      setOpenFgBranch(state.branches[0].id);
    }
  }, [state.branches, openRmBranch, openFgBranch]);

  const [editingRm, setEditingRm] = useState<RawMaterial | null>(null);
  const [newRmName, setNewRmName] = useState('');
  const [newRmSku, setNewRmSku] = useState('');
  const [newRmCat, setNewRmCat] = useState<RawMaterialCategory>('DAIRY');
  const [newRmUnit, setNewRmUnit] = useState<'kg' | 'L' | 'pcs'>('kg');
  const [newRmCost, setNewRmCost] = useState('120');
  const [newRmReorder, setNewRmReorder] = useState('25');

  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [newSupName, setNewSupName] = useState('');
  const [newSupCity, setNewSupCity] = useState('Raipur');
  const [newSupCat, setNewSupCat] = useState('Dairy & Khoya');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [newSupTerms, setNewSupTerms] = useState('7 Days Credit');

  const [editingGwala, setEditingGwala] = useState<GwalaProfile | null>(null);

  const handlePostRawOpeningStock = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(openRmQty);
    const cost = parseFloat(openRmCost);
    if (!openRmId || !Number.isFinite(qty) || qty <= 0) return;
    const rm = state.rawMaterials.find((r) => r.id === openRmId);
    onRecordOpeningStock({
      itemKind: 'RAW_MATERIAL',
      itemId: openRmId,
      branchId: openRmBranch,
      quantity: qty,
      unitCostINR: Number.isFinite(cost) ? cost : rm?.costPerUnitINR ?? 0,
    });
    flashToast(`Posted opening stock: +${qty} ${rm?.unit ?? 'kg'} ${rm?.name ?? 'material'}.`);
  };

  const handlePostFinishedOpeningStock = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(openFgQty);
    const cost = parseFloat(openFgCost);
    if (!openFgId || !Number.isFinite(qty) || qty <= 0) return;
    const prod = state.products.find((p) => p.id === openFgId);
    onRecordOpeningStock({
      itemKind: 'FINISHED_GOOD',
      itemId: openFgId,
      branchId: openFgBranch,
      quantity: qty,
      unitCostINR: Number.isFinite(cost)
        ? cost
        : Math.round((prod?.sellingPricePerKg ?? 500) * 0.55),
    });
    flashToast(
      `Posted opening counter stock: +${qty} kg ${prod?.name ?? 'sweet'} (ready for POS billing).`
    );
  };

  const handleAddNewRawMaterial = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRmName.trim()) return;
    const created = onAddRawMaterial({
      sku: newRmSku.trim().toUpperCase() || `RM-${Date.now().toString().slice(-4)}`,
      name: newRmName.trim(),
      category: newRmCat,
      unit: newRmUnit,
      costPerUnitINR: Math.max(0, parseFloat(newRmCost) || 0),
      reorderLevel: Math.max(0, parseFloat(newRmReorder) || 10),
      safetyBuffer: Math.max(0, Math.round((parseFloat(newRmReorder) || 10) * 0.4)),
      preferredSupplierId: state.suppliers[0]?.id ?? 'sup-1',
    });
    setNewRmName('');
    setNewRmSku('');
    flashToast(`Added raw material "${created.name}".`);
  };

  const handleAddNewSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupName.trim()) return;
    const created = onAddSupplier({
      name: newSupName.trim(),
      city: newSupCity.trim() || 'Raipur',
      category: newSupCat.trim() || 'General',
      phone: newSupPhone.trim() || '+91 98261 00000',
      onTimeRatePct: 95,
      qualityScorePct: 95,
      paymentTerms: newSupTerms.trim() || '7 Days',
    });
    setNewSupName('');
    setNewSupPhone('');
    flashToast(`Added supplier "${created.name}".`);
  };

  // ---------------------------------------------------------------------------
  // Tab 5: Go-Live Switch ("Clear Sample Data")
  // ---------------------------------------------------------------------------
  const [keepCatalogAndRecipes, setKeepCatalogAndRecipes] = useState(true);
  const [keepBranches, setKeepBranches] = useState(true);
  const [keepSuppliersAndGwalas, setKeepSuppliersAndGwalas] = useState(true);
  const [startingInvNo, setStartingInvNo] = useState('1');
  const [goLiveConfirmInput, setGoLiveConfirmInput] = useState('');
  const [confirmRestoreDemo, setConfirmRestoreDemo] = useState(false);

  const sampleRecordCount =
    state.sales.length +
    state.batches.length +
    state.transfers.length +
    state.expenses.length +
    state.udhaarLedger.length +
    state.milkRegister.length +
    state.gwalaPayouts.length +
    state.storefrontOrders.length +
    state.shiftClosings.length +
    state.ledger.length;

  const canConfirmGoLive = goLiveConfirmInput.trim().toUpperCase() === 'GO LIVE';

  const handleExecuteGoLiveClear = () => {
    if (!canConfirmGoLive) return;
    onClearSampleData({
      keepCatalogAndRecipes,
      keepBranches,
      keepSuppliersAndGwalas,
      startingInvoiceNumber: Math.max(1, parseInt(startingInvNo, 10) || 1),
    });
    setGoLiveConfirmInput('');
    flashToast(
      `Sample data cleared! Live Shop Mode is active — next invoice is ${formatInvoiceId(
        state.invoicePrefix,
        Math.max(1, parseInt(startingInvNo, 10) || 1),
        state.todayDate
      )}.`
    );
  };

  // ---------------------------------------------------------------------------
  // Tab 5: Staff Access & Branch Permissions (Email Invites)
  // ---------------------------------------------------------------------------
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteRole, setInviteRole] = useState<StaffRole>('cashier');
  const [inviteBranchId, setInviteBranchId] = useState<StaffBranchScope>(
    state.branches[0]?.id ?? 'MAIN'
  );
  const [inviteError, setInviteError] = useState('');
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  const staffDirectory = state.staffDirectory ?? [];

  const handleInviteStaffSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidInviteEmail(inviteEmail)) {
      setInviteError('Please enter a valid Google email address (e.g. cashier@gmail.com).');
      return;
    }
    if (!inviteName.trim()) {
      setInviteError('Please enter the staff member’s full name.');
      return;
    }
    setInviteError('');
    const created = onUpsertStaffInvite({
      email: inviteEmail,
      displayName: inviteName,
      phone: invitePhone,
      role: inviteRole,
      branchId: inviteBranchId,
      status: 'PENDING',
    });
    if (created) {
      setInviteEmail('');
      setInviteName('');
      setInvitePhone('');
      flashToast(
        `Invited ${created.displayName} (${ROLE_META[created.role].label}) — access activates automatically when they sign in with ${created.email}.`
      );
    }
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'profile', label: 'Shop Profile & GST', icon: Store },
    { id: 'branches', label: `Branches (${state.branches.length})`, icon: Building2 },
    { id: 'catalog', label: `Products (${state.products.length})`, icon: ChefHat },
    { id: 'inventory', label: 'Opening Stock & Vendors', icon: PackagePlus },
    { id: 'staff', label: `Staff & Permissions (${staffDirectory.length})`, icon: Users },
    { id: 'golive', label: 'Go-Live Switch', icon: Rocket },
  ];

  return (
    <div className="space-y-6">
      {/* Feedback Toast */}
      {toast && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {toast}
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="opacity-70 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Go-Live Readiness Banner */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-xl font-bold tracking-tight">
                Real-Shop Setup &amp; Go-Live Console
              </h1>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${
                  readiness.isLiveMode
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300'
                }`}
              >
                {readiness.isLiveMode ? 'LIVE SHOP MODE' : 'SAMPLE DEMO DATA'}
              </span>
            </div>
            <p className="text-xs max-w-2xl" style={{ color: 'var(--text-muted)' }}>
              Configure your shop identity, GSTIN/Composition regime, FSSAI, UPI QR, invoice series, branches,
              catalog pricing, suppliers, and opening stock — then flip the Go-Live switch to clear demo records.
            </p>
          </div>

          <div className="min-w-[200px]">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-semibold">Go-Live Readiness</span>
              <span className="font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
                {readiness.completedCount}/{readiness.totalCount} ({readiness.percent}%)
              </span>
            </div>
            <div
              className="w-full h-2 rounded-full overflow-hidden"
              style={{ backgroundColor: 'var(--bg-surface-muted)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${readiness.percent}%`,
                  backgroundColor: readiness.percent === 100 ? '#10b981' : 'var(--accent-primary)',
                }}
              />
            </div>
          </div>
        </div>

        {/* Interactive Checklist Grid */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {readiness.items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.targetTab)}
              className="text-left p-3 rounded-lg border transition-colors hover:border-orange-500/50 flex items-start gap-2.5"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: item.done ? 'rgba(16, 185, 129, 0.35)' : 'var(--border-subtle)',
              }}
            >
              <CheckCircle2
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  item.done ? 'text-emerald-500' : 'opacity-30'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{item.label}</div>
                <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  {item.detail}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Section Tabs */}
      <div
        className="flex flex-wrap gap-2 border-b pb-3"
        style={{ borderColor: 'var(--border-subtle)' }}
        role="tablist"
        aria-label="Shop Settings Sections"
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 border transition-colors"
              style={{
                backgroundColor: active ? 'var(--accent-primary)' : 'var(--bg-surface)',
                borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                color: active ? '#FFFFFF' : 'var(--text-primary)',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: SHOP PROFILE, GST, FSSAI, UPI & INVOICE NUMBERING            */}
      {/* =================================================================== */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-8 rounded-xl border p-5 space-y-5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <h2 className="text-sm font-bold">Legal Identity, Tax Regime &amp; Invoice Series</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Saving here automatically updates your ERP sidebar, Customer Website, POS invoices, and 80mm thermal receipts.
              </p>
            </div>

            {profileErrors.length > 0 && (
              <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-700 dark:text-red-300 space-y-1">
                {profileErrors.map((err) => (
                  <div key={err}>• {err}</div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-semibold mb-1">
                  Shop / Firm Name *
                </label>
                <input
                  type="text"
                  value={firmName}
                  onChange={(e) => setFirmName(e.target.value)}
                  placeholder="e.g., Shree Laxmi Mishthan Bhandar"
                  required
                  className="w-full px-3 py-2 rounded-lg border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">
                  GSTIN (15-Char, leave blank if unregistered)
                </label>
                <input
                  type="text"
                  value={shopGstin}
                  onChange={(e) => setShopGstin(e.target.value.toUpperCase())}
                  placeholder="22AABCN4821D1Z5"
                  maxLength={15}
                  className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num uppercase"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">
                  FSSAI License No. (14 Digits)
                </label>
                <input
                  type="text"
                  value={fssaiNo}
                  onChange={(e) => setFssaiNo(e.target.value)}
                  placeholder="10524014000892"
                  maxLength={18}
                  className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">
                  Merchant UPI ID (VPA for Receipt QR)
                </label>
                <input
                  type="text"
                  value={upiVpa}
                  onChange={(e) => setUpiVpa(e.target.value)}
                  placeholder="yourshop@icici"
                  className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">
                  Shop Phone / WhatsApp Order Number
                </label>
                <input
                  type="text"
                  value={shopPhone}
                  onChange={(e) => setShopPhone(e.target.value)}
                  placeholder="+91 98261 00450"
                  className="w-full px-3 py-2 rounded-lg border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">
                  Main Shop Address
                </label>
                <input
                  type="text"
                  value={shopAddress}
                  onChange={(e) => setShopAddress(e.target.value)}
                  placeholder="Jaistambh Chowk, Raipur, Chhattisgarh"
                  className="w-full px-3 py-2 rounded-lg border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>
            </div>

            {/* GST Regime */}
            <div
              className="p-4 rounded-xl border space-y-3"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="text-xs font-bold">Taxation Scheme (POS &amp; Storefront)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTaxScheme('REGULAR_5_PCT')}
                  className="p-3 rounded-lg border text-left transition-colors"
                  style={{
                    borderColor:
                      taxScheme === 'REGULAR_5_PCT' ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    backgroundColor:
                      taxScheme === 'REGULAR_5_PCT' ? 'rgba(217, 119, 6, 0.08)' : 'var(--bg-surface)',
                  }}
                >
                  <div className="text-xs font-bold">Regular GST (5% Tax Invoice)</div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Charges 2.5% CGST + 2.5% SGST on customer sweet bills.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setTaxScheme('COMPOSITION_SCHEME')}
                  className="p-3 rounded-lg border text-left transition-colors"
                  style={{
                    borderColor:
                      taxScheme === 'COMPOSITION_SCHEME'
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                    backgroundColor:
                      taxScheme === 'COMPOSITION_SCHEME'
                        ? 'rgba(217, 119, 6, 0.08)'
                        : 'var(--bg-surface)',
                  }}
                >
                  <div className="text-xs font-bold">Composition Scheme (0% Customer GST)</div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Prints &ldquo;Bill of Supply&rdquo; with ₹0 tax charged to customer.
                  </div>
                </button>
              </div>
              {taxScheme === 'COMPOSITION_SCHEME' && (
                <div className="flex items-center gap-3 pt-1">
                  <label className="text-xs font-semibold">Internal Composition Turnover Rate (%):</label>
                  <input
                    type="number"
                    min="0"
                    max="10"
                    step="0.5"
                    value={compRate}
                    onChange={(e) => setCompRate(e.target.value)}
                    className="w-20 px-2.5 py-1.5 rounded-lg border text-xs font-mono-num"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              )}
            </div>

            {/* Online Advance Collection (UPI QR + Optional Razorpay Link) */}
            <div
              className="p-4 rounded-xl border space-y-3"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <CreditCard className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                Online Advance Payments (Wedding Bhaji &amp; Festive Gift Boxes)
              </div>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Collect 25%–50% advance via instant UPI QR (using your Merchant UPI ID above) and optionally show a Razorpay Payment Link on the Customer Website checkout.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold mb-1">
                    Razorpay Payment Link / Page URL (Optional HTTPS)
                  </label>
                  <input
                    type="url"
                    value={razorpayPaymentLink}
                    onChange={(e) => setRazorpayPaymentLink(e.target.value)}
                    placeholder="https://razorpay.me/@nandinidelhisweets"
                    className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">
                    Default Advance (%)
                  </label>
                  <select
                    value={defaultAdvancePct}
                    onChange={(e) => setDefaultAdvancePct(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <option value="25">25% Advance</option>
                    <option value="35">35% Advance</option>
                    <option value="50">50% Advance</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold mb-1">
                    Recommend Advance Above Order Total (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={advanceMinOrderINR}
                    onChange={(e) => setAdvanceMinOrderINR(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Invoice Numbering */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <div>
                <label className="block text-[11px] font-semibold mb-1">Invoice Prefix</label>
                <input
                  type="text"
                  value={invoicePrefix}
                  onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                  placeholder="NDS"
                  maxLength={12}
                  className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num uppercase"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Next Invoice Number</label>
                <input
                  type="number"
                  min={1}
                  value={nextInvoiceNumber}
                  onChange={(e) => setNextInvoiceNumber(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>
              <div
                className="px-3 py-2 rounded-lg border text-xs"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Next Bill Preview
                </div>
                <div className="font-mono-num font-bold text-sm mt-0.5">{invoicePreview}</div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-lg text-xs font-bold text-white flex items-center gap-2 transition-opacity hover:opacity-95 cursor-pointer"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                <Save className="w-4 h-4" />
                Save Shop Profile &amp; Sync Receipts
              </button>
            </div>
          </form>

          {/* Live Receipt Header Preview Card */}
          <aside
            className="lg:col-span-4 rounded-xl border p-5 flex flex-col justify-between gap-4"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <div className="flex items-center gap-2 text-xs font-bold mb-3">
                <Receipt className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                Live 80mm Thermal Bill Preview
              </div>
              <div className="rounded-lg border border-dashed border-zinc-400/50 bg-white text-zinc-900 p-4 font-mono text-[11px] leading-relaxed shadow-sm">
                <div className="text-center font-bold text-sm uppercase">
                  {firmName || 'YOUR SWEET SHOP NAME'}
                </div>
                <div className="text-center text-[10px] text-zinc-600">
                  {shopAddress || 'Main Market Address'}
                </div>
                {shopPhone && <div className="text-center text-[10px] text-zinc-600">Ph: {shopPhone}</div>}
                <div className="border-t border-dashed border-zinc-300 my-2" />
                <div className="text-center font-bold text-[10px]">
                  {taxScheme === 'COMPOSITION_SCHEME'
                    ? 'BILL OF SUPPLY (COMPOSITION)'
                    : 'TAX INVOICE (GST 5%)'}
                </div>
                <div className="mt-1 space-y-0.5 text-[10px]">
                  <div>GSTIN: {shopGstin || 'UNREGISTERED'}</div>
                  <div>FSSAI: {fssaiNo || 'PENDING'}</div>
                  <div>Bill No: {invoicePreview}</div>
                  <div>Date: {state.todayDate}</div>
                </div>
                <div className="border-t border-dashed border-zinc-300 my-2" />
                <div className="flex justify-between">
                  <span>Kaju Katli 0.5 kg</span>
                  <span>₹490</span>
                </div>
                <div className="flex justify-between">
                  <span>{taxScheme === 'COMPOSITION_SCHEME' ? 'GST (Comp 0%)' : 'CGST+SGST (5%)'}</span>
                  <span>{taxScheme === 'COMPOSITION_SCHEME' ? '₹0' : '₹25'}</span>
                </div>
                <div className="border-t border-dashed border-zinc-300 my-2" />
                <div className="flex justify-between font-bold">
                  <span>TOTAL</span>
                  <span>{taxScheme === 'COMPOSITION_SCHEME' ? '₹490' : '₹515'}</span>
                </div>
                <div className="mt-2 text-center text-[10px] text-zinc-600">
                  Scan &amp; Pay UPI: {upiVpa || 'not-set@upi'}
                </div>
              </div>
            </div>

            {/* Live Website Menu & Stock Sync Card */}
            <div
              className="p-4 rounded-xl border space-y-3"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-strong)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Radio className="w-4 h-4 text-emerald-500" />
                  Live Website Menu &amp; Stock Sync
                </div>
                <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold">
                  NON-PII
                </span>
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Publish live rates, pickup branches, advance UPI/Razorpay settings, and real-time &ldquo;Sold Out Today&rdquo; stock badges to public website visitors without signing in.
              </p>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div
                  className="p-2 rounded-lg border"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="text-sm font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                    {catalogInStockCount}
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>In Stock</div>
                </div>
                <div
                  className="p-2 rounded-lg border"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="text-sm font-mono-num font-bold text-amber-600 dark:text-amber-400">
                    {catalogSoldOutCount}
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Sold Out</div>
                </div>
                <div
                  className="p-2 rounded-lg border"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="text-sm font-mono-num font-bold">
                    {catalogPreview.branches.length}
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Branches</div>
                </div>
              </div>
              {state.catalogPublishedAt && (
                <div className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  Last synced: {new Date(state.catalogPublishedAt).toLocaleString()}
                </div>
              )}
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  data-testid="publish-catalog-btn"
                  disabled={!onPublishPublicCatalog || isPublishingCatalog}
                  onClick={handlePublishLiveCatalog}
                  className="w-full py-2.5 px-3 rounded-lg text-xs font-bold text-white flex items-center justify-center gap-2 transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isPublishingCatalog ? 'animate-spin' : ''}`} />
                  {isPublishingCatalog ? 'Publishing Live Snapshot…' : 'Publish Live Menu & Stock to Website'}
                </button>
                {onOpenStorefront && (
                  <button
                    type="button"
                    onClick={onOpenStorefront}
                    className="w-full py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  >
                    <Globe className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                    Preview Customer Website
                  </button>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: BRANCHES & COUNTERS                                          */}
      {/* =================================================================== */}
      {activeTab === 'branches' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            {state.branches.map((branch) => {
              const isEditing = editingBranch?.id === branch.id;
              return (
                <div
                  key={branch.id}
                  className="rounded-xl border p-4"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: isEditing ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  }}
                >
                  {isEditing && editingBranch ? (
                    <form onSubmit={handleSaveEditedBranch} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold mb-1">Branch Name</label>
                          <input
                            type="text"
                            value={editingBranch.name}
                            onChange={(e) =>
                              setEditingBranch({ ...editingBranch, name: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold mb-1">Branch Code</label>
                          <input
                            type="text"
                            value={editingBranch.code}
                            onChange={(e) =>
                              setEditingBranch({ ...editingBranch, code: e.target.value.toUpperCase() })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono-num uppercase"
                            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold mb-1">Location / Area</label>
                          <input
                            type="text"
                            value={editingBranch.location}
                            onChange={(e) =>
                              setEditingBranch({ ...editingBranch, location: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold mb-1">Manager Name</label>
                          <input
                            type="text"
                            value={editingBranch.manager}
                            onChange={(e) =>
                              setEditingBranch({ ...editingBranch, manager: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold mb-1">Daily Overhead (₹)</label>
                          <input
                            type="number"
                            min={0}
                            value={editingBranch.dailyOverheadINR}
                            onChange={(e) =>
                              setEditingBranch({
                                ...editingBranch,
                                dailyOverheadINR: parseFloat(e.target.value) || 0,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono-num"
                            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold mb-1">Monthly Rent (₹)</label>
                          <input
                            type="number"
                            min={0}
                            value={editingBranch.monthlyRentINR}
                            onChange={(e) =>
                              setEditingBranch({
                                ...editingBranch,
                                monthlyRentINR: parseFloat(e.target.value) || 0,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono-num"
                            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingBranch(null)}
                          className="px-3 py-1.5 rounded-lg border text-xs font-semibold"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-3.5 py-1.5 rounded-lg text-xs font-bold text-white"
                          style={{ backgroundColor: 'var(--accent-primary)' }}
                        >
                          Save Branch
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded bg-orange-500/10 text-orange-600 dark:text-orange-400">
                            {branch.code}
                          </span>
                          <h3 className="text-sm font-bold">{branch.name}</h3>
                          <span className="text-[10px] uppercase tracking-wider opacity-70">
                            {branch.type === 'CENTRAL_KITCHEN' ? 'Central Kitchen' : 'Retail Outlet'}
                          </span>
                        </div>
                        <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                          {branch.location} · Manager: {branch.manager}
                        </p>
                        <div className="flex flex-wrap gap-4 mt-2 text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                          <span>Daily Overhead: {formatINR(branch.dailyOverheadINR)}</span>
                          <span>Monthly Rent: {formatINR(branch.monthlyRentINR)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingBranch({ ...branch })}
                          className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        {state.branches.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteBranch(branch.id);
                              flashToast(`Removed branch "${branch.name}".`);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <form
            onSubmit={handleAddNewBranch}
            className="lg:col-span-5 rounded-xl border p-5 space-y-3.5 h-fit"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              <h2 className="text-sm font-bold">Add New Shop Branch / Counter</h2>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Branch Name *</label>
              <input
                type="text"
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder="e.g., Bhilai Supela Counter"
                required
                className="w-full px-3 py-2 rounded-lg border text-xs"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold mb-1">Short Code</label>
                <input
                  type="text"
                  value={newBranchCode}
                  onChange={(e) => setNewBranchCode(e.target.value.toUpperCase())}
                  placeholder="SUPELA"
                  className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num uppercase"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Branch Type</label>
                <select
                  value={newBranchType}
                  onChange={(e) => setNewBranchType(e.target.value as Branch['type'])}
                  className="w-full px-3 py-2 rounded-lg border text-xs"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                >
                  <option value="RETAIL_BRANCH">Retail Counter</option>
                  <option value="CENTRAL_KITCHEN">Central Kitchen</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Location / Landmark</label>
              <input
                type="text"
                value={newBranchLocation}
                onChange={(e) => setNewBranchLocation(e.target.value)}
                placeholder="Supela Chowk, Bhilai"
                className="w-full px-3 py-2 rounded-lg border text-xs"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Branch Manager</label>
              <input
                type="text"
                value={newBranchManager}
                onChange={(e) => setNewBranchManager(e.target.value)}
                placeholder="e.g., Vivek Sahu"
                className="w-full px-3 py-2 rounded-lg border text-xs"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold mb-1">Daily Overhead (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={newBranchOverhead}
                  onChange={(e) => setNewBranchOverhead(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Monthly Rent (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={newBranchRent}
                  onChange={(e) => setNewBranchRent(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg text-xs font-bold text-white flex items-center justify-center gap-2"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <Plus className="w-4 h-4" />
              Create Branch
            </button>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: PRODUCTS & RECIPES ONBOARDING                                */}
      {/* =================================================================== */}
      {activeTab === 'catalog' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search sweets by name, Hindi name, or SKU..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border text-xs"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
            </div>

            <button
              type="button"
              onClick={() => onNavigate('recipes')}
              className="px-4 py-2 rounded-lg text-xs font-bold text-white flex items-center gap-2"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <Plus className="w-4 h-4" />
              Add New Sweet &amp; Recipe in BOM
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>

          {editingProduct && (
            <form
              onSubmit={handleSaveEditedProduct}
              className="rounded-xl border-2 p-5 space-y-4"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--accent-primary)',
              }}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">Edit Product: {editingProduct.name}</h3>
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="p-1 rounded opacity-70 hover:opacity-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Sweet Name</label>
                  <input
                    type="text"
                    value={editingProduct.name}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, name: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Hindi Name (Optional)</label>
                  <input
                    type="text"
                    value={editingProduct.hindiName ?? ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, hindiName: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Category</label>
                  <select
                    value={editingProduct.category}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        category: e.target.value as ProductCategory,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  >
                    {PRODUCT_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Default Sale Unit</label>
                  <select
                    value={editingProduct.defaultSaleUnit ?? 'kg'}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        defaultSaleUnit: e.target.value as SaleUnit,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  >
                    <option value="kg">Per Kg (Weight)</option>
                    <option value="pcs">Per Piece (Count)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Price / Kg (₹)</label>
                  <input
                    type="number"
                    min={1}
                    value={editingProduct.sellingPricePerKg}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        sellingPricePerKg: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Price / Piece (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingProduct.pricePerPieceINR ?? ''}
                    placeholder="Optional"
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        pricePerPieceINR: e.target.value ? parseFloat(e.target.value) : undefined,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Pieces per Kg</label>
                  <input
                    type="number"
                    min={0}
                    value={editingProduct.piecesPerKg ?? ''}
                    placeholder="e.g., 20"
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        piecesPerKg: e.target.value ? parseFloat(e.target.value) : undefined,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Shelf Life (Days)</label>
                  <input
                    type="number"
                    min={1}
                    value={editingProduct.shelfLifeDays}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        shelfLifeDays: parseInt(e.target.value, 10) || 1,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="px-3.5 py-1.5 rounded-lg border text-xs font-semibold"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg text-xs font-bold text-white flex items-center gap-1.5"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Product Changes
                </button>
              </div>
            </form>
          )}

          <div
            className="rounded-xl border overflow-x-auto"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <table className="w-full text-left text-xs">
              <thead>
                <tr
                  className="border-b text-[11px] uppercase tracking-wider"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                >
                  <th className="py-3 px-4">Sweet &amp; SKU</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3 text-right">Price / kg</th>
                  <th className="py-3 px-3 text-right">Price / pc</th>
                  <th className="py-3 px-3 text-center">Shelf Life</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {filteredProducts.map((p) => (
                  <tr key={p.id} className="hover:bg-black/5 dark:hover:bg-white/5">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold">{p.name}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {p.sku} {p.hindiName ? `· ${p.hindiName}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[11px]">
                      {PRODUCT_CATEGORIES.find((c) => c.value === p.category)?.label ?? p.category}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold">
                      {formatINR(p.sellingPricePerKg)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num">
                      {p.pricePerPieceINR ? `${formatINR(p.pricePerPieceINR)} (${p.piecesPerKg ?? '?'} pcs/kg)` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono-num">{p.shelfLifeDays}d</td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingProduct({ ...p })}
                          className="px-2.5 py-1 rounded border text-[11px] font-semibold"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          Edit Price
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('recipes')}
                          className="px-2.5 py-1 rounded border text-[11px] font-semibold"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          Recipe
                        </button>
                        {confirmDeleteProductId === p.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteProduct(p.id);
                              setConfirmDeleteProductId(null);
                              flashToast(`Deleted "${p.name}" from catalog.`);
                            }}
                            className="px-2 py-1 rounded bg-red-600 text-white text-[11px] font-bold"
                          >
                            Confirm?
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Delete ${p.name}`}
                            onClick={() => setConfirmDeleteProductId(p.id)}
                            className="p-1.5 rounded border border-red-500/30 text-red-600 dark:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredProducts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                      No sweets found. Add your sweets in Recipe &amp; BOM or clear the search filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: OPENING STOCK, RAW MATERIALS, SUPPLIERS & GWALAS             */}
      {/* =================================================================== */}
      {activeTab === 'inventory' && (
        <div className="space-y-6">
          {/* Quick Opening Stock Entry Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Raw Material Opening Stock */}
            <form
              onSubmit={handlePostRawOpeningStock}
              className="rounded-xl border p-5 space-y-3.5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <PackagePlus className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                  Post Opening Raw Material Stock
                </h2>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Enter your store room&rsquo;s actual opening stock of milk, khoya, ghee, sugar, cashew, or boxes.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Raw Material</label>
                  <select
                    value={openRmId}
                    onChange={(e) => {
                      setOpenRmId(e.target.value);
                      const rm = state.rawMaterials.find((r) => r.id === e.target.value);
                      if (rm) setOpenRmCost(String(rm.costPerUnitINR));
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  >
                    {state.rawMaterials.map((rm) => (
                      <option key={rm.id} value={rm.id}>
                        {rm.name} (On-hand: {(rawStockMap.get(rm.id) ?? 0).toFixed(1)} {rm.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Branch / Store</label>
                  <select
                    value={openRmBranch}
                    onChange={(e) => setOpenRmBranch(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  >
                    {state.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Opening Quantity</label>
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={openRmQty}
                    onChange={(e) => setOpenRmQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Unit Cost (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={openRmCost}
                    onChange={(e) => setOpenRmCost(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={state.rawMaterials.length === 0}
                className="w-full py-2.5 rounded-lg text-xs font-bold text-white disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                Post Raw Material Opening Stock
              </button>
            </form>

            {/* Finished Sweet Opening Stock */}
            <form
              onSubmit={handlePostFinishedOpeningStock}
              className="rounded-xl border p-5 space-y-3.5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <Store className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                  Post Opening Finished Sweet Counter Stock
                </h2>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Adds ready-to-sell sweet trays at any branch counter so POS billing works right away after Go-Live.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Sweet Product</label>
                  <select
                    value={openFgId}
                    onChange={(e) => {
                      setOpenFgId(e.target.value);
                      const prod = state.products.find((p) => p.id === e.target.value);
                      if (prod) setOpenFgCost(String(Math.round(prod.sellingPricePerKg * 0.55)));
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  >
                    {state.products.map((p) => {
                      const onHand = finishedStockMap.get(`${openFgBranch}:${p.id}`) ?? 0;
                      return (
                        <option key={p.id} value={p.id}>
                          {p.name} (Counter: {onHand.toFixed(1)} kg)
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Counter / Branch</label>
                  <select
                    value={openFgBranch}
                    onChange={(e) => setOpenFgBranch(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  >
                    {state.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Opening Weight (kg)</label>
                  <input
                    type="number"
                    min="0.25"
                    step="0.25"
                    value={openFgQty}
                    onChange={(e) => setOpenFgQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Est. Making Cost / kg (₹)</label>
                  <input
                    type="number"
                    min="1"
                    value={openFgCost}
                    onChange={(e) => setOpenFgCost(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={state.products.length === 0}
                className="w-full py-2.5 rounded-lg text-xs font-bold text-white disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                Post Counter Opening Stock
              </button>
            </form>
          </div>

          {/* Raw Materials Master Editor */}
          <section
            className="rounded-xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold">Raw Materials Master &amp; Standard Rates ({state.rawMaterials.length})</h2>
            </div>

            {editingRm && (
              <div
                className="p-3.5 rounded-lg border-2 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end"
                style={{ borderColor: 'var(--accent-primary)', backgroundColor: 'var(--bg-canvas)' }}
              >
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold mb-1">Material Name</label>
                  <input
                    type="text"
                    value={editingRm.name}
                    onChange={(e) => setEditingRm({ ...editingRm, name: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border text-xs"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold mb-1">Cost / {editingRm.unit} (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingRm.costPerUnitINR}
                    onChange={(e) =>
                      setEditingRm({ ...editingRm, costPerUnitINR: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 rounded border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold mb-1">Reorder Level</label>
                  <input
                    type="number"
                    min={0}
                    value={editingRm.reorderLevel}
                    onChange={(e) =>
                      setEditingRm({ ...editingRm, reorderLevel: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 rounded border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateRawMaterial(editingRm);
                      flashToast(`Updated "${editingRm.name}" rate to ₹${editingRm.costPerUnitINR}/${editingRm.unit}.`);
                      setEditingRm(null);
                    }}
                    className="flex-1 py-1.5 rounded text-xs font-bold text-white"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingRm(null)}
                    className="px-2.5 py-1.5 rounded border text-xs"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {state.rawMaterials.map((rm) => (
                <div
                  key={rm.id}
                  className="p-3 rounded-lg border flex items-center justify-between gap-2"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{rm.name}</div>
                    <div className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                      ₹{rm.costPerUnitINR}/{rm.unit} · Reorder: {rm.reorderLevel} {rm.unit}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingRm({ ...rm })}
                      className="p-1.5 rounded border text-xs"
                      style={{ borderColor: 'var(--border-subtle)' }}
                      aria-label={`Edit ${rm.name}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteRawMaterial(rm.id);
                        flashToast(`Deleted raw material "${rm.name}".`);
                      }}
                      className="p-1.5 rounded border border-red-500/30 text-red-600 dark:text-red-400"
                      aria-label={`Delete ${rm.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={handleAddNewRawMaterial}
              className="pt-3 border-t grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-semibold mb-1">Add New Raw Material</label>
                <input
                  type="text"
                  value={newRmName}
                  onChange={(e) => setNewRmName(e.target.value)}
                  placeholder="e.g., Pistachio Green Kernel"
                  required
                  className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold mb-1">Category</label>
                <select
                  value={newRmCat}
                  onChange={(e) => setNewRmCat(e.target.value as RawMaterialCategory)}
                  className="w-full px-2 py-1.5 rounded-lg border text-xs"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                >
                  {RM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold mb-1">Unit</label>
                <select
                  value={newRmUnit}
                  onChange={(e) => setNewRmUnit(e.target.value as 'kg' | 'L' | 'pcs')}
                  className="w-full px-2 py-1.5 rounded-lg border text-xs"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                >
                  <option value="kg">kg</option>
                  <option value="L">L</option>
                  <option value="pcs">pcs</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold mb-1">Rate (₹) / Reorder</label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    min={0}
                    value={newRmCost}
                    onChange={(e) => setNewRmCost(e.target.value)}
                    placeholder="₹"
                    className="w-1/2 px-2 py-1.5 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                  <input
                    type="number"
                    min={0}
                    value={newRmReorder}
                    onChange={(e) => setNewRmReorder(e.target.value)}
                    placeholder="Min"
                    className="w-1/2 px-2 py-1.5 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
              </div>
              <button
                type="submit"
                className="py-1.5 px-3 rounded-lg text-xs font-bold text-white flex items-center justify-center gap-1"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </form>
          </section>

          {/* Suppliers & Gwalas Directory */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Suppliers */}
            <section
              className="rounded-xl border p-5 space-y-3.5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Truck className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                Suppliers Directory ({state.suppliers.length})
              </h2>

              {editingSupplier && (
                <div
                  className="p-3 rounded-lg border-2 space-y-2"
                  style={{ borderColor: 'var(--accent-primary)', backgroundColor: 'var(--bg-canvas)' }}
                >
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editingSupplier.name}
                      onChange={(e) =>
                        setEditingSupplier({ ...editingSupplier, name: e.target.value })
                      }
                      placeholder="Supplier Name"
                      className="px-2.5 py-1.5 rounded border text-xs"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    />
                    <input
                      type="text"
                      value={editingSupplier.phone}
                      onChange={(e) =>
                        setEditingSupplier({ ...editingSupplier, phone: e.target.value })
                      }
                      placeholder="Phone"
                      className="px-2.5 py-1.5 rounded border text-xs"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    />
                    <input
                      type="text"
                      value={editingSupplier.city}
                      onChange={(e) =>
                        setEditingSupplier({ ...editingSupplier, city: e.target.value })
                      }
                      placeholder="City"
                      className="px-2.5 py-1.5 rounded border text-xs"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    />
                    <input
                      type="text"
                      value={editingSupplier.paymentTerms}
                      onChange={(e) =>
                        setEditingSupplier({ ...editingSupplier, paymentTerms: e.target.value })
                      }
                      placeholder="Payment Terms"
                      className="px-2.5 py-1.5 rounded border text-xs"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingSupplier(null)}
                      className="px-3 py-1 rounded border text-xs"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSupplier(editingSupplier);
                        flashToast(`Updated supplier "${editingSupplier.name}".`);
                        setEditingSupplier(null);
                      }}
                      className="px-3 py-1 rounded text-xs font-bold text-white"
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                    >
                      Save Supplier
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {state.suppliers.map((sup) => (
                  <div
                    key={sup.id}
                    className="p-2.5 rounded-lg border flex items-center justify-between gap-2 text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{sup.name}</div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {sup.category} · {sup.city} · {sup.phone} ({sup.paymentTerms})
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingSupplier({ ...sup })}
                        className="p-1.5 rounded border"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        aria-label={`Edit ${sup.name}`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteSupplier(sup.id);
                          flashToast(`Deleted supplier "${sup.name}".`);
                        }}
                        className="p-1.5 rounded border border-red-500/30 text-red-600 dark:text-red-400"
                        aria-label={`Delete ${sup.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddNewSupplier} className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newSupName}
                    onChange={(e) => setNewSupName(e.target.value)}
                    placeholder="New Supplier Name *"
                    required
                    className="px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                  <input
                    type="text"
                    value={newSupPhone}
                    onChange={(e) => setNewSupPhone(e.target.value)}
                    placeholder="Phone Number"
                    className="px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                  <input
                    type="text"
                    value={newSupCity}
                    onChange={(e) => setNewSupCity(e.target.value)}
                    placeholder="City"
                    className="px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                  <input
                    type="text"
                    value={newSupCat}
                    onChange={(e) => setNewSupCat(e.target.value)}
                    placeholder="Supplies (e.g. Dry Fruits)"
                    className="px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg text-xs font-bold text-white flex items-center justify-center gap-1.5"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Supplier
                </button>
              </form>
            </section>

            {/* Local Gwalas Directory */}
            <section
              className="rounded-xl border p-5 space-y-3.5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <Users className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                  Local Milkmen / Gwalas ({state.gwalas.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('raw-materials')}
                  className="text-[11px] font-semibold underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  Open Milk Register →
                </button>
              </div>

              {editingGwala && (
                <div
                  className="p-3 rounded-lg border-2 space-y-2"
                  style={{ borderColor: 'var(--accent-primary)', backgroundColor: 'var(--bg-canvas)' }}
                >
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editingGwala.name}
                      onChange={(e) => setEditingGwala({ ...editingGwala, name: e.target.value })}
                      placeholder="Gwala Name"
                      className="px-2.5 py-1.5 rounded border text-xs"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    />
                    <input
                      type="text"
                      value={editingGwala.village}
                      onChange={(e) => setEditingGwala({ ...editingGwala, village: e.target.value })}
                      placeholder="Village"
                      className="px-2.5 py-1.5 rounded border text-xs"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    />
                    <input
                      type="text"
                      value={editingGwala.phone}
                      onChange={(e) => setEditingGwala({ ...editingGwala, phone: e.target.value })}
                      placeholder="Phone"
                      className="px-2.5 py-1.5 rounded border text-xs"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    />
                    <input
                      type="number"
                      min={1}
                      value={editingGwala.ratePerLitreINR}
                      onChange={(e) =>
                        setEditingGwala({
                          ...editingGwala,
                          ratePerLitreINR: parseFloat(e.target.value) || 60,
                        })
                      }
                      placeholder="Rate ₹/L"
                      className="px-2.5 py-1.5 rounded border text-xs font-mono-num"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingGwala(null)}
                      className="px-3 py-1 rounded border text-xs"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateGwala(editingGwala);
                        flashToast(`Updated gwala "${editingGwala.name}" rate to ₹${editingGwala.ratePerLitreINR}/L.`);
                        setEditingGwala(null);
                      }}
                      className="px-3 py-1 rounded text-xs font-bold text-white"
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                    >
                      Save Gwala
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {state.gwalas.map((g) => (
                  <div
                    key={g.id}
                    className="p-2.5 rounded-lg border flex items-center justify-between gap-2 text-xs"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{g.name}</div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {g.village} · {g.milkType} · ₹{g.ratePerLitreINR}/L · {g.phone}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingGwala({ ...g })}
                        className="p-1.5 rounded border"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        aria-label={`Edit ${g.name}`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteGwala(g.id);
                          flashToast(`Removed gwala "${g.name}".`);
                        }}
                        className="p-1.5 rounded border border-red-500/30 text-red-600 dark:text-red-400"
                        aria-label={`Delete ${g.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                {state.gwalas.length === 0 && (
                  <div className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    No gwalas configured yet. Add milkmen in the Daily Milk Register.
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: GO-LIVE SWITCH ("CLEAR SAMPLE DATA")                         */}
      {/* =================================================================== */}
      {activeTab === 'golive' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section
            className="lg:col-span-8 rounded-xl border p-6 space-y-5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                <Rocket className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold">Clear Sample Data &amp; Go Live</h2>
                <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                  Wipes all demo sales, production batches, branch transfers, stock ledger entries, expenses,
                  udhaar entries, milk deliveries, storefront enquiries, and shift closings so your real shop
                  starts from clean zero-balance books.
                </p>
              </div>
            </div>

            {/* Live Breakdown of What Will Be Cleared */}
            <div
              className="p-4 rounded-xl border grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <div className="text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Sales Bills</div>
                <div className="font-mono-num text-base font-bold">{state.sales.length}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Stock Ledger</div>
                <div className="font-mono-num text-base font-bold">{state.ledger.length}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Batches &amp; Transfers</div>
                <div className="font-mono-num text-base font-bold">
                  {state.batches.length + state.transfers.length}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>Udhaar / Milk / Exp</div>
                <div className="font-mono-num text-base font-bold">
                  {state.udhaarLedger.length + state.milkRegister.length + state.expenses.length}
                </div>
              </div>
            </div>

            {/* Keep / Wipe Master Data Options */}
            <div className="space-y-3">
              <div className="text-xs font-bold">Choose Master Setup to Keep for Day 1:</div>
              <label className="flex items-start gap-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={keepCatalogAndRecipes}
                  onChange={(e) => setKeepCatalogAndRecipes(e.target.checked)}
                  className="mt-0.5 accent-orange-600"
                />
                <span>
                  <strong>Keep Products, Recipes &amp; Raw Materials ({state.products.length} sweets)</strong>
                  <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Recommended — keeps the 21 sweet templates &amp; BOMs so you only tweak prices instead of typing everything from scratch.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={keepBranches}
                  onChange={(e) => setKeepBranches(e.target.checked)}
                  className="mt-0.5 accent-orange-600"
                />
                <span>
                  <strong>Keep All Configured Branches ({state.branches.length})</strong>
                  <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Unchecking keeps only your primary shop branch ({state.branches[0]?.name ?? 'Main'}).
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={keepSuppliersAndGwalas}
                  onChange={(e) => setKeepSuppliersAndGwalas(e.target.checked)}
                  className="mt-0.5 accent-orange-600"
                />
                <span>
                  <strong>Keep Suppliers &amp; Gwalas Directory ({state.suppliers.length + state.gwalas.length})</strong>
                  <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Uncheck to start with a blank vendor &amp; milkman list.
                  </span>
                </span>
              </label>

              <div className="pt-2 flex flex-wrap items-center gap-4">
                <div>
                  <label className="block text-[11px] font-semibold mb-1">
                    Starting Real Invoice Number
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={startingInvNo}
                    onChange={(e) => setStartingInvNo(e.target.value)}
                    className="w-32 px-3 py-1.5 rounded-lg border text-xs font-mono-num"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div className="text-xs">
                  <div className="text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
                    First Real Bill ID
                  </div>
                  <div className="font-mono-num font-bold text-sm">
                    {formatInvoiceId(
                      state.invoicePrefix,
                      Math.max(1, parseInt(startingInvNo, 10) || 1),
                      state.todayDate
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Safe In-App Confirmation */}
            <div
              className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/5 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Type <code className="px-1.5 py-0.5 rounded bg-amber-500/20 font-mono-num">GO LIVE</code> to clear {sampleRecordCount} transactional records
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={goLiveConfirmInput}
                  onChange={(e) => setGoLiveConfirmInput(e.target.value)}
                  placeholder="Type GO LIVE"
                  aria-label="Type GO LIVE to confirm clearing sample data"
                  className="px-3 py-2 rounded-lg border text-xs font-mono-num uppercase w-44"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                />
                <button
                  type="button"
                  disabled={!canConfirmGoLive}
                  onClick={handleExecuteGoLiveClear}
                  className="px-5 py-2 rounded-lg text-xs font-bold text-white flex items-center gap-2 disabled:opacity-40 transition-opacity"
                  style={{ backgroundColor: '#dc2626' }}
                >
                  <Rocket className="w-4 h-4" />
                  Clear Sample Data &amp; Start Live Shop
                </button>
              </div>
            </div>

            {readiness.isLiveMode && (
              <div className="p-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                  <ShieldCheck className="w-5 h-5 shrink-0 text-emerald-500" />
                  <div>
                    <div className="font-bold">Live Shop Mode is Active!</div>
                    <div>Next steps: Post your real opening stock counts and start counter billing.</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('inventory')}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-white"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  >
                    Post Opening Stock →
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('pos')}
                    className="px-3 py-1.5 rounded-lg border text-xs font-semibold"
                    style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    Open Counter POS
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Right Column: Quick Recovery / Demo Sandbox Card */}
          <aside
            className="lg:col-span-4 rounded-xl border p-5 space-y-4 h-fit"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <h3 className="text-sm font-bold flex items-center gap-2">
              <RefreshCw className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              Training / Demo Sandbox Recovery
            </h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Want to train a new cashier or halwai with pre-filled sample bills, batches, milk deliveries, and
              Chhattisgarhi sweets? You can reload the sample dataset anytime.
            </p>
            {confirmRestoreDemo ? (
              <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 space-y-2.5 text-xs">
                <div className="font-semibold">
                  Replace current data with sample demo records?
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onResetDemoData();
                      setConfirmRestoreDemo(false);
                      flashToast('Sample demo dataset restored.');
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-amber-600"
                  >
                    Yes, Restore Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRestoreDemo(false)}
                    className="px-3 py-1.5 rounded-lg border text-xs font-semibold"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmRestoreDemo(true)}
                className="w-full py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2"
                style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Restore Sample Demo Data
              </button>
            )}
          </aside>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 6: STAFF ACCESS & BRANCH PERMISSIONS (EMAIL INVITES)            */}
      {/* =================================================================== */}
      {activeTab === 'staff' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Invite Staff Member by Email */}
            <form
              onSubmit={handleInviteStaffSubmit}
              className="lg:col-span-5 rounded-xl border p-5 space-y-4"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <UserPlus className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
                <div>
                  <h2 className="text-sm font-bold">Invite Staff by Email</h2>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Cashiers, Halwais &amp; Branch Managers activate automatically on Google Sign-In
                  </p>
                </div>
              </div>

              {inviteError && (
                <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300">
                  {inviteError}
                </div>
              )}

              <div>
                <label htmlFor="staff-invite-name" className="block text-xs font-semibold mb-1">
                  Full Name *
                </label>
                <input
                  id="staff-invite-name"
                  type="text"
                  required
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="e.g., Suresh Verma"
                  data-testid="staff-invite-name"
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label htmlFor="staff-invite-email" className="block text-xs font-semibold mb-1">
                  Google Email Address *
                </label>
                <input
                  id="staff-invite-email"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => {
                    setInviteEmail(e.target.value);
                    setInviteError('');
                  }}
                  placeholder="e.g., suresh.verma@gmail.com"
                  data-testid="staff-invite-email"
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label htmlFor="staff-invite-phone" className="block text-xs font-semibold mb-1">
                  WhatsApp Mobile (Optional)
                </label>
                <input
                  id="staff-invite-phone"
                  type="text"
                  value={invitePhone}
                  onChange={(e) => setInvitePhone(e.target.value)}
                  placeholder="+91 98261..."
                  data-testid="staff-invite-phone"
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="staff-invite-role" className="block text-xs font-semibold mb-1">
                    Access Role *
                  </label>
                  <select
                    id="staff-invite-role"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as StaffRole)}
                    data-testid="staff-invite-role"
                    className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                  >
                    <option value="cashier">Cashier (POS &amp; Stock)</option>
                    <option value="halwai">Halwai (Kitchen &amp; Batches)</option>
                    <option value="branch_manager">Branch Manager (Branch Ops)</option>
                    <option value="owner">Co-Owner (Full ERP)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="staff-invite-branch" className="block text-xs font-semibold mb-1">
                    Assigned Branch *
                  </label>
                  <select
                    id="staff-invite-branch"
                    value={inviteBranchId}
                    onChange={(e) => setInviteBranchId(e.target.value as StaffBranchScope)}
                    data-testid="staff-invite-branch"
                    className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                  >
                    <option value="ALL">All Branches</option>
                    {state.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} · {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div
                className="p-3 rounded-lg text-[11px] space-y-1"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
              >
                <div className="font-semibold" style={{ color: 'var(--accent-primary)' }}>
                  {ROLE_META[inviteRole].label} Permissions:
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  {ROLE_META[inviteRole].description}
                </div>
              </div>

              <button
                type="submit"
                data-testid="staff-invite-submit"
                className="w-full py-2.5 rounded-xl text-xs font-bold matrics-accent-btn flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Send Staff Invite</span>
              </button>
            </form>

            {/* Right: Active & Invited Staff Directory */}
            <div
              className="lg:col-span-7 rounded-xl border overflow-hidden"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="p-5 border-b flex items-center justify-between gap-3"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div>
                  <h2 className="text-sm font-bold">
                    Team Access Directory ({staffDirectory.length})
                  </h2>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Change assigned branch or role anytime, share invite via WhatsApp, or revoke access instantly
                  </p>
                </div>
              </div>

              {staffDirectory.length === 0 ? (
                <div className="p-8 text-center text-xs space-y-1.5" style={{ color: 'var(--text-muted)' }}>
                  <Users className="w-6 h-6 mx-auto opacity-40" />
                  <div className="font-semibold">No staff invited yet</div>
                  <p>
                    Invite your counter cashiers, head halwais, and branch managers on the left so each
                    person only sees the modules and branch assigned to them.
                  </p>
                </div>
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {staffDirectory.map((member) => {
                    const branchLabel =
                      member.branchId === 'ALL'
                        ? 'All Branches'
                        : state.branches.find((b) => b.id === member.branchId)?.name ??
                          member.branchId;
                    const inviteMsg = buildWhatsAppStaffInviteMessage({
                      shopName: state.firmName || 'Nandini Delhi Sweets',
                      staffName: member.displayName,
                      email: member.email,
                      roleLabel: ROLE_META[member.role].label,
                      branchName: branchLabel,
                      appUrl: typeof window !== 'undefined' ? window.location.origin : undefined,
                    });
                    const waUrl = buildWhatsAppUrl(member.phone, inviteMsg);
                    return (
                      <div
                        key={member.id}
                        data-testid={`staff-row-${member.id}`}
                        className="p-4 flex flex-col gap-3 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm">{member.displayName}</span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  member.status === 'ACTIVE'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : member.status === 'REVOKED'
                                    ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                }`}
                              >
                                {member.status}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono-num mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {member.email}
                              {member.phone ? ` · ${member.phone}` : ''} · Invited {member.invitedAt}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid={`staff-wa-invite-${member.id}`}
                              className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>WhatsApp Invite</span>
                            </a>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(inviteMsg);
                                  setCopiedInviteId(member.id);
                                  window.setTimeout(() => setCopiedInviteId(null), 2000);
                                } catch {
                                  // ignore
                                }
                              }}
                              className="px-2 py-1 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              style={{ borderColor: 'var(--border-strong)' }}
                            >
                              {copiedInviteId === member.id ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedInviteId === member.id ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpsertStaffInvite({
                                  ...member,
                                  status: member.status === 'REVOKED' ? 'PENDING' : 'REVOKED',
                                })
                              }
                              className="px-2 py-1 rounded-md border text-[11px] font-semibold cursor-pointer"
                              style={{ borderColor: 'var(--border-strong)' }}
                            >
                              {member.status === 'REVOKED' ? 'Re-enable' : 'Revoke'}
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${member.displayName}`}
                              onClick={() => {
                                onDeleteStaffInvite(member.id);
                                flashToast(`Removed ${member.displayName} from team directory.`);
                              }}
                              className="p-1.5 rounded-md border text-red-600 dark:text-red-400 cursor-pointer"
                              style={{ borderColor: 'var(--border-subtle)' }}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Inline Role & Branch Assignment Controls */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
                          <label className="flex items-center gap-2 text-[11px] min-w-0">
                            <span className="font-semibold shrink-0" style={{ color: 'var(--text-muted)' }}>
                              Role:
                            </span>
                            <select
                              value={member.role}
                              onChange={(e) => {
                                onUpsertStaffInvite({
                                  ...member,
                                  role: e.target.value as StaffRole,
                                });
                                flashToast(`Updated ${member.displayName}'s role.`);
                              }}
                              className="matrics-input flex-1 min-w-0 rounded-md px-2 py-1 text-[11px] font-semibold"
                            >
                              <option value="cashier">Cashier</option>
                              <option value="halwai">Halwai</option>
                              <option value="branch_manager">Branch Manager</option>
                              <option value="owner">Owner</option>
                            </select>
                          </label>
                          <label className="flex items-center gap-2 text-[11px] min-w-0">
                            <span className="font-semibold shrink-0" style={{ color: 'var(--text-muted)' }}>
                              Branch:
                            </span>
                            <select
                              value={member.branchId}
                              onChange={(e) => {
                                onUpsertStaffInvite({
                                  ...member,
                                  branchId: e.target.value as StaffBranchScope,
                                });
                                flashToast(`Updated ${member.displayName}'s assigned branch.`);
                              }}
                              className="matrics-input flex-1 min-w-0 rounded-md px-2 py-1 text-[11px] font-semibold"
                            >
                              <option value="ALL">All Branches</option>
                              {state.branches.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.code} · {b.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Role Permission Matrix Reference Card */}
          <section
            className="rounded-xl border p-5 space-y-3"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              <h3 className="text-sm font-bold">Role &amp; Module Access Matrix</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {(['owner', 'branch_manager', 'cashier', 'halwai'] as StaffRole[]).map((roleKey) => {
                const meta = ROLE_META[roleKey];
                return (
                  <div
                    key={roleKey}
                    className="p-3.5 rounded-lg border space-y-1.5"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: 'var(--bg-canvas)',
                    }}
                  >
                    <div className="font-bold" style={{ color: 'var(--accent-primary)' }}>
                      {meta.label}
                    </div>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      {meta.description}
                    </p>
                    <div className="pt-1 text-[10px] font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                      {meta.allowedModules.length} modules unlocked
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
