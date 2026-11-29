import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Gift,
  Lock,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { STOREFRONT_MEDIA } from '../engine/seedData';
import { calculateInvoiceTax } from '../engine/shopOperations';
import { addDays, formatINR } from '../engine/ledger';
import type {
  BranchId,
  BusinessState,
  Product,
  ProductCategory,
  SaleUnit,
  StorefrontOrder,
} from '../engine/types';

interface CustomerStorefrontViewProps {
  state: BusinessState;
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
  }) => StorefrontOrder;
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
    contents: 'Dehrori, Sweet Khurma, Til Anarsa & Til-Gud Laddu packed in brass-foil keepsake box.',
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
  onOpenStaffErp,
  onSubmitOrder,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | ProductCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [unitByProduct, setUnitByProduct] = useState<Record<string, SaleUnit>>({});
  const [bag, setBag] = useState<BagItem[]>([]);
  const [bagOpen, setBagOpen] = useState(false);

  // Online Checkout State
  const defaultBranchId = state.branches[0]?.id ?? 'MAIN';
  const [orderName, setOrderName] = useState('');
  const [orderPhone, setOrderPhone] = useState('');
  const [orderBranchId, setOrderBranchId] = useState<BranchId>(defaultBranchId);
  const [orderDate, setOrderDate] = useState(() => addDays(state.todayDate, 1));
  const [orderNotes, setOrderNotes] = useState('');
  const [placedOrderConfirmation, setPlacedOrderConfirmation] = useState<StorefrontOrder | null>(null);

  // Wedding & Bulk Enquiry State
  const [wedName, setWedName] = useState('');
  const [wedPhone, setWedPhone] = useState('');
  const [wedEmail, setWedEmail] = useState('');
  const [wedDate, setWedDate] = useState(() => addDays(state.todayDate, 15));
  const [wedGuests, setWedGuests] = useState('350');
  const [wedBranchId, setWedBranchId] = useState<BranchId>(defaultBranchId);
  const [wedSweets, setWedSweets] = useState('Kaju Katli, Dehrori, Motichoor Ladoo & Shadi Bhaji Boxes');
  const [wedNotes, setWedNotes] = useState('');
  const [weddingConfirmation, setWeddingConfirmation] = useState<StorefrontOrder | null>(null);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.products.filter((p) => {
      const catMatch = selectedCategory === 'ALL' || p.category === selectedCategory;
      const searchMatch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.hindiName.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q);
      return catMatch && searchMatch;
    });
  }, [state.products, selectedCategory, searchQuery]);

  const chhattisgarhiCount = useMemo(
    () => state.products.filter((p) => p.category === 'CHHATTISGARHI' || p.isChhattisgarhi).length,
    [state.products]
  );

  const getProductUnit = (product: Product): SaleUnit => {
    return unitByProduct[product.id] ?? product.defaultSaleUnit ?? 'kg';
  };

  const addProductToBag = (product: Product, saleUnit: SaleUnit, qty: number) => {
    const unitPriceINR =
      saleUnit === 'pcs'
        ? product.pricePerPieceINR ?? Math.round(product.sellingPricePerKg / (product.piecesPerKg ?? 24))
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
    setPlacedOrderConfirmation(null);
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
    setPlacedOrderConfirmation(null);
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
        taxScheme: state.taxScheme,
        compositionRatePct: state.compositionTaxRatePct,
      }),
    [bagSubtotalINR, state.taxScheme, state.compositionTaxRatePct]
  );
  const bagGrandTotalINR = bagTax.totalPayableByCustomerINR;

  const handleCheckoutSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bag.length || !orderName.trim() || !orderPhone.trim()) return;

    const hasGiftBox = bag.some((item) => item.saleUnit === 'box');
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

    const created = onSubmitOrder({
      type: hasGiftBox && bag.every((i) => i.saleUnit === 'box') ? 'GIFT_BOX' : 'ONLINE_ORDER',
      customerName: orderName.trim(),
      customerPhone: orderPhone.trim(),
      branchId: orderBranchId,
      deliveryDate: orderDate,
      itemsSummary,
      estimatedTotalINR: bagGrandTotalINR,
      giftBoxType: giftBoxItem?.title,
      note: orderNotes.trim() || undefined,
    });

    setPlacedOrderConfirmation(created);
    setBag([]);
    setOrderNotes('');
  };

  const handleWeddingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wedName.trim() || !wedPhone.trim()) return;
    const guests = Math.max(25, parseInt(wedGuests, 10) || 250);
    const estValue = Math.round(guests * 180);

    const created = onSubmitOrder({
      type: 'WEDDING_ENQUIRY',
      customerName: wedName.trim(),
      customerPhone: wedPhone.trim(),
      branchId: wedBranchId,
      deliveryDate: wedDate,
      itemsSummary: wedSweets.trim() || 'Wedding Bhaji & Mithai Assortment',
      estimatedTotalINR: estValue,
      guestCount: guests,
      note: [wedEmail.trim() ? `Email: ${wedEmail.trim()}` : '', wedNotes.trim()]
        .filter(Boolean)
        .join(' · ') || undefined,
    });

    setWeddingConfirmation(created);
    setWedNotes('');
  };

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#1D1610] selection:bg-[#C4551A]/20">
      {/* Clean 3-Zone Editorial Header */}
      <header className="sticky top-0 z-40 border-b border-[#E7DDD0] bg-[#FAF6F0]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Left: Brand Identity */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#9F2B1D] text-[#FAF6F0] flex items-center justify-center font-serif font-bold text-lg shrink-0">
              न
            </div>
            <div className="min-w-0">
              <div className="font-serif text-lg font-bold tracking-tight leading-none text-[#1D1610] truncate">
                {state.firmName}
              </div>
              <div className="text-[11px] text-[#7A6A58] mt-0.5 truncate">
                Raipur, Chhattisgarh · {state.branches.length} Fresh Outlets
              </div>
            </div>
          </div>

          {/* Center: Single-Line Navigation */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4A3D31]">
            <a href="#menu" className="hover:text-[#9F2B1D] transition-colors whitespace-nowrap">
              Mithai Menu ({state.products.length})
            </a>
            <a
              href="#menu"
              onClick={() => setSelectedCategory('CHHATTISGARHI')}
              className="hover:text-[#9F2B1D] transition-colors whitespace-nowrap"
            >
              Chhattisgarhi ({chhattisgarhiCount})
            </a>
            <a href="#gift-boxes" className="hover:text-[#9F2B1D] transition-colors whitespace-nowrap">
              Gift Boxes
            </a>
            <a href="#wedding-enquiry" className="hover:text-[#9F2B1D] transition-colors whitespace-nowrap">
              Wedding Enquiry
            </a>
          </nav>

          {/* Right: Shopping Bag + Staff ERP Switch */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setBagOpen(true)}
              data-testid="storefront-bag-btn"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#1D1610] text-[#FAF6F0] text-xs font-semibold hover:bg-[#35291E] transition-colors whitespace-nowrap cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Bag</span>
              <span className="font-mono-num px-1.5 py-0.5 rounded bg-[#C4551A] text-white text-[11px] leading-none">
                {bag.length}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenStaffErp}
              data-testid="switch-to-erp-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D8CBB8] bg-white text-[#4A3D31] text-xs font-semibold hover:border-[#9F2B1D] hover:text-[#9F2B1D] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Staff ERP</span>
            </button>
          </div>
        </div>
      </header>

      {/* Editorial Hero */}
      <section className="relative border-b border-[#E7DDD0] bg-[#1C140E] text-[#FAF6F0] overflow-hidden">
        <div className="absolute inset-0">
          <img
            src={STOREFRONT_MEDIA.heroMithaiImg}
            alt={`${state.firmName || 'Nandini Delhi Sweets'} artisan mithai counter`}
            className="w-full h-full object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#160F0A]/92 via-[#160F0A]/70 to-[#160F0A]/30" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24 lg:py-28">
          <div className="max-w-2xl">
            <p className="text-xs uppercase tracking-[0.22em] text-[#E6B16A] font-semibold mb-3">
              {state.shopAddress || 'Jaistambh Chowk, Raipur'} · Pure Desi Ghee &amp; Buffalo Milk
            </p>
            <h1 className="font-serif text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.06] text-white">
              Raipur’s Heritage Mithai, Crafted Fresh Every Morning.
            </h1>
            <p className="mt-5 text-base sm:text-lg text-[#EAE0D2] leading-relaxed max-w-xl">
              Order from {state.products.length} handcrafted sweets — including {chhattisgarhiCount} authentic Chhattisgarhi specialties like Dehrori, Sweet Khurma, and Til Anarsa — by the piece or by weight.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <a
                href="#menu"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-lg bg-[#C4551A] hover:bg-[#AA4612] text-white text-sm font-semibold transition-colors"
              >
                Explore {state.products.length} Sweets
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
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-lg text-[#F3D19B] hover:text-white text-sm font-semibold transition-colors"
              >
                Book Wedding Bhaji →
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Utility Trust Strip */}
      <section className="border-b border-[#E7DDD0] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs text-[#4A3D31]">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-[#9F2B1D] shrink-0" />
            <span>
              <strong className="text-[#1D1610]">Buy by Piece or Kg</strong> — Rasgulla from ₹22/pc
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <MapPin className="w-4 h-4 text-[#9F2B1D] shrink-0" />
            <span>
              <strong className="text-[#1D1610]">{state.branches.length} Raipur Outlets</strong> — Same-day counter pickup
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <Gift className="w-4 h-4 text-[#9F2B1D] shrink-0" />
            <span>
              <strong className="text-[#1D1610]">Chhattisgarhi Classics</strong> — Dehrori, Khurma & Anarsa
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <Calendar className="w-4 h-4 text-[#9F2B1D] shrink-0" />
            <span>
              <strong className="text-[#1D1610]">Freshness Stamped</strong> — Daily {state.todayDate} batches
            </span>
          </div>
        </div>
      </section>

      {/* Full 21-Sweet Menu Section */}
      <section id="menu" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#9F2B1D] font-semibold">
              Daily Halwai Kitchen Menu
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#1D1610] mt-1">
              {state.products.length} Handcrafted Sweets
            </h2>
          </div>

          {/* Search Input */}
          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 text-[#7A6A58] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Dehrori, Kaju Katli, Rasgulla..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-[#D8CBB8] bg-white text-sm text-[#1D1610] placeholder:text-[#9A8A77] focus:outline-none focus:border-[#9F2B1D]"
            />
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-2 pb-6 mb-8 border-b border-[#E7DDD0]">
          {CATEGORY_TABS.map((tab) => {
            const count =
              tab.id === 'ALL'
                ? state.products.length
                : state.products.filter((p) => p.category === tab.id).length;
            const active = selectedCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedCategory(tab.id)}
                data-testid={`storefront-cat-${tab.id}`}
                className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#9F2B1D] text-white'
                    : 'bg-white border border-[#E2D6C5] text-[#4A3D31] hover:border-[#9F2B1D]'
                }`}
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

            return (
              <article
                key={product.id}
                data-testid={`storefront-product-${product.id}`}
                className="bg-white rounded-xl border border-[#E7DDD0] overflow-hidden flex flex-col hover:border-[#C9B39B] transition-colors"
              >
                <div className="relative aspect-[4/3] bg-[#F2EAE0] overflow-hidden">
                  <img
                    src={product.imageUrl || STOREFRONT_MEDIA.gulabJamunImg}
                    alt={product.name}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                  {product.category === 'CHHATTISGARHI' && (
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded bg-[#1D1610]/85 text-[#F6D399] text-[10px] font-semibold uppercase tracking-wider">
                      Chhattisgarhi Heritage
                    </span>
                  )}
                </div>

                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-serif text-lg font-bold text-[#1D1610] leading-snug">
                        {product.name}
                      </h3>
                      <p className="text-xs text-[#7A6A58] mt-0.5">{product.hindiName}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-num text-base font-bold text-[#9F2B1D]">
                        {activeUnit === 'pcs'
                          ? `${formatINR(piecePrice)}/pc`
                          : `${formatINR(product.sellingPricePerKg)}/kg`}
                      </div>
                      <div className="text-[11px] text-[#7A6A58] font-mono-num">
                        {activeUnit === 'pcs'
                          ? `${formatINR(product.sellingPricePerKg)}/kg`
                          : `${formatINR(piecePrice)}/pc`}
                      </div>
                    </div>
                  </div>

                  {product.description && (
                    <p className="text-xs text-[#5E5042] mt-2.5 leading-relaxed line-clamp-2">
                      {product.description}
                    </p>
                  )}

                  <div className="mt-3 text-[11px] text-[#7A6A58] flex items-center justify-between">
                    <span>Best within {product.shelfLifeDays} days</span>
                    <span>~{product.piecesPerKg ?? 24} pcs / kg</span>
                  </div>

                  {/* Unit Switcher (Per Piece vs Per Kg) */}
                  <div className="mt-4 pt-3.5 border-t border-[#EFE7DC] flex items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg border border-[#E2D6C5] bg-[#FAF6F0] p-0.5 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() =>
                          setUnitByProduct((prev) => ({ ...prev, [product.id]: 'pcs' }))
                        }
                        className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                          activeUnit === 'pcs'
                            ? 'bg-[#1D1610] text-white'
                            : 'text-[#5E5042] hover:text-[#1D1610]'
                        }`}
                      >
                        By Piece
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setUnitByProduct((prev) => ({ ...prev, [product.id]: 'kg' }))
                        }
                        className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                          activeUnit === 'kg'
                            ? 'bg-[#1D1610] text-white'
                            : 'text-[#5E5042] hover:text-[#1D1610]'
                        }`}
                      >
                        By Kg
                      </button>
                    </div>

                    {activeUnit === 'pcs' ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => addProductToBag(product, 'pcs', 2)}
                          className="px-2.5 py-1.5 rounded-lg border border-[#D8CBB8] text-xs font-semibold text-[#1D1610] hover:border-[#9F2B1D] hover:text-[#9F2B1D] transition-colors cursor-pointer"
                        >
                          +2 pcs
                        </button>
                        <button
                          type="button"
                          onClick={() => addProductToBag(product, 'pcs', 6)}
                          className="px-3 py-1.5 rounded-lg bg-[#9F2B1D] hover:bg-[#822216] text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          +6 pcs
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => addProductToBag(product, 'kg', 0.5)}
                          className="px-2.5 py-1.5 rounded-lg border border-[#D8CBB8] text-xs font-semibold text-[#1D1610] hover:border-[#9F2B1D] hover:text-[#9F2B1D] transition-colors cursor-pointer"
                        >
                          +500g
                        </button>
                        <button
                          type="button"
                          onClick={() => addProductToBag(product, 'kg', 1)}
                          className="px-3 py-1.5 rounded-lg bg-[#9F2B1D] hover:bg-[#822216] text-white text-xs font-semibold transition-colors cursor-pointer"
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
          <div className="text-center py-12 bg-white rounded-xl border border-[#E7DDD0]">
            <p className="text-sm font-medium text-[#5E5042]">
              No sweets matched “{searchQuery}”. Try clearing the search filter.
            </p>
          </div>
        )}
      </section>

      {/* Festive & Wedding Gift Boxes */}
      <section id="gift-boxes" className="border-y border-[#E7DDD0] bg-[#F3ECE2] py-14 sm:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <p className="text-xs uppercase tracking-[0.2em] text-[#9F2B1D] font-semibold">
              Curated Gifting & Shadi Bhaji
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#1D1610] mt-1">
              Signature Festive Gift Boxes
            </h2>
            <p className="text-sm text-[#5E5042] mt-2">
              Hand-packed with gold-foil trays, custom family name inserts for weddings, and guaranteed same-day kitchen dispatch.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {GIFT_BOX_OFFERS.map((box) => (
              <div
                key={box.id}
                className="bg-white rounded-xl border border-[#E2D6C5] overflow-hidden flex flex-col"
              >
                <div className="aspect-[4/3] bg-[#EAE0D2] overflow-hidden">
                  <img
                    src={box.imageUrl}
                    alt={box.name}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-6 flex-1 flex flex-col">
                  <div className="text-xs font-semibold text-[#9F2B1D] uppercase tracking-wider">
                    {box.weightLabel}
                  </div>
                  <h3 className="font-serif text-xl font-bold text-[#1D1610] mt-1">{box.name}</h3>
                  <p className="text-xs text-[#7A6A58]">{box.hindiName}</p>
                  <p className="text-xs text-[#5E5042] mt-3 leading-relaxed flex-1">
                    {box.contents}
                  </p>
                  <div className="mt-5 pt-4 border-t border-[#EFE7DC] flex items-center justify-between">
                    <span className="font-mono-num text-xl font-bold text-[#1D1610]">
                      {formatINR(box.priceINR)}
                    </span>
                    <button
                      type="button"
                      onClick={() => addGiftBoxToBag(box)}
                      data-testid={`add-gift-${box.id}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D1610] hover:bg-[#9F2B1D] text-white text-xs font-semibold transition-colors cursor-pointer"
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
      <section id="wedding-enquiry" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5">
            <p className="text-xs uppercase tracking-[0.2em] text-[#9F2B1D] font-semibold">
              Weddings, Tilak & Corporate Events
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-[#1D1610] mt-1">
              Wedding Bhaji & Bulk Order Enquiry
            </h2>
            <p className="text-sm text-[#5E5042] mt-3 leading-relaxed">
              Planning 50 to 2,000 wedding bhaji boxes, Chhattisgarhi Dehrori & Khurma platters, or corporate Diwali gifting? Submit your event details and our central kitchen head in Raipur will confirm tasting slots and batch pricing.
            </p>

            <div className="mt-8 space-y-4 text-sm text-[#4A3D31]">
              <div className="p-4 rounded-xl bg-white border border-[#E7DDD0]">
                <div className="font-semibold text-[#1D1610]">Our Raipur Pickup Branches</div>
                <ul className="mt-2 space-y-1.5 text-xs text-[#5E5042]">
                  {state.branches.map((branch) => (
                    <li key={branch.id} className="flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-[#9F2B1D] shrink-0" />
                      <span>
                        <strong className="text-[#1D1610]">{branch.name}</strong> — {branch.location}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-[#5E5042]">
                <Phone className="w-4 h-4 text-[#9F2B1D]" />
                <span>
                  Direct Halwai Desk: {state.shopPhone || '+91 98261 00450'} · Open 7:30 AM – 10:30 PM Daily
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2D6C5] p-6 sm:p-8">
            {weddingConfirmation ? (
              <div
                data-testid="wedding-enquiry-confirmed"
                className="p-6 rounded-xl bg-[#F4FBF6] border border-[#B7DFC5] text-[#174D2E]"
              >
                <div className="flex items-center gap-2.5 font-serif text-xl font-bold">
                  <CheckCircle2 className="w-6 h-6 text-[#1E7A45]" />
                  Wedding Enquiry Received ({weddingConfirmation.id})
                </div>
                <p className="text-sm mt-2">
                  Thank you, <strong>{weddingConfirmation.customerName}</strong>. Your enquiry for{' '}
                  <strong>{weddingConfirmation.guestCount} guests</strong> on{' '}
                  <strong className="font-mono-num">{weddingConfirmation.deliveryDate}</strong> has been logged directly in our Raipur kitchen desk.
                </p>
                <button
                  type="button"
                  onClick={() => setWeddingConfirmation(null)}
                  className="mt-4 px-4 py-2 rounded-lg bg-[#174D2E] text-white text-xs font-semibold cursor-pointer"
                >
                  Submit Another Enquiry
                </button>
              </div>
            ) : (
              <form onSubmit={handleWeddingSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#4A3D31] mb-1">
                      Your Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={wedName}
                      onChange={(e) => setWedName(e.target.value)}
                      placeholder="e.g., Mahendra Sahu"
                      data-testid="wedding-name-input"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CBB8] bg-[#FAF6F0]/50 text-sm focus:outline-none focus:border-[#9F2B1D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#4A3D31] mb-1">
                      Phone / WhatsApp *
                    </label>
                    <input
                      type="tel"
                      required
                      value={wedPhone}
                      onChange={(e) => setWedPhone(e.target.value)}
                      placeholder="98261 XXXXX"
                      data-testid="wedding-phone-input"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CBB8] bg-[#FAF6F0]/50 text-sm focus:outline-none focus:border-[#9F2B1D]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#4A3D31] mb-1">
                      Event / Delivery Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={wedDate}
                      onChange={(e) => setWedDate(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#D8CBB8] bg-[#FAF6F0]/50 text-sm font-mono-num focus:outline-none focus:border-[#9F2B1D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#4A3D31] mb-1">
                      Estimated Guests / Boxes
                    </label>
                    <input
                      type="number"
                      min={25}
                      value={wedGuests}
                      onChange={(e) => setWedGuests(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#D8CBB8] bg-[#FAF6F0]/50 text-sm font-mono-num focus:outline-none focus:border-[#9F2B1D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#4A3D31] mb-1">
                      Preferred Branch
                    </label>
                    <select
                      value={wedBranchId}
                      onChange={(e) => setWedBranchId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#D8CBB8] bg-[#FAF6F0]/50 text-sm focus:outline-none focus:border-[#9F2B1D]"
                    >
                      {state.branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#4A3D31] mb-1">
                    Preferred Sweets & Bhaji Assortment *
                  </label>
                  <input
                    type="text"
                    required
                    value={wedSweets}
                    onChange={(e) => setWedSweets(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CBB8] bg-[#FAF6F0]/50 text-sm focus:outline-none focus:border-[#9F2B1D]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#4A3D31] mb-1">
                      Email (Optional)
                    </label>
                    <input
                      type="email"
                      value={wedEmail}
                      onChange={(e) => setWedEmail(e.target.value)}
                      placeholder="family@example.com"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CBB8] bg-[#FAF6F0]/50 text-sm focus:outline-none focus:border-[#9F2B1D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#4A3D31] mb-1">
                      Custom Box Printing / Tasting Notes
                    </label>
                    <input
                      type="text"
                      value={wedNotes}
                      onChange={(e) => setWedNotes(e.target.value)}
                      placeholder="Sugar-free option, silver box, venue..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-[#D8CBB8] bg-[#FAF6F0]/50 text-sm focus:outline-none focus:border-[#9F2B1D]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  data-testid="wedding-submit-btn"
                  className="w-full py-3 rounded-lg bg-[#9F2B1D] hover:bg-[#822216] text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  Request Wedding Quote & Tasting
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#E7DDD0] bg-[#1D1610] text-[#D7C9B8] py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div>
            <div className="font-serif text-base font-bold text-white">{state.firmName}</div>
            <p className="mt-1 text-[#A79886]">
              GSTIN: {state.shopGstin} ·{' '}
              {state.taxScheme === 'COMPOSITION_SCHEME'
                ? 'Composition Taxable Person (Bill of Supply)'
                : 'Regular GST Registered (5% Mithai HSN 2106)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenStaffErp}
            className="text-[#E6B16A] hover:underline font-semibold cursor-pointer"
          >
            Staff & Halwai Operations Login →
          </button>
        </div>
      </footer>

      {/* Slide-Over Shopping Bag & Online Order Checkout Drawer */}
      {bagOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-[#FAF6F0] h-full flex flex-col shadow-2xl border-l border-[#E2D6C5]">
            <div className="p-5 border-b border-[#E7DDD0] flex items-center justify-between bg-white">
              <div>
                <h3 className="font-serif text-xl font-bold text-[#1D1610]">Your Mithai Bag</h3>
                <p className="text-xs text-[#7A6A58]">
                  {bag.length === 0 ? 'No items added yet' : `${bagItemCount} item(s) selected`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBagOpen(false)}
                className="p-2 rounded-lg hover:bg-[#FAF6F0] text-[#5E5042] cursor-pointer"
                aria-label="Close bag"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {placedOrderConfirmation && (
                <div
                  data-testid="online-order-confirmed"
                  className="p-4 rounded-xl bg-[#F4FBF6] border border-[#B7DFC5] text-[#174D2E] text-xs"
                >
                  <div className="font-bold text-sm flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#1E7A45]" />
                    Order Placed! Ref: {placedOrderConfirmation.id}
                  </div>
                  <p className="mt-1.5 leading-relaxed">
                    Thank you, <strong>{placedOrderConfirmation.customerName}</strong>. Your order ({formatINR(placedOrderConfirmation.estimatedTotalINR)}) is scheduled for{' '}
                    <span className="font-mono-num font-semibold">{placedOrderConfirmation.deliveryDate}</span>. Our counter team will call you on {placedOrderConfirmation.customerPhone}.
                  </p>
                </div>
              )}

              {bag.length === 0 ? (
                <div className="text-center py-12 text-sm text-[#7A6A58]">
                  Add sweets by piece, by kg, or choose a Festive Gift Box to place an online order.
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    {bag.map((item) => (
                      <div
                        key={item.key}
                        className="p-3.5 rounded-xl bg-white border border-[#E7DDD0] flex items-center gap-3"
                      >
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          className="w-14 h-14 rounded-lg object-cover shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-sm text-[#1D1610] truncate">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[#7A6A58] truncate">{item.subtitle}</div>
                          <div className="mt-2 flex items-center justify-between">
                            <div className="inline-flex items-center gap-2 border border-[#E2D6C5] rounded-lg px-2 py-0.5 text-xs">
                              <button
                                type="button"
                                onClick={() => updateBagQty(item.key, -1)}
                                className="p-0.5 hover:text-[#9F2B1D] cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="font-mono-num font-semibold">
                                {item.qty} {item.saleUnit}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateBagQty(item.key, 1)}
                                className="p-0.5 hover:text-[#9F2B1D] cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono-num text-sm font-bold text-[#1D1610]">
                                {formatINR(Math.round(item.qty * item.unitPriceINR))}
                              </span>
                              <button
                                type="button"
                                onClick={() => setBag((prev) => prev.filter((x) => x.key !== item.key))}
                                className="text-[#9A8A77] hover:text-red-600 cursor-pointer"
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
                  <form onSubmit={handleCheckoutSubmit} className="pt-4 border-t border-[#E7DDD0] space-y-3">
                    <div className="p-3.5 rounded-xl bg-white border border-[#E7DDD0] space-y-1.5 text-xs">
                      <div className="flex justify-between text-[#5E5042]">
                        <span>Items Subtotal</span>
                        <span className="font-mono-num">{formatINR(bagSubtotalINR)}</span>
                      </div>
                      <div className="flex justify-between text-[#5E5042]">
                        <span>
                          {state.taxScheme === 'COMPOSITION_SCHEME'
                            ? 'Tax (Composition Scheme — 0%)'
                            : 'GST (5%)'}
                        </span>
                        <span className="font-mono-num">{formatINR(bagTax.gstINR)}</span>
                      </div>
                      <div className="flex justify-between text-sm font-bold text-[#1D1610] pt-1.5 border-t border-[#EFE7DC]">
                        <span>Total Payable at Counter / UPI</span>
                        <span className="font-mono-num">{formatINR(bagGrandTotalINR)}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={orderName}
                        onChange={(e) => setOrderName(e.target.value)}
                        placeholder="Your Name *"
                        data-testid="checkout-name-input"
                        className="w-full px-3 py-2 rounded-lg border border-[#D8CBB8] bg-white text-xs focus:outline-none focus:border-[#9F2B1D]"
                      />
                      <input
                        type="tel"
                        required
                        value={orderPhone}
                        onChange={(e) => setOrderPhone(e.target.value)}
                        placeholder="Mobile Number *"
                        data-testid="checkout-phone-input"
                        className="w-full px-3 py-2 rounded-lg border border-[#D8CBB8] bg-white text-xs focus:outline-none focus:border-[#9F2B1D]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <select
                        value={orderBranchId}
                        onChange={(e) => setOrderBranchId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#D8CBB8] bg-white text-xs focus:outline-none focus:border-[#9F2B1D]"
                      >
                        {state.branches.map((b) => (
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
                        className="w-full px-3 py-2 rounded-lg border border-[#D8CBB8] bg-white text-xs font-mono-num focus:outline-none focus:border-[#9F2B1D]"
                      />
                    </div>

                    <input
                      type="text"
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Optional note (e.g. separate 500g boxes, less sugar)..."
                      className="w-full px-3 py-2 rounded-lg border border-[#D8CBB8] bg-white text-xs focus:outline-none focus:border-[#9F2B1D]"
                    />

                    <button
                      type="submit"
                      data-testid="checkout-submit-btn"
                      className="w-full py-3 rounded-lg bg-[#9F2B1D] hover:bg-[#822216] text-white text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Place Online Order · {formatINR(bagGrandTotalINR)}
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
