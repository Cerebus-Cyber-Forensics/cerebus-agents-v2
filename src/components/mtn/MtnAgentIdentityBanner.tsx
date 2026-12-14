import { ShieldCheck, UserCheck } from 'lucide-react';
import type { MtnAgentSessionInfo } from '../../types/mtnOnboarding';
import { CEREBUS_DEALER_CODE } from '../../types/mtnOnboarding';
import type { ExpandedPhotoTarget } from '../PhotoLightboxModal';

interface MtnAgentIdentityBannerProps {
  session: MtnAgentSessionInfo | null;
  onExpandPhoto?: (photo: ExpandedPhotoTarget) => void;
}

export function MtnAgentIdentityBanner({
  session,
  onExpandPhoto,
}: MtnAgentIdentityBannerProps) {
  const displayName = session?.agentName || 'No Active Agent Selected';
  const initials = (session?.agentName || session?.agentCode || 'AG')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();

  const canZoomPhoto = Boolean(session?.photoThumbUrl || session?.photoDocId);

  return (
    <div className="bg-white border-b border-slate-200">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-3.5 flex items-center gap-3.5 min-w-0">
        {session && canZoomPhoto && onExpandPhoto ? (
          <button
            type="button"
            onClick={() =>
              onExpandPhoto({
                title: `${session.agentName || 'Agent'} (${session.agentCode})`,
                subtitle: session.cerebusTeamLeader
                  ? `Team Leader: ${session.cerebusTeamLeader}`
                  : `Dealer ${CEREBUS_DEALER_CODE}`,
                docId: session.photoDocId,
                fallbackThumbUrl: session.photoThumbUrl,
                fileName: session.photoDocName || `${session.agentCode}-photo.jpg`,
              })
            }
            title="Click to inspect agent profile photo"
            className="w-12 h-12 rounded-xl overflow-hidden border-2 border-[#FFCB05] bg-slate-100 shrink-0 cursor-pointer hover:opacity-90 transition-opacity"
          >
            {session.photoThumbUrl ? (
              <img
                src={session.photoThumbUrl}
                alt={displayName}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="w-full h-full flex items-center justify-center text-sm font-bold text-slate-700">
                {initials}
              </span>
            )}
          </button>
        ) : (
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center text-sm font-extrabold shrink-0 border-2 ${
              session
                ? 'bg-[#FFCB05] text-[#1A1A1A] border-[#F5B700]'
                : 'bg-slate-100 text-slate-500 border-slate-200'
            }`}
          >
            {session ? initials || 'AG' : <UserCheck className="w-5 h-5" />}
          </div>
        )}

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Agent Code
            </span>
            <span className="px-2.5 py-0.5 text-xs font-mono font-extrabold tabular-nums bg-[#FFCB05] text-[#1A1A1A] rounded-md">
              {session?.agentCode || 'UNASSIGNED'}
            </span>
            {session?.cerebusVerified && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                Cerebus Verified
              </span>
            )}
            {session?.complianceStatus && (
              <span className="text-xs text-slate-500 truncate">
                · {session.complianceStatus}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
            <span className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {displayName}
            </span>
            {session?.cerebusTeamLeader && (
              <span className="text-xs text-slate-500 truncate">
                TL: {session.cerebusTeamLeader}
                {session.geographicArea ? ` · ${session.geographicArea}` : ''}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
