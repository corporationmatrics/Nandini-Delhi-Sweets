import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Lock,
  Plus,
  Printer,
  Receipt,
  ShieldAlert,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { deriveFinishedGoodsByBatch, formatINR } from '../engine/ledger';
import {
  buildGstReceiptDocument,
  buildKotPackingDocument,
} from '../engine/thermalPrinter';
import type {
  BranchId,
  BulkOrder,
  BusinessState,
  PaymentMethod,
  SaleLineItem,
  SalesChannel,
  SalesInvoice,
} from '../engine/types';
import type { ThermalPrinterController } from '../hooks/useThermalPrinter';
import { ThermalPrinterHub } from './ThermalPrinterHub';
import type { ThermalPrintRequest } from './ThermalPrinterModal';

interface SalesPosViewProps {
  state: BusinessState;
  onRecordSale: (params: {
    branchId: BranchId;
    channel: SalesChannel;
    customerName: string;
    customerPhone?: string;
    paymentMethod: PaymentMethod;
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
  printer: ThermalPrinterController;
  onOpenThermalPreview: (req: ThermalPrintRequest) => void;
}

const MANAGER_PIN = '4321';

export function SalesPosView({
  state,
  onRecordSale,
  onAddBulkOrder,
  onUpdateBulkOrderStatus,
  printer,
  onOpenThermalPreview,
}: SalesPosViewProps) {
  const [branchId, setBranchId] = useState<BranchId>('BRANCH_A');
  const [channel, setChannel] = useState<SalesChannel>('COUNTER');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [cart, setCart] = useState<SaleLineItem[]>([]);
  const [discountInputPct, setDiscountInputPct] = useState(0);
  const [managerPin, setManagerPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [lastInvoiceId, setLastInvoiceId] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'counter' | 'invoices' | 'bulk' | 'printer'>('counter');

  // Bulk & Wedding booking form state
  const [bulkEventName, setBulkEventName] = useState('');
  const [bulkCustomerName, setBulkCustomerName] = useState('');
  const [bulkBranchId, setBulkBranchId] = useState<BranchId>('MAIN');
  const [bulkProductId, setBulkProductId] = useState(state.products[0]?.id ?? 'prod-kaju-katli');
  const [bulkQtyKg, setBulkQtyKg] = useState(25);
  const [bulkDueDate, setBulkDueDate] = useState('2026-12-03');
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

  const productCatalog = useMemo(() => {
    return state.products.map((prod) => {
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
  }, [state.products, branchLots]);

  const addToCart = (productId: string, qtyKg = 1) => {
    const entry = productCatalog.find((p) => p.product.id === productId);
    if (!entry || entry.freshLots.length === 0) return;
    // FIFO by earliest non-expired batch
    const lot = entry.freshLots[0];
    const prod = entry.product;

    setCart((prev) => {
      const existing = prev.find((i) => i.productId === prod.id && i.batchId === lot.batchId);
      const nextQty = Math.min(lot.quantityKg, (existing?.quantityKg ?? 0) + qtyKg);
      if (nextQty <= 0) return prev;

      const disc = discountInputPct;
      const lineSubtotalINR = Math.round(nextQty * prod.sellingPricePerKg * (1 - disc / 100));
      const lineCostINR = Math.round(nextQty * lot.unitCostINR);

      if (existing) {
        return prev.map((i) =>
          i.productId === prod.id && i.batchId === lot.batchId
            ? { ...i, quantityKg: Math.round(nextQty * 100) / 100, discountPct: disc, lineSubtotalINR, lineCostINR }
            : i
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          productName: prod.name,
          batchId: lot.batchId,
          quantityKg: Math.round(nextQty * 100) / 100,
          unitPriceINR: prod.sellingPricePerKg,
          discountPct: disc,
          lineSubtotalINR,
          lineCostINR,
        },
      ];
    });
    setLastInvoiceId(null);
  };

  const updateCartQty = (productId: string, batchId: string, delta: number) => {
    const lot = branchLots.find((l) => l.productId === productId && l.batchId === batchId);
    const maxKg = lot?.quantityKg ?? 99;
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId || item.batchId !== batchId) return item;
          const nextQty = Math.round(Math.min(maxKg, item.quantityKg + delta) * 100) / 100;
          if (nextQty <= 0) return null;
          const lineSubtotalINR = Math.round(
            nextQty * item.unitPriceINR * (1 - item.discountPct / 100)
          );
          const unitCost = lot?.unitCostINR ?? item.lineCostINR / item.quantityKg;
          return {
            ...item,
            quantityKg: nextQty,
            lineSubtotalINR,
            lineCostINR: Math.round(nextQty * unitCost),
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
      prev.map((item) => ({
        ...item,
        discountPct: clamped,
        lineSubtotalINR: Math.round(item.quantityKg * item.unitPriceINR * (1 - clamped / 100)),
      }))
    );
  };

  const grossSubtotal = Math.round(cart.reduce((s, i) => s + i.quantityKg * i.unitPriceINR, 0));
  const totalDiscount = Math.round(
    cart.reduce((s, i) => s + i.quantityKg * i.unitPriceINR * (i.discountPct / 100), 0)
  );
  const taxableAmount = grossSubtotal - totalDiscount;
  const gstAmount = Math.round(taxableAmount * 0.05);
  const grandTotal = taxableAmount + gstAmount;
  const needsManagerPin = discountInputPct > 10;

  const openInvoiceReceipt = (invoice: SalesInvoice) => {
    const branch = state.branches.find((b) => b.id === invoice.branchId);
    onOpenThermalPreview({
      title: `GST Receipt · ${invoice.id}`,
      defaultPaperWidth:
        printer.settings.paperWidth === '50x30mm' ? '80mm' : printer.settings.paperWidth,
      buildForWidth: (w) =>
        buildGstReceiptDocument({
          invoice,
          branch,
          settings: printer.settings,
          paperWidth: w,
        }),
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

  const handleCheckout = () => {
    if (cart.length === 0) return;
    if (needsManagerPin && managerPin !== MANAGER_PIN) {
      setPinError('Discounts above 10% require Manager Authorization PIN (demo PIN: 4321).');
      return;
    }
    const branch = state.branches.find((b) => b.id === branchId);
    const deliveryExtra = channel === 'ONLINE_DELIVERY' ? Math.round(grandTotal * 0.14) : 18 * cart.length;
    const invId = onRecordSale({
      branchId,
      channel,
      customerName: customerName || 'Walk-in Counter Customer',
      customerPhone,
      paymentMethod,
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
        customerName: customerName.trim() || 'Walk-in Counter Customer',
        customerPhone: customerPhone.trim() || undefined,
        items: cart,
        subtotalINR: grossSubtotal,
        discountINR: totalDiscount,
        gstINR: gstAmount,
        deliveryAndPackagingExtraINR: deliveryExtra,
        totalINR: grandTotal,
        paymentMethod,
        cashier: branch?.manager ?? 'Counter Staff',
      };
      openInvoiceReceipt(syntheticInvoice);
    }

    setLastInvoiceId(invId);
    setCart([]);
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
              { id: 'invoices', label: `GST Invoices (${state.sales.length})` },
              { id: 'bulk', label: `Bulk & Weddings (${state.bulkOrders.length})` },
              { id: 'printer', label: `Thermal Printer (${printer.settings.paperWidth})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className="px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap"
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
            onChange={(e) => {
              setBranchId(e.target.value as BranchId);
              setCart([]);
            }}
            className="matrics-input rounded-lg px-3 py-2 text-xs font-semibold"
          >
            {state.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {activeSubTab === 'counter' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Product Grid with Real Batch Stock & Expiry Guard */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">
                Available Fresh Batches (FEFO Auto-Selection)
              </h2>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Expired lots are automatically locked from billing
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {productCatalog.map(({ product, freshLots, availableKg, expiredKg }) => {
                const topLot = freshLots[0];
                const canSell = availableKg > 0;
                return (
                  <div
                    key={product.id}
                    className="matrics-surface rounded-xl overflow-hidden flex flex-col"
                  >
                    <div className="h-32 w-full relative overflow-hidden" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                      {product.imageUrl ? (
                        <img
                          src={product.imageUrl}
                          alt={product.name}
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
                      <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 to-transparent flex items-end justify-between px-3.5 pb-2 text-white">
                        <span className="font-display font-bold text-sm">{product.name}</span>
                        <span className="font-mono-num text-sm font-bold">
                          {formatINR(product.sellingPricePerKg)}/kg
                        </span>
                      </div>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span style={{ color: 'var(--text-muted)' }}>Fresh stock at counter</span>
                          <span
                            className={`font-mono-num font-semibold ${
                              availableKg > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {availableKg} kg
                          </span>
                        </div>
                        {topLot ? (
                          <div className="flex items-center justify-between" style={{ color: 'var(--text-secondary)' }}>
                            <span className="font-mono-num">{topLot.batchId}</span>
                            <span>Exp {topLot.expiryDate}</span>
                          </div>
                        ) : (
                          <div className="text-amber-600 dark:text-amber-400">
                            No fresh batch in this branch — request transfer
                          </div>
                        )}
                        {expiredKg > 0 && (
                          <div className="flex items-center gap-1.5 text-red-600 dark:text-red-400 pt-1">
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                            <span>{expiredKg} kg expired lot locked from POS</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={!canSell}
                          onClick={() => addToCart(product.id, 0.5)}
                          className="flex-1 py-2 px-3 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-40"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                        >
                          + 500 g
                        </button>
                        <button
                          type="button"
                          disabled={!canSell}
                          onClick={() => addToCart(product.id, 1)}
                          className="flex-1 py-2 px-3 rounded-lg text-xs font-semibold matrics-accent-btn disabled:opacity-40 flex items-center justify-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add 1 kg</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: POS Cart, Discount Control & GST Billing */}
          <div className="lg:col-span-5 matrics-surface rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
                <h2 className="font-display font-bold text-base">Counter Bill & GST Invoice</h2>
              </div>
              <span className="font-mono-num text-xs" style={{ color: 'var(--text-muted)' }}>
                GST 5% · HSN 2106
              </span>
            </div>

            {lastInvoiceId && (
              <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-2.5 text-xs">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                      Invoice {lastInvoiceId} recorded in Central Ledger
                    </div>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      Batch stock deducted & realized profitability updated immediately.
                    </div>
                  </div>
                </div>
                {lastInvoiceRecord && (
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <button
                      type="button"
                      onClick={() => openInvoiceReceipt(lastInvoiceRecord)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold matrics-accent-btn flex items-center gap-1.5"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print Receipt ({printer.settings.paperWidth === '50x30mm' ? '80mm' : printer.settings.paperWidth})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openInvoiceKot(lastInvoiceRecord)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5"
                      style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                    >
                      <ClipboardList className="w-3.5 h-3.5" />
                      <span>Print KOT Slip</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Channel & Customer */}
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
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-medium"
                >
                  <option value="UPI">UPI Instant</option>
                  <option value="CASH">Counter Cash</option>
                  <option value="CARD">Card / POS</option>
                  <option value="BANK_TRANSFER">NEFT / Bank</option>
                </select>
              </div>
              <div>
                <label htmlFor="pos-customer" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Customer Name
                </label>
                <input
                  id="pos-customer"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Walk-in Customer"
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="pos-phone" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Phone (Loyalty)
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

            {/* Cart Line Items */}
            <div className="space-y-2.5 min-h-[120px]">
              {cart.length === 0 ? (
                <div
                  className="rounded-lg p-6 text-center text-xs"
                  style={{ backgroundColor: 'var(--bg-surface-muted)', color: 'var(--text-muted)' }}
                >
                  Select fresh sweet batches from the left catalog to start a GST bill.
                </div>
              ) : (
                cart.map((item) => (
                  <div
                    key={`${item.productId}-${item.batchId}`}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg"
                    style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{item.productName}</div>
                      <div className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                        {item.batchId} · {formatINR(item.unitPriceINR)}/kg
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        aria-label={`Decrease ${item.productName} quantity`}
                        onClick={() => updateCartQty(item.productId, item.batchId, -0.5)}
                        className="w-7 h-7 rounded border text-xs font-bold"
                        style={{ borderColor: 'var(--border-strong)' }}
                      >
                        -
                      </button>
                      <span className="font-mono-num text-xs font-semibold w-12 text-center">
                        {item.quantityKg} kg
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${item.productName} quantity`}
                        onClick={() => updateCartQty(item.productId, item.batchId, 0.5)}
                        className="w-7 h-7 rounded border text-xs font-bold"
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
                        onClick={() => updateCartQty(item.productId, item.batchId, -item.quantityKg)}
                        className="p-1 text-red-500 hover:opacity-80"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Discount Control Policy */}
            <div className="p-3.5 rounded-lg space-y-2.5" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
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
                    <span>Unauthorized discount guard active (&gt;10% requires PIN 4321)</span>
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
            <div className="space-y-2 text-xs pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Subtotal</span>
                <span className="font-mono-num">{formatINR(grossSubtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Discount ({discountInputPct}%)</span>
                <span className="font-mono-num text-amber-600 dark:text-amber-400">-{formatINR(totalDiscount)}</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>GST (5% CGST/SGST)</span>
                <span className="font-mono-num">{formatINR(gstAmount)}</span>
              </div>
              <div className="flex justify-between text-base font-bold pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                <span>Total Payable</span>
                <span className="font-mono-num">{formatINR(grandTotal)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={printer.settings.autoPrintOnSale}
                  onChange={(e) => printer.updateSettings({ autoPrintOnSale: e.target.checked })}
                />
                <span>Auto-open thermal receipt ({printer.settings.paperWidth}) on checkout</span>
              </label>
              <button
                type="button"
                onClick={() => setActiveSubTab('printer')}
                className="font-semibold underline underline-offset-2"
                style={{ color: 'var(--accent-primary)' }}
              >
                Printer Setup
              </button>
            </div>

            <button
              type="button"
              disabled={cart.length === 0}
              onClick={handleCheckout}
              className="w-full py-3 rounded-xl text-sm font-semibold matrics-accent-btn disabled:opacity-40 flex items-center justify-center gap-2"
            >
              <Receipt className="w-4 h-4" />
              <span>Complete Sale & Deduct Batch Stock</span>
            </button>
          </div>
        </div>
      )}

      {activeSubTab === 'invoices' && (
        <div className="matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
            <div>
              <h2 className="font-display font-bold text-base">Sales Invoice Register</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Every invoice is linked to originating production batch IDs
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-3 px-4 font-semibold">Invoice ID</th>
                  <th className="py-3 px-4 font-semibold">Time</th>
                  <th className="py-3 px-4 font-semibold">Branch</th>
                  <th className="py-3 px-4 font-semibold">Channel</th>
                  <th className="py-3 px-4 font-semibold">Items & Batch</th>
                  <th className="py-3 px-4 font-semibold">Payment</th>
                  <th className="py-3 px-4 font-semibold text-right">Discount</th>
                  <th className="py-3 px-4 font-semibold text-right">Total (incl. GST)</th>
                  <th className="py-3 px-4 font-semibold text-right">Thermal Print</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {state.sales.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-3 px-4 font-mono-num font-semibold">{inv.id}</td>
                    <td className="py-3 px-4 font-mono-num" style={{ color: 'var(--text-muted)' }}>{inv.timestamp}</td>
                    <td className="py-3 px-4">
                      {state.branches.find((b) => b.id === inv.branchId)?.code}
                    </td>
                    <td className="py-3 px-4">{inv.channel.replace('_', ' ')}</td>
                    <td className="py-3 px-4">
                      {inv.items.map((it) => `${it.productName} ${it.quantityKg}kg (${it.batchId})`).join(', ')}
                    </td>
                    <td className="py-3 px-4 font-medium">{inv.paymentMethod}</td>
                    <td className="py-3 px-4 font-mono-num text-right text-amber-600 dark:text-amber-400">
                      {formatINR(inv.discountINR)}
                    </td>
                    <td className="py-3 px-4 font-mono-num font-bold text-right">
                      {formatINR(inv.totalINR)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Print receipt for ${inv.id}`}
                          onClick={() => openInvoiceReceipt(inv)}
                          className="px-2.5 py-1 rounded border text-[11px] font-semibold inline-flex items-center gap-1"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          <Printer className="w-3 h-3" />
                          <span>Receipt</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Print KOT for ${inv.id}`}
                          onClick={() => openInvoiceKot(inv)}
                          className="px-2 py-1 rounded border text-[11px] font-semibold"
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
          {/* Left: Active & Delivered Bulk Orders Table */}
          <div className="lg:col-span-8 matrics-surface rounded-xl overflow-hidden">
            <div
              className="p-5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <h2 className="font-display font-bold text-base">
                  Wedding, Festival & Corporate Bulk Orders
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Automatically factored into production scheduling & raw material purchase plans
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
                    <th className="py-3 px-3 font-semibold">Sweet & Qty</th>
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
                          {ord.status === 'CONFIRMED' && (
                            <button
                              type="button"
                              onClick={() => onUpdateBulkOrderStatus(ord.id, 'IN_PRODUCTION')}
                              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold matrics-accent-btn"
                            >
                              Start Production
                            </button>
                          )}
                          {ord.status === 'IN_PRODUCTION' && (
                            <button
                              type="button"
                              onClick={() => onUpdateBulkOrderStatus(ord.id, 'DELIVERED')}
                              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border text-emerald-700 dark:text-emerald-300 border-emerald-500/40 bg-emerald-500/10"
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
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right: Book New Festival / Wedding Bulk Order Form */}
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

            <div
              className="p-3.5 rounded-lg space-y-1.5 text-xs"
              style={{ backgroundColor: 'var(--bg-surface-muted)' }}
            >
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
              className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Book Bulk Order</span>
            </button>
          </form>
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
