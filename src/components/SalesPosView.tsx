import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Globe,
  Lock,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  Scale,
  Search,
  ShieldAlert,
  ShoppingCart,
  Trash2,
  Unlock,
  Usb,
} from 'lucide-react';
import type { StaffMember } from '../engine/firestoreValidation';
import { addDays, deriveFinishedGoodsByBatch, formatINR } from '../engine/ledger';
import { parseBarcodeScan } from '../engine/posHardware';
import { calculateInvoiceTax, calculateLineItemPricing } from '../engine/shopOperations';
import { formatInvoiceId } from '../engine/shopSetup';
import {
  buildGstReceiptDocument,
  buildKotPackingDocument,
} from '../engine/thermalPrinter';
import type {
  BranchId,
  BulkOrder,
  BusinessState,
  ModuleId,
  PaymentMethod,
  ProductCategory,
  SaleLineItem,
  SaleUnit,
  SalesChannel,
  SalesInvoice,
  StorefrontOrder,
  StorefrontPaymentStatus,
  TaxScheme,
} from '../engine/types';
import {
  buildWhatsAppBulkOrderAlert,
  buildWhatsAppReceiptMessage,
  buildWhatsAppStorefrontOrderAlert,
  buildWhatsAppUrl,
} from '../engine/whatsappShare';
import type { ThermalPrinterController } from '../hooks/useThermalPrinter';
import { useWeighingScale } from '../hooks/useWeighingScale';
import { LiveUpiQrCard } from './LiveUpiQrCard';
import { ThermalPrinterHub } from './ThermalPrinterHub';
import type { ThermalPrintRequest } from './ThermalPrinterModal';

interface SalesPosViewProps {
  state: BusinessState;
  staffProfile?: StaffMember | null;
  onNavigate?: (module: ModuleId) => void;
  onRecordSale: (params: {
    branchId: BranchId;
    channel: SalesChannel;
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    paymentMethod: PaymentMethod;
    taxScheme?: TaxScheme;
    cashier: string;
    deliveryAndPackagingExtraINR: number;
    items: SaleLineItem[];
  }) => string;
  onAddBulkOrder: (params: {
    eventName: string;
    customerName: string;
    branchId: BranchId;
    dueDate: string;
    productId: string;
    quantityKg: number;
    advancePaidINR: number;
  }) => string;
  onUpdateBulkOrderStatus: (orderId: string, status: BulkOrder['status']) => void;
  onSetTaxScheme: (scheme: TaxScheme, compositionRatePct?: number) => void;
  onUpdateStorefrontOrderStatus: (orderId: string, status: StorefrontOrder['status']) => void;
  onUpdateStorefrontOrderPaymentStatus?: (
    orderId: string,
    paymentStatus: StorefrontPaymentStatus,
    paymentUtr?: string
  ) => void;
  printer: ThermalPrinterController;
  onOpenThermalPreview: (req: ThermalPrintRequest) => void;
}

const MANAGER_PIN = '4321';

const POS_CATEGORIES: Array<{ id: 'ALL' | ProductCategory; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'CHHATTISGARHI', label: 'Chhattisgarhi' },
  { id: 'MILK_SWEET', label: 'Milk & Khoya' },
  { id: 'CASHEW_GHEE', label: 'Cashew & Ghee' },
  { id: 'BENGALI_SYRUP', label: 'Bengali & Syrup' },
  { id: 'FESTIVE_LADOO', label: 'Ladoo' },
];

export function SalesPosView({
  state,
  staffProfile,
  onNavigate,
  onRecordSale,
  onAddBulkOrder,
  onUpdateBulkOrderStatus,
  onSetTaxScheme,
  onUpdateStorefrontOrderStatus,
  onUpdateStorefrontOrderPaymentStatus,
  printer,
  onOpenThermalPreview,
}: SalesPosViewProps) {
  const lockedBranchId =
    staffProfile && staffProfile.branchId && staffProfile.branchId !== 'ALL'
      ? staffProfile.branchId
      : null;
  const defaultPosBranch =
    lockedBranchId ?? state.branches[1]?.id ?? state.branches[0]?.id ?? 'MAIN';
  const [branchId, setBranchId] = useState<BranchId>(defaultPosBranch);
  const [channel, setChannel] = useState<SalesChannel>('COUNTER');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [cart, setCart] = useState<SaleLineItem[]>([]);
  const [discountInputPct, setDiscountInputPct] = useState(0);
  const [managerPin, setManagerPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [udhaarError, setUdhaarError] = useState('');
  const [lastInvoiceId, setLastInvoiceId] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<
    'counter' | 'invoices' | 'bulk' | 'storefront' | 'printer'
  >('counter');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ProductCategory>('ALL');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [hardwareNotice, setHardwareNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [scaleProductId, setScaleProductId] = useState<string>(
    state.products.find((p) => p.id === 'prod-kaju-katli')?.id ?? state.products[0]?.id ?? ''
  );
  const [copiedReceiptId, setCopiedReceiptId] = useState<string | null>(null);

  const scale = useWeighingScale();
  const wedgeBufferRef = useRef('');
  const wedgeLastKeyAtRef = useRef(0);

  // Sync locked branch whenever signed-in staff branch changes
  useEffect(() => {
    if (lockedBranchId && branchId !== lockedBranchId) {
      setBranchId(lockedBranchId);
      setCart([]);
    }
  }, [lockedBranchId, branchId]);

  // Bulk & Wedding booking form state
  const [bulkEventName, setBulkEventName] = useState('');
  const [bulkCustomerName, setBulkCustomerName] = useState('');
  const [bulkBranchId, setBulkBranchId] = useState<BranchId>(state.branches[0]?.id ?? 'MAIN');
  const [bulkProductId, setBulkProductId] = useState(state.products[0]?.id ?? 'prod-kaju-katli');
  const [bulkQtyKg, setBulkQtyKg] = useState(25);
  const [bulkDueDate, setBulkDueDate] = useState(() => addDays(state.todayDate, 5));
  const [bulkAdvanceINR, setBulkAdvanceINR] = useState(8000);
  const [lastBulkOrderId, setLastBulkOrderId] = useState<string | null>(null);

  const selectedBulkProduct = useMemo(
    () => state.products.find((p) => p.id === bulkProductId) ?? state.products[0],
    [state.products, bulkProductId]
  );
  const bulkEstimatedTotalINR = Math.round(
    Math.max(0, bulkQtyKg) * (selectedBulkProduct?.sellingPricePerKg ?? 0)
  );
  const bulkBalanceDueINR = Math.max(0, bulkEstimatedTotalINR - Math.max(0, bulkAdvanceINR));

  const bulkSummary = useMemo(() => {
    const activeOrders = state.bulkOrders.filter((o) => o.status !== 'DELIVERED');
    const totalPipelineINR = activeOrders.reduce((s, o) => s + o.totalValueINR, 0);
    const totalAdvanceINR = activeOrders.reduce((s, o) => s + o.advancePaidINR, 0);
    return {
      activeCount: activeOrders.length,
      totalPipelineINR,
      totalAdvanceINR,
      balanceReceivableINR: Math.max(0, totalPipelineINR - totalAdvanceINR),
    };
  }, [state.bulkOrders]);

  const handleBulkOrderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkEventName.trim() || !bulkCustomerName.trim() || bulkQtyKg <= 0 || !selectedBulkProduct) {
      return;
    }
    const createdId = onAddBulkOrder({
      eventName: bulkEventName.trim(),
      customerName: bulkCustomerName.trim(),
      branchId: bulkBranchId,
      dueDate: bulkDueDate,
      productId: selectedBulkProduct.id,
      quantityKg: bulkQtyKg,
      advancePaidINR: bulkAdvanceINR,
    });
    if (createdId) {
      setLastBulkOrderId(createdId);
      setBulkEventName('');
      setBulkCustomerName('');
      setBulkQtyKg(25);
      setBulkAdvanceINR(8000);
    }
  };

  const branchLots = useMemo(
    () => deriveFinishedGoodsByBatch(state.ledger, state.todayDate, branchId),
    [state.ledger, state.todayDate, branchId]
  );

  const inStockProducts = useMemo(() => {
    const freshProductIds = new Set(
      branchLots.filter((l) => l.freshness !== 'EXPIRED' && l.quantityKg > 0).map((l) => l.productId)
    );
    return state.products.filter((p) => freshProductIds.has(p.id));
  }, [branchLots, state.products]);

  useEffect(() => {
    if (
      inStockProducts.length > 0 &&
      !inStockProducts.some((p) => p.id === scaleProductId)
    ) {
      setScaleProductId(inStockProducts[0].id);
    }
  }, [inStockProducts, scaleProductId]);

  const quickKgSku = inStockProducts[0]?.sku ?? state.products[0]?.sku ?? 'SW-GJ-08';
  const quickPcsSku =
    inStockProducts.find((p) => Boolean(p.pricePerPieceINR))?.sku ??
    inStockProducts[1]?.sku ??
    quickKgSku;

  const productCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const heroOrder = [
      'prod-kaju-katli',
      'prod-gulab-jamun',
      'prod-rasgulla',
      'prod-motichoor-ladoo',
      'prod-dehrori',
      'prod-palkova',
      'prod-rasmalai',
      'prod-khurma',
    ];
    return state.products
      .filter((prod) => {
        const catOk = categoryFilter === 'ALL' || prod.category === categoryFilter;
        const qOk =
          !q ||
          prod.name.toLowerCase().includes(q) ||
          prod.hindiName.toLowerCase().includes(q) ||
          prod.sku.toLowerCase().includes(q);
        return catOk && qOk;
      })
      .sort((a, b) => {
        if (categoryFilter !== 'ALL') return 0;
        const ia = heroOrder.indexOf(a.id);
        const ib = heroOrder.indexOf(b.id);
        const ra = ia === -1 ? 999 : ia;
        const rb = ib === -1 ? 999 : ib;
        return ra - rb;
      })
      .map((prod) => {
        const lots = branchLots.filter((l) => l.productId === prod.id);
        const freshLots = lots.filter((l) => l.freshness !== 'EXPIRED');
        const expiredLots = lots.filter((l) => l.freshness === 'EXPIRED');
        const availableKg = Math.round(freshLots.reduce((s, l) => s + l.quantityKg, 0) * 100) / 100;
        const expiredKg = Math.round(expiredLots.reduce((s, l) => s + l.quantityKg, 0) * 100) / 100;
        return {
          product: prod,
          freshLots,
          availableKg,
          expiredKg,
        };
      });
  }, [state.products, branchLots, searchQuery, categoryFilter]);

  const addToCart = (productId: string, saleUnit: SaleUnit, qty: number) => {
    const prod = state.products.find((p) => p.id === productId);
    if (!prod) return;
    const freshLots = branchLots.filter((l) => l.productId === productId && l.freshness !== 'EXPIRED');
    if (freshLots.length === 0) return;

    // FEFO: earliest non-expired lot first
    const lot = freshLots[0];

    setCart((prev) => {
      const existing = prev.find(
        (i) => i.productId === prod.id && i.batchId === lot.batchId && (i.saleUnit ?? 'kg') === saleUnit
      );
      const prevBilled = existing
        ? existing.saleUnit === 'pcs'
          ? existing.billedQty ?? 0
          : existing.quantityKg
        : 0;
      const desiredBilled = Math.round((prevBilled + qty) * 100) / 100;

      // Enforce batch available stock cap
      const piecesPerKg = prod.piecesPerKg ?? 24;
      const maxBilled =
        saleUnit === 'pcs' ? Math.max(1, Math.floor(lot.quantityKg * piecesPerKg)) : lot.quantityKg;
      const clampedBilled = Math.min(maxBilled, desiredBilled);
      if (clampedBilled <= 0) return prev;

      const priced = calculateLineItemPricing({
        saleUnit,
        qty: clampedBilled,
        pricePerKgINR: prod.sellingPricePerKg,
        pricePerPieceINR: prod.pricePerPieceINR,
        piecesPerKg,
        discountPct: discountInputPct,
        unitCostPerKgINR: lot.unitCostINR,
      });

      const nextLine: SaleLineItem = {
        productId: prod.id,
        productName: prod.name,
        batchId: lot.batchId,
        saleUnit: priced.saleUnit,
        billedQty: priced.billedQty,
        quantityKg: priced.quantityKg,
        unitPriceINR: priced.unitPriceINR,
        discountPct: discountInputPct,
        lineSubtotalINR: priced.lineSubtotalINR,
        lineCostINR: priced.lineCostINR,
      };

      if (existing) {
        return prev.map((i) =>
          i.productId === prod.id && i.batchId === lot.batchId && (i.saleUnit ?? 'kg') === saleUnit
            ? nextLine
            : i
        );
      }
      return [...prev, nextLine];
    });
    setLastInvoiceId(null);
  };

  const updateCartQty = (productId: string, batchId: string, saleUnit: SaleUnit, delta: number) => {
    const prod = state.products.find((p) => p.id === productId);
    const lot = branchLots.find((l) => l.productId === productId && l.batchId === batchId);
    if (!prod) return;
    const piecesPerKg = prod.piecesPerKg ?? 24;
    const maxBilled =
      saleUnit === 'pcs'
        ? Math.max(1, Math.floor((lot?.quantityKg ?? 99) * piecesPerKg))
        : lot?.quantityKg ?? 99;

    setCart((prev) =>
      prev
        .map((item) => {
          if (
            item.productId !== productId ||
            item.batchId !== batchId ||
            (item.saleUnit ?? 'kg') !== saleUnit
          ) {
            return item;
          }
          const currentBilled = saleUnit === 'pcs' ? item.billedQty ?? 0 : item.quantityKg;
          const nextBilled = Math.round(Math.min(maxBilled, currentBilled + delta) * 100) / 100;
          if (nextBilled <= 0) return null;

          const unitCostKg = lot?.unitCostINR ?? (item.quantityKg > 0 ? item.lineCostINR / item.quantityKg : 260);
          const priced = calculateLineItemPricing({
            saleUnit,
            qty: nextBilled,
            pricePerKgINR: prod.sellingPricePerKg,
            pricePerPieceINR: prod.pricePerPieceINR,
            piecesPerKg,
            discountPct: item.discountPct,
            unitCostPerKgINR: unitCostKg,
          });

          return {
            ...item,
            billedQty: priced.billedQty,
            quantityKg: priced.quantityKg,
            unitPriceINR: priced.unitPriceINR,
            lineSubtotalINR: priced.lineSubtotalINR,
            lineCostINR: priced.lineCostINR,
          };
        })
        .filter((i): i is SaleLineItem => i !== null)
    );
  };

  const applyDiscountChange = (pct: number) => {
    const clamped = Math.max(0, Math.min(25, pct));
    setDiscountInputPct(clamped);
    setPinError('');
    setCart((prev) =>
      prev.map((item) => {
        const billed = item.saleUnit === 'pcs' ? item.billedQty ?? 1 : item.quantityKg;
        const gross = Math.round(billed * item.unitPriceINR);
        const discAmt = Math.round(gross * (clamped / 100));
        return {
          ...item,
          discountPct: clamped,
          lineSubtotalINR: gross - discAmt,
        };
      })
    );
  };

  const grossSubtotal = Math.round(
    cart.reduce((s, i) => {
      const billed = i.saleUnit === 'pcs' ? i.billedQty ?? 1 : i.quantityKg;
      return s + billed * i.unitPriceINR;
    }, 0)
  );
  const totalDiscount = Math.round(
    cart.reduce((s, i) => {
      const billed = i.saleUnit === 'pcs' ? i.billedQty ?? 1 : i.quantityKg;
      return s + billed * i.unitPriceINR * (i.discountPct / 100);
    }, 0)
  );
  const taxCalc = useMemo(
    () =>
      calculateInvoiceTax({
        subtotalINR: grossSubtotal,
        discountINR: totalDiscount,
        taxScheme: state.taxScheme,
        compositionRatePct: state.compositionTaxRatePct,
      }),
    [grossSubtotal, totalDiscount, state.taxScheme, state.compositionTaxRatePct]
  );
  const gstAmount = taxCalc.gstINR;
  const grandTotal = taxCalc.totalPayableByCustomerINR;
  const needsManagerPin = discountInputPct > 10;

  const flashHardwareNotice = (kind: 'success' | 'error', text: string) => {
    setHardwareNotice({ kind, text });
    window.setTimeout(() => {
      setHardwareNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const handleProcessBarcode = (rawCode: string) => {
    const result = parseBarcodeScan(rawCode, state.products);
    if (!result.ok) {
      flashHardwareNotice('error', result.reason);
      return;
    }
    const freshLots = branchLots.filter(
      (l) => l.productId === result.product.id && l.freshness !== 'EXPIRED'
    );
    if (freshLots.length === 0) {
      flashHardwareNotice(
        'error',
        `Scanned ${result.product.name} (${result.product.sku}), but no fresh stock is available at this counter.`
      );
      return;
    }
    addToCart(result.product.id, result.saleUnit, result.quantity);
    const qtyLabel =
      result.saleUnit === 'pcs'
        ? `${result.quantity} pcs`
        : `${result.quantity} kg`;
    flashHardwareNotice(
      'success',
      `Scanned ${result.rawCode} → Added ${qtyLabel} ${result.product.name} (FEFO lot ${freshLots[0].batchId}).`
    );
    setBarcodeInput('');
  };

  const handleBarcodeRef = useRef(handleProcessBarcode);
  handleBarcodeRef.current = handleProcessBarcode;

  // Global USB / Bluetooth HID keyboard-wedge scanner capture when not typing in an input
  useEffect(() => {
    if (activeSubTab !== 'counter') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      const now = Date.now();
      if (now - wedgeLastKeyAtRef.current > 120) {
        wedgeBufferRef.current = '';
      }
      wedgeLastKeyAtRef.current = now;

      if (e.key === 'Enter') {
        if (wedgeBufferRef.current.length >= 4) {
          e.preventDefault();
          const code = wedgeBufferRef.current;
          wedgeBufferRef.current = '';
          handleBarcodeRef.current(code);
        }
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        wedgeBufferRef.current += e.key;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSubTab]);

  const handleAddWeighedSweet = () => {
    if (scale.netWeightKg <= 0) {
      flashHardwareNotice(
        'error',
        'Scale reads 0.000 kg. Place sweet box on weighing scale (or click Sim 520g) first.'
      );
      return;
    }
    const prod = state.products.find((p) => p.id === scaleProductId) ?? state.products[0];
    if (!prod) return;
    const freshLots = branchLots.filter(
      (l) => l.productId === prod.id && l.freshness !== 'EXPIRED'
    );
    if (freshLots.length === 0) {
      flashHardwareNotice(
        'error',
        `No fresh stock of ${prod.name} at this counter for weighed entry.`
      );
      return;
    }
    addToCart(prod.id, 'kg', scale.netWeightKg);
    flashHardwareNotice(
      'success',
      `Scale captured ${scale.netWeightKg.toFixed(3)} kg ${prod.name} → added to counter bill.`
    );
  };

  const buildInvoiceWhatsAppPayload = (invoice: SalesInvoice) => {
    const branch = state.branches.find((b) => b.id === invoice.branchId);
    const message = buildWhatsAppReceiptMessage({
      shopName: state.firmName || printer.settings.shopName,
      gstin: state.shopGstin || printer.settings.gstin,
      fssaiNo: state.fssaiNo || printer.settings.fssaiNo,
      upiVpa: state.upiVpa || printer.settings.upiVpa,
      branchName: branch?.name,
      invoice,
    });
    return {
      phone: invoice.customerPhone,
      message,
      url: buildWhatsAppUrl(invoice.customerPhone, message),
    };
  };

  const nextBillRefPreview = useMemo(
    () =>
      formatInvoiceId(
        state.invoicePrefix || 'NDS',
        state.nextInvoiceNumber || state.sales.length + 1,
        state.todayDate
      ),
    [state.invoicePrefix, state.nextInvoiceNumber, state.sales.length, state.todayDate]
  );

  const openInvoiceReceipt = (invoice: SalesInvoice) => {
    const branch = state.branches.find((b) => b.id === invoice.branchId);
    const wa = buildInvoiceWhatsAppPayload(invoice);
    onOpenThermalPreview({
      title: `${invoice.taxScheme === 'COMPOSITION_SCHEME' ? 'Bill of Supply' : 'GST Receipt'} · ${invoice.id}`,
      defaultPaperWidth:
        printer.settings.paperWidth === '50x30mm' ? '80mm' : printer.settings.paperWidth,
      buildForWidth: (w) =>
        buildGstReceiptDocument({
          invoice,
          branch,
          settings: printer.settings,
          paperWidth: w,
        }),
      whatsappShare: {
        phone: wa.phone,
        message: wa.message,
        label: 'WhatsApp Bill',
      },
    });
  };

  const openInvoiceKot = (invoice: SalesInvoice) => {
    const branch = state.branches.find((b) => b.id === invoice.branchId);
    onOpenThermalPreview({
      title: `Packing KOT · ${invoice.id}`,
      defaultPaperWidth: '58mm',
      buildForWidth: (w) =>
        buildKotPackingDocument({
          invoice,
          branch,
          settings: printer.settings,
          paperWidth: w,
        }),
    });
  };

  const handleSelectCreditCustomer = (custId: string) => {
    setSelectedCustomerId(custId);
    setUdhaarError('');
    const cust = state.customers.find((c) => c.id === custId);
    if (cust) {
      setCustomerName(cust.name);
      setCustomerPhone(cust.phone);
    }
  };

  const handleCheckout = () => {
    if (cart.length === 0) return;
    if (needsManagerPin && managerPin !== MANAGER_PIN) {
      setPinError('Discounts above 10% require Manager Authorization PIN (demo PIN: 4321).');
      return;
    }
    if (paymentMethod === 'UDHAAR' && !customerName.trim()) {
      setUdhaarError('Select an existing customer or enter Customer Name & Phone for Udhaar credit billing.');
      return;
    }
    setUdhaarError('');

    const branch = state.branches.find((b) => b.id === branchId);
    const deliveryExtra = channel === 'ONLINE_DELIVERY' ? Math.round(grandTotal * 0.14) : 18 * cart.length;
    const invId = onRecordSale({
      branchId,
      channel,
      customerId: selectedCustomerId || undefined,
      customerName: customerName || 'Walk-in Counter Customer',
      customerPhone,
      paymentMethod,
      taxScheme: state.taxScheme,
      cashier: branch?.manager ?? 'Counter Staff',
      deliveryAndPackagingExtraINR: deliveryExtra,
      items: cart,
    });

    if (printer.settings.autoPrintOnSale) {
      const now = new Date();
      const syntheticInvoice: SalesInvoice = {
        id: invId,
        timestamp: `${state.todayDate} ${String(now.getHours()).padStart(2, '0')}:${String(
          now.getMinutes()
        ).padStart(2, '0')}`,
        branchId,
        channel,
        customerId: selectedCustomerId || undefined,
        customerName: customerName.trim() || 'Walk-in Counter Customer',
        customerPhone: customerPhone.trim() || undefined,
        taxScheme: state.taxScheme,
        items: cart,
        subtotalINR: grossSubtotal,
        discountINR: totalDiscount,
        gstINR: gstAmount,
        deliveryAndPackagingExtraINR: deliveryExtra,
        totalINR: grandTotal,
        paidINR: paymentMethod === 'UDHAAR' ? 0 : grandTotal,
        udhaarDueINR: paymentMethod === 'UDHAAR' ? grandTotal : 0,
        paymentMethod,
        cashier: branch?.manager ?? 'Counter Staff',
      };
      openInvoiceReceipt(syntheticInvoice);
    }

    setLastInvoiceId(invId);
    setCart([]);
    setSelectedCustomerId('');
    setCustomerName('');
    setCustomerPhone('');
    setDiscountInputPct(0);
    setManagerPin('');
    setPinError('');
  };

  const lastInvoiceRecord = useMemo(
    () => (lastInvoiceId ? state.sales.find((s) => s.id === lastInvoiceId) ?? null : null),
    [lastInvoiceId, state.sales]
  );

  const newStorefrontCount = useMemo(
    () => state.storefrontOrders.filter((o) => o.status === 'NEW').length,
    [state.storefrontOrders]
  );

  return (
    <div className="space-y-6">
      {/* Sub-navigation & Branch Selector Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div
          className="inline-flex flex-wrap items-center p-1 rounded-lg border self-start"
          style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
        >
          {(
            [
              { id: 'counter', label: 'Billing Counter' },
              { id: 'invoices', label: `Invoices (${state.sales.length})` },
              { id: 'bulk', label: `Bulk & Weddings (${state.bulkOrders.length})` },
              {
                id: 'storefront',
                label: `Website Orders (${state.storefrontOrders.length}${newStorefrontCount > 0 ? ` · ${newStorefrontCount} new` : ''})`,
              },
              { id: 'printer', label: `Printer (${printer.settings.paperWidth})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              data-testid={`pos-tab-${tab.id}`}
              className="px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              style={
                activeSubTab === tab.id
                  ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                  : { color: 'var(--text-muted)' }
              }
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="pos-branch" className="text-xs font-semibold whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
            Active Counter
          </label>
          <select
            id="pos-branch"
            value={branchId}
            disabled={Boolean(lockedBranchId)}
            onChange={(e) => {
              setBranchId(e.target.value as BranchId);
              setCart([]);
            }}
            className="matrics-input rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-75"
          >
            {state.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {lockedBranchId && (
            <span
              className="inline-flex items-center gap-1 text-[11px] font-semibold"
              style={{ color: 'var(--accent-primary)' }}
            >
              <Lock className="w-3 h-3" />
              <span>Assigned Branch</span>
            </span>
          )}
        </div>
      </div>

      {activeSubTab === 'counter' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Hardware Input Bar + Sweet Product Grid with Kg + Piece Billing & Expiry Guard */}
          <div className="lg:col-span-7 min-w-0 space-y-4">
            {/* Barcode Scanner & Chrome Web Serial Weighing Scale Bar */}
            <div className="matrics-surface rounded-xl p-4 space-y-3 overflow-hidden">
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                {/* 1. USB / Bluetooth Barcode Scanner Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (barcodeInput.trim()) handleProcessBarcode(barcodeInput);
                  }}
                  className="p-3 rounded-lg border space-y-2 min-w-0"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface-muted)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <Barcode className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                      <span>Barcode / SKU Scanner</span>
                    </span>
                    <span className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                      USB / BT HID Ready
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <input
                      type="text"
                      value={barcodeInput}
                      onChange={(e) => setBarcodeInput(e.target.value)}
                      data-testid="pos-barcode-input"
                      placeholder="Scan SKU (SW-KK-09*0.5, SW-RG-10*6PCS)..."
                      className="matrics-input flex-1 min-w-0 rounded-lg px-2.5 py-1.5 text-xs font-mono-num"
                    />
                    <button
                      type="submit"
                      data-testid="pos-barcode-submit"
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold matrics-accent-btn shrink-0 cursor-pointer"
                    >
                      Scan
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    <span>Quick test:</span>
                    <button
                      type="button"
                      data-testid="pos-barcode-quick-kg"
                      onClick={() => handleProcessBarcode(`${quickKgSku}*0.5`)}
                      className="underline hover:opacity-80 font-mono-num cursor-pointer"
                    >
                      {quickKgSku}*0.5
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      data-testid="pos-barcode-quick-pcs"
                      onClick={() => handleProcessBarcode(`${quickPcsSku}*4PCS`)}
                      className="underline hover:opacity-80 font-mono-num cursor-pointer"
                    >
                      {quickPcsSku}*4PCS
                    </button>
                  </div>
                </form>

                {/* 2. Digital Weighing Scale (Chrome Web Serial) */}
                <div
                  className="p-3 rounded-lg border space-y-2 min-w-0"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface-muted)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <Scale className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                      <span>Weighing Scale</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label="Scale baud rate"
                        value={scale.baudRate}
                        onChange={(e) => scale.setBaudRate(Number(e.target.value))}
                        className="matrics-input rounded px-1.5 py-0.5 text-[10px] font-mono-num"
                      >
                        <option value={9600}>9600</option>
                        <option value={2400}>2400</option>
                        <option value={4800}>4800</option>
                        <option value={19200}>19200</option>
                      </select>
                      {scale.status === 'CONNECTED' ? (
                        <button
                          type="button"
                          onClick={() => void scale.disconnect()}
                          className="px-2 py-0.5 rounded border text-[10px] font-semibold text-red-600 border-red-500/40 cursor-pointer"
                        >
                          Disconnect
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void scale.connectSerial()}
                          data-testid="pos-scale-connect-btn"
                          className="px-2 py-0.5 rounded border text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                        >
                          <Usb className="w-3 h-3" />
                          <span>USB Scale</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      data-testid="pos-scale-readout"
                      className="px-2.5 py-1 rounded-md bg-stone-950 text-emerald-400 font-mono-num text-sm font-bold tracking-wider flex items-center gap-2 shrink-0"
                    >
                      <span>{scale.netWeightKg.toFixed(3)} kg</span>
                      <span className="text-[9px] uppercase opacity-75">
                        {scale.locked ? 'LOCKED' : scale.isStable ? 'STABLE' : 'WAIT'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={scale.tareZero}
                        className="px-2 py-1 rounded border text-[10px] font-semibold cursor-pointer"
                        style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                        title="Zero out empty box weight"
                      >
                        Tare
                      </button>
                      <button
                        type="button"
                        onClick={scale.toggleLock}
                        className="p-1 rounded border text-[10px] cursor-pointer"
                        style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                        title={scale.locked ? 'Unlock live reading' : 'Hold weight'}
                      >
                        {scale.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        data-testid="pos-scale-simulate-btn"
                        onClick={() => scale.simulateWeight(0.52)}
                        className="px-2 py-1 rounded border text-[10px] font-semibold cursor-pointer"
                        style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                        title="Simulate 520g serial weight frame"
                      >
                        Sim 520g
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 min-w-0">
                    <select
                      aria-label="Sweet on weighing scale"
                      value={scaleProductId}
                      onChange={(e) => setScaleProductId(e.target.value)}
                      className="matrics-input flex-1 min-w-0 rounded-lg px-2 py-1 text-[11px] font-semibold"
                    >
                      {state.products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatINR(p.sellingPricePerKg)}/kg)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      data-testid="pos-scale-add-btn"
                      disabled={scale.netWeightKg <= 0}
                      onClick={handleAddWeighedSweet}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold matrics-accent-btn disabled:opacity-40 shrink-0 cursor-pointer"
                    >
                      + Add {scale.netWeightKg > 0 ? `${scale.netWeightKg.toFixed(2)}kg` : 'Wt'}
                    </button>
                  </div>
                </div>
              </div>

              {(hardwareNotice || scale.errorMessage) && (
                <div
                  data-testid="pos-hardware-feedback"
                  role="status"
                  className={`px-3 py-2 rounded-lg text-xs flex items-center gap-2 border ${
                    hardwareNotice?.kind === 'success'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {hardwareNotice?.kind === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{hardwareNotice?.text || scale.errorMessage}</span>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-base">
                  Counter Catalog ({state.products.length} Sweets · Sell by Piece or Kg)
                </h2>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  FEFO auto-selection · Expired lots locked · Date: {state.todayDate}
                </span>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Rasgulla, Dehrori..."
                  className="matrics-input w-full rounded-lg pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
            </div>

            {/* Category Filter Row */}
            <div className="flex flex-wrap gap-1.5">
              {POS_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className="px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer"
                  style={
                    categoryFilter === cat.id
                      ? {
                          backgroundColor: 'var(--accent-primary)',
                          borderColor: 'var(--accent-primary)',
                          color: '#FFFFFF',
                        }
                      : { borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }
                  }
                >
                  {cat.id === 'ALL' ? `All (${state.products.length})` : cat.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {productCatalog.map(({ product, freshLots, availableKg, expiredKg }) => {
                const topLot = freshLots[0];
                const canSell = availableKg > 0;
                const piecePrice =
                  product.pricePerPieceINR ??
                  Math.round(product.sellingPricePerKg / (product.piecesPerKg ?? 24));
                return (
                  <div
                    key={product.id}
                    data-testid={`pos-card-${product.id}`}
                    className="matrics-surface rounded-xl overflow-hidden flex flex-col"
                  >
                    <div className="h-28 w-full relative overflow-hidden" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                      {product.imageUrl ? (
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                          <span className="font-display italic font-bold text-lg" style={{ color: 'var(--accent-primary)' }}>
                            {product.name}
                          </span>
                          <span className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            {product.hindiName}
                          </span>
                        </div>
                      )}
                      <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 to-transparent flex items-end justify-between px-3 pb-2 text-white">
                        <div className="min-w-0">
                          <div className="font-display font-bold text-sm truncate">{product.name}</div>
                          <div className="text-[10px] text-white/80 truncate">{product.hindiName}</div>
                        </div>
                        <div className="text-right shrink-0 ml-2">
                          <div className="font-mono-num text-xs font-bold">
                            {formatINR(piecePrice)}/pc
                          </div>
                          <div className="font-mono-num text-[10px] text-white/85">
                            {formatINR(product.sellingPricePerKg)}/kg
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="p-3.5 flex-1 flex flex-col justify-between space-y-2.5">
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span style={{ color: 'var(--text-muted)' }}>Fresh stock</span>
                          <span
                            className={`font-mono-num font-semibold ${
                              availableKg > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {availableKg} kg (~{Math.floor(availableKg * (product.piecesPerKg ?? 24))} pcs)
                          </span>
                        </div>
                        {topLot ? (
                          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            <span className="font-mono-num">{topLot.batchId}</span>
                            <span>Exp {topLot.expiryDate}</span>
                          </div>
                        ) : (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400">
                            No fresh batch in this branch — request transfer
                          </div>
                        )}
                        {expiredKg > 0 && (
                          <div className="flex items-center gap-1.5 text-[11px] text-red-600 dark:text-red-400">
                            <Lock className="w-3 h-3 shrink-0" />
                            <span>{expiredKg} kg expired lot locked</span>
                          </div>
                        )}
                      </div>

                      {/* Dual-Unit Quick Add: By Piece (pcs) & By Weight (kg) */}
                      <div className="grid grid-cols-4 gap-1.5 pt-1">
                        <button
                          type="button"
                          disabled={!canSell}
                          onClick={() => addToCart(product.id, 'pcs', 2)}
                          data-testid={`pos-add-2pc-${product.id}`}
                          className="py-1.5 px-1.5 rounded-lg text-[11px] font-semibold border transition-colors disabled:opacity-40 cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                        >
                          +2 pc
                        </button>
                        <button
                          type="button"
                          disabled={!canSell}
                          onClick={() => addToCart(product.id, 'pcs', 6)}
                          data-testid={`pos-add-6pc-${product.id}`}
                          className="py-1.5 px-1.5 rounded-lg text-[11px] font-semibold border transition-colors disabled:opacity-40 cursor-pointer"
                          style={{ borderColor: 'var(--accent-primary)', color: 'var(--accent-primary)' }}
                        >
                          +6 pc
                        </button>
                        <button
                          type="button"
                          disabled={!canSell}
                          onClick={() => addToCart(product.id, 'kg', 0.5)}
                          className="py-1.5 px-1.5 rounded-lg text-[11px] font-semibold border transition-colors disabled:opacity-40 cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                        >
                          +500g
                        </button>
                        <button
                          type="button"
                          disabled={!canSell}
                          onClick={() => addToCart(product.id, 'kg', 1)}
                          className="py-1.5 px-1.5 rounded-lg text-[11px] font-semibold matrics-accent-btn disabled:opacity-40 cursor-pointer"
                        >
                          +1 kg
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: POS Cart, GST/Composition Switch, Udhaar Credit & Billing */}
          <div className="lg:col-span-5 matrics-surface rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
                <h2 className="font-display font-bold text-base">
                  {state.taxScheme === 'COMPOSITION_SCHEME'
                    ? 'Bill of Supply (Composition)'
                    : 'Counter Tax Invoice (5% GST)'}
                </h2>
              </div>
              <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {state.taxScheme === 'COMPOSITION_SCHEME' ? 'Sec. 10 · 0% GST' : '5% GST · HSN 2106'}
              </span>
            </div>

            {/* GST vs Composition Scheme Quick Toggle */}
            <div
              className="p-2 rounded-lg border flex items-center justify-between gap-2 text-xs"
              style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
            >
              <span className="font-semibold pl-1">Billing Regime</span>
              <div className="inline-flex rounded-md border p-0.5" style={{ borderColor: 'var(--border-subtle)' }}>
                <button
                  type="button"
                  data-testid="pos-scheme-regular"
                  onClick={() => onSetTaxScheme('REGULAR_5_PCT', state.compositionTaxRatePct)}
                  className="px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer"
                  style={
                    state.taxScheme === 'REGULAR_5_PCT'
                      ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  Regular 5% GST
                </button>
                <button
                  type="button"
                  data-testid="pos-scheme-composition"
                  onClick={() => onSetTaxScheme('COMPOSITION_SCHEME', state.compositionTaxRatePct)}
                  className="px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer"
                  style={
                    state.taxScheme === 'COMPOSITION_SCHEME'
                      ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  Composition (0%)
                </button>
              </div>
            </div>

            {lastInvoiceId && (
              <div
                data-testid="pos-invoice-success"
                className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-2.5 text-xs"
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                      Bill {lastInvoiceId} recorded ({lastInvoiceRecord?.paymentMethod})
                    </div>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      {lastInvoiceRecord?.paymentMethod === 'UDHAAR'
                        ? 'Added to Customer Udhaar Dues Register & stock deducted.'
                        : 'Batch stock deducted & realized profitability updated.'}
                    </div>
                  </div>
                </div>
                {lastInvoiceRecord && (() => {
                  const wa = buildInvoiceWhatsAppPayload(lastInvoiceRecord);
                  return (
                    <div className="flex flex-wrap items-center gap-2 pl-6">
                      <button
                        type="button"
                        onClick={() => openInvoiceReceipt(lastInvoiceRecord)}
                        data-testid="pos-print-last-receipt"
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold matrics-accent-btn flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>
                          Print {lastInvoiceRecord.taxScheme === 'COMPOSITION_SCHEME' ? 'Bill of Supply' : 'Receipt'}
                        </span>
                      </button>
                      <a
                        href={wa.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="pos-whatsapp-receipt-link"
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WhatsApp Receipt</span>
                      </a>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(wa.message);
                            setCopiedReceiptId(lastInvoiceRecord.id);
                            window.setTimeout(() => setCopiedReceiptId(null), 2000);
                          } catch {
                            // ignore
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1 cursor-pointer"
                        style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                      >
                        {copiedReceiptId === lastInvoiceRecord.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedReceiptId === lastInvoiceRecord.id ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openInvoiceKot(lastInvoiceRecord)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 cursor-pointer"
                        style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                      >
                        <ClipboardList className="w-3.5 h-3.5" />
                        <span>KOT</span>
                      </button>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Channel, Payment (including UDHAAR) & Customer */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pos-channel" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Sales Channel
                </label>
                <select
                  id="pos-channel"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as SalesChannel)}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-medium"
                >
                  <option value="COUNTER">Walk-in Counter</option>
                  <option value="BULK_WEDDING">Bulk / Wedding Order</option>
                  <option value="ONLINE_DELIVERY">Online Delivery</option>
                </select>
              </div>
              <div>
                <label htmlFor="pos-payment" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Payment Mode
                </label>
                <select
                  id="pos-payment"
                  data-testid="pos-payment-select"
                  value={paymentMethod}
                  onChange={(e) => {
                    setPaymentMethod(e.target.value as PaymentMethod);
                    setUdhaarError('');
                  }}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="UPI">UPI Instant</option>
                  <option value="CASH">Counter Cash</option>
                  <option value="CARD">Card / POS</option>
                  <option value="BANK_TRANSFER">NEFT / Bank</option>
                  <option value="UDHAAR">Udhaar (Credit Khata)</option>
                </select>
              </div>
            </div>

            {paymentMethod === 'UDHAAR' && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-2 text-xs">
                <div className="font-semibold text-amber-800 dark:text-amber-300">
                  Udhaar (Credit) Account Selection
                </div>
                <select
                  aria-label="Select Udhaar customer"
                  data-testid="pos-udhaar-customer-select"
                  value={selectedCustomerId}
                  onChange={(e) => handleSelectCreditCustomer(e.target.value)}
                  className="matrics-input w-full rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="">-- Select Registered Khata Customer (or type below) --</option>
                  {state.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone}) · Current Due: {formatINR(c.udhaarBalanceINR ?? 0)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pos-customer" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Customer Name {paymentMethod === 'UDHAAR' ? '*' : ''}
                </label>
                <input
                  id="pos-customer"
                  type="text"
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    setUdhaarError('');
                  }}
                  placeholder={paymentMethod === 'UDHAAR' ? 'Required for Udhaar' : 'Walk-in Customer'}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="pos-phone" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Phone (Loyalty / Udhaar)
                </label>
                <input
                  id="pos-phone"
                  type="text"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+91 98..."
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs"
                />
              </div>
            </div>

            {udhaarError && (
              <div className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{udhaarError}</span>
              </div>
            )}

            {/* Cart Line Items */}
            <div className="space-y-2.5 min-h-[110px]">
              {cart.length === 0 ? (
                <div
                  className="rounded-lg p-6 text-center text-xs"
                  style={{ backgroundColor: 'var(--bg-surface-muted)', color: 'var(--text-muted)' }}
                >
                  Tap <strong>+2 pc / +6 pc</strong> or <strong>+500g / +1 kg</strong> on any sweet to build a bill.
                </div>
              ) : (
                cart.map((item) => {
                  const unit: SaleUnit = item.saleUnit ?? 'kg';
                  const billed = unit === 'pcs' ? item.billedQty ?? 1 : item.quantityKg;
                  const step = unit === 'pcs' ? 1 : 0.5;
                  return (
                    <div
                      key={`${item.productId}-${item.batchId}-${unit}`}
                      className="flex items-center justify-between gap-2 p-3 rounded-lg"
                      style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{item.productName}</div>
                        <div className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                          {item.batchId} · {formatINR(item.unitPriceINR)}/{unit === 'pcs' ? 'pc' : 'kg'}
                          {unit === 'pcs' ? ` (${item.quantityKg} kg eq.)` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Decrease ${item.productName}`}
                          onClick={() => updateCartQty(item.productId, item.batchId, unit, -step)}
                          className="w-6 h-6 rounded border text-xs font-bold cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          -
                        </button>
                        <span className="font-mono-num text-xs font-semibold w-14 text-center">
                          {billed} {unit}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase ${item.productName}`}
                          onClick={() => updateCartQty(item.productId, item.batchId, unit, step)}
                          className="w-6 h-6 rounded border text-xs font-bold cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          +
                        </button>
                        <span className="font-mono-num text-xs font-bold w-16 text-right">
                          {formatINR(item.lineSubtotalINR)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${item.productName}`}
                          onClick={() => updateCartQty(item.productId, item.batchId, unit, -billed)}
                          className="p-1 text-red-500 hover:opacity-80 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Discount Control Policy */}
            <div className="p-3 rounded-lg space-y-2" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="pos-discount" className="text-xs font-semibold">
                  Counter Discount % (Cap: 10%)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="pos-discount"
                    type="number"
                    min={0}
                    max={25}
                    value={discountInputPct}
                    onChange={(e) => applyDiscountChange(Number(e.target.value) || 0)}
                    className="matrics-input w-20 rounded px-2 py-1 text-xs font-mono-num text-right"
                  />
                  <span className="text-xs font-mono-num">%</span>
                </div>
              </div>
              {needsManagerPin && (
                <div className="space-y-1.5 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 font-semibold">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>Manager PIN required for &gt;10% (demo PIN: 4321)</span>
                  </div>
                  <input
                    type="password"
                    aria-label="Manager Authorization PIN"
                    value={managerPin}
                    onChange={(e) => {
                      setManagerPin(e.target.value);
                      setPinError('');
                    }}
                    placeholder="Enter Manager PIN (4321)"
                    className="matrics-input w-full rounded px-2.5 py-1.5 text-xs font-mono-num"
                  />
                </div>
              )}
              {pinError && (
                <div className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{pinError}</span>
                </div>
              )}
            </div>

            {/* Totals & Checkout */}
            <div className="space-y-1.5 text-xs pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Subtotal</span>
                <span className="font-mono-num">{formatINR(grossSubtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Discount ({discountInputPct}%)</span>
                <span className="font-mono-num text-amber-600 dark:text-amber-400">-{formatINR(totalDiscount)}</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>
                  {state.taxScheme === 'COMPOSITION_SCHEME'
                    ? 'Customer GST (Composition — 0%)'
                    : 'GST (5% CGST/SGST)'}
                </span>
                <span data-testid="pos-gst-amount" className="font-mono-num">
                  {formatINR(gstAmount)}
                </span>
              </div>
              {state.taxScheme === 'COMPOSITION_SCHEME' && (
                <div className="text-[11px] text-amber-700 dark:text-amber-400">
                  Bill of Supply: Composition dealer cannot collect GST (internal {state.compositionTaxRatePct}% turnover tax: {formatINR(taxCalc.internalCompositionTaxLiabilityINR)}).
                </div>
              )}
              <div className="flex justify-between text-base font-bold pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                <span>{paymentMethod === 'UDHAAR' ? 'Total Added to Udhaar Due' : 'Total Payable'}</span>
                <span data-testid="pos-grand-total" className="font-mono-num">
                  {formatINR(grandTotal)}
                </span>
              </div>
            </div>

            {/* Live Scannable UPI QR Code pre-filled with exact bill amount */}
            {paymentMethod === 'UPI' && cart.length > 0 && grandTotal > 0 && (
              <LiveUpiQrCard
                vpa={state.upiVpa || printer.settings.upiVpa}
                payeeName={state.firmName || printer.settings.shopName}
                amountINR={grandTotal}
                referenceLabel={nextBillRefPreview}
                compact
                onConfigureUpi={onNavigate ? () => onNavigate('settings') : undefined}
              />
            )}

            <button
              type="button"
              disabled={cart.length === 0}
              onClick={handleCheckout}
              data-testid="pos-checkout-btn"
              className="w-full py-3 rounded-xl text-sm font-semibold matrics-accent-btn disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Receipt className="w-4 h-4" />
              <span>
                {paymentMethod === 'UDHAAR'
                  ? `Post Udhaar Credit Bill (${formatINR(grandTotal)})`
                  : `Complete ${state.taxScheme === 'COMPOSITION_SCHEME' ? 'Bill of Supply' : 'GST Sale'} (${formatINR(grandTotal)})`}
              </span>
            </button>
          </div>
        </div>
      )}

      {activeSubTab === 'invoices' && (
        <div className="matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
            <div>
              <h2 className="font-display font-bold text-base">Sales Invoice &amp; Bill of Supply Register</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Tracks Regular 5% GST invoices, Composition 0% Bills of Supply, per-piece sales &amp; Udhaar bills
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-3 px-4 font-semibold">Bill ID</th>
                  <th className="py-3 px-3 font-semibold">Time</th>
                  <th className="py-3 px-3 font-semibold">Branch</th>
                  <th className="py-3 px-3 font-semibold">Customer &amp; Mode</th>
                  <th className="py-3 px-3 font-semibold">Items</th>
                  <th className="py-3 px-3 font-semibold">Tax Scheme</th>
                  <th className="py-3 px-3 font-semibold text-right">Total</th>
                  <th className="py-3 px-4 font-semibold text-right">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {state.sales.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-3 px-4 font-mono-num font-semibold">{inv.id}</td>
                    <td className="py-3 px-3 font-mono-num" style={{ color: 'var(--text-muted)' }}>
                      {inv.timestamp}
                    </td>
                    <td className="py-3 px-3">
                      {state.branches.find((b) => b.id === inv.branchId)?.code ?? inv.branchId}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold">{inv.customerName}</div>
                      <div className="text-[11px]" style={{ color: inv.paymentMethod === 'UDHAAR' ? '#d97706' : 'var(--text-muted)' }}>
                        {inv.paymentMethod}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      {inv.items
                        .map((it) =>
                          it.saleUnit === 'pcs'
                            ? `${it.productName} ${it.billedQty ?? 1}pc`
                            : `${it.productName} ${it.quantityKg}kg`
                        )
                        .join(', ')}
                    </td>
                    <td className="py-3 px-3 text-[11px] font-mono-num">
                      {inv.taxScheme === 'COMPOSITION_SCHEME' ? 'COMP (0%)' : 'GST 5%'}
                    </td>
                    <td className="py-3 px-3 font-mono-num font-bold text-right">
                      {formatINR(inv.totalINR)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <a
                          href={buildInvoiceWhatsAppPayload(inv).url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`invoice-wa-${inv.id}`}
                          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                          title="Send itemized receipt on WhatsApp"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>WA</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => openInvoiceReceipt(inv)}
                          className="px-2.5 py-1 rounded border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          <Printer className="w-3 h-3" />
                          <span>Receipt</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openInvoiceKot(inv)}
                          className="px-2 py-1 rounded border text-[11px] font-semibold cursor-pointer"
                          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                        >
                          KOT
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubTab === 'bulk' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 matrics-surface rounded-xl overflow-hidden">
            <div
              className="p-5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <h2 className="font-display font-bold text-base">
                  Wedding, Festival &amp; Corporate Bulk Orders
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Automatically factored into production scheduling &amp; raw material purchase plans
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs shrink-0">
                <div>
                  <div style={{ color: 'var(--text-muted)' }}>Active Pipeline</div>
                  <div className="font-mono-num font-bold text-sm">
                    {formatINR(bulkSummary.totalPipelineINR)}
                  </div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)' }}>Advance Held</div>
                  <div className="font-mono-num font-bold text-sm text-emerald-600 dark:text-emerald-400">
                    {formatINR(bulkSummary.totalAdvanceINR)}
                  </div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)' }}>Balance Due</div>
                  <div className="font-mono-num font-bold text-sm" style={{ color: 'var(--accent-primary)' }}>
                    {formatINR(bulkSummary.balanceReceivableINR)}
                  </div>
                </div>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-3 px-4 font-semibold">Order ID</th>
                    <th className="py-3 px-3 font-semibold">Event / Client</th>
                    <th className="py-3 px-3 font-semibold">Sweet &amp; Qty</th>
                    <th className="py-3 px-3 font-semibold">Due Date</th>
                    <th className="py-3 px-3 font-semibold text-right">Advance / Bal</th>
                    <th className="py-3 px-3 font-semibold text-right">Order Value</th>
                    <th className="py-3 px-4 font-semibold text-right">Workflow</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {state.bulkOrders.map((ord) => {
                    const balanceDue = Math.max(0, ord.totalValueINR - ord.advancePaidINR);
                    const branchCode = state.branches.find((b) => b.id === ord.branchId)?.code ?? ord.branchId;
                    return (
                      <tr key={ord.id}>
                        <td className="py-3 px-4 font-mono-num font-semibold whitespace-nowrap">
                          <div>{ord.id}</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {branchCode}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold">{ord.eventName}</div>
                          <div style={{ color: 'var(--text-muted)' }}>{ord.customerName}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium">{ord.productName}</div>
                          <div className="font-mono-num font-semibold" style={{ color: 'var(--text-muted)' }}>
                            {ord.quantityKg} kg
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono-num whitespace-nowrap">{ord.dueDate}</td>
                        <td className="py-3 px-3 font-mono-num text-right whitespace-nowrap">
                          <div className="text-emerald-600 dark:text-emerald-400">
                            {formatINR(ord.advancePaidINR)}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Bal {formatINR(balanceDue)}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono-num text-right font-bold whitespace-nowrap">
                          {formatINR(ord.totalValueINR)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={buildWhatsAppUrl(
                                undefined,
                                buildWhatsAppBulkOrderAlert({
                                  shopName: state.firmName || printer.settings.shopName,
                                  order: ord,
                                  branchName: state.branches.find((b) => b.id === ord.branchId)?.name,
                                })
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                              title="Send WhatsApp order alert"
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>Alert</span>
                            </a>
                            {ord.status === 'CONFIRMED' && (
                              <button
                                type="button"
                                onClick={() => onUpdateBulkOrderStatus(ord.id, 'IN_PRODUCTION')}
                                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold matrics-accent-btn cursor-pointer"
                              >
                                Start Production
                              </button>
                            )}
                            {ord.status === 'IN_PRODUCTION' && (
                              <button
                                type="button"
                                onClick={() => onUpdateBulkOrderStatus(ord.id, 'DELIVERED')}
                                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border text-emerald-700 dark:text-emerald-300 border-emerald-500/40 bg-emerald-500/10 cursor-pointer"
                              >
                                Mark Delivered
                              </button>
                            )}
                            {ord.status === 'DELIVERED' && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Delivered</span>
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleBulkOrderSubmit} className="lg:col-span-4 matrics-surface rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <CalendarClock className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
              <h3 className="font-display font-bold text-base">Book Wedding / Festival Order</h3>
            </div>

            {lastBulkOrderId && (
              <div
                role="status"
                className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Bulk order {lastBulkOrderId} booked and synced to production queue.</span>
              </div>
            )}

            <div>
              <label htmlFor="bulk-event" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Event / Occasion
              </label>
              <input
                id="bulk-event"
                type="text"
                required
                value={bulkEventName}
                onChange={(e) => setBulkEventName(e.target.value)}
                placeholder="e.g., Sharma Wedding Bhaji Boxes"
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="bulk-customer" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Customer / Family
                </label>
                <input
                  id="bulk-customer"
                  type="text"
                  required
                  value={bulkCustomerName}
                  onChange={(e) => setBulkCustomerName(e.target.value)}
                  placeholder="Client name"
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="bulk-branch" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Delivery Branch
                </label>
                <select
                  id="bulk-branch"
                  value={bulkBranchId}
                  onChange={(e) => setBulkBranchId(e.target.value as BranchId)}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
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
              <label htmlFor="bulk-product" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Sweet SKU
              </label>
              <select
                id="bulk-product"
                value={bulkProductId}
                onChange={(e) => setBulkProductId(e.target.value)}
                className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
              >
                {state.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatINR(p.sellingPricePerKg)}/kg)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="bulk-qty" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Quantity (kg)
                </label>
                <input
                  id="bulk-qty"
                  type="number"
                  min={1}
                  step="0.5"
                  required
                  value={bulkQtyKg}
                  onChange={(e) => setBulkQtyKg(Number(e.target.value) || 0)}
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="bulk-due" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Delivery Due Date
                </label>
                <input
                  id="bulk-due"
                  type="date"
                  required
                  value={bulkDueDate}
                  onChange={(e) => setBulkDueDate(e.target.value)}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-mono-num"
                />
              </div>
            </div>

            <div>
              <label htmlFor="bulk-advance" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Advance Received (₹)
              </label>
              <input
                id="bulk-advance"
                type="number"
                min={0}
                max={bulkEstimatedTotalINR || 9999999}
                value={bulkAdvanceINR}
                onChange={(e) => setBulkAdvanceINR(Number(e.target.value) || 0)}
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
              />
            </div>

            <div className="p-3.5 rounded-lg space-y-1.5 text-xs" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Estimated Order Value</span>
                <span className="font-mono-num font-bold">{formatINR(bulkEstimatedTotalINR)}</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Balance Due on Delivery</span>
                <span className="font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
                  {formatINR(bulkBalanceDueINR)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Book Bulk Order</span>
            </button>
          </form>
        </div>
      )}

      {activeSubTab === 'storefront' && (
        <div className="matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2.5">
              <Globe className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
              <div>
                <h2 className="font-display font-bold text-base">
                  Customer Website Orders, Gift Boxes &amp; Wedding Enquiries
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Incoming orders submitted from the public Customer Website
                </p>
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-3 px-4 font-semibold">Ref &amp; Type</th>
                  <th className="py-3 px-3 font-semibold">Customer</th>
                  <th className="py-3 px-3 font-semibold">Items / Enquiry Details</th>
                  <th className="py-3 px-3 font-semibold">Pickup Date &amp; Branch</th>
                  <th className="py-3 px-3 font-semibold text-right">Value &amp; Advance</th>
                  <th className="py-3 px-4 font-semibold text-right">Status Action</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {state.storefrontOrders.map((ord) => {
                  const hasAdvance = (ord.advanceAmountINR ?? 0) > 0;
                  const payStatus = ord.paymentStatus ?? 'UNPAID';
                  return (
                  <tr key={ord.id}>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono-num font-bold">{ord.orderCode}</div>
                      <div className="text-[11px]" style={{ color: 'var(--accent-primary)' }}>
                        {ord.type.replace('_', ' ')}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold">{ord.customerName}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {ord.customerPhone}
                      </div>
                    </td>
                    <td className="py-3 px-3 max-w-xs">
                      <div className="font-medium">{ord.itemsSummary}</div>
                      {ord.guestCount && (
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          Guests: {ord.guestCount}
                        </div>
                      )}
                      {ord.note && (
                        <div className="text-[11px] italic" style={{ color: 'var(--text-muted)' }}>
                          {ord.note}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-mono-num">{ord.deliveryDate}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {state.branches.find((b) => b.id === ord.branchId)?.code ?? ord.branchId}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="font-mono-num font-bold">{formatINR(ord.estimatedTotalINR)}</div>
                      {hasAdvance ? (
                        <div className="mt-1 space-y-0.5">
                          <div className="text-[11px] font-mono-num font-semibold" style={{ color: 'var(--accent-primary)' }}>
                            Adv: {formatINR(ord.advanceAmountINR ?? 0)}
                            {ord.advancePercent ? ` (${ord.advancePercent}%)` : ''}
                          </div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {ord.paymentMode === 'RAZORPAY_ADVANCE'
                              ? 'Razorpay Link'
                              : ord.paymentMode === 'UPI_ADVANCE'
                                ? 'UPI QR'
                                : 'Pay on Pickup'}
                            {ord.paymentUtr ? ` · UTR ${ord.paymentUtr}` : ''}
                          </div>
                          <div>
                            <span
                              className={`inline-block text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                payStatus === 'ADVANCE_VERIFIED' || payStatus === 'PAID'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : payStatus === 'ADVANCE_SUBMITTED'
                                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                    : 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'
                              }`}
                            >
                              {payStatus.replace('_', ' ')}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          Pay on Pickup
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {onUpdateStorefrontOrderPaymentStatus &&
                          hasAdvance &&
                          payStatus === 'ADVANCE_SUBMITTED' && (
                            <button
                              type="button"
                              data-testid={`verify-advance-${ord.id}`}
                              onClick={() =>
                                onUpdateStorefrontOrderPaymentStatus(ord.id, 'ADVANCE_VERIFIED')
                              }
                              className="px-2 py-1 rounded text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Verify Advance</span>
                            </button>
                          )}
                        <a
                          href={buildWhatsAppUrl(
                            ord.customerPhone,
                            buildWhatsAppStorefrontOrderAlert({
                              shopName: state.firmName || printer.settings.shopName,
                              order: ord,
                              branchName: state.branches.find((b) => b.id === ord.branchId)?.name,
                              upiVpa: state.upiVpa || printer.settings.upiVpa,
                            })
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`storefront-wa-${ord.id}`}
                          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                          title="Send WhatsApp status update to customer"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>WhatsApp</span>
                        </a>
                        {ord.status === 'NEW' && (
                          <button
                            type="button"
                            onClick={() => onUpdateStorefrontOrderStatus(ord.id, 'CONFIRMED')}
                            className="px-2.5 py-1 rounded text-[11px] font-semibold matrics-accent-btn cursor-pointer"
                          >
                            Confirm
                          </button>
                        )}
                        {ord.status === 'CONFIRMED' && (
                          <button
                            type="button"
                            onClick={() => onUpdateStorefrontOrderStatus(ord.id, 'DISPATCHED')}
                            className="px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer"
                            style={{ borderColor: 'var(--border-strong)' }}
                          >
                            Mark Dispatched
                          </button>
                        )}
                        {ord.status === 'DISPATCHED' && (
                          <button
                            type="button"
                            onClick={() => onUpdateStorefrontOrderStatus(ord.id, 'COMPLETED')}
                            className="px-2.5 py-1 rounded text-[11px] font-semibold bg-emerald-600 text-white cursor-pointer"
                          >
                            Complete
                          </button>
                        )}
                        {ord.status === 'COMPLETED' && (
                          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            Completed
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubTab === 'printer' && (
        <ThermalPrinterHub
          state={state}
          printer={printer}
          onOpenPreview={onOpenThermalPreview}
        />
      )}
    </div>
  );
}
