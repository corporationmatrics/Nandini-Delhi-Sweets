import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Mic,
  Send,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';

export type VoiceLanguage = 'en-IN' | 'hi-IN' | 'auto';

interface VoiceCommandPanelProps {
  loadingQuery: boolean;
  onSubmitQuery: (text: string, source: 'voice' | 'text') => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: {
        transcript: string;
      };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

const VOICE_METRIC_SUGGESTIONS = [
  'What is our overall profitability right now?',
  'Show current waste levels and spoilage by branch',
  'How much milk and khoya should we buy tomorrow?',
  'Check sugar variance in recent production batches',
  'Which advertising campaign generated the best ROI?',
  'किस ब्रांच में सबसे ज्यादा माल खराब हुआ?',
];

const BAR_COUNT = 16;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = dataUrl.indexOf(',');
      resolve(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '');
    };
    reader.onerror = () => reject(new Error('Failed to read audio recording.'));
    reader.readAsDataURL(blob);
  });
}

export function VoiceCommandPanel({
  loadingQuery,
  onSubmitQuery,
}: VoiceCommandPanelProps) {
  const [language, setLanguage] = useState<VoiceLanguage>('en-IN');
  const [autoSubmit, setAutoSubmit] = useState(true);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0.14));

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const finalSpeechRef = useRef('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cleanupAudioGraph = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setLevels(Array(BAR_COUNT).fill(0.14));
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      cleanupAudioGraph();
    };
  }, []);

  const transcribeAudioBlob = async (blob: Blob, mimeType: string) => {
    setIsTranscribing(true);
    setVoiceError('');
    setStatusMessage('Transcribing speech with Gemini audio model...');

    try {
      const audioBase64 = await blobToBase64(blob);
      const res = await fetch('/api/intelligence/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType,
          languageHint:
            language === 'hi-IN'
              ? 'Hindi (Devanagari)'
              : language === 'en-IN'
              ? 'Indian English'
              : 'English or Hindi',
        }),
      });
      const data = (await res.json()) as { transcript?: string; error?: string };
      if (!res.ok || !data.transcript) {
        throw new Error(data.error || `Transcription failed (HTTP ${res.status}).`);
      }

      setLiveTranscript(data.transcript);
      setInterimTranscript('');
      setStatusMessage('Voice transcribed cleanly.');
      if (autoSubmit) {
        onSubmitQuery(data.transcript, 'voice');
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Unable to transcribe audio recording.';
      setVoiceError(msg);
      setStatusMessage('');
    } finally {
      setIsTranscribing(false);
    }
  };

  const startRecording = async () => {
    setVoiceError('');
    setStatusMessage('');
    setInterimTranscript('');
    finalSpeechRef.current = '';

    const SpeechRecognitionCtor =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    let hasMediaRecorder = false;

    // 1. Capture live microphone stream + real waveform meter + MediaRecorder fallback
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;

        // Live frequency analyzer bars
        const AudioContextCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioContextCtor) {
          const ctx = new AudioContextCtor();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          const tick = () => {
            analyser.getByteFrequencyData(dataArray);
            const nextLevels: number[] = [];
            for (let i = 0; i < BAR_COUNT; i++) {
              const sample = dataArray[i % dataArray.length] ?? 0;
              nextLevels.push(Math.max(0.14, Math.min(1, sample / 190)));
            }
            setLevels(nextLevels);
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }

        if (typeof MediaRecorder !== 'undefined') {
          const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
            ? 'audio/webm;codecs=opus'
            : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : '';
          const recorder = preferredMime
            ? new MediaRecorder(stream, { mimeType: preferredMime })
            : new MediaRecorder(stream);
          chunksRef.current = [];
          recorder.ondataavailable = (ev) => {
            if (ev.data.size > 0) chunksRef.current.push(ev.data);
          };
          recorder.onstop = () => {
            const recordedMime = recorder.mimeType || 'audio/webm';
            const blob = new Blob(chunksRef.current, { type: recordedMime });
            cleanupAudioGraph();

            const liveResult = finalSpeechRef.current.trim();
            if (liveResult) {
              setLiveTranscript(liveResult);
              setInterimTranscript('');
              setStatusMessage('Voice captured via live speech-to-text.');
              if (autoSubmit) {
                onSubmitQuery(liveResult, 'voice');
              }
            } else if (blob.size > 1000) {
              void transcribeAudioBlob(blob, recordedMime);
            } else {
              setVoiceError('No audio captured. Hold or speak clearly and stop when finished.');
            }
          };
          recorder.start();
          mediaRecorderRef.current = recorder;
          hasMediaRecorder = true;
        }
      } catch {
        setVoiceError(
          'Microphone permission is unavailable in this browser. Upload an audio clip or type your natural language query below.'
        );
        cleanupAudioGraph();
        return;
      }
    } else if (!SpeechRecognitionCtor) {
      setVoiceError(
        'Microphone capture is not supported in this browser. Upload an audio clip or type your query below.'
      );
      return;
    }

    // 2. Run browser SpeechRecognition alongside MediaRecorder for instant live captions
    if (SpeechRecognitionCtor) {
      try {
        const recognition = new SpeechRecognitionCtor();
        recognition.lang = language === 'hi-IN' ? 'hi-IN' : 'en-IN';
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        recognition.onresult = (event) => {
          let finalPart = '';
          let interimPart = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const segment = event.results[i][0]?.transcript ?? '';
            if (event.results[i].isFinal) {
              finalPart += `${segment} `;
            } else {
              interimPart += segment;
            }
          }
          if (finalPart.trim()) {
            finalSpeechRef.current = `${finalSpeechRef.current} ${finalPart}`.trim();
            setLiveTranscript(finalSpeechRef.current);
          }
          setInterimTranscript(interimPart);
        };

        recognition.onerror = (ev) => {
          if (!hasMediaRecorder) {
            setVoiceError(
              ev.error === 'not-allowed'
                ? 'Microphone access was denied. Enable mic permissions or upload an audio clip.'
                : 'Live speech recognition interrupted. Try again or upload a voice note.'
            );
            setIsRecording(false);
          }
        };

        recognition.onend = () => {
          if (!hasMediaRecorder) {
            setIsRecording(false);
            const captured = finalSpeechRef.current.trim();
            if (captured && autoSubmit) {
              onSubmitQuery(captured, 'voice');
            }
          }
        };

        recognition.start();
        recognitionRef.current = recognition;
      } catch {
        // MediaRecorder + Gemini transcription handles capture cleanly if Web Speech fails
      }
    }

    setIsRecording(true);
    setStatusMessage('Listening — ask about profitability, waste levels, raw materials, or branches...');
  };

  const stopRecording = () => {
    setIsRecording(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupAudioGraph();
    }
  };

  const handleAudioFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setVoiceError('Audio file must be under 10 MB.');
      return;
    }
    await transcribeAudioBlob(file, file.type || 'audio/wav');
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const combined = `${liveTranscript} ${interimTranscript}`.trim();
    if (!combined || loadingQuery) return;
    onSubmitQuery(combined, 'text');
    setLiveTranscript('');
    setInterimTranscript('');
    setStatusMessage('');
  };

  const displayText = interimTranscript
    ? `${liveTranscript}${liveTranscript ? ' ' : ''}${interimTranscript}`
    : liveTranscript;

  return (
    <section className="matrics-surface rounded-2xl p-5 sm:p-6 space-y-5">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-full matrics-ring-icon flex items-center justify-center shrink-0">
            <Volume2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display font-bold text-lg leading-tight">
              Voice-to-Text Business Metric Console
            </h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Speak naturally in English or Hindi to query live profitability, waste levels, raw material purchase plans, or branch margins
            </p>
          </div>
        </div>

        {/* Language Selector & Auto-Query Control */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div
            role="group"
            aria-label="Voice recognition language"
            className="inline-flex items-center p-1 rounded-lg border"
            style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
          >
            {(
              [
                { id: 'en-IN', label: 'English (IN)' },
                { id: 'hi-IN', label: 'हिन्दी' },
                { id: 'auto', label: 'Bilingual' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={language === opt.id}
                onClick={() => setLanguage(opt.id)}
                className="px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap"
                style={
                  language === opt.id
                    ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                    : { color: 'var(--text-muted)' }
                }
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoSubmit}
              onChange={(e) => setAutoSubmit(e.target.checked)}
              className="rounded accent-orange-600"
            />
            <span style={{ color: 'var(--text-secondary)' }}>Auto-query on stop</span>
          </label>
        </div>
      </div>

      {/* Interactive Capture Deck: Mic Button + Live Waveform + Audio Upload */}
      <div
        className="rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
        style={{ backgroundColor: 'var(--bg-surface-muted)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-4 min-w-0 flex-1">
          <button
            type="button"
            disabled={isTranscribing || loadingQuery}
            onClick={isRecording ? stopRecording : startRecording}
            className={`px-5 py-3 rounded-full text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-all disabled:opacity-50 ${
              isRecording ? 'bg-red-600 hover:bg-red-700 text-white' : 'matrics-accent-btn'
            }`}
          >
            {isTranscribing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Transcribing...</span>
              </>
            ) : isRecording ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop &amp; Run Query</span>
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" />
                <span>Start Voice Query</span>
              </>
            )}
          </button>

          {/* Real-time Audio Waveform Bars */}
          <div className="flex-1 min-w-0 space-y-1.5">
            <div
              className="flex items-end gap-1 h-8"
              aria-hidden="true"
              data-testid="voice-waveform"
            >
              {levels.map((lvl, idx) => (
                <div
                  key={idx}
                  className="flex-1 rounded-full transition-transform duration-75 origin-bottom"
                  style={{
                    height: '100%',
                    transform: `scaleY(${isRecording ? lvl : 0.14})`,
                    backgroundColor: isRecording
                      ? 'var(--accent-primary)'
                      : 'var(--border-strong)',
                  }}
                />
              ))}
            </div>
            <div className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
              {statusMessage ||
                'Click Start Voice Query to speak, or upload a recorded manager voice note (.wav, .mp3, .webm)'}
            </div>
          </div>
        </div>

        {/* Upload Voice Note Button */}
        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.webm,.m4a,.ogg"
            className="hidden"
            onChange={handleAudioFileChange}
            aria-label="Upload audio clip for transcription"
          />
          <button
            type="button"
            disabled={isRecording || isTranscribing}
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Voice Clip</span>
          </button>
        </div>
      </div>

      {voiceError && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{voiceError}</span>
        </div>
      )}

      {/* Editable Live Transcript & Natural Language Submit Bar */}
      <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="flex-1 relative">
          <input
            type="text"
            aria-label="Voice transcript or natural language business query"
            value={displayText}
            onChange={(e) => {
              setLiveTranscript(e.target.value);
              setInterimTranscript('');
            }}
            placeholder="Spoken transcript appears here — or type e.g., 'What is our profitability?' or 'Check waste levels'"
            className="matrics-input w-full rounded-xl px-4 py-3 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={loadingQuery || isTranscribing || !displayText.trim()}
          className="px-5 py-3 rounded-xl text-xs font-semibold matrics-cta disabled:opacity-40 flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          {loadingQuery ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          <span>Run Metric Query</span>
        </button>
      </form>

      {/* Natural Language Metric Query Starters */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Try asking about key metrics (English &amp; Hindi)
        </div>
        <div className="flex flex-wrap gap-2">
          {VOICE_METRIC_SUGGESTIONS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={loadingQuery || isTranscribing}
              onClick={() => {
                setLiveTranscript(prompt);
                onSubmitQuery(prompt, 'text');
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border text-left transition-colors hover:border-orange-500/70 disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
