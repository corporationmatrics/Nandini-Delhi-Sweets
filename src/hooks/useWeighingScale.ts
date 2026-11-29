import { useCallback, useEffect, useRef, useState } from 'react';
import {
  parseWeighingScaleReading,
  type WeighingScaleReading,
} from '../engine/posHardware';

interface WebSerialPort {
  open: (options: { baudRate: number; dataBits?: number; stopBits?: number; parity?: string }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
}

interface NavigatorWithSerial extends Navigator {
  serial?: {
    requestPort: () => Promise<WebSerialPort>;
  };
}

export interface WeighingScaleController {
  isSupported: boolean;
  status: 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'SIMULATED' | 'ERROR';
  baudRate: number;
  setBaudRate: (baud: number) => void;
  grossWeightKg: number;
  tareOffsetKg: number;
  netWeightKg: number;
  isStable: boolean;
  locked: boolean;
  lastRawFrame: string;
  errorMessage: string | null;
  connectSerial: () => Promise<void>;
  disconnect: () => Promise<void>;
  tareZero: () => void;
  clearTare: () => void;
  toggleLock: () => void;
  simulateWeight: (weightKg: number) => void;
}

function round3(val: number): number {
  return Math.round(val * 1000) / 1000;
}

/**
 * Chrome Web Serial hook for digital mithai counter weighing scales
 * (Essae, Mettler Toledo, Sansui, Eagle, CAS via USB-to-RS232 serial bridge).
 * Includes Tare, Stable Lock, and Simulation mode for counters without a cable attached.
 */
export function useWeighingScale(): WeighingScaleController {
  const isSupported =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as NavigatorWithSerial).serial?.requestPort);

  const [status, setStatus] = useState<WeighingScaleController['status']>('DISCONNECTED');
  const [baudRate, setBaudRate] = useState<number>(9600);
  const [grossWeightKg, setGrossWeightKg] = useState<number>(0);
  const [tareOffsetKg, setTareOffsetKg] = useState<number>(0);
  const [isStable, setIsStable] = useState<boolean>(true);
  const [locked, setLocked] = useState<boolean>(false);
  const [lastRawFrame, setLastRawFrame] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const portRef = useRef<WebSerialPort | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const lockedRef = useRef<boolean>(false);
  lockedRef.current = locked;

  const applyReading = useCallback((reading: WeighingScaleReading) => {
    if (lockedRef.current) return;
    setGrossWeightKg(reading.weightKg);
    setIsStable(reading.stable);
    setLastRawFrame(reading.raw);
  }, []);

  const disconnect = useCallback(async () => {
    try {
      if (readerRef.current) {
        await readerRef.current.cancel().catch(() => {});
        readerRef.current.releaseLock();
        readerRef.current = null;
      }
      if (portRef.current) {
        await portRef.current.close().catch(() => {});
        portRef.current = null;
      }
    } finally {
      setStatus('DISCONNECTED');
      setGrossWeightKg(0);
      setTareOffsetKg(0);
      setLocked(false);
      setErrorMessage(null);
    }
  }, []);

  const connectSerial = useCallback(async () => {
    setErrorMessage(null);
    const serial = (navigator as NavigatorWithSerial).serial;
    if (!serial?.requestPort) {
      setErrorMessage(
        'Web Serial requires Chrome or Edge on desktop. You can still use Simulate Scale or barcode weight labels.'
      );
      setStatus('ERROR');
      return;
    }

    try {
      await disconnect();
      setStatus('CONNECTING');
      const port = await serial.requestPort();
      await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });
      portRef.current = port;
      setStatus('CONNECTED');

      if (!port.readable) {
        setErrorMessage('Scale port opened without a readable stream.');
        setStatus('ERROR');
        return;
      }

      const reader = port.readable.getReader();
      readerRef.current = reader;
      const decoder = new TextDecoder();
      let buffer = '';

      void (async () => {
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value) continue;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r\n|\n|\r/);
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              const parsed = parseWeighingScaleReading(line);
              if (parsed) {
                applyReading(parsed);
              }
            }
          }
        } catch (readErr) {
          if (portRef.current) {
            setErrorMessage(
              readErr instanceof Error ? readErr.message : 'Weighing scale disconnected.'
            );
            setStatus('ERROR');
          }
        }
      })();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect to weighing scale.';
      // User cancelled port chooser silently
      if (msg.toLowerCase().includes('no port selected')) {
        setStatus('DISCONNECTED');
        return;
      }
      setErrorMessage(msg);
      setStatus('ERROR');
    }
  }, [applyReading, baudRate, disconnect]);

  const simulateWeight = useCallback(
    (weightKg: number) => {
      const cleanKg = Math.max(0, round3(weightKg));
      const frame = `ST,GS,+${cleanKg.toFixed(3).padStart(7, '0')}kg`;
      const parsed = parseWeighingScaleReading(frame);
      setLocked(false);
      setStatus('SIMULATED');
      setErrorMessage(null);
      if (parsed) {
        setGrossWeightKg(parsed.weightKg);
        setIsStable(true);
        setLastRawFrame(parsed.raw);
      }
    },
    []
  );

  const tareZero = useCallback(() => {
    setTareOffsetKg(grossWeightKg);
  }, [grossWeightKg]);

  const clearTare = useCallback(() => {
    setTareOffsetKg(0);
  }, []);

  const toggleLock = useCallback(() => {
    setLocked((prev) => !prev);
  }, []);

  useEffect(() => {
    return () => {
      void disconnect();
    };
  }, [disconnect]);

  const netWeightKg = Math.max(0, round3(grossWeightKg - tareOffsetKg));

  return {
    isSupported,
    status,
    baudRate,
    setBaudRate,
    grossWeightKg,
    tareOffsetKg,
    netWeightKg,
    isStable,
    locked,
    lastRawFrame,
    errorMessage,
    connectSerial,
    disconnect,
    tareZero,
    clearTare,
    toggleLock,
    simulateWeight,
  };
}
