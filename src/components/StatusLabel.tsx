import {
  CheckCircle2,
  Clock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { VerificationStatus } from '../types';

export function VerificationStatusLabel({
  status,
}: {
  status: VerificationStatus;
  isLateAfterCutoff?: boolean;
}) {
  if (status === 'verified') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>Super User Confirmed</span>
      </span>
    );
  }
  if (status === 'admin_verified') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Admin Confirmed · Awaiting Super User</span>
      </span>
    );
  }
  if (status === 'late_flagged' || status === 'confirmed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Agent Confirmed · Needs Admin</span>
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>Correction Needed</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>Pending Confirmation</span>
    </span>
  );
}

export function DocumentConfirmationFlag({
  confirmed,
  roleLabel,
  variant = 'admin',
  compact = false,
}: {
  confirmed: boolean;
  roleLabel: string;
  variant?: 'admin' | 'super';
  compact?: boolean;
}) {
  if (confirmed) {
    return (
      <span
        className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${
          compact ? 'text-[11px]' : 'text-xs'
        } ${variant === 'super' ? 'text-emerald-700' : 'text-indigo-700'}`}
      >
        {variant === 'super' ? (
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{roleLabel}: Confirmed</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 font-medium text-amber-700 whitespace-nowrap ${
        compact ? 'text-[11px]' : 'text-xs'
      }`}
    >
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>{roleLabel}: Not Confirmed</span>
    </span>
  );
}
