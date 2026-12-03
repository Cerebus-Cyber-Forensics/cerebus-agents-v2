import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';

interface FinalConfirmationBanking {
  bankNameAndCode: string;
  accountHolderName: string;
  accountType: string;
  accountNumber: string;
}

interface FinalConfirmationModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  agentCode: string;
  agentName?: string;
  idDocumentType?: string;
  idPassportNumber?: string;
  countryOfBirth?: string;
  teamLeader: string;
  geographicArea?: string;
  banking: FinalConfirmationBanking;
  submitting: boolean;
  submitLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function FinalConfirmationModal({
  open,
  title = 'Final Confirmation, Terms & Conditions',
  subtitle = 'Please review your selected agent code, personal identity, team lead, and banking details before accepting the Terms & Conditions.',
  agentCode,
  agentName,
  idDocumentType,
  idPassportNumber,
  countryOfBirth,
  teamLeader,
  geographicArea,
  banking,
  submitting,
  submitLabel = 'Accept Terms & Final Confirm',
  onCancel,
  onConfirm,
}: FinalConfirmationModalProps) {
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [tickWarningOpen, setTickWarningOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setTermsAccepted(false);
      setTickWarningOpen(false);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmitClick = () => {
    if (!termsAccepted) {
      setTickWarningOpen(true);
      return;
    }
    onConfirm();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="final-confirmation-title"
      className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#0812B8]/10 text-[#0812B8] flex items-center justify-center shrink-0 mt-0.5">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="final-confirmation-title"
                className="text-base font-semibold text-slate-900"
              >
                {title}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            aria-label="Close final confirmation dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Review Summary */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-sm">
              <div>
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                  Selected Agent Code
                </span>
                <span className="font-mono tabular-nums font-bold text-slate-900 text-base">
                  {agentCode || '—'}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                  Selected Team Lead
                </span>
                <span className="font-semibold text-slate-900">
                  {teamLeader || '—'}
                </span>
              </div>
              {geographicArea && (
                <div>
                  <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                    Sales Area
                  </span>
                  <span className="font-medium text-slate-900">
                    {geographicArea}
                  </span>
                </div>
              )}
              {agentName && (
                <div>
                  <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                    Agent Name
                  </span>
                  <span className="font-medium text-slate-900">{agentName}</span>
                </div>
              )}
            </div>

            <div className="pt-3.5 border-t border-slate-200 space-y-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
                Personal Identity Information
              </span>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">
                    {idDocumentType ? `${idDocumentType} Number` : 'ID Number'}
                  </dt>
                  <dd className="font-mono tabular-nums font-medium text-slate-900">
                    {idPassportNumber || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Country of Birth</dt>
                  <dd className="font-medium text-slate-900">
                    {countryOfBirth || '—'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="pt-3.5 border-t border-slate-200 space-y-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
                Banking Details
              </span>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Bank Name & Code</dt>
                  <dd className="font-medium text-slate-900">
                    {banking.bankNameAndCode || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Account Holder Name</dt>
                  <dd className="font-medium text-slate-900">
                    {banking.accountHolderName || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Account Type</dt>
                  <dd className="text-slate-900">{banking.accountType || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Account Number</dt>
                  <dd className="font-mono tabular-nums font-semibold text-slate-900">
                    {banking.accountNumber || '—'}
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Terms and Conditions */}
          <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                Terms & Conditions
              </h3>
              <span className="text-[11px] font-medium text-slate-500">
                Required before submission
              </span>
            </div>

            <div className="text-xs text-slate-600 space-y-2 leading-relaxed max-h-36 overflow-y-auto pr-1">
              <p>
                1. <strong className="text-slate-800">Accuracy Attestation:</strong>{' '}
                I confirm that the selected Cerebus agent code, assigned team lead, personal identity information, and payout banking details listed above are true, complete, and accurate.
              </p>
              <p>
                2. <strong className="text-slate-800">Authorised Payout Account:</strong>{' '}
                I authorise Cerebus Cyber Forensics to record and use the banking details shown above for payout settlement, and acknowledge that incorrect or duplicate bank details may delay disbursement or require verification review.
              </p>
              <p>
                3. <strong className="text-slate-800">Compliance & Audit Record:</strong>{' '}
                I understand that this submission, attached compliance documents, and device GPS coordinates (where permitted) are logged to the Cerebus Payment & Compliance Ledger for audit verification.
              </p>
            </div>

            <label
              className={`flex items-start gap-3 p-3 rounded-lg border transition-colors cursor-pointer ${
                termsAccepted
                  ? 'border-emerald-300 bg-emerald-50/70'
                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100/70'
              }`}
            >
              <input
                type="checkbox"
                checked={termsAccepted}
                disabled={submitting}
                onChange={(e) => {
                  setTermsAccepted(e.target.checked);
                  if (e.target.checked) setTickWarningOpen(false);
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0812B8] focus:ring-blue-600 cursor-pointer shrink-0"
              />
              <span className="text-xs font-medium text-slate-900 leading-snug">
                I have reviewed my selected agent code, ID details, banking details, and selected team lead, and I accept the Terms & Conditions.
              </span>
            </label>

            {!termsAccepted && (
              <div className="flex items-center gap-1.5 text-[11px] text-amber-800">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Please tick the checkbox above to accept the Terms & Conditions before submitting .
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            Back to Edit
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmitClick}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>{submitting ? 'Submitting...' : submitLabel}</span>
          </button>
        </div>
      </div>

      {/* Popup when user clicks submit without ticking checkbox */}
      {tickWarningOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="terms-tick-warning-title"
          className="fixed inset-0 z-[70] bg-slate-900/55 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3
                  id="terms-tick-warning-title"
                  className="text-sm font-semibold text-slate-900"
                >
                  Action Required
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Please tick checkbox to accept the terms
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setTickWarningOpen(false)}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
