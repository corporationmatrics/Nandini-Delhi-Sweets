import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Gift,
  Lock,
  MapPin,
  MessageCircle,
  Minus,
  Moon,
  Phone,
  Plus,
  QrCode,
  Radio,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  buildPublicCatalogSnapshot,
  buildRazorpayAdvanceUrl,
  calculateAdvancePayment,
  type PublicCatalogProduct,
  type PublicCatalogSnapshot,
} from '../engine/publicCatalog';
import { STOREFRONT_MEDIA } from '../engine/seedData';
import { calculateInvoiceTax } from '../engine/shopOperations';
import { addDays, formatINR } from '../engine/ledger';
import { buildUpiPaymentUri, isValidUpiVpa } from '../engine/upiQr';
import { buildWhatsAppStorefrontOrderAlert, buildWhatsAppUrl } from '../engine/whatsappShare';
import type {
  BranchId,
  BusinessState,
  ProductCategory,
  SaleUnit,
  StorefrontOrder,
  StorefrontPaymentMode,
  StorefrontPaymentStatus,
  ThemeMode,
} from '../engine/types';
import { ScannableQrSvg } from './LiveUpiQrCard';

export interface StorefrontOrderSubmitResult {
  order: StorefrontOrder;
  synced: boolean;
  error?: string;
}

interface CustomerStorefrontViewProps {
  state: BusinessState;
  theme?: ThemeMode;
  onChangeTheme?: (next: ThemeMode) => void;
  onOpenStaffErp: () => void;
  onSubmitOrder: (payload: {
    type: StorefrontOrder['type'];
    customerName: string;
    customerPhone: string;
    deliveryDate: string;
    branchId: BranchId;
    itemsSummary: string;
    estimatedTotalINR: number;
    giftBoxType?: string;
    guestCount?: number;
    note?: string;
    advancePercent?: number;
    advanceAmountINR?: number;
    paymentMode?: StorefrontPaymentMode;
    paymentStatus?: StorefrontPaymentStatus;
    paymentUtr?: string;
  }) => Promise<StorefrontOrderSubmitResult>;
}

interface BagItem {
  key: string;
  title: string;
  subtitle: string;
  saleUnit: SaleUnit | 'box';
  qty: number;
  unitPriceINR: number;
  imageUrl: string;
}

interface GiftBoxOffer {
  id: string;
  name: string;
  hindiName: string;
  weightLabel: string;
  priceINR: number;
  contents: string;
  imageUrl: string;
}

const GIFT_BOX_OFFERS: GiftBoxOffer[] = [
  {
    id: 'gift-cg-heritage',
    name: 'Chhattisgarhi Heritage Box',
    hindiName: 'छत्तीसगढ़ी धरोहर मिठाई डिब्बा',
    weightLabel: '1 kg Assortment',
    priceINR: 720,
    contents:
      'Dehrori, Sweet Khurma, Til Anarsa & Til-Gud Laddu packed in brass-foil keepsake box.',
    imageUrl: STOREFRONT_MEDIA.chhattisgarhiImg,
  },
  {
    id: 'gift-royal-vark',
    name: 'Royal Silver-Vark Dry Fruit Hamper',
    hindiName: 'शाही चांदी वर्क काजू हैम्पर',
    weightLabel: '1 kg Premium Box',
    priceINR: 1180,
    contents: 'Pure Goan Kaju Katli, Kaju Pista Roll, Mathura Peda & Shahi Balushahi.',
    imageUrl: STOREFRONT_MEDIA.festiveGiftBoxImg,
  },
  {
    id: 'gift-shadi-bhaji',
    name: 'Grand Shadi Bhaji & Family Pack',
    hindiName: 'विवाह भाजी पारिवारिक डिब्बा',
    weightLabel: '1.5 kg Festive Box',
    priceINR: 1050,
    contents: 'Motichoor Ladoo, Besan Ladoo, Desi Ghee Jalebi, Khoya Gujiya & Thethri-Khurmi.',
    imageUrl: STOREFRONT_MEDIA.motichoorLadooImg,
  },
];

const CATEGORY_TABS: Array<{ id: 'ALL' | ProductCategory; label: string }> = [
  { id: 'ALL', label: 'All Sweets' },
  { id: 'CHHATTISGARHI', label: 'Chhattisgarhi Specials' },
  { id: 'MILK_SWEET', label: 'Milk & Khoya' },
  { id: 'CASHEW_GHEE', label: 'Cashew & Ghee' },
  { id: 'BENGALI_SYRUP', label: 'Bengali & Syrup' },
  { id: 'FESTIVE_LADOO', label: 'Festive Ladoo' },
];

export const CustomerStorefrontView: React.FC<CustomerStorefrontViewProps> = ({
  state,
  theme = 'studio',
  onChangeTheme,
  onOpenStaffErp,
  onSubmitOrder,
}) => {
  const [publishedCatalog, setPublishedCatalog] = useState<PublicCatalogSnapshot | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | ProductCategory>('ALL');
  const [stockBranchFilter, setStockBranchFilter] = useState<'ALL' | BranchId>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [unitByProduct, setUnitByProduct] = useState<Record<string, SaleUnit>>({});
  const [bag, setBag] = useState<BagItem[]>([]);
  const [bagOpen, setBagOpen] = useState(false);

  // Subscribe to real-time published non-PII catalog snapshot for unauthenticated visitors
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | null = null;
    import('../lib/firestoreRepo')
      .then((repo) => {
        if (!active) return;
        unsub = repo.subscribeToPublicCatalog((snap) => {
          if (active) setPublishedCatalog(snap);
        });
      })
      .catch(() => {
        // Fallback to bundled/local catalog snapshot if cloud is unreachable
      });
    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  const localCatalog = useMemo(() => buildPublicCatalogSnapshot(state), [state]);
  const liveCatalog = publishedCatalog ?? localCatalog;
  const isLiveCloudCatalog = Boolean(publishedCatalog);
  const catalogBranches = liveCatalog.branches.length > 0 ? liveCatalog.branches : localCatalog.branches;
  const catalogProducts = liveCatalog.products.length > 0 ? liveCatalog.products : localCatalog.products;
  const liveFirmName = liveCatalog.firmName || state.firmName || 'Nandini Delhi Sweets';
  const liveShopAddress = liveCatalog.shopAddress || state.shopAddress || 'Jaistambh Chowk, Raipur, Chhattisgarh';
  const liveShopPhone = liveCatalog.shopPhone || state.shopPhone || '+91 98261 00450';
  const liveShopGstin = liveCatalog.shopGstin || state.shopGstin || '';
  const liveUpiVpa = liveCatalog.upiVpa || state.upiVpa || '';
  const liveRazorpayLink = liveCatalog.razorpayPaymentLink || state.razorpayPaymentLink || '';
  const liveDefaultAdvancePct = liveCatalog.defaultAdvancePct || state.defaultAdvancePct || 25;
  const liveAdvanceMinINR = liveCatalog.advanceMinOrderINR ?? state.advanceMinOrderINR ?? 1500;
  const liveTaxScheme = liveCatalog.taxScheme || state.taxScheme;
  const liveCompositionPct = liveCatalog.compositionTaxRatePct ?? state.compositionTaxRatePct;

  // Online Checkout State
  const defaultBranchId = catalogBranches[0]?.id ?? 'MAIN';
  const [orderName, setOrderName] = useState('');
  const [orderPhone, setOrderPhone] = useState('');
  const [orderBranchId, setOrderBranchId] = useState<BranchId>(defaultBranchId);
  const [orderDate, setOrderDate] = useState(() => addDays(state.todayDate, 1));
  const [orderNotes, setOrderNotes] = useState('');
  const [orderPaymentMode, setOrderPaymentMode] = useState<StorefrontPaymentMode>('PAY_ON_PICKUP');
  const [orderAdvancePct, setOrderAdvancePct] = useState<number>(liveDefaultAdvancePct);
  const [orderPaymentUtr, setOrderPaymentUtr] = useState('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [placedOrderResult, setPlacedOrderResult] = useState<StorefrontOrderSubmitResult | null>(
    null
  );

  // Wedding & Bulk Enquiry State
  const [wedName, setWedName] = useState('');
  const [wedPhone, setWedPhone] = useState('');
  const [wedEmail, setWedEmail] = useState('');
  const [wedDate, setWedDate] = useState(() => addDays(state.todayDate, 15));
  const [wedGuests, setWedGuests] = useState('350');
  const [wedBranchId, setWedBranchId] = useState<BranchId>(defaultBranchId);
  const [wedSweets, setWedSweets] = useState(
    'Kaju Katli, Dehrori, Motichoor Ladoo & Shadi Bhaji Boxes'
  );
  const [wedNotes, setWedNotes] = useState('');
  const [wedPaymentMode, setWedPaymentMode] = useState<StorefrontPaymentMode>('PAY_ON_PICKUP');
  const [wedAdvancePct, setWedAdvancePct] = useState<number>(liveDefaultAdvancePct);
  const [wedPaymentUtr, setWedPaymentUtr] = useState('');
  const [isSubmittingWedding, setIsSubmittingWedding] = useState(false);
  const [weddingResult, setWeddingResult] = useState<StorefrontOrderSubmitResult | null>(null);

  useEffect(() => {
    if (!catalogBranches.some((b) => b.id === orderBranchId) && catalogBranches[0]) {
      setOrderBranchId(catalogBranches[0].id);
    }
    if (!catalogBranches.some((b) => b.id === wedBranchId) && catalogBranches[0]) {
      setWedBranchId(catalogBranches[0].id);
    }
  }, [catalogBranches, orderBranchId, wedBranchId]);

  const getAvailableKg = (product: PublicCatalogProduct): number => {
    if (stockBranchFilter === 'ALL') return product.totalAvailableKg;
    return product.stockByBranch[stockBranchFilter] ?? 0;
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalogProducts.filter((p) => {
      const catMatch = selectedCategory === 'ALL' || p.category === selectedCategory;
      const searchMatch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.hindiName.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q);
      return catMatch && searchMatch;
    });
  }, [catalogProducts, selectedCategory, searchQuery]);

  const chhattisgarhiCount = useMemo(
    () =>
      catalogProducts.filter((p) => p.category === 'CHHATTISGARHI' || p.isChhattisgarhi).length,
    [catalogProducts]
  );

  const inStockCount = useMemo(
    () => catalogProducts.filter((p) => getAvailableKg(p) > 0.05).length,
    [catalogProducts, stockBranchFilter]
  );

  const getProductUnit = (product: PublicCatalogProduct): SaleUnit => {
    return unitByProduct[product.id] ?? product.defaultSaleUnit ?? 'kg';
  };

  const addProductToBag = (product: PublicCatalogProduct, saleUnit: SaleUnit, qty: number) => {
    if (getAvailableKg(product) <= 0.05) return;
    const unitPriceINR =
      saleUnit === 'pcs'
        ? product.pricePerPieceINR ??
          Math.round(product.sellingPricePerKg / (product.piecesPerKg ?? 24))
        : product.sellingPricePerKg;
    const key = `${product.id}_${saleUnit}`;

    setBag((prev) => {
      const existing = prev.find((item) => item.key === key);
      if (existing) {
        return prev.map((item) =>
          item.key === key ? { ...item, qty: Number((item.qty + qty).toFixed(2)) } : item
        );
      }
      return [
        ...prev,
        {
          key,
          title: product.name,
          subtitle: `${product.hindiName} · ${saleUnit === 'pcs' ? `₹${unitPriceINR}/pc` : `₹${unitPriceINR}/kg`}`,
          saleUnit,
          qty,
          unitPriceINR,
          imageUrl: product.imageUrl || STOREFRONT_MEDIA.gulabJamunImg,
        },
      ];
    });
    setPlacedOrderResult(null);
  };

  const addGiftBoxToBag = (box: GiftBoxOffer) => {
    const key = `gift_${box.id}`;
    setBag((prev) => {
      const existing = prev.find((item) => item.key === key);
      if (existing) {
        return prev.map((item) => (item.key === key ? { ...item, qty: item.qty + 1 } : item));
      }
      return [
        ...prev,
        {
          key,
          title: box.name,
          subtitle: `${box.weightLabel} · Gift Box`,
          saleUnit: 'box',
          qty: 1,
          unitPriceINR: box.priceINR,
          imageUrl: box.imageUrl,
        },
      ];
    });
    setPlacedOrderResult(null);
    setBagOpen(true);
  };

  const updateBagQty = (key: string, delta: number) => {
    setBag((prev) =>
      prev
        .map((item) => {
          if (item.key !== key) return item;
          const step = item.saleUnit === 'kg' ? 0.25 : 1;
          const nextQty = Number((item.qty + delta * step).toFixed(2));
          return { ...item, qty: nextQty };
        })
        .filter((item) => item.qty > 0)
    );
  };

  const bagItemCount = bag.reduce((sum, item) => sum + (item.saleUnit === 'kg' ? 1 : item.qty), 0);
  const bagSubtotalINR = useMemo(
    () => Math.round(bag.reduce((sum, item) => sum + item.qty * item.unitPriceINR, 0)),
    [bag]
  );
  const bagTax = useMemo(
    () =>
      calculateInvoiceTax({
        subtotalINR: bagSubtotalINR,
        discountINR: 0,
        taxScheme: liveTaxScheme,
        compositionRatePct: liveCompositionPct,
      }),
    [bagSubtotalINR, liveTaxScheme, liveCompositionPct]
  );
  const bagGrandTotalINR = bagTax.totalPayableByCustomerINR;
  const bagHasGiftBox = bag.some((item) => item.saleUnit === 'box');
  const bagOrderType: StorefrontOrder['type'] =
    bagHasGiftBox && bag.every((i) => i.saleUnit === 'box') ? 'GIFT_BOX' : 'ONLINE_ORDER';

  const bagAdvanceCalc = useMemo(
    () =>
      calculateAdvancePayment({
        orderTotalINR: bagGrandTotalINR,
        orderType: bagOrderType,
        advancePct: orderAdvancePct,
        minOrderForAdvanceINR: liveAdvanceMinINR,
      }),
    [bagGrandTotalINR, bagOrderType, orderAdvancePct, liveAdvanceMinINR]
  );

  const bagUpiAdvanceUri = useMemo(
    () =>
      orderPaymentMode === 'UPI_ADVANCE' &&
      isValidUpiVpa(liveUpiVpa) &&
      bagAdvanceCalc.advanceAmountINR > 0
        ? buildUpiPaymentUri({
            vpa: liveUpiVpa,
            payeeName: liveFirmName,
            amountINR: bagAdvanceCalc.advanceAmountINR,
            transactionNote: `${liveFirmName} ${orderAdvancePct}% Advance`,
          })
        : '',
    [orderPaymentMode, liveUpiVpa, liveFirmName, bagAdvanceCalc.advanceAmountINR, orderAdvancePct]
  );

  const bagRazorpayAdvanceUrl = useMemo(
    () =>
      liveRazorpayLink && bagAdvanceCalc.advanceAmountINR > 0
        ? buildRazorpayAdvanceUrl(liveRazorpayLink, bagAdvanceCalc.advanceAmountINR)
        : '',
    [liveRazorpayLink, bagAdvanceCalc.advanceAmountINR]
  );

  const wedEstimatedTotalINR = useMemo(() => {
    const guests = Math.max(25, parseInt(wedGuests, 10) || 250);
    return Math.round(guests * 180);
  }, [wedGuests]);

  const wedAdvanceCalc = useMemo(
    () =>
      calculateAdvancePayment({
        orderTotalINR: wedEstimatedTotalINR,
        orderType: 'WEDDING_ENQUIRY',
        advancePct: wedAdvancePct,
        minOrderForAdvanceINR: liveAdvanceMinINR,
      }),
    [wedEstimatedTotalINR, wedAdvancePct, liveAdvanceMinINR]
  );

  const wedUpiAdvanceUri = useMemo(
    () =>
      wedPaymentMode === 'UPI_ADVANCE' &&
      isValidUpiVpa(liveUpiVpa) &&
      wedAdvanceCalc.advanceAmountINR > 0
        ? buildUpiPaymentUri({
            vpa: liveUpiVpa,
            payeeName: liveFirmName,
            amountINR: wedAdvanceCalc.advanceAmountINR,
            transactionNote: `Wedding Bhaji ${wedAdvancePct}% Advance`,
          })
        : '',
    [wedPaymentMode, liveUpiVpa, liveFirmName, wedAdvanceCalc.advanceAmountINR, wedAdvancePct]
  );

  const wedRazorpayAdvanceUrl = useMemo(
    () =>
      liveRazorpayLink && wedAdvanceCalc.advanceAmountINR > 0
        ? buildRazorpayAdvanceUrl(liveRazorpayLink, wedAdvanceCalc.advanceAmountINR)
        : '',
    [liveRazorpayLink, wedAdvanceCalc.advanceAmountINR]
  );

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bag.length || !orderName.trim() || !orderPhone.trim() || isSubmittingOrder) return;

    const giftBoxItem = bag.find((item) => item.saleUnit === 'box');
    const itemsSummary = bag
      .map((item) =>
        item.saleUnit === 'kg'
          ? `${item.title} (${item.qty} kg)`
          : item.saleUnit === 'pcs'
            ? `${item.title} (${item.qty} pcs)`
            : `${item.title} x ${item.qty}`
      )
      .join(', ');

    const isAdvance = orderPaymentMode !== 'PAY_ON_PICKUP';

    setIsSubmittingOrder(true);
    try {
      const result = await onSubmitOrder({
        type: bagOrderType,
        customerName: orderName.trim(),
        customerPhone: orderPhone.trim(),
        branchId: orderBranchId,
        deliveryDate: orderDate,
        itemsSummary,
        estimatedTotalINR: bagGrandTotalINR,
        giftBoxType: giftBoxItem?.title,
        note: orderNotes.trim() || undefined,
        paymentMode: orderPaymentMode,
        paymentStatus: isAdvance ? 'ADVANCE_SUBMITTED' : 'UNPAID',
        advancePercent: isAdvance ? orderAdvancePct : undefined,
        advanceAmountINR: isAdvance ? bagAdvanceCalc.advanceAmountINR : undefined,
        paymentUtr: isAdvance ? orderPaymentUtr.trim() || undefined : undefined,
      });
      setPlacedOrderResult(result);
      setBag([]);
      setOrderNotes('');
      setOrderPaymentUtr('');
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleWeddingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wedName.trim() || !wedPhone.trim() || isSubmittingWedding) return;
    const guests = Math.max(25, parseInt(wedGuests, 10) || 250);
    const estValue = Math.round(guests * 180);
    const isAdvance = wedPaymentMode !== 'PAY_ON_PICKUP';

    setIsSubmittingWedding(true);
    try {
      const result = await onSubmitOrder({
        type: 'WEDDING_ENQUIRY',
        customerName: wedName.trim(),
        customerPhone: wedPhone.trim(),
        branchId: wedBranchId,
        deliveryDate: wedDate,
        itemsSummary: wedSweets.trim() || 'Wedding Bhaji & Mithai Assortment',
        estimatedTotalINR: estValue,
        guestCount: guests,
        note:
          [wedEmail.trim() ? `Email: ${wedEmail.trim()}` : '', wedNotes.trim()]
            .filter(Boolean)
            .join(' · ') || undefined,
        paymentMode: wedPaymentMode,
        paymentStatus: isAdvance ? 'ADVANCE_SUBMITTED' : 'UNPAID',
        advancePercent: isAdvance ? wedAdvancePct : undefined,
        advanceAmountINR: isAdvance ? wedAdvanceCalc.advanceAmountINR : undefined,
        paymentUtr: isAdvance ? wedPaymentUtr.trim() || undefined : undefined,
      });
      setWeddingResult(result);
      setWedNotes('');
      setWedPaymentUtr('');
    } finally {
      setIsSubmittingWedding(false);
    }
  };

  const buildOrderWhatsAppLink = (order: StorefrontOrder): string => {
    const branchName =
      catalogBranches.find((b) => b.id === order.branchId)?.name ?? order.branchId;
    const msg = buildWhatsAppStorefrontOrderAlert({
      order,
      shopName: liveFirmName,
      branchName,
      upiVpa: liveUpiVpa,
    });
    return buildWhatsAppUrl(liveShopPhone, msg);
  };

  const cycleTheme = () => {
    if (!onChangeTheme) return;
    const next: ThemeMode = theme === 'studio' ? 'light' : theme === 'light' ? 'dark' : 'studio';
    onChangeTheme(next);
  };

  return (
    <div
      className="min-h-screen transition-colors"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Clean 3-Zone Orange Matrics Header */}
      <header
        className="sticky top-0 z-40 border-b backdrop-blur-md"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-surface) 94%, transparent)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Left: Matrics Orange Brand Mark */}
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-lg flex items-center justify-center font-display font-bold text-lg text-white shrink-0 shadow-xs"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              न
            </div>
            <div className="min-w-0">
              <div
                className="font-display text-lg font-bold tracking-tight leading-none truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {liveFirmName}
              </div>
              <div
                className="text-[11px] mt-0.5 truncate"
                style={{ color: 'var(--text-muted)' }}
              >
                Raipur, Chhattisgarh · {catalogBranches.length} Fresh Outlets
              </div>
            </div>
          </div>

          {/* Center: Single-Line Navigation */}
          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            <a
              href="#menu"
              className="hover:text-[var(--accent-primary)] transition-colors whitespace-nowrap"
            >
              Mithai Menu ({catalogProducts.length})
            </a>
            <a
              href="#menu"
              onClick={() => setSelectedCategory('CHHATTISGARHI')}
              className="hover:text-[var(--accent-primary)] transition-colors whitespace-nowrap"
            >
              Chhattisgarhi ({chhattisgarhiCount})
            </a>
            <a
              href="#gift-boxes"
              className="hover:text-[var(--accent-primary)] transition-colors whitespace-nowrap"
            >
              Gift Boxes
            </a>
            <a
              href="#wedding-enquiry"
              className="hover:text-[var(--accent-primary)] transition-colors whitespace-nowrap"
            >
              Wedding Enquiry
            </a>
          </nav>

          {/* Right: Theme Switch + Shopping Bag + Staff ERP */}
          <div className="flex items-center gap-2 shrink-0">
            {onChangeTheme && (
              <button
                type="button"
                onClick={cycleTheme}
                title={`Switch Matrics Theme (Current: ${theme})`}
                aria-label="Switch theme"
                className="p-2 rounded-lg border transition-colors cursor-pointer"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface-muted)',
                  color: 'var(--text-secondary)',
                }}
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4" />
                ) : theme === 'light' ? (
                  <Moon className="w-4 h-4" />
                ) : (
                  <Sparkles className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setBagOpen(true)}
              data-testid="storefront-bag-btn"
              className="matrics-cta inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Bag</span>
              <span
                className="font-mono-num px-1.5 py-0.5 rounded text-white text-[11px] leading-none font-bold"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                {bag.length}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenStaffErp}
              data-testid="switch-to-erp-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
              }}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Staff ERP</span>
            </button>
          </div>
        </div>
      </header>

      {/* Orange Matrics Hero Band */}
      <section
        className="relative border-b overflow-hidden"
        style={{
          backgroundColor: '#141414',
          borderColor: 'var(--border-subtle)',
          color: '#FFFFFF',
        }}
      >
        <div className="absolute inset-0">
          <img
            src={STOREFRONT_MEDIA.heroMithaiImg}
            alt={`${state.firmName || 'Nandini Delhi Sweets'} artisan mithai counter`}
            className="w-full h-full object-cover opacity-50"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(100deg, rgba(20, 20, 20, 0.94) 0%, rgba(28, 18, 12, 0.78) 54%, rgba(230, 93, 14, 0.34) 100%)',
            }}
          />
        </div>

        {/* Matrics Orange top accent bar */}
        <div
          className="relative h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--accent-primary) 0%, #FF8C3B 55%, var(--accent-primary) 100%)',
          }}
        />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24 lg:py-28">
          <div className="max-w-2xl">
            <p
              className="text-xs uppercase tracking-[0.2em] font-bold mb-3"
              style={{ color: '#FF9A4D' }}
            >
              {liveShopAddress} · Pure Desi Ghee &amp; Buffalo Milk
            </p>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.05] text-white">
              Raipur’s Heritage Mithai, Crafted Fresh Every Morning.
            </h1>
            <p className="mt-5 text-base sm:text-lg text-[#EDEDEA] leading-relaxed max-w-xl">
              Order from {catalogProducts.length} handcrafted sweets — including{' '}
              {chhattisgarhiCount} authentic Chhattisgarhi specialties like Dehrori, Sweet Khurma,
              and Til Anarsa — by the piece or by weight.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <a
                href="#menu"
                className="matrics-accent-btn inline-flex items-center gap-2 px-6 py-3.5 rounded-lg text-sm font-semibold transition-colors"
              >
                Explore {catalogProducts.length} Sweets
                <ArrowRight className="w-4 h-4" />
              </a>
              <a
                href="#gift-boxes"
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/25 text-white text-sm font-semibold backdrop-blur-sm transition-colors"
              >
                <Gift className="w-4 h-4" />
                Festive Gift Boxes
              </a>
              <a
                href="#wedding-enquiry"
                className="inline-flex items-center gap-2 px-4 py-3.5 rounded-lg text-sm font-semibold transition-colors hover:text-white"
                style={{ color: '#FFB173' }}
              >
                Book Wedding Bhaji →
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Utility Trust Strip */}
      <section
        className="border-b"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs"
          style={{ color: 'var(--text-secondary)' }}
        >
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
            <span>
              <strong style={{ color: 'var(--text-primary)' }}>Buy by Piece or Kg</strong> —
              Rasgulla from ₹22/pc
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <MapPin className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
            <span>
              <strong style={{ color: 'var(--text-primary)' }}>
                {catalogBranches.length} Raipur Outlets
              </strong>{' '}
              — Live counter availability
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <QrCode className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
            <span>
              <strong style={{ color: 'var(--text-primary)' }}>25%–50% Online Advance</strong> —
              Instant UPI QR &amp; Razorpay
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <Calendar className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
            <span>
              <strong style={{ color: 'var(--text-primary)' }}>Freshness Stamped</strong> — Daily{' '}
              {liveCatalog.todayDate} batches
            </span>
          </div>
        </div>
      </section>

      {/* Full Menu Section with Live Stock & Price Sync */}
      <section id="menu" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-6">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <p
                className="text-xs uppercase tracking-[0.2em] font-bold"
                style={{ color: 'var(--accent-primary)' }}
              >
                Daily Halwai Kitchen Menu
              </p>
              <span
                data-testid="live-catalog-badge"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider"
                style={{
                  backgroundColor: isLiveCloudCatalog
                    ? 'rgba(22, 163, 74, 0.14)'
                    : 'rgba(230, 93, 14, 0.12)',
                  color: isLiveCloudCatalog ? '#15803D' : 'var(--accent-primary)',
                }}
              >
                <Radio className="w-3 h-3" />
                {isLiveCloudCatalog
                  ? `Live Stock Synced · ${inStockCount}/${catalogProducts.length} In Stock`
                  : `Fresh Counter Menu · ${inStockCount}/${catalogProducts.length} In Stock`}
              </span>
            </div>
            <h2
              className="font-display text-3xl sm:text-4xl font-bold mt-1"
              style={{ color: 'var(--text-primary)' }}
            >
              {catalogProducts.length} Handcrafted Sweets
            </h2>
          </div>

          {/* Search & Outlet Stock Selector */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
            <select
              value={stockBranchFilter}
              onChange={(e) => {
                const next = e.target.value;
                setStockBranchFilter(next);
                if (next !== 'ALL') setOrderBranchId(next);
              }}
              aria-label="Check availability by pickup branch"
              data-testid="storefront-branch-stock-select"
              className="matrics-input px-3.5 py-2.5 rounded-lg text-xs font-semibold"
            >
              <option value="ALL">Stock: All {catalogBranches.length} Outlets</option>
              {catalogBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  Stock at {b.code} — {b.name}
                </option>
              ))}
            </select>
            <div className="relative w-full sm:w-72">
              <Search
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Dehrori, Kaju Katli, Rasgulla..."
                className="matrics-input w-full pl-10 pr-4 py-2.5 rounded-lg text-sm"
              />
            </div>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div
          className="flex flex-wrap gap-2 pb-6 mb-8 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {CATEGORY_TABS.map((tab) => {
            const count =
              tab.id === 'ALL'
                ? catalogProducts.length
                : catalogProducts.filter((p) => p.category === tab.id).length;
            const active = selectedCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedCategory(tab.id)}
                data-testid={`storefront-cat-${tab.id}`}
                className="px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer border"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent-primary)',
                        borderColor: 'var(--accent-primary)',
                        color: '#FFFFFF',
                      }
                    : {
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Product Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredProducts.map((product) => {
            const activeUnit = getProductUnit(product);
            const piecePrice =
              product.pricePerPieceINR ??
              Math.round(product.sellingPricePerKg / (product.piecesPerKg ?? 24));
            const availKg = getAvailableKg(product);
            const isSoldOut = availKg <= 0.05;
            const isLowStock = !isSoldOut && availKg <= 5;

            return (
              <article
                key={product.id}
                data-testid={`storefront-product-${product.id}`}
                className={`matrics-surface rounded-xl overflow-hidden flex flex-col transition-colors ${
                  isSoldOut ? 'opacity-80' : 'hover:border-[var(--accent-primary)]'
                }`}
              >
                <div
                  className="relative aspect-[4/3] overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                >
                  <img
                    src={product.imageUrl || STOREFRONT_MEDIA.gulabJamunImg}
                    alt={product.name}
                    loading="lazy"
                    className={`w-full h-full object-cover ${isSoldOut ? 'grayscale-[45%]' : ''}`}
                  />
                  {product.category === 'CHHATTISGARHI' && (
                    <span
                      className="absolute top-3 left-3 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider text-white"
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                    >
                      Chhattisgarhi Heritage
                    </span>
                  )}
                  {isSoldOut ? (
                    <span
                      data-testid={`sold-out-badge-${product.id}`}
                      className="absolute top-3 right-3 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider bg-red-600 text-white shadow-xs"
                    >
                      Sold Out Today
                    </span>
                  ) : isLowStock ? (
                    <span className="absolute top-3 right-3 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-zinc-950 shadow-xs font-mono-num">
                      Low Stock · {availKg} kg left
                    </span>
                  ) : (
                    <span className="absolute top-3 right-3 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-600/90 text-white font-mono-num">
                      Fresh · {availKg} kg
                    </span>
                  )}
                </div>

                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3
                        className="font-display text-lg font-bold leading-snug"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {product.name}
                      </h3>
                      <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        {product.hindiName}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className="font-mono-num text-base font-bold"
                        style={{ color: 'var(--accent-primary)' }}
                      >
                        {activeUnit === 'pcs'
                          ? `${formatINR(piecePrice)}/pc`
                          : `${formatINR(product.sellingPricePerKg)}/kg`}
                      </div>
                      <div
                        className="text-[11px] font-mono-num"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {activeUnit === 'pcs'
                          ? `${formatINR(product.sellingPricePerKg)}/kg`
                          : `${formatINR(piecePrice)}/pc`}
                      </div>
                    </div>
                  </div>

                  {product.description && (
                    <p
                      className="text-xs mt-2.5 leading-relaxed line-clamp-2"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {product.description}
                    </p>
                  )}

                  <div
                    className="mt-3 text-[11px] flex items-center justify-between"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>Best within {product.shelfLifeDays} days</span>
                    <span>~{product.piecesPerKg ?? 24} pcs / kg</span>
                  </div>

                  {/* Unit Switcher (Per Piece vs Per Kg) */}
                  <div
                    className="mt-4 pt-3.5 border-t flex items-center justify-between gap-2"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div
                      className="inline-flex rounded-lg border p-0.5 text-[11px] font-semibold"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-surface-muted)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setUnitByProduct((prev) => ({ ...prev, [product.id]: 'pcs' }))
                        }
                        className="px-2.5 py-1 rounded-md transition-colors cursor-pointer"
                        style={
                          activeUnit === 'pcs'
                            ? {
                                backgroundColor: 'var(--cta-bg)',
                                color: 'var(--cta-text)',
                              }
                            : { color: 'var(--text-secondary)' }
                        }
                      >
                        By Piece
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setUnitByProduct((prev) => ({ ...prev, [product.id]: 'kg' }))
                        }
                        className="px-2.5 py-1 rounded-md transition-colors cursor-pointer"
                        style={
                          activeUnit === 'kg'
                            ? {
                                backgroundColor: 'var(--cta-bg)',
                                color: 'var(--cta-text)',
                              }
                            : { color: 'var(--text-secondary)' }
                        }
                      >
                        By Kg
                      </button>
                    </div>

                    {isSoldOut ? (
                      <span className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-500/10 text-red-600 dark:text-red-400">
                        Sold Out Today
                      </span>
                    ) : activeUnit === 'pcs' ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => addProductToBag(product, 'pcs', 2)}
                          className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                          style={{
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                            backgroundColor: 'var(--bg-surface)',
                          }}
                        >
                          +2 pcs
                        </button>
                        <button
                          type="button"
                          onClick={() => addProductToBag(product, 'pcs', 6)}
                          className="matrics-accent-btn px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                        >
                          +6 pcs
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => addProductToBag(product, 'kg', 0.5)}
                          className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                          style={{
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                            backgroundColor: 'var(--bg-surface)',
                          }}
                        >
                          +500g
                        </button>
                        <button
                          type="button"
                          onClick={() => addProductToBag(product, 'kg', 1)}
                          className="matrics-accent-btn px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                        >
                          +1 kg
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {filteredProducts.length === 0 && (
          <div className="matrics-surface text-center py-12 rounded-xl">
            <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
              No sweets matched “{searchQuery}”. Try clearing the search filter.
            </p>
          </div>
        )}
      </section>

      {/* Festive & Wedding Gift Boxes */}
      <section
        id="gift-boxes"
        className="border-y py-14 sm:py-16"
        style={{
          backgroundColor: 'var(--bg-surface-muted)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <p
              className="text-xs uppercase tracking-[0.2em] font-bold"
              style={{ color: 'var(--accent-primary)' }}
            >
              Curated Gifting &amp; Shadi Bhaji
            </p>
            <h2
              className="font-display text-3xl sm:text-4xl font-bold mt-1"
              style={{ color: 'var(--text-primary)' }}
            >
              Signature Festive Gift Boxes
            </h2>
            <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>
              Hand-packed with gold-foil trays, custom family name inserts for weddings, and
              guaranteed same-day kitchen dispatch.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {GIFT_BOX_OFFERS.map((box) => (
              <div
                key={box.id}
                className="matrics-surface rounded-xl overflow-hidden flex flex-col"
              >
                <div
                  className="aspect-[4/3] overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                >
                  <img
                    src={box.imageUrl}
                    alt={box.name}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-6 flex-1 flex flex-col">
                  <div
                    className="text-xs font-bold uppercase tracking-wider"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    {box.weightLabel}
                  </div>
                  <h3
                    className="font-display text-xl font-bold mt-1"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {box.name}
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {box.hindiName}
                  </p>
                  <p
                    className="text-xs mt-3 leading-relaxed flex-1"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {box.contents}
                  </p>
                  <div
                    className="mt-5 pt-4 border-t flex items-center justify-between"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <span
                      className="font-mono-num text-xl font-bold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {formatINR(box.priceINR)}
                    </span>
                    <button
                      type="button"
                      onClick={() => addGiftBoxToBag(box)}
                      data-testid={`add-gift-${box.id}`}
                      className="matrics-accent-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Gift className="w-3.5 h-3.5" />
                      Add Gift Box
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Wedding & Bulk Catering Enquiry Form */}
      <section
        id="wedding-enquiry"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5">
            <p
              className="text-xs uppercase tracking-[0.2em] font-bold"
              style={{ color: 'var(--accent-primary)' }}
            >
              Weddings, Tilak &amp; Corporate Events
            </p>
            <h2
              className="font-display text-3xl sm:text-4xl font-bold mt-1"
              style={{ color: 'var(--text-primary)' }}
            >
              Wedding Bhaji &amp; Bulk Order Enquiry
            </h2>
            <p
              className="text-sm mt-3 leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              Planning 50 to 2,000 wedding bhaji boxes, Chhattisgarhi Dehrori &amp; Khurma
              platters, or corporate Diwali gifting? Submit your event details and our central
              kitchen head in Raipur will confirm tasting slots and batch pricing.
            </p>

            <div className="mt-8 space-y-4 text-sm">
              <div className="matrics-surface p-4 rounded-xl">
                <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Our Raipur Pickup Branches
                </div>
                <ul className="mt-2 space-y-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {catalogBranches.map((branch) => (
                    <li key={branch.id} className="flex items-center gap-2">
                      <MapPin
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: 'var(--accent-primary)' }}
                      />
                      <span>
                        <strong style={{ color: 'var(--text-primary)' }}>{branch.name}</strong> —{' '}
                        {branch.location}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div
                className="flex items-center gap-2.5 text-xs"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Phone className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                <span>
                  Direct Halwai Desk: {liveShopPhone} · Open 7:30 AM – 10:30 PM Daily
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 matrics-surface rounded-2xl p-6 sm:p-8">
            {weddingResult ? (
              <div
                data-testid="wedding-enquiry-confirmed"
                className="p-6 rounded-xl border"
                style={{
                  backgroundColor: weddingResult.synced
                    ? 'rgba(22, 163, 74, 0.08)'
                    : 'rgba(234, 88, 12, 0.1)',
                  borderColor: weddingResult.synced
                    ? 'rgba(22, 163, 74, 0.35)'
                    : 'rgba(234, 88, 12, 0.4)',
                  color: 'var(--text-primary)',
                }}
              >
                <div className="flex items-center gap-2.5 font-display text-xl font-bold">
                  {weddingResult.synced ? (
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0" />
                  )}
                  <span>
                    {weddingResult.synced
                      ? `Wedding Enquiry Sent Live (${weddingResult.order.orderCode})`
                      : `Saved Locally — Tap WhatsApp to Confirm (${weddingResult.order.orderCode})`}
                  </span>
                </div>
                <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>
                  Thank you,{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {weddingResult.order.customerName}
                  </strong>
                  . Your enquiry for{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {weddingResult.order.guestCount} guests
                  </strong>{' '}
                  on{' '}
                  <strong
                    className="font-mono-num"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {weddingResult.order.deliveryDate}
                  </strong>{' '}
                  {weddingResult.synced
                    ? 'has been delivered live to our Raipur kitchen desk.'
                    : 'could not reach the live shop server right now. Send it via WhatsApp below so our counter receives it immediately.'}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <a
                    href={buildOrderWhatsAppLink(weddingResult.order)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Send Copy on WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => setWeddingResult(null)}
                    className="matrics-cta px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    Submit Another Enquiry
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleWeddingSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      className="block text-xs font-semibold mb-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Your Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={wedName}
                      onChange={(e) => setWedName(e.target.value)}
                      placeholder="e.g., Mahendra Sahu"
                      data-testid="wedding-name-input"
                      className="matrics-input w-full px-3.5 py-2.5 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-xs font-semibold mb-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Phone / WhatsApp *
                    </label>
                    <input
                      type="tel"
                      required
                      value={wedPhone}
                      onChange={(e) => setWedPhone(e.target.value)}
                      placeholder="98261 XXXXX"
                      data-testid="wedding-phone-input"
                      className="matrics-input w-full px-3.5 py-2.5 rounded-lg text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label
                      className="block text-xs font-semibold mb-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Event / Delivery Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={wedDate}
                      onChange={(e) => setWedDate(e.target.value)}
                      className="matrics-input w-full px-3.5 py-2.5 rounded-lg text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-xs font-semibold mb-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Estimated Guests / Boxes
                    </label>
                    <input
                      type="number"
                      min={25}
                      value={wedGuests}
                      onChange={(e) => setWedGuests(e.target.value)}
                      className="matrics-input w-full px-3.5 py-2.5 rounded-lg text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-xs font-semibold mb-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Preferred Branch
                    </label>
                    <select
                      value={wedBranchId}
                      onChange={(e) => setWedBranchId(e.target.value)}
                      className="matrics-input w-full px-3.5 py-2.5 rounded-lg text-sm"
                    >
                      {catalogBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold mb-1"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Preferred Sweets &amp; Bhaji Assortment *
                  </label>
                  <input
                    type="text"
                    required
                    value={wedSweets}
                    onChange={(e) => setWedSweets(e.target.value)}
                    className="matrics-input w-full px-3.5 py-2.5 rounded-lg text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      className="block text-xs font-semibold mb-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Email (Optional)
                    </label>
                    <input
                      type="email"
                      value={wedEmail}
                      onChange={(e) => setWedEmail(e.target.value)}
                      placeholder="family@example.com"
                      className="matrics-input w-full px-3.5 py-2.5 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-xs font-semibold mb-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Custom Box Printing / Tasting Notes
                    </label>
                    <input
                      type="text"
                      value={wedNotes}
                      onChange={(e) => setWedNotes(e.target.value)}
                      placeholder="Sugar-free option, silver box, venue..."
                      className="matrics-input w-full px-3.5 py-2.5 rounded-lg text-sm"
                    />
                  </div>
                </div>

                {/* Wedding Online Advance Payment Selector */}
                <div
                  className="p-4 rounded-xl border space-y-3"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                      Optional Advance Booking Deposit (25%–50%)
                    </span>
                    <span className="font-mono-num font-semibold" style={{ color: 'var(--text-muted)' }}>
                      Est. {formatINR(wedEstimatedTotalINR)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setWedPaymentMode('PAY_ON_PICKUP')}
                      className="px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer"
                      style={{
                        borderColor:
                          wedPaymentMode === 'PAY_ON_PICKUP'
                            ? 'var(--accent-primary)'
                            : 'var(--border-subtle)',
                        backgroundColor:
                          wedPaymentMode === 'PAY_ON_PICKUP'
                            ? 'rgba(230, 93, 14, 0.1)'
                            : 'var(--bg-surface)',
                      }}
                    >
                      Quote Only (₹0 Now)
                    </button>
                    <button
                      type="button"
                      onClick={() => setWedPaymentMode('UPI_ADVANCE')}
                      data-testid="wedding-upi-advance-btn"
                      className="px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1"
                      style={{
                        borderColor:
                          wedPaymentMode === 'UPI_ADVANCE'
                            ? 'var(--accent-primary)'
                            : 'var(--border-subtle)',
                        backgroundColor:
                          wedPaymentMode === 'UPI_ADVANCE'
                            ? 'rgba(230, 93, 14, 0.1)'
                            : 'var(--bg-surface)',
                      }}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      UPI Advance
                    </button>
                    {liveRazorpayLink && (
                      <button
                        type="button"
                        onClick={() => setWedPaymentMode('RAZORPAY_ADVANCE')}
                        className="px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1"
                        style={{
                          borderColor:
                            wedPaymentMode === 'RAZORPAY_ADVANCE'
                              ? 'var(--accent-primary)'
                              : 'var(--border-subtle)',
                          backgroundColor:
                            wedPaymentMode === 'RAZORPAY_ADVANCE'
                              ? 'rgba(230, 93, 14, 0.1)'
                              : 'var(--bg-surface)',
                        }}
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        Razorpay Link
                      </button>
                    )}
                  </div>

                  {wedPaymentMode !== 'PAY_ON_PICKUP' && (
                    <div className="pt-2 border-t space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span style={{ color: 'var(--text-muted)' }}>Advance:</span>
                          {[25, 35, 50].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => setWedAdvancePct(pct)}
                              className="px-2 py-1 rounded border text-[11px] font-mono-num font-bold cursor-pointer"
                              style={{
                                borderColor:
                                  wedAdvancePct === pct
                                    ? 'var(--accent-primary)'
                                    : 'var(--border-subtle)',
                                backgroundColor:
                                  wedAdvancePct === pct
                                    ? 'var(--accent-primary)'
                                    : 'var(--bg-surface)',
                                color: wedAdvancePct === pct ? '#FFFFFF' : 'var(--text-primary)',
                              }}
                            >
                              {pct}%
                            </button>
                          ))}
                        </div>
                        <div className="font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
                          Pay Now: {formatINR(wedAdvanceCalc.advanceAmountINR)}
                        </div>
                      </div>

                      {wedPaymentMode === 'UPI_ADVANCE' && wedUpiAdvanceUri && (
                        <div className="flex flex-col sm:flex-row items-center gap-3 p-3 rounded-lg bg-white text-zinc-900 border border-zinc-200">
                          <ScannableQrSvg payload={wedUpiAdvanceUri} sizePx={116} className="shrink-0" />
                          <div className="text-xs space-y-1.5 text-center sm:text-left">
                            <div className="font-bold">Scan to Pay {formatINR(wedAdvanceCalc.advanceAmountINR)} Advance</div>
                            <div className="font-mono text-[11px] text-zinc-600">{liveUpiVpa}</div>
                            <a
                              href={wedUpiAdvanceUri}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-orange-600 text-white text-[11px] font-semibold"
                            >
                              <Smartphone className="w-3 h-3" />
                              Open UPI App
                            </a>
                          </div>
                        </div>
                      )}

                      {wedPaymentMode === 'RAZORPAY_ADVANCE' && wedRazorpayAdvanceUrl && (
                        <a
                          href={wedRazorpayAdvanceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Pay {formatINR(wedAdvanceCalc.advanceAmountINR)} via Razorpay
                        </a>
                      )}

                      <input
                        type="text"
                        value={wedPaymentUtr}
                        onChange={(e) => setWedPaymentUtr(e.target.value)}
                        placeholder="UPI UTR / Razorpay Payment Ref (optional, for instant verification)"
                        className="matrics-input w-full px-3 py-2 rounded-lg text-xs font-mono-num"
                      />
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingWedding}
                  data-testid="wedding-submit-btn"
                  className="matrics-accent-btn w-full py-3 rounded-lg text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isSubmittingWedding
                    ? 'Sending Enquiry to Kitchen Desk…'
                    : wedPaymentMode !== 'PAY_ON_PICKUP'
                      ? `Confirm Wedding Enquiry & ${wedAdvancePct}% Advance (${formatINR(wedAdvanceCalc.advanceAmountINR)})`
                      : 'Request Wedding Quote & Tasting'}
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* Carbon Footer with Matrics Orange Accent */}
      <footer
        className="border-t py-10"
        style={{
          backgroundColor: '#141414',
          borderColor: 'var(--border-subtle)',
          color: '#D4D4D4',
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div>
            <div className="font-display text-base font-bold text-white">{liveFirmName}</div>
            <p className="mt-1 text-[#A3A3A3]">
              GSTIN: {liveShopGstin} ·{' '}
              {liveTaxScheme === 'COMPOSITION_SCHEME'
                ? 'Composition Taxable Person (Bill of Supply)'
                : 'Regular GST Registered (5% Mithai HSN 2106)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenStaffErp}
            className="hover:underline font-semibold cursor-pointer"
            style={{ color: '#FF9A4D' }}
          >
            Staff &amp; Halwai Operations Login →
          </button>
        </div>
      </footer>

      {/* Slide-Over Shopping Bag & Online Order Checkout Drawer */}
      {bagOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs">
          <div
            className="w-full max-w-md h-full flex flex-col shadow-2xl border-l"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="p-5 border-b flex items-center justify-between"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div>
                <h3
                  className="font-display text-xl font-bold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Your Mithai Bag
                </h3>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {bag.length === 0 ? 'No items added yet' : `${bagItemCount} item(s) selected`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBagOpen(false)}
                className="p-2 rounded-lg cursor-pointer transition-colors"
                style={{
                  color: 'var(--text-secondary)',
                  backgroundColor: 'var(--bg-surface-muted)',
                }}
                aria-label="Close bag"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {placedOrderResult && (
                <div
                  data-testid="online-order-confirmed"
                  className="p-4 rounded-xl border text-xs"
                  style={{
                    backgroundColor: placedOrderResult.synced
                      ? 'rgba(22, 163, 74, 0.08)'
                      : 'rgba(234, 88, 12, 0.1)',
                    borderColor: placedOrderResult.synced
                      ? 'rgba(22, 163, 74, 0.35)'
                      : 'rgba(234, 88, 12, 0.4)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <div className="font-bold text-sm flex items-center gap-2">
                    {placedOrderResult.synced ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    )}
                    <span>
                      {placedOrderResult.synced
                        ? `Order Sent Live! Ref: ${placedOrderResult.order.orderCode}`
                        : `Saved Locally — Ref: ${placedOrderResult.order.orderCode}`}
                    </span>
                  </div>
                  <p className="mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Thank you,{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {placedOrderResult.order.customerName}
                    </strong>
                    . Your order ({formatINR(placedOrderResult.order.estimatedTotalINR)}) is
                    scheduled for{' '}
                    <span
                      className="font-mono-num font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {placedOrderResult.order.deliveryDate}
                    </span>
                    .{' '}
                    {placedOrderResult.synced
                      ? `Our counter team received it and will call you on ${placedOrderResult.order.customerPhone}.`
                      : 'We could not connect to the live shop server right now. Please tap below to send your order directly on WhatsApp.'}
                  </p>
                    {placedOrderResult.order.advanceAmountINR &&
                      placedOrderResult.order.advanceAmountINR > 0 && (
                        <div className="mt-2 p-2 rounded-lg bg-emerald-500/10 text-[11px] font-mono-num">
                          Online Advance Submitted:{' '}
                          <strong>{formatINR(placedOrderResult.order.advanceAmountINR)}</strong>
                          {placedOrderResult.order.advancePercent
                            ? ` (${placedOrderResult.order.advancePercent}%)`
                            : ''}
                          {placedOrderResult.order.paymentUtr
                            ? ` · Ref: ${placedOrderResult.order.paymentUtr}`
                            : ''}
                        </div>
                      )}
                    <a
                      href={buildOrderWhatsAppLink(placedOrderResult.order)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {placedOrderResult.synced ? 'Share on WhatsApp' : 'Send Order on WhatsApp'}
                    </a>
                  </div>
                )}

              {bag.length === 0 ? (
                <div className="text-center py-12 text-sm" style={{ color: 'var(--text-muted)' }}>
                  Add sweets by piece, by kg, or choose a Festive Gift Box to place an online order.
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    {bag.map((item) => (
                      <div
                        key={item.key}
                        className="matrics-surface p-3.5 rounded-xl flex items-center gap-3"
                      >
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          className="w-14 h-14 rounded-lg object-cover shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div
                            className="font-semibold text-sm truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {item.title}
                          </div>
                          <div
                            className="text-[11px] truncate"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {item.subtitle}
                          </div>
                          <div className="mt-2 flex items-center justify-between">
                            <div
                              className="inline-flex items-center gap-2 border rounded-lg px-2 py-0.5 text-xs"
                              style={{ borderColor: 'var(--border-subtle)' }}
                            >
                              <button
                                type="button"
                                onClick={() => updateBagQty(item.key, -1)}
                                className="p-0.5 hover:text-[var(--accent-primary)] cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="font-mono-num font-semibold">
                                {item.qty} {item.saleUnit}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateBagQty(item.key, 1)}
                                className="p-0.5 hover:text-[var(--accent-primary)] cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className="font-mono-num text-sm font-bold"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {formatINR(Math.round(item.qty * item.unitPriceINR))}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setBag((prev) => prev.filter((x) => x.key !== item.key))
                                }
                                className="hover:text-red-600 cursor-pointer"
                                style={{ color: 'var(--text-muted)' }}
                                aria-label="Remove item"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Checkout Form */}
                  <form
                    onSubmit={handleCheckoutSubmit}
                    className="pt-4 border-t space-y-3"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="matrics-surface p-3.5 rounded-xl space-y-1.5 text-xs">
                      <div
                        className="flex justify-between"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <span>Items Subtotal</span>
                        <span className="font-mono-num">{formatINR(bagSubtotalINR)}</span>
                      </div>
                      <div
                        className="flex justify-between"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <span>
                          {liveTaxScheme === 'COMPOSITION_SCHEME'
                            ? 'Tax (Composition Scheme — 0%)'
                            : 'GST (5%)'}
                        </span>
                        <span className="font-mono-num">{formatINR(bagTax.gstINR)}</span>
                      </div>
                      <div
                        className="flex justify-between text-sm font-bold pt-1.5 border-t"
                        style={{
                          color: 'var(--text-primary)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <span>Order Total</span>
                        <span
                          className="font-mono-num"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          {formatINR(bagGrandTotalINR)}
                        </span>
                      </div>
                    </div>

                    {/* Online Advance Payment (UPI QR / Razorpay) Selector */}
                    <div className="matrics-surface p-3.5 rounded-xl space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                          Payment Option
                        </span>
                        {bagAdvanceCalc.recommended && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                            style={{
                              backgroundColor: 'rgba(230, 93, 14, 0.12)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            Advance Recommended
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setOrderPaymentMode('PAY_ON_PICKUP')}
                          data-testid="checkout-pay-pickup-btn"
                          className="px-2.5 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer"
                          style={{
                            borderColor:
                              orderPaymentMode === 'PAY_ON_PICKUP'
                                ? 'var(--accent-primary)'
                                : 'var(--border-subtle)',
                            backgroundColor:
                              orderPaymentMode === 'PAY_ON_PICKUP'
                                ? 'rgba(230, 93, 14, 0.1)'
                                : 'var(--bg-canvas)',
                          }}
                        >
                          Pay at Pickup
                        </button>
                        <button
                          type="button"
                          onClick={() => setOrderPaymentMode('UPI_ADVANCE')}
                          data-testid="checkout-upi-advance-btn"
                          className="px-2.5 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer inline-flex items-center justify-center gap-1"
                          style={{
                            borderColor:
                              orderPaymentMode === 'UPI_ADVANCE'
                                ? 'var(--accent-primary)'
                                : 'var(--border-subtle)',
                            backgroundColor:
                              orderPaymentMode === 'UPI_ADVANCE'
                                ? 'rgba(230, 93, 14, 0.1)'
                                : 'var(--bg-canvas)',
                          }}
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          UPI Advance (25–50%)
                        </button>
                        {liveRazorpayLink && (
                          <button
                            type="button"
                            onClick={() => setOrderPaymentMode('RAZORPAY_ADVANCE')}
                            data-testid="checkout-razorpay-advance-btn"
                            className="col-span-2 px-2.5 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer inline-flex items-center justify-center gap-1"
                            style={{
                              borderColor:
                                orderPaymentMode === 'RAZORPAY_ADVANCE'
                                  ? 'var(--accent-primary)'
                                  : 'var(--border-subtle)',
                              backgroundColor:
                                orderPaymentMode === 'RAZORPAY_ADVANCE'
                                  ? 'rgba(230, 93, 14, 0.1)'
                                  : 'var(--bg-canvas)',
                            }}
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Razorpay Advance Link (Card / UPI / NetBanking)
                          </button>
                        )}
                      </div>

                      {orderPaymentMode !== 'PAY_ON_PICKUP' && (
                        <div
                          className="pt-2.5 border-t space-y-2.5"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span style={{ color: 'var(--text-muted)' }}>Choose Advance %</span>
                            <div className="flex items-center gap-1.5">
                              {[25, 35, 50].map((pct) => (
                                <button
                                  key={pct}
                                  type="button"
                                  data-testid={`advance-pct-${pct}`}
                                  onClick={() => setOrderAdvancePct(pct)}
                                  className="px-2 py-1 rounded border text-[11px] font-mono-num font-bold cursor-pointer"
                                  style={{
                                    borderColor:
                                      orderAdvancePct === pct
                                        ? 'var(--accent-primary)'
                                        : 'var(--border-subtle)',
                                    backgroundColor:
                                      orderAdvancePct === pct
                                        ? 'var(--accent-primary)'
                                        : 'var(--bg-canvas)',
                                    color: orderAdvancePct === pct ? '#FFFFFF' : 'var(--text-primary)',
                                  }}
                                >
                                  {pct}%
                                </button>
                              ))}
                            </div>
                          </div>

                          <div
                            className="grid grid-cols-2 gap-2 p-2 rounded-lg text-[11px]"
                            style={{ backgroundColor: 'var(--bg-canvas)' }}
                          >
                            <div>
                              <div style={{ color: 'var(--text-muted)' }}>Advance Now</div>
                              <div
                                data-testid="checkout-advance-amount"
                                className="font-mono-num font-bold text-sm"
                                style={{ color: 'var(--accent-primary)' }}
                              >
                                {formatINR(bagAdvanceCalc.advanceAmountINR)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div style={{ color: 'var(--text-muted)' }}>Balance at Pickup</div>
                              <div className="font-mono-num font-bold text-sm">
                                {formatINR(bagAdvanceCalc.balanceOnPickupINR)}
                              </div>
                            </div>
                          </div>

                          {orderPaymentMode === 'UPI_ADVANCE' && bagUpiAdvanceUri && (
                            <div
                              data-testid="checkout-upi-qr-box"
                              className="p-3 rounded-lg bg-white text-zinc-900 border border-zinc-200 flex flex-col items-center gap-2 text-center"
                            >
                              <ScannableQrSvg payload={bagUpiAdvanceUri} sizePx={136} />
                              <div className="text-[11px] font-bold">
                                Scan &amp; Pay {formatINR(bagAdvanceCalc.advanceAmountINR)} via Any UPI App
                              </div>
                              <div className="font-mono text-[10px] text-zinc-600">{liveUpiVpa}</div>
                              <a
                                href={bagUpiAdvanceUri}
                                className="inline-flex items-center gap-1 px-3 py-1 rounded bg-orange-600 text-white text-[11px] font-semibold"
                              >
                                <Smartphone className="w-3 h-3" />
                                Tap to Pay in GPay / PhonePe / Paytm
                              </a>
                            </div>
                          )}

                          {orderPaymentMode === 'RAZORPAY_ADVANCE' && bagRazorpayAdvanceUrl && (
                            <a
                              href={bagRazorpayAdvanceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Open Razorpay Link ({formatINR(bagAdvanceCalc.advanceAmountINR)})
                            </a>
                          )}

                          <input
                            type="text"
                            value={orderPaymentUtr}
                            onChange={(e) => setOrderPaymentUtr(e.target.value)}
                            placeholder="UPI UTR / Transaction ID (optional)"
                            data-testid="checkout-utr-input"
                            className="matrics-input w-full px-3 py-2 rounded-lg text-xs font-mono-num"
                          />
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={orderName}
                        onChange={(e) => setOrderName(e.target.value)}
                        placeholder="Your Name *"
                        data-testid="checkout-name-input"
                        className="matrics-input w-full px-3 py-2 rounded-lg text-xs"
                      />
                      <input
                        type="tel"
                        required
                        value={orderPhone}
                        onChange={(e) => setOrderPhone(e.target.value)}
                        placeholder="Mobile Number *"
                        data-testid="checkout-phone-input"
                        className="matrics-input w-full px-3 py-2 rounded-lg text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <select
                        value={orderBranchId}
                        onChange={(e) => setOrderBranchId(e.target.value)}
                        className="matrics-input w-full px-3 py-2 rounded-lg text-xs"
                      >
                        {catalogBranches.map((b) => (
                          <option key={b.id} value={b.id}>
                            Pickup: {b.code} — {b.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="date"
                        required
                        value={orderDate}
                        onChange={(e) => setOrderDate(e.target.value)}
                        className="matrics-input w-full px-3 py-2 rounded-lg text-xs font-mono-num"
                      />
                    </div>

                    <input
                      type="text"
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Optional note (e.g. separate 500g boxes, less sugar)..."
                      className="matrics-input w-full px-3 py-2 rounded-lg text-xs"
                    />

                    <button
                      type="submit"
                      disabled={isSubmittingOrder}
                      data-testid="checkout-submit-btn"
                      className="matrics-accent-btn w-full py-3 rounded-lg text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {isSubmittingOrder
                        ? 'Sending Order to Shop…'
                        : orderPaymentMode !== 'PAY_ON_PICKUP'
                          ? `Submit Order & ${orderAdvancePct}% Advance (${formatINR(bagAdvanceCalc.advanceAmountINR)})`
                          : `Place Online Order · ${formatINR(bagGrandTotalINR)}`}
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
