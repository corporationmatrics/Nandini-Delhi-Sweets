import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ThermalDocumentPayload,
  ThermalPaperWidth,
  ThermalPrinterSettings,
  ThermalPrintJob,
} from '../engine/thermalPrinter';

const DEFAULT_THERMAL_SETTINGS: ThermalPrinterSettings = {
  printerName: 'Epson TM-T82III Counter',
  paperWidth: '80mm',
  connectionMode: 'BROWSER_PRINT',
  autoPrintOnSale: false,
  autoCutPaper: true,
  kickCashDrawerOnCash: true,
  printCopies: 1,
  includeUpiQr: true,
  includeBatchTraceability: true,
  gstin: '09AABCS1429B1Z5',
  fssaiNo: '12724055001982',
  shopName: 'NANDINI DELHI SWEETS',
  headerTagline: 'Pure Desi Ghee · Fresh Daily Batches',
  footerMessage: 'Store milk sweets at 4C. Consume before batch expiry.',
  upiVpa: 'nandinidelhisweets@icici',
};

const SETTINGS_STORAGE_KEY = 'mithaimatrics_thermal_printer_v1';
const QUEUE_STORAGE_KEY = 'mithaimatrics_thermal_queue_v1';

interface UsbDeviceLike {
  productName?: string;
  vendorId?: number;
  productId?: number;
  opened?: boolean;
  open: () => Promise<void>;
  selectConfiguration: (config: number) => Promise<void>;
  claimInterface: (iface: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<unknown>;
  configuration?: {
    interfaces?: Array<{
      interfaceNumber: number;
      alternate?: {
        endpoints?: Array<{ direction: string; endpointNumber: number }>;
      };
    }>;
  };
}

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  writable?: WritableStream<Uint8Array> | null;
}

function loadSettings(): ThermalPrinterSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const merged = {
        ...DEFAULT_THERMAL_SETTINGS,
        ...(JSON.parse(raw) as Partial<ThermalPrinterSettings>),
      };
      if (merged.shopName === 'SHREE KANHA MITHAI & CO.') {
        merged.shopName = DEFAULT_THERMAL_SETTINGS.shopName;
      }
      if (merged.upiVpa === 'shreekanhamithai@icici') {
        merged.upiVpa = DEFAULT_THERMAL_SETTINGS.upiVpa;
      }
      return merged;
    }
  } catch {
    // fallback to defaults
  }
  return DEFAULT_THERMAL_SETTINGS;
}

function loadQueue(): ThermalPrintJob[] {
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ThermalPrintJob[];
      if (Array.isArray(parsed)) return parsed.slice(0, 30);
    }
  } catch {
    // fallback to empty queue
  }
  return [];
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function triggerIsolatedThermalBrowserPrint(
  doc: ThermalDocumentPayload,
  paperWidth: ThermalPaperWidth,
  copies: 1 | 2
): void {
  const widthCss = paperWidth === '80mm' ? '80mm' : paperWidth === '58mm' ? '58mm' : '50mm';
  const fontSize = paperWidth === '50x30mm' ? '9px' : paperWidth === '58mm' ? '10px' : '11px';

  const copyBlocks = Array.from({ length: copies }, () => {
    const preBody = doc.lines.map((l) => escapeHtml(l)).join('\n');
    return `<section class="ticket"><pre>${preBody}</pre>${
      doc.barcodeValue ? `<div class="barcode">*${escapeHtml(doc.barcodeValue)}*</div>` : ''
    }</section>`;
  }).join('<div class="cut-gap"></div>');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.title)}</title>
  <style>
    @page { size: ${widthCss} auto; margin: 2mm; }
    body { margin: 0; padding: 2mm; font-family: 'Courier New', Courier, monospace; color: #000; background: #fff; width: ${widthCss}; }
    pre { margin: 0; font-size: ${fontSize}; line-height: 1.32; white-space: pre; }
    .barcode { text-align: center; font-size: 11px; letter-spacing: 2px; margin-top: 6px; padding-top: 4px; border-top: 1px dashed #000; font-weight: bold; }
    .cut-gap { height: 10mm; border-bottom: 1px dashed #999; margin-bottom: 6mm; page-break-after: always; }
  </style>
</head>
<body>${copyBlocks}</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const frameDoc = iframe.contentWindow?.document;
  if (frameDoc) {
    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // Headless or blocked print dialog safely ignored
      } finally {
        setTimeout(() => {
          iframe.remove();
        }, 1200);
      }
    }, 100);
  } else {
    iframe.remove();
  }
}

export function useThermalPrinter() {
  const [settings, setSettings] = useState<ThermalPrinterSettings>(loadSettings);
  const [printQueue, setPrintQueue] = useState<ThermalPrintJob[]>(loadQueue);
  const [hardwareStatus, setHardwareStatus] = useState<string>(
    'Ready (Browser Thermal Spooler · 80mm/58mm/50x30mm)'
  );
  const [hardwareDeviceName, setHardwareDeviceName] = useState<string | null>(null);
  const [hardwareNotice, setHardwareNotice] = useState<{
    kind: 'info' | 'success' | 'error';
    message: string;
  } | null>(null);

  const usbDeviceRef = useRef<UsbDeviceLike | null>(null);
  const serialPortRef = useRef<SerialPortLike | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(printQueue));
    } catch {
      // ignore storage quota
    }
  }, [printQueue]);

  const updateSettings = useCallback((patch: Partial<ThermalPrinterSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const connectWebUsb = useCallback(async () => {
    const nav = navigator as unknown as {
      usb?: { requestDevice: (opts: { filters: Array<Record<string, unknown>> }) => Promise<UsbDeviceLike> };
    };
    if (!nav.usb) {
      setHardwareNotice({
        kind: 'error',
        message:
          'WebUSB is not available in this browser context. Use Browser Thermal Print or export raw ESC/POS .bin files.',
      });
      return false;
    }
    try {
      const device = await nav.usb.requestDevice({ filters: [] });
      await device.open();
      if (!device.configuration) {
        await device.selectConfiguration(1);
      }
      const iface = device.configuration?.interfaces?.[0]?.interfaceNumber ?? 0;
      await device.claimInterface(iface);
      usbDeviceRef.current = device;
      const label = device.productName || 'USB Thermal Printer';
      setHardwareDeviceName(label);
      setHardwareStatus(`Connected via WebUSB (${label})`);
      setSettings((prev) => ({ ...prev, connectionMode: 'WEB_USB', printerName: label }));
      setHardwareNotice({
        kind: 'success',
        message: `Paired with ${label} over WebUSB for direct ESC/POS dispatch.`,
      });
      return true;
    } catch {
      setHardwareNotice({
        kind: 'info',
        message:
          'No USB thermal printer selected or permission declined. Browser Thermal Print remains active.',
      });
      return false;
    }
  }, []);

  const connectWebSerial = useCallback(async () => {
    const nav = navigator as unknown as {
      serial?: { requestPort: () => Promise<SerialPortLike> };
    };
    if (!nav.serial) {
      setHardwareNotice({
        kind: 'error',
        message:
          'Web Serial API is not supported in this browser context. Use Browser Thermal Print or download raw ESC/POS .bin.',
      });
      return false;
    }
    try {
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 9600 });
      serialPortRef.current = port;
      setHardwareDeviceName('Serial / Bluetooth SPP Thermal Printer');
      setHardwareStatus('Connected via Web Serial (9600 baud)');
      setSettings((prev) => ({ ...prev, connectionMode: 'WEB_SERIAL' }));
      setHardwareNotice({
        kind: 'success',
        message: 'Connected to Serial/Bluetooth thermal printer at 9600 baud.',
      });
      return true;
    } catch {
      setHardwareNotice({
        kind: 'info',
        message:
          'Serial/Bluetooth printer pairing cancelled or unavailable. Browser Thermal Print remains active.',
      });
      return false;
    }
  }, []);

  const printDocument = useCallback(
    async (
      doc: ThermalDocumentPayload,
      options?: {
        paperWidth?: ThermalPaperWidth;
        copies?: 1 | 2;
        forceCashDrawerKick?: boolean;
      }
    ): Promise<ThermalPrintJob> => {
      const paperWidth = options?.paperWidth ?? settings.paperWidth;
      const copies = options?.copies ?? settings.printCopies;
      const kickCashDrawer =
        options?.forceCashDrawerKick ??
        Boolean(settings.kickCashDrawerOnCash && doc.isCashSale);

      const { compileEscPosBytes } = await import('../engine/thermalPrinter');
      const bytes = compileEscPosBytes({
        lines: doc.lines,
        copies,
        autoCut: settings.autoCutPaper,
        kickCashDrawer,
      });

      let status: ThermalPrintJob['status'] = 'PRINTED';

      if (settings.connectionMode === 'WEB_USB' && usbDeviceRef.current) {
        try {
          const outEndpoint =
            usbDeviceRef.current.configuration?.interfaces?.[0]?.alternate?.endpoints?.find(
              (ep) => ep.direction === 'out'
            )?.endpointNumber ?? 1;
          await usbDeviceRef.current.transferOut(outEndpoint, bytes as BufferSource);
          status = 'DISPATCHED_USB';
          setHardwareNotice({
            kind: 'success',
            message: `Sent ${bytes.length} ESC/POS bytes to ${hardwareDeviceName ?? 'USB Printer'}.`,
          });
        } catch {
          triggerIsolatedThermalBrowserPrint(doc, paperWidth, copies);
          setHardwareNotice({
            kind: 'info',
            message: 'USB transfer failed; fell back to Browser Thermal Print spooler.',
          });
        }
      } else if (settings.connectionMode === 'WEB_SERIAL' && serialPortRef.current?.writable) {
        try {
          const writer = serialPortRef.current.writable.getWriter();
          await writer.write(bytes);
          writer.releaseLock();
          status = 'DISPATCHED_SERIAL';
          setHardwareNotice({
            kind: 'success',
            message: `Streamed ${bytes.length} ESC/POS bytes over Serial port.`,
          });
        } catch {
          triggerIsolatedThermalBrowserPrint(doc, paperWidth, copies);
          setHardwareNotice({
            kind: 'info',
            message: 'Serial stream interrupted; fell back to Browser Thermal Print spooler.',
          });
        }
      } else {
        triggerIsolatedThermalBrowserPrint(doc, paperWidth, copies);
        setHardwareNotice({
          kind: 'success',
          message: `Dispatched ${doc.title} (${paperWidth}, ${copies}x, ${bytes.length} bytes ESC/POS)${
            kickCashDrawer ? ' + Cash Drawer Kick' : ''
          }.`,
        });
      }

      const now = new Date();
      const timestamp = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

      const job: ThermalPrintJob = {
        id: `PRT-${Date.now().toString().slice(-5)}`,
        timestamp,
        docType: doc.docType,
        referenceId: doc.referenceId,
        title: doc.title,
        paperWidth,
        copies,
        connectionMode: settings.connectionMode,
        byteLength: bytes.length,
        status,
        lines: doc.lines,
        barcodeValue: doc.barcodeValue,
        upiQrPayload: doc.upiQrPayload,
        cashDrawerKicked: kickCashDrawer,
      };

      setPrintQueue((prev) => [job, ...prev].slice(0, 30));
      return job;
    },
    [settings, hardwareDeviceName]
  );

  const exportEscPosBinary = useCallback(
    async (
      doc: ThermalDocumentPayload,
      options?: { paperWidth?: ThermalPaperWidth; copies?: 1 | 2; forceCashDrawerKick?: boolean }
    ) => {
      const paperWidth = options?.paperWidth ?? settings.paperWidth;
      const copies = options?.copies ?? settings.printCopies;
      const kickCashDrawer =
        options?.forceCashDrawerKick ??
        Boolean(settings.kickCashDrawerOnCash && doc.isCashSale);

      const { compileEscPosBytes } = await import('../engine/thermalPrinter');
      const bytes = compileEscPosBytes({
        lines: doc.lines,
        copies,
        autoCut: settings.autoCutPaper,
        kickCashDrawer,
      });

      const blob = new Blob([bytes as BlobPart], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${doc.referenceId.toLowerCase()}-${paperWidth}.escpos.bin`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      const now = new Date();
      const timestamp = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

      const job: ThermalPrintJob = {
        id: `BIN-${Date.now().toString().slice(-5)}`,
        timestamp,
        docType: doc.docType,
        referenceId: doc.referenceId,
        title: `${doc.title} (.bin)`,
        paperWidth,
        copies,
        connectionMode: settings.connectionMode,
        byteLength: bytes.length,
        status: 'EXPORTED',
        lines: doc.lines,
        barcodeValue: doc.barcodeValue,
        upiQrPayload: doc.upiQrPayload,
        cashDrawerKicked: kickCashDrawer,
      };

      setPrintQueue((prev) => [job, ...prev].slice(0, 30));
      setHardwareNotice({
        kind: 'success',
        message: `Exported ${bytes.length}-byte raw ESC/POS binary (${a.download}) for RawBT / QZ Tray.`,
      });
    },
    [settings]
  );

  const kickCashDrawerNow = useCallback(async () => {
    const kickOnly = new Uint8Array([0x1b, 0x40, 0x1b, 0x70, 0x00, 0x19, 0xfa]);
    if (settings.connectionMode === 'WEB_USB' && usbDeviceRef.current) {
      try {
        const outEndpoint =
          usbDeviceRef.current.configuration?.interfaces?.[0]?.alternate?.endpoints?.find(
            (ep) => ep.direction === 'out'
          )?.endpointNumber ?? 1;
        await usbDeviceRef.current.transferOut(outEndpoint, kickOnly as BufferSource);
        setHardwareNotice({
          kind: 'success',
          message: 'Cash drawer solenoid pulse (ESC p 0 25 250) sent via WebUSB.',
        });
        return;
      } catch {
        // fall through
      }
    }
    setHardwareNotice({
      kind: 'info',
      message:
        'Cash drawer pulse (ESC p 0 25 250 · 7 bytes) queued. Pair a WebUSB/Serial thermal printer with an RJ11 drawer to trigger physically.',
    });
  }, [settings.connectionMode]);

  const clearQueue = useCallback(() => {
    setPrintQueue([]);
  }, []);

  return {
    settings,
    updateSettings,
    printQueue,
    clearQueue,
    hardwareStatus,
    hardwareDeviceName,
    hardwareNotice,
    setHardwareNotice,
    connectWebUsb,
    connectWebSerial,
    printDocument,
    exportEscPosBinary,
    kickCashDrawerNow,
  };
}

export type ThermalPrinterController = ReturnType<typeof useThermalPrinter>;
