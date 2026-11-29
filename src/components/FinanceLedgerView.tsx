import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  Calculator,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Landmark,
  PlusCircle,
  Printer,
  Search,
  Users,
} from 'lucide-react';
import {
  buildShiftZReportThermalDoc,
  calculateShiftReconciliation,
  computeExpectedBranchShiftTotals,
  generateExpensesCsv,
  generateGstr1SalesCsv,
  generatePurchaseGrnCsv,
  generateStockLedgerCsv,
} from '../engine/accountingExport';
import { formatINR } from '../engine/ledger';
import type {
  BranchId,
  BusinessState,
  ExpenseRecord,
  PaymentMethod,
  ShiftClosingLabel,
  ShiftClosingRecord,
  StockMovementType,
} from '../engine/types';
import type { ThermalPrinterController } from '../hooks/useThermalPrinter';
import type { ThermalPrintRequest } from './ThermalPrinterModal';

interface FinanceLedgerViewProps {
  state: BusinessState;
  onAddExpense: (expense: Omit<ExpenseRecord, 'id'>) => void;
  onRecordShiftClosing: (params: {
    branchId: BranchId;
    dateFilter: string | 'ALL';
    shiftLabel: ShiftClosingLabel;
    closedBy: string;
    openingCashFloatINR: number;
    countedCashINR: number;
    countedUpiINR: number;
    countedCardINR: number;
    notes?: string;
  }) => ShiftClosingRecord;
  printer: ThermalPrinterController;
  onOpenThermalPreview: (req: ThermalPrintRequest) => void;
}

function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function FinanceLedgerView({
  state,
  onAddExpense,
  onRecordShiftClosing,
  printer,
  onOpenThermalPreview,
}: FinanceLedgerViewProps) {
  const [activeTab, setActiveTab] = useState<'ledger' | 'shift-closing' | 'settlement' | 'customers'>('ledger');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<'ALL' | StockMovementType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Expense form state
  const [expBranch, setExpBranch] = useState<BranchId>('MAIN');
  const [expCategory, setExpCategory] = useState<ExpenseRecord['category']>('UTILITIES_LPG');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState(1500);
  const [expMode, setExpMode] = useState<PaymentMethod>('UPI');
  const [expSaved, setExpSaved] = useState(false);

  // Shift Closing & Z-Report form state
  const [shiftBranch, setShiftBranch] = useState<BranchId>('MAIN');
  const [shiftDateFilter, setShiftDateFilter] = useState<string | 'ALL'>(state.todayDate);
  const [shiftLabel, setShiftLabel] = useState<ShiftClosingLabel>('FULL_DAY');
  const [closedBy, setClosedBy] = useState(
    state.branches.find((b) => b.id === 'MAIN')?.manager ?? 'Rajeshwari Verma'
  );
  const [openingFloatINR, setOpeningFloatINR] = useState(5000);
  const [countedCashINR, setCountedCashINR] = useState(0);
  const [countedUpiINR, setCountedUpiINR] = useState(0);
  const [countedCardINR, setCountedCardINR] = useState(0);
  const [shiftNotes, setShiftNotes] = useState('');
  const [lastPostedClosing, setLastPostedClosing] = useState<ShiftClosingRecord | null>(null);

  const availableSalesDates = useMemo(() => {
    const dates = new Set<string>([state.todayDate]);
    for (const inv of state.sales) {
      dates.add(inv.timestamp.slice(0, 10));
    }
    return Array.from(dates).sort((a, b) => b.localeCompare(a));
  }, [state.sales, state.todayDate]);

  const expectedShiftTotals = useMemo(
    () =>
      computeExpectedBranchShiftTotals(
        state.sales,
        state.expenses,
        shiftBranch,
        shiftDateFilter
      ),
    [state.sales, state.expenses, shiftBranch, shiftDateFilter]
  );

  const liveReconciliation = useMemo(
    () =>
      calculateShiftReconciliation({
        openingCashFloatINR: openingFloatINR,
        expectedCashSalesINR: expectedShiftTotals.expectedCashSalesINR,
        cashExpensesINR: expectedShiftTotals.cashExpensesINR,
        countedCashINR,
        expectedUpiINR: expectedShiftTotals.expectedUpiINR,
        expectedCardINR: expectedShiftTotals.expectedCardINR,
        countedUpiINR,
        countedCardINR,
      }),
    [openingFloatINR, expectedShiftTotals, countedCashINR, countedUpiINR, countedCardINR]
  );

  // Auto-prefill counted drawer values when branch or date scope changes
  useEffect(() => {
    const branchManager = state.branches.find((b) => b.id === shiftBranch)?.manager;
    if (branchManager) setClosedBy(branchManager);
    const expectedCash = Math.max(
      0,
      openingFloatINR + expectedShiftTotals.expectedCashSalesINR - expectedShiftTotals.cashExpensesINR
    );
    setCountedCashINR(expectedCash);
    setCountedUpiINR(expectedShiftTotals.expectedUpiINR);
    setCountedCardINR(expectedShiftTotals.expectedCardINR);
  }, [
    shiftBranch,
    shiftDateFilter,
    expectedShiftTotals.expectedCashSalesINR,
    expectedShiftTotals.cashExpensesINR,
    expectedShiftTotals.expectedUpiINR,
    expectedShiftTotals.expectedCardINR,
    openingFloatINR,
    state.branches,
  ]);

  const paymentSummary = useMemo(() => {
    const totals: Record<PaymentMethod, number> = {
      UPI: 0,
      CASH: 0,
      CARD: 0,
      BANK_TRANSFER: 0,
    };
    let gstCollected = 0;
    for (const inv of state.sales) {
      totals[inv.paymentMethod] = (totals[inv.paymentMethod] ?? 0) + inv.totalINR;
      gstCollected += inv.gstINR;
    }
    const totalExpenses = state.expenses.reduce((s, e) => s + e.amountINR, 0);
    return { totals, gstCollected, totalExpenses };
  }, [state.sales, state.expenses]);

  const filteredLedger = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.ledger.filter((entry) => {
      if (ledgerTypeFilter !== 'ALL' && entry.type !== ledgerTypeFilter) return false;
      if (!q) return true;
      return (
        entry.itemName.toLowerCase().includes(q) ||
        (entry.batchId?.toLowerCase().includes(q) ?? false) ||
        (entry.referenceId?.toLowerCase().includes(q) ?? false) ||
        entry.actor.toLowerCase().includes(q) ||
        entry.note.toLowerCase().includes(q)
      );
    });
  }, [state.ledger, ledgerTypeFilter, searchQuery]);

  const handleExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!expDesc.trim() || expAmount <= 0) return;
    onAddExpense({
      date: state.todayDate,
      branchId: expBranch,
      category: expCategory,
      description: expDesc.trim(),
      amountINR: expAmount,
      paymentMode: expMode,
    });
    setExpDesc('');
    setExpSaved(true);
    setTimeout(() => setExpSaved(false), 3000);
  };

  const openShiftZReportPreview = (closing: ShiftClosingRecord) => {
    const branch = state.branches.find((b) => b.id === closing.branchId);
    onOpenThermalPreview({
      title: `Shift Z-Report · ${closing.id}`,
      defaultPaperWidth:
        printer.settings.paperWidth === '50x30mm' ? '80mm' : printer.settings.paperWidth,
      buildForWidth: (w) =>
        buildShiftZReportThermalDoc({
          closing,
          branch,
          settings: printer.settings,
          paperWidth: w,
        }),
    });
  };

  const handleShiftClosingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const record = onRecordShiftClosing({
      branchId: shiftBranch,
      dateFilter: shiftDateFilter,
      shiftLabel,
      closedBy,
      openingCashFloatINR: openingFloatINR,
      countedCashINR,
      countedUpiINR,
      countedCardINR,
      notes: shiftNotes,
    });
    setLastPostedClosing(record);
    setShiftNotes('');
  };

  const triggerExport = (kind: 'gstr1' | 'grn' | 'expenses' | 'ledger') => {
    const dateSlug = state.todayDate;
    if (kind === 'gstr1') {
      downloadCsvFile(
        `Nandini_GSTR1_Sales_${dateSlug}.csv`,
        generateGstr1SalesCsv(state.sales, state.branches)
      );
      setExportNotice(`GSTR-1 Sales CSV exported (${state.sales.length} invoices, CGST 2.5% / SGST 2.5%).`);
    } else if (kind === 'grn') {
      const grnCount = state.ledger.filter((l) => l.type === 'PURCHASE_RECEIPT').length;
      downloadCsvFile(
        `Nandini_Purchase_GRNs_${dateSlug}.csv`,
        generatePurchaseGrnCsv(state.ledger, state.branches)
      );
      setExportNotice(`Purchase GRN Register exported (${grnCount} purchase vouchers).`);
    } else if (kind === 'expenses') {
      downloadCsvFile(
        `Nandini_Expenses_Tally_${dateSlug}.csv`,
        generateExpensesCsv(state.expenses, state.branches)
      );
      setExportNotice(`Operating Expense Journal exported (${state.expenses.length} vouchers).`);
    } else {
      downloadCsvFile(
        `Nandini_Central_Stock_Ledger_${dateSlug}.csv`,
        generateStockLedgerCsv(state.ledger, state.branches)
      );
      setExportNotice(`Full Central Stock Ledger exported (${state.ledger.length} entries).`);
    }
    setTimeout(() => setExportNotice(null), 4000);
  };

  return (
    <div className="space-y-6">
      {/* Finance KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="matrics-surface rounded-xl p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>UPI & Bank Settlements</div>
          <div className="font-mono-num text-2xl font-bold mt-1.5">
            {formatINR(paymentSummary.totals.UPI + paymentSummary.totals.BANK_TRANSFER)}
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            UPI {formatINR(paymentSummary.totals.UPI)} · NEFT {formatINR(paymentSummary.totals.BANK_TRANSFER)}
          </div>
        </div>
        <div className="matrics-surface rounded-xl p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Counter Cash Drawer</div>
          <div className="font-mono-num text-2xl font-bold mt-1.5">
            {formatINR(paymentSummary.totals.CASH)}
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            {state.shiftClosings.length} shift Z-report{state.shiftClosings.length === 1 ? '' : 's'} logged
          </div>
        </div>
        <div className="matrics-surface rounded-xl p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>GST Payable (5% Mithai)</div>
          <div className="font-mono-num text-2xl font-bold mt-1.5">
            {formatINR(paymentSummary.gstCollected)}
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            CGST 2.5% + SGST 2.5% · HSN 2106
          </div>
        </div>
        <div className="matrics-surface rounded-xl p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Operating Expenses Logged</div>
          <div className="font-mono-num text-2xl font-bold mt-1.5 text-red-600 dark:text-red-400">
            {formatINR(paymentSummary.totalExpenses)}
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            {state.expenses.length} journal vouchers
          </div>
        </div>
      </section>

      {/* Accountant GST & Tally CSV Export Strip */}
      <section className="matrics-surface rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <FileSpreadsheet className="w-4.5 h-4.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
          <div>
            <div className="text-xs font-bold">Accountant &amp; CA Exports (GST / Tally CSV)</div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Formula-safe RFC 4180 CSV registers ready for GSTR-1 filing and Tally Prime import
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => triggerExport('gstr1')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold matrics-accent-btn inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>GSTR-1 Sales CSV</span>
          </button>
          <button
            type="button"
            onClick={() => triggerExport('grn')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Purchase GRNs</span>
          </button>
          <button
            type="button"
            onClick={() => triggerExport('expenses')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Expenses CSV</span>
          </button>
          <button
            type="button"
            onClick={() => triggerExport('ledger')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Stock Ledger</span>
          </button>
        </div>
      </section>

      {exportNotice && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{exportNotice}</span>
        </div>
      )}

      {/* Sub-tabs */}
      <div
        className="inline-flex flex-wrap items-center p-1 rounded-lg border"
        style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
      >
        {(
          [
            { id: 'ledger', label: `Central Stock Ledger (${state.ledger.length})` },
            { id: 'shift-closing', label: `Shift Closing & Z-Report (${state.shiftClosings.length})` },
            { id: 'settlement', label: `Expenses & Settlements (${state.expenses.length})` },
            { id: 'customers', label: `Customer Loyalty CRM (${state.customers.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className="px-3.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap"
            style={
              activeTab === tab.id
                ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                : { color: 'var(--text-muted)' }
            }
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'ledger' && (
        <section className="matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b flex flex-col md:flex-row md:items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2.5">
              <BookMarked className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
              <div>
                <h2 className="font-display font-bold text-base">
                  Append-Only Central Stock & Batch Movement Ledger
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Inventory balances are never overwritten directly — every gram is derived from these immutable movements
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50" />
                <input
                  type="text"
                  aria-label="Search ledger entries"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search batch, sweet, actor..."
                  className="matrics-input rounded-lg pl-8 pr-3 py-1.5 text-xs w-52"
                />
              </div>
              <select
                aria-label="Filter movement type"
                value={ledgerTypeFilter}
                onChange={(e) => setLedgerTypeFilter(e.target.value as 'ALL' | StockMovementType)}
                className="matrics-input rounded-lg px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="ALL">All Movement Types</option>
                <option value="PURCHASE_RECEIPT">Purchase Receipt (GRN)</option>
                <option value="PRODUCTION_CONSUMPTION">Production Consumption</option>
                <option value="PRODUCTION_OUTPUT">Production Output</option>
                <option value="TRANSFER_OUT">Branch Transfer Out</option>
                <option value="TRANSFER_IN">Branch Transfer In</option>
                <option value="TRANSIT_LOSS">Transit Loss</option>
                <option value="SALE">POS Sale</option>
                <option value="WASTAGE">Wastage Write-off</option>
                <option value="RETURN">Customer Return</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-3 px-4 font-semibold">Timestamp</th>
                  <th className="py-3 px-3 font-semibold">Movement Type</th>
                  <th className="py-3 px-3 font-semibold">Branch</th>
                  <th className="py-3 px-3 font-semibold">Item & Batch ID</th>
                  <th className="py-3 px-3 font-semibold text-right">Qty Delta</th>
                  <th className="py-3 px-3 font-semibold">Actor</th>
                  <th className="py-3 px-4 font-semibold">Audit Note</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {filteredLedger.slice(0, 40).map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2.5 px-4 font-mono-num whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                      {entry.timestamp}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num font-semibold whitespace-nowrap">
                      {entry.type}
                    </td>
                    <td className="py-2.5 px-3 font-medium">
                      {state.branches.find((b) => b.id === entry.branchId)?.code}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="font-semibold">{entry.itemName}</span>
                      {entry.batchId && (
                        <span className="ml-2 font-mono-num text-[11px]" style={{ color: 'var(--accent-primary)' }}>
                          {entry.batchId}
                        </span>
                      )}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono-num text-right font-bold whitespace-nowrap ${
                        entry.quantityDelta >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {entry.quantityDelta >= 0 ? `+${entry.quantityDelta}` : entry.quantityDelta} {entry.unit}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">{entry.actor}</td>
                    <td className="py-2.5 px-4" style={{ color: 'var(--text-muted)' }}>{entry.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'shift-closing' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Interactive Counter Shift Closing & Drawer Reconciliation Form */}
          <form onSubmit={handleShiftClosingSubmit} className="lg:col-span-5 matrics-surface rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <Calculator className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
              <div>
                <h3 className="font-display font-bold text-base">Close Shift &amp; Reconcile Drawer</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Compares physical cash, UPI &amp; card totals against POS invoices &amp; cash payouts
                </p>
              </div>
            </div>

            {lastPostedClosing && (
              <div
                role="status"
                className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-2"
              >
                <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Z-Report {lastPostedClosing.id} posted ({lastPostedClosing.status}).</span>
                </div>
                <button
                  type="button"
                  onClick={() => openShiftZReportPreview(lastPostedClosing)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold matrics-accent-btn inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Thermal Z-Report</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="z-branch" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Branch Counter
                </label>
                <select
                  id="z-branch"
                  value={shiftBranch}
                  onChange={(e) => setShiftBranch(e.target.value as BranchId)}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                >
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="z-date" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Reconciliation Date
                </label>
                <select
                  id="z-date"
                  value={shiftDateFilter}
                  onChange={(e) => setShiftDateFilter(e.target.value)}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-mono-num font-semibold"
                >
                  {availableSalesDates.map((d) => (
                    <option key={d} value={d}>
                      {d === state.todayDate ? `Today (${d})` : d}
                    </option>
                  ))}
                  <option value="ALL">All Recorded Invoices</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="z-shift" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Shift Window
                </label>
                <select
                  id="z-shift"
                  value={shiftLabel}
                  onChange={(e) => setShiftLabel(e.target.value as ShiftClosingLabel)}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="FULL_DAY">Full Day Closing</option>
                  <option value="MORNING">Morning Shift</option>
                  <option value="EVENING">Evening Shift</option>
                </select>
              </div>
              <div>
                <label htmlFor="z-actor" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Closed By
                </label>
                <input
                  id="z-actor"
                  type="text"
                  required
                  value={closedBy}
                  onChange={(e) => setClosedBy(e.target.value)}
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
                />
              </div>
            </div>

            {/* Expected POS System Totals */}
            <div
              className="p-3.5 rounded-lg space-y-1.5 text-xs"
              style={{ backgroundColor: 'var(--bg-surface-muted)' }}
            >
              <div className="flex items-center justify-between font-semibold pb-1 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <span>POS System Expected ({expectedShiftTotals.invoiceCount} bills)</span>
                <span className="font-mono-num">{formatINR(expectedShiftTotals.totalSalesINR)}</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Cash Sales / Cash Payouts</span>
                <span className="font-mono-num">
                  +{formatINR(expectedShiftTotals.expectedCashSalesINR)} / -{formatINR(expectedShiftTotals.cashExpensesINR)}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>UPI / Card / NEFT</span>
                <span className="font-mono-num">
                  {formatINR(expectedShiftTotals.expectedUpiINR)} · {formatINR(expectedShiftTotals.expectedCardINR)} · {formatINR(expectedShiftTotals.expectedBankTransferINR)}
                </span>
              </div>
              <div className="flex justify-between font-bold pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                <span>Expected Drawer Cash (Float + Cash - Payouts)</span>
                <span className="font-mono-num" style={{ color: 'var(--accent-primary)' }}>
                  {formatINR(liveReconciliation.expectedDrawerCashINR)}
                </span>
              </div>
            </div>

            {/* Physical Drawer Count Inputs */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="z-float" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Opening Float (₹)
                </label>
                <input
                  id="z-float"
                  type="number"
                  min={0}
                  value={openingFloatINR}
                  onChange={(e) => setOpeningFloatINR(Number(e.target.value) || 0)}
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="z-counted-cash" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Counted Cash (₹)
                </label>
                <input
                  id="z-counted-cash"
                  type="number"
                  min={0}
                  value={countedCashINR}
                  onChange={(e) => setCountedCashINR(Number(e.target.value) || 0)}
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num font-bold"
                />
              </div>
              <div>
                <label htmlFor="z-counted-upi" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Settled UPI Soundbox (₹)
                </label>
                <input
                  id="z-counted-upi"
                  type="number"
                  min={0}
                  value={countedUpiINR}
                  onChange={(e) => setCountedUpiINR(Number(e.target.value) || 0)}
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="z-counted-card" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Settled Card Batch (₹)
                </label>
                <input
                  id="z-counted-card"
                  type="number"
                  min={0}
                  value={countedCardINR}
                  onChange={(e) => setCountedCardINR(Number(e.target.value) || 0)}
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
                />
              </div>
            </div>

            {/* Live Variance Indicator */}
            <div
              className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                liveReconciliation.status === 'BALANCED'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : liveReconciliation.status === 'SHORT'
                  ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                {liveReconciliation.status === 'BALANCED' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>Cash Drawer: {liveReconciliation.status}</span>
              </div>
              <div className="font-mono-num font-bold">
                {liveReconciliation.cashVarianceINR > 0 ? '+' : ''}
                {formatINR(liveReconciliation.cashVarianceINR)}
              </div>
            </div>

            <div>
              <label htmlFor="z-notes" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Audit Note (optional)
              </label>
              <input
                id="z-notes"
                type="text"
                value={shiftNotes}
                onChange={(e) => setShiftNotes(e.target.value)}
                placeholder="e.g., Petty coin rounding / ICICI UPI batch matched"
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn flex items-center justify-center gap-1.5"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Post Immutable Shift Z-Report</span>
            </button>
          </form>

          {/* Right: Immutable Shift Closing Z-Report History */}
          <div className="lg:col-span-7 matrics-surface rounded-xl overflow-hidden">
            <div className="p-5 border-b flex items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <h3 className="font-display font-bold text-base">Auditable Shift Z-Report Register</h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Immutable cash drawer handovers synced to cloud — printable on 80mm / 58mm thermal rolls
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-3 px-3.5 font-semibold">Z-Report &amp; Closed By</th>
                    <th className="py-3 px-2.5 font-semibold">Branch / Shift</th>
                    <th className="py-3 px-2.5 font-semibold text-right">Sales (GST)</th>
                    <th className="py-3 px-2.5 font-semibold text-right">Drawer Cash &amp; Var</th>
                    <th className="py-3 px-3.5 font-semibold text-right">Print</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {state.shiftClosings.map((sc) => {
                    const branchCode = state.branches.find((b) => b.id === sc.branchId)?.code ?? sc.branchId;
                    return (
                      <tr key={sc.id}>
                        <td className="py-3 px-3.5">
                          <div className="font-mono-num font-semibold">{sc.id}</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {sc.closedAt} · {sc.closedBy}
                          </div>
                        </td>
                        <td className="py-3 px-2.5 whitespace-nowrap">
                          <div className="font-semibold">{branchCode}</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {sc.shiftLabel.replace('_', ' ')} · {sc.invoiceCount} bills
                          </div>
                        </td>
                        <td className="py-3 px-2.5 font-mono-num text-right whitespace-nowrap">
                          <div className="font-bold">{formatINR(sc.totalSalesINR)}</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            GST {formatINR(sc.totalGstINR)}
                          </div>
                        </td>
                        <td className="py-3 px-2.5 font-mono-num text-right whitespace-nowrap">
                          <div>
                            {formatINR(sc.countedCashINR)}{' '}
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              / {formatINR(sc.expectedDrawerCashINR)}
                            </span>
                          </div>
                          <div
                            className={`text-[11px] font-bold ${
                              sc.status === 'BALANCED'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : sc.status === 'SHORT'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {sc.cashVarianceINR > 0 ? '+' : ''}
                            {formatINR(sc.cashVarianceINR)} ({sc.status})
                          </div>
                        </td>
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            aria-label={`Print Z-Report ${sc.id}`}
                            onClick={() => openShiftZReportPreview(sc)}
                            className="px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1"
                            style={{ borderColor: 'var(--border-strong)' }}
                          >
                            <Printer className="w-3 h-3" />
                            <span>Print</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'settlement' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 matrics-surface rounded-xl overflow-hidden">
            <div className="p-5 border-b flex items-center gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <Landmark className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
              <h3 className="font-display font-bold text-base">Operating Expense Journal</h3>
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {state.expenses.map((ex) => (
                <div key={ex.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-semibold text-sm">{ex.description}</div>
                    <div className="mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {ex.date} · {state.branches.find((b) => b.id === ex.branchId)?.name} · {ex.category} · {ex.paymentMode}
                    </div>
                  </div>
                  <div className="font-mono-num font-bold text-sm shrink-0">
                    {formatINR(ex.amountINR)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handleExpenseSubmit} className="lg:col-span-5 matrics-surface rounded-xl p-6 space-y-4">
            <h3 className="font-display font-bold text-base">Record Branch Expense</h3>
            {expSaved && (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Expense posted — branch net P&L recalculated.</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="exp-branch" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Branch
                </label>
                <select
                  id="exp-branch"
                  value={expBranch}
                  onChange={(e) => setExpBranch(e.target.value as BranchId)}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                >
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="exp-cat" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Category
                </label>
                <select
                  id="exp-cat"
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseRecord['category'])}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="UTILITIES_LPG">LPG & Electricity</option>
                  <option value="SALARIES">Halwai / Staff Wages</option>
                  <option value="RENT">Shop Rent</option>
                  <option value="TRANSPORT">Branch Transfer Van</option>
                  <option value="PACKAGING">Packaging Supplies</option>
                  <option value="MARKETING">Marketing & Banners</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="exp-desc" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Description
              </label>
              <input
                id="exp-desc"
                type="text"
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder="e.g., Commercial gas cylinder refill x3"
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="exp-amt" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Amount (₹)
                </label>
                <input
                  id="exp-amt"
                  type="number"
                  min="1"
                  value={expAmount}
                  onChange={(e) => setExpAmount(Number(e.target.value) || 0)}
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="exp-mode" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Payment Mode
                </label>
                <select
                  id="exp-mode"
                  value={expMode}
                  onChange={(e) => setExpMode(e.target.value as PaymentMethod)}
                  className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              </div>
            </div>

            <button type="submit" className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn flex items-center justify-center gap-1.5">
              <PlusCircle className="w-4 h-4" />
              <span>Post Expense Voucher</span>
            </button>
          </form>
        </div>
      )}

      {activeTab === 'customers' && (
        <section className="matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b flex items-center gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
            <Users className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
            <h3 className="font-display font-bold text-base">Customer Database & Loyalty Ledger</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-3 font-semibold">Segment</th>
                  <th className="py-3 px-3 font-semibold">Preferred Branch</th>
                  <th className="py-3 px-3 font-semibold">Top Sweet</th>
                  <th className="py-3 px-3 font-semibold text-right">Orders</th>
                  <th className="py-3 px-3 font-semibold text-right">Lifetime Spend</th>
                  <th className="py-3 px-4 font-semibold text-right">Loyalty Points</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {state.customers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-sm">{c.name}</div>
                      <div style={{ color: 'var(--text-muted)' }}>{c.phone}</div>
                    </td>
                    <td className="py-3 px-3 font-medium">{c.segment.replace('_', ' ')}</td>
                    <td className="py-3 px-3">
                      {state.branches.find((b) => b.id === c.preferredBranchId)?.code}
                    </td>
                    <td className="py-3 px-3 font-medium">{c.favoriteProduct}</td>
                    <td className="py-3 px-3 font-mono-num text-right">{c.totalOrders}</td>
                    <td className="py-3 px-3 font-mono-num text-right font-bold">{formatINR(c.lifetimeSpendINR)}</td>
                    <td className="py-3 px-4 font-mono-num text-right font-semibold" style={{ color: 'var(--accent-primary)' }}>
                      {c.loyaltyPoints} pts
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
