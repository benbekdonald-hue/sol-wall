import React, { useState } from 'react';
import { Check, Copy, KeyRound, ShieldAlert, X } from 'lucide-react';

interface RecoveryPhraseModalProps {
  isOpen: boolean;
  mnemonic: string | null;
  onClose: () => void;
}

export const RecoveryPhraseModal: React.FC<RecoveryPhraseModalProps> = ({
  isOpen,
  mnemonic,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen || !mnemonic) return null;

  const words = mnemonic.trim().split(/\s+/);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(mnemonic);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="phrase-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-slate-700" aria-hidden="true" />
            <h2 id="phrase-modal-title" className="text-base font-bold text-slate-900">
              Frasa Pemulihan (Seed Phrase)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Tutup frasa pemulihan"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Simpan 12 kata ini di tempat yang aman dan jangan bagikan kepada siapa pun. Siapa pun yang memiliki frasa ini dapat mengakses aset on-chain Anda.
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {words.map((word, index) => (
              <div
                key={`${index}-${word}`}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
              >
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {index + 1}.
                </span>
                <span className="font-mono font-semibold text-slate-900">{word}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  <span>Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Salin Frasa</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
