import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
} from 'recharts';
import {
  Calendar,
  Users,
  Camera,
  Images,
  HardDrive,
  Activity,
  Cpu,
  UserPlus,
  Trash2,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api, formatBytes, resolveMediaUrl } from '../api/client';

export default function AdminDashboard() {
  const [analytics, setAnalytics] = useState(null);
  const [users, setUsers] = useState([]);
  const [events, setEvents] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [tab, setTab] = useState('analytics'); // 'analytics' | 'events' | 'users' | 'photos'
  const [loading, setLoading] = useState(true);

  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    password: '',
    role: 'photographer',
    studioName: '',
  });
  const [creatingUser, setCreatingUser] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [anRes, uRes, eRes, pRes] = await Promise.all([
        api.get('/admin/analytics'),
        api.get('/admin/users'),
        api.get('/events'),
        api.get('/admin/photos?limit=36'),
      ]);
      setAnalytics(anRes.data);
      setUsers(uRes.data.users || []);
      setEvents(eRes.data.events || []);
      setPhotos(pRes.data.photos || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load admin console');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      setCreatingUser(true);
      await api.post('/admin/users', newUser);
      toast.success(`Created ${newUser.role} account for ${newUser.email}`);
      setNewUser({ name: '', email: '', password: '', role: 'photographer', studioName: '' });
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not create user');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleToggleUserStatus = async (user) => {
    try {
      await api.patch(`/admin/users/${user._id}`, { isActive: !user.isActive });
      toast.success(`${user.name} is now ${!user.isActive ? 'active' : 'suspended'}`);
      loadAll();
    } catch {
      toast.error('Failed to update user');
    }
  };

  const handleRoleChange = async (userId, role) => {
    try {
      await api.patch(`/admin/users/${userId}`, { role });
      toast.success('Role updated');
      loadAll();
    } catch {
      toast.error('Failed to update role');
    }
  };

  const handleDeleteEvent = async (ev) => {
    if (!window.confirm(`Delete event "${ev.title}" and all its photos?`)) return;
    try {
      await api.delete(`/events/${ev._id}`);
      toast.success('Event deleted');
      loadAll();
    } catch {
      toast.error('Failed to delete event');
    }
  };

  const handleDeletePhoto = async (photo) => {
    try {
      await api.delete(`/events/${photo.eventId?._id || photo.eventId}/photos/${photo._id}`);
      toast.success('Photo removed');
      loadAll();
    } catch {
      toast.error('Failed to remove photo');
    }
  };

  if (loading && !analytics) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
      </div>
    );
  }

  const t = analytics?.totals || {};

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
            Platform Administration
          </p>
          <h1 className="font-display text-3xl font-bold text-[#141413]">
            Admin Analytics & Governance
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              analytics?.aiHealth?.online
                ? 'bg-emerald-50 text-emerald-800'
                : 'bg-amber-50 text-amber-800'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            AI Face Engine: {analytics?.aiHealth?.online ? 'Online' : 'Offline (Fallback Active)'}
          </span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Total Events', value: t.totalEvents || 0, icon: Calendar },
          { label: 'Photographers', value: t.totalPhotographers || 0, icon: Camera },
          { label: 'Guests', value: t.totalGuests || 0, icon: Users },
          { label: 'Total Photos', value: t.totalPhotos || 0, icon: Images },
          { label: 'Storage Used', value: formatBytes(t.totalStorageBytes || 0), icon: HardDrive },
          { label: 'Active DSLRs', value: t.activeAgentsCount || 0, icon: Activity },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-[#141413]/10 bg-white p-4 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#6D6A64]">{kpi.label}</span>
              <kpi.icon className="h-4 w-4 text-[#C9A24D]" />
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-[#141413]">{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Navigation Tabs */}
      <div className="mt-8 flex flex-wrap gap-2 border-b border-[#141413]/10 pb-3">
        {[
          { id: 'analytics', label: 'Analytics & Activity' },
          { id: 'events', label: `All Events (${events.length})` },
          { id: 'users', label: `Users & Photographers (${users.length})` },
          { id: 'photos', label: `All Photos (${t.totalPhotos || 0})` },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === item.id
                ? 'bg-[#141413] text-white'
                : 'bg-stone text-[#141413] hover:bg-[#141413]/10'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB: Analytics */}
      {tab === 'analytics' && analytics && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* 14-day Upload Velocity */}
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#141413]">
                14-Day Photo Delivery (DSLR vs Web)
              </h3>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics.uploadsTimeline || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E1D8" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(v) => v.slice(5)} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="dslr"
                      name="DSLR Agent"
                      stackId="1"
                      stroke="#141413"
                      fill="#C9A24D"
                    />
                    <Area
                      type="monotone"
                      dataKey="web"
                      name="Web Studio"
                      stackId="1"
                      stroke="#6D6A64"
                      fill="#E6CC8F"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Category Breakdown */}
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#141413]">
                Photos by Event Category
              </h3>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.categoryBreakdown || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E1D8" />
                    <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="photos" name="Photos" fill="#141413" radius={[8, 8, 0, 0]} />
                    <Bar dataKey="events" name="Events" fill="#C9A24D" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Event-wise Photo Stats */}
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm lg:col-span-7">
              <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-[#141413]">
                Event-Wise Photo Statistics
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#141413]/10 text-[#6D6A64]">
                      <th className="pb-2 font-semibold">Event</th>
                      <th className="pb-2 font-semibold">Category</th>
                      <th className="pb-2 font-semibold">Photos</th>
                      <th className="pb-2 font-semibold">Storage</th>
                      <th className="pb-2 font-semibold">Guests</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#141413]/5">
                    {(analytics.eventStats || []).map((ev) => (
                      <tr key={ev._id}>
                        <td className="py-2.5 font-semibold text-[#141413]">{ev.title}</td>
                        <td className="py-2.5 capitalize text-[#6D6A64]">{ev.category}</td>
                        <td className="py-2.5 font-mono">{ev.photoCount}</td>
                        <td className="py-2.5 font-mono">{formatBytes(ev.totalBytes)}</td>
                        <td className="py-2.5 font-mono">{ev.guestCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Activity */}
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm lg:col-span-5">
              <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-[#141413]">
                Recent Platform Activity
              </h3>
              <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                {(analytics.recentActivity || []).map((act) => (
                  <div
                    key={act._id}
                    className="rounded-xl border border-[#141413]/5 bg-[#FAF8F5] p-3 text-xs"
                  >
                    <p className="font-medium text-[#141413]">{act.summary}</p>
                    <p className="mt-1 font-mono text-[10px] text-[#6D6A64]">
                      {act.action} • {new Date(act.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: All Events */}
      {tab === 'events' && (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {events.map((ev) => (
            <div
              key={ev._id}
              className="rounded-2xl border border-[#141413]/10 bg-white p-5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#C9A24D]">
                    {ev.category} • {ev.status}
                  </span>
                  <h4 className="font-display text-lg font-bold text-[#141413]">{ev.title}</h4>
                  <p className="text-xs text-[#6D6A64]">
                    By {ev.createdBy?.name} • {ev.photoCount} photos ({formatBytes(ev.totalBytes)})
                  </p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-[#141413]/10 pt-3">
                <Link
                  to={ev.sharePath}
                  target="_blank"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#141413] hover:text-[#C9A24D]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Gallery
                </Link>
                <button
                  onClick={() => handleDeleteEvent(ev)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-800"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB: Users & Photographers */}
      {tab === 'users' && (
        <div className="mt-6 space-y-6">
          <form
            onSubmit={handleCreateUser}
            className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm"
          >
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
              <UserPlus className="h-4 w-4 text-[#C9A24D]" />
              Create Photographer / Admin / Guest Account
            </h3>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <input
                type="text"
                required
                placeholder="Full Name"
                value={newUser.name}
                onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              />
              <input
                type="email"
                required
                placeholder="Email"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Password"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              />
              <select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              >
                <option value="photographer">Photographer</option>
                <option value="admin">Admin</option>
                <option value="guest">Guest</option>
              </select>
              <input
                type="text"
                placeholder="Studio Name (optional)"
                value={newUser.studioName}
                onChange={(e) => setNewUser({ ...newUser, studioName: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={creatingUser}
                className="rounded-xl bg-[#141413] px-4 py-2 text-xs font-bold text-white hover:bg-[#2A2926]"
              >
                {creatingUser ? 'Creating...' : 'Create User'}
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#141413]/10 text-[#6D6A64]">
                  <th className="pb-3 font-semibold">Name & Studio</th>
                  <th className="pb-3 font-semibold">Email / Mobile</th>
                  <th className="pb-3 font-semibold">Role</th>
                  <th className="pb-3 font-semibold">Status</th>
                  <th className="pb-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141413]/5">
                {users.map((u) => (
                  <tr key={u._id}>
                    <td className="py-3">
                      <p className="font-semibold text-[#141413]">{u.name}</p>
                      {u.studioName && <p className="text-[11px] text-[#6D6A64]">{u.studioName}</p>}
                    </td>
                    <td className="py-3 font-mono">
                      <p>{u.email || u.phone || '—'}</p>
                      {u.email && u.phone && (
                        <p className="text-[11px] text-[#6D6A64]">{u.phone}</p>
                      )}
                    </td>
                    <td className="py-3">
                      <select
                        value={u.role}
                        onChange={(e) => handleRoleChange(u._id, e.target.value)}
                        className="rounded-lg border border-[#141413]/15 bg-[#FAF8F5] px-2 py-1 text-xs font-semibold"
                      >
                        <option value="admin">admin</option>
                        <option value="photographer">photographer</option>
                        <option value="guest">guest</option>
                      </select>
                    </td>
                    <td className="py-3">
                      {u.isActive ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-600 font-semibold">
                          <AlertTriangle className="h-3.5 w-3.5" /> Suspended
                        </span>
                      )}
                    </td>
                    <td className="py-3">
                      <button
                        onClick={() => handleToggleUserStatus(u)}
                        className="rounded-lg border border-[#141413]/15 px-3 py-1 text-[11px] font-semibold hover:bg-stone"
                      >
                        {u.isActive ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: All Photos */}
      {tab === 'photos' && (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {photos.map((p) => (
            <div
              key={p._id}
              className="group relative aspect-square overflow-hidden rounded-2xl border border-[#141413]/10 bg-white"
            >
              <img
                src={resolveMediaUrl(p.thumbUrl)}
                alt={p.originalName}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/75 p-2 text-[10px] text-white">
                <span className="truncate">{p.eventId?.title || p.album}</span>
                <button
                  onClick={() => handleDeletePhoto(p)}
                  className="ml-1 rounded bg-red-600 p-1 text-white"
                  title="Delete photo"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
