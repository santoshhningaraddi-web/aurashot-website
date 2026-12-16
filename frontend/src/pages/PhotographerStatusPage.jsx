import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Camera,
  Clock,
  CheckCircle2,
  XCircle,
  RefreshCw,
  MapPin,
  Briefcase,
  Globe,
  Mail,
  Phone,
  LayoutDashboard,
  ExternalLink,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { resolveMediaUrl } from '../api/client';

export default function PhotographerStatusPage() {
  const { user, refreshUser } = useAuth();
  const [refreshing, setRefreshing] = useState(false);

  if (!user) return null;

  const status = user.approvalStatus || 'approved';

  const handleRefresh = async () => {
    try {
      setRefreshing(true);
      await refreshUser();
      toast.success('Application status refreshed');
    } catch {
      toast.error('Could not refresh status');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-xl sm:p-8">
        {/* Approval Status Banner */}
        {status === 'approved' && (
          <div className="flex flex-col gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" />
              <div>
                <span className="inline-block rounded-full bg-emerald-700 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                  Approved Photographer
                </span>
                <h1 className="mt-1 font-display text-2xl font-bold text-emerald-950">
                  Your Studio Account is Approved!
                </h1>
                <p className="mt-0.5 text-xs text-emerald-900">
                  You now have full access to create events, pair DSLR & mobile cameras, and publish AI galleries.
                </p>
              </div>
            </div>
            <Link
              to="/studio"
              className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-[#141413] px-5 py-3 text-xs font-bold text-white transition hover:bg-[#2A2926]"
            >
              <LayoutDashboard className="h-4 w-4 text-[#C9A24D]" />
              Open Photographer Studio
            </Link>
          </div>
        )}

        {status === 'pending' && (
          <div className="flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-700" />
              <div>
                <span className="inline-block rounded-full bg-amber-600 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                  Pending Admin Review
                </span>
                <h1 className="mt-1 font-display text-2xl font-bold text-amber-950">
                  Registration Under Review
                </h1>
                <p className="mt-0.5 text-xs text-amber-900">
                  Your photographer details and contact verification are saved permanently. Once an administrator approves your studio, your dashboard will unlock automatically.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-400 bg-white px-4 py-2 text-xs font-bold text-amber-950 transition hover:bg-amber-100"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Check Status
            </button>
          </div>
        )}

        {status === 'rejected' && (
          <div className="flex flex-col gap-4 rounded-2xl border border-red-200 bg-red-50 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-red-700" />
              <div>
                <span className="inline-block rounded-full bg-red-700 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                  Application Rejected
                </span>
                <h1 className="mt-1 font-display text-2xl font-bold text-red-950">
                  Photographer Application Not Approved
                </h1>
                <p className="mt-1 text-xs font-medium text-red-900">
                  Reason: {user.rejectionReason || 'Please contact AuraShot administration for more details.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-red-300 bg-white px-4 py-2 text-xs font-bold text-red-900"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        )}

        {/* Submitted Registration Profile Summary */}
        <div className="mt-6 rounded-2xl border border-[#141413]/10 bg-[#FAF8F5] p-5">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#141413]/15 bg-white">
              {user.profilePhotoUrl ? (
                <img
                  src={resolveMediaUrl(user.profilePhotoUrl)}
                  alt={user.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Camera className="h-7 w-7 text-[#C9A24D]" />
              )}
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-[#141413]">{user.name}</h2>
              <p className="text-sm font-semibold text-[#9A7424]">
                {user.studioName || 'Independent Photographer'}
              </p>
              {user.appliedAt && (
                <p className="mt-0.5 text-[11px] text-[#6D6A64]">
                  Applied on {new Date(user.appliedAt).toLocaleString()}
                </p>
              )}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 border-t border-[#141413]/10 pt-4 text-xs sm:grid-cols-2">
            <div className="flex items-center gap-2 text-[#141413]">
              <Mail className="h-4 w-4 text-[#C9A24D]" />
              <span className="font-mono">{user.email || '—'}</span>
              {user.emailVerified && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  Verified
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[#141413]">
              <Phone className="h-4 w-4 text-[#C9A24D]" />
              <span className="font-mono">{user.phone || '—'}</span>
              {user.phoneVerified && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  Verified
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[#141413]">
              <MapPin className="h-4 w-4 text-[#C9A24D]" />
              <span>{user.location || 'Not provided'}</span>
            </div>
            <div className="flex items-center gap-2 text-[#141413]">
              <Briefcase className="h-4 w-4 text-[#C9A24D]" />
              <span>{user.experience || 'Not provided'}</span>
            </div>
            {user.portfolioUrl && (
              <div className="flex items-center gap-2 sm:col-span-2">
                <Globe className="h-4 w-4 shrink-0 text-[#C9A24D]" />
                <a
                  href={user.portfolioUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#141413] underline decoration-[#C9A24D]"
                >
                  {user.portfolioUrl}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
