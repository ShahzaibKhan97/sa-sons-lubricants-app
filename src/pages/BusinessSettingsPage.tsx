import React, { useEffect, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Building2, CheckCircle2, Edit3, Shield, Upload, UserPlus, Users, X } from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { OilDropLogo } from '../components/OilDropLogo';
import {
  compressImageIfNeeded,
  resolveUploadMimeType,
  validateAttachmentFile,
} from '../components/PendingFilePicker';
import { useAuth } from '../context/AuthContext';
import { ATTACHMENTS_BUCKET, supabase } from '../lib/supabase';
import type { Database, Tables } from '../types/database';

const ALL_PERMISSIONS = [
  'Dashboard',
  'Inventory',
  'Sales',
  'Purchases',
  'Suppliers',
  'Cash & Credit',
  'Expenses',
  'Demand',
  'Reports',
  'Settings',
] as const;

type PermissionKey = (typeof ALL_PERMISSIONS)[number];
type StaffRoleChoice = 'admin' | 'manager' | 'staff';

interface StaffMeta {
  email?: string;
  roleLabel: StaffRoleChoice;
  permissions: PermissionKey[];
}

function getStaffMetaMap(): Record<string, StaffMeta> {
  try {
    return JSON.parse(localStorage.getItem('sa_sons_staff_meta') || '{}');
  } catch {
    return {};
  }
}

function saveStaffMeta(userId: string, meta: StaffMeta): void {
  const all = getStaffMetaMap();
  all[userId] = meta;
  localStorage.setItem('sa_sons_staff_meta', JSON.stringify(all));
}

function defaultPermissionsForRole(role: StaffRoleChoice): PermissionKey[] {
  if (role === 'admin') return [...ALL_PERMISSIONS];
  if (role === 'manager') {
    return ['Dashboard', 'Inventory', 'Sales', 'Purchases', 'Suppliers', 'Cash & Credit', 'Expenses', 'Demand', 'Reports'];
  }
  return ['Dashboard', 'Inventory', 'Sales', 'Cash & Credit', 'Expenses', 'Demand'];
}

export const BusinessSettingsPage: React.FC = () => {
  const { shop, logoUrl, isOwner, refreshShop } = useAuth();

  const [name, setName] = useState('S A & Sons Lubricants');
  const [tagline, setTagline] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneSecondary, setPhoneSecondary] = useState('');
  const [email, setEmail] = useState('');

  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [members, setMembers] = useState<Tables<'shop_members'>[]>([]);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberPassword, setNewMemberPassword] = useState('');
  const [newMemberConfirm, setNewMemberConfirm] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<StaffRoleChoice>('staff');
  const [newMemberPerms, setNewMemberPerms] = useState<PermissionKey[]>(
    defaultPermissionsForRole('staff')
  );
  const [savingMember, setSavingMember] = useState(false);

  const [editingMember, setEditingMember] = useState<Tables<'shop_members'> | null>(null);
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberRole, setEditMemberRole] = useState<StaffRoleChoice>('staff');
  const [editMemberPerms, setEditMemberPerms] = useState<PermissionKey[]>([]);

  useEffect(() => {
    if (!shop) return;
    setName(shop.name || 'S A & Sons Lubricants');
    setTagline(shop.tagline ?? '');
    setAddress(shop.address ?? '');
    setPhone(shop.phone ?? '');
    setPhoneSecondary(shop.phone_secondary ?? '');
    setEmail(shop.email ?? '');
  }, [shop]);

  const loadMembers = async () => {
    if (!shop) return;
    const { data } = await supabase
      .from('shop_members')
      .select('*')
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: true });
    setMembers(data ?? []);
  };

  useEffect(() => {
    if (isOwner && shop) {
      void loadMembers();
    }
  }, [isOwner, shop?.id]);

  if (!isOwner) {
    return (
      <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-6">
        Business Settings and User Permissions are restricted to the shop owner.
      </div>
    );
  }

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    setSaving(true);
    setMessage(null);

    const { error } = await supabase
      .from('shops')
      .update({
        name: name.trim() || 'S A & Sons Lubricants',
        tagline: tagline.trim() || null,
        address: address.trim() || null,
        phone: phone.trim() || null,
        phone_secondary: phoneSecondary.trim() || null,
        email: email.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', shop.id);

    if (error) {
      setMessage({ type: 'error', text: error.message });
    } else {
      await refreshShop();
      setMessage({ type: 'success', text: 'Business settings saved. All bills, receipts, and headers now reflect these details.' });
    }
    setSaving(false);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const input = e.target;
    const rawFile = input.files?.[0];
    if (!rawFile || !shop) {
      input.value = '';
      return;
    }

    const validationErr = validateAttachmentFile(rawFile, true);
    if (validationErr) {
      setMessage({ type: 'error', text: validationErr });
      input.value = '';
      return;
    }

    setUploadingLogo(true);
    setMessage(null);

    try {
      const file = await compressImageIfNeeded(rawFile);
      const mime = resolveUploadMimeType(file);
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const filePath = `${shop.id}/logo/shop-logo-${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from(ATTACHMENTS_BUCKET)
        .upload(filePath, file, { upsert: true, contentType: mime });

      if (uploadErr) {
        setMessage({ type: 'error', text: uploadErr.message });
        return;
      }

      const { error: updateErr } = await supabase
        .from('shops')
        .update({ logo_path: filePath, updated_at: new Date().toISOString() })
        .eq('id', shop.id);

      if (updateErr) {
        setMessage({ type: 'error', text: updateErr.message });
      } else {
        await refreshShop();
        setMessage({ type: 'success', text: 'Shop logo uploaded securely to private storage.' });
      }
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Logo upload failed.',
      });
    } finally {
      setUploadingLogo(false);
      input.value = '';
    }
  };

  const handleClearLogo = async () => {
    if (!shop) return;
    setUploadingLogo(true);
    const { error } = await supabase
      .from('shops')
      .update({ logo_path: null, updated_at: new Date().toISOString() })
      .eq('id', shop.id);
    if (error) {
      setMessage({ type: 'error', text: error.message });
    } else {
      await refreshShop();
      setMessage({ type: 'success', text: 'Reverted to default S A & Sons Lubricants oil-drop logo.' });
    }
    setUploadingLogo(false);
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    setMessage(null);

    if (!newMemberName.trim() || !newMemberEmail.trim() || !newMemberPassword) {
      setMessage({ type: 'error', text: 'Please fill in Staff Name, Email Address, and Password.' });
      return;
    }
    if (newMemberPassword.length < 6) {
      setMessage({ type: 'error', text: 'Password must be at least 6 characters.' });
      return;
    }
    if (newMemberPassword !== newMemberConfirm) {
      setMessage({ type: 'error', text: 'Password and Confirm Password do not match.' });
      return;
    }

    setSavingMember(true);
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
    const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
    // Non-persisting client creates the staff Auth account without signing out the Admin
    const signupClient = createClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: authData, error: authErr } = await signupClient.auth.signUp({
      email: newMemberEmail.trim(),
      password: newMemberPassword,
      options: {
        data: { full_name: newMemberName.trim() },
      },
    });

    if (authErr || !authData.user) {
      setSavingMember(false);
      setMessage({
        type: 'error',
        text:
          authErr?.message ||
          'Could not create staff account. Ensure Email Signups are enabled in Supabase Auth settings.',
      });
      return;
    }

    const dbRole = newMemberRole === 'admin' ? 'owner' : 'staff';
    const { error } = await supabase.from('shop_members').insert({
      shop_id: shop.id,
      user_id: authData.user.id,
      role: dbRole,
      full_name: newMemberName.trim(),
      is_active: true,
    });

    if (error) {
      setSavingMember(false);
      setMessage({ type: 'error', text: error.message });
      return;
    }

    saveStaffMeta(authData.user.id, {
      email: newMemberEmail.trim(),
      roleLabel: newMemberRole,
      permissions: newMemberPerms,
    });

    setNewMemberName('');
    setNewMemberEmail('');
    setNewMemberPassword('');
    setNewMemberConfirm('');
    setNewMemberRole('staff');
    setNewMemberPerms(defaultPermissionsForRole('staff'));
    await loadMembers();
    setMessage({
      type: 'success',
      text: `Staff account created for ${newMemberName.trim()} (${newMemberEmail.trim()}). They can now log in with their email and password.`,
    });
    setSavingMember(false);
  };

  const openEditMember = (m: Tables<'shop_members'>) => {
    const meta = getStaffMetaMap()[m.user_id];
    const roleLabel: StaffRoleChoice =
      meta?.roleLabel ?? (m.role === 'owner' ? 'admin' : 'staff');
    setEditingMember(m);
    setEditMemberName(m.full_name ?? '');
    setEditMemberRole(roleLabel);
    setEditMemberPerms(meta?.permissions ?? defaultPermissionsForRole(roleLabel));
  };

  const handleSaveEditMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    const dbRole = editMemberRole === 'admin' ? 'owner' : 'staff';
    const { error } = await supabase
      .from('shop_members')
      .update({
        full_name: editMemberName.trim() || null,
        role: dbRole,
      })
      .eq('id', editingMember.id);

    if (error) {
      setMessage({ type: 'error', text: error.message });
      return;
    }

    const prevMeta = getStaffMetaMap()[editingMember.user_id];
    saveStaffMeta(editingMember.user_id, {
      email: prevMeta?.email,
      roleLabel: editMemberRole,
      permissions: editMemberPerms,
    });

    setEditingMember(null);
    setMessage({ type: 'success', text: 'Staff details and permissions updated.' });
    await loadMembers();
  };

  const toggleMemberActive = async (member: Tables<'shop_members'>) => {
    if (member.user_id === shop?.owner_id) return;
    const { error } = await supabase
      .from('shop_members')
      .update({ is_active: !member.is_active })
      .eq('id', member.id);
    if (error) {
      setMessage({ type: 'error', text: error.message });
    } else {
      await loadMembers();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2">
          <Building2 className="w-6 h-6 text-gold-600" />
          Business Settings &amp; Access Control
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Configure official shop details displayed on every bill, receipt, Rate List, and printable report.
        </p>
      </div>

      {message && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border flex items-center gap-2 ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{message.text}</span>
        </div>
      )}

      {/* Live Header Preview */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
          Live Bill &amp; Receipt Header Preview
        </div>
        <BusinessHeader
          shop={{
            ...(shop as Tables<'shops'>),
            name: name || 'S A & Sons Lubricants',
            tagline: tagline || null,
            address: address || null,
            phone: phone || null,
            phone_secondary: phoneSecondary || null,
            email: email || null,
          }}
          logoUrl={logoUrl}
          documentTitle="SAMPLE HEADER"
          documentMeta="Synced from Business Settings"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4"
        >
          <h2 className="text-base font-bold text-navy-900 border-b border-slate-100 pb-2">
            Shop Identity &amp; Contact Information
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Official Business Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:ring-2 focus:ring-navy-800 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Tagline / Business Subtitle (optional)
              </label>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="e.g., Wholesale & Retail Engine Oils, Lubricants & Filters"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:ring-2 focus:ring-navy-800 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Shop Address
              </label>
              <textarea
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Enter your actual shop address"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:ring-2 focus:ring-navy-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Primary Phone Number
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Enter primary phone"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:ring-2 focus:ring-navy-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Secondary Phone / WhatsApp
              </label>
              <input
                type="text"
                value={phoneSecondary}
                onChange={(e) => setPhoneSecondary(e.target.value)}
                placeholder="Enter secondary phone (optional)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:ring-2 focus:ring-navy-800 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Business Email (optional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter shop email"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:ring-2 focus:ring-navy-800 focus:outline-none"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="bg-navy-900 hover:bg-navy-800 text-white font-semibold px-5 py-2.5 rounded-lg text-sm cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Business Settings'}
            </button>
          </div>
        </form>

        {/* Logo Upload Card */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-navy-900 border-b border-slate-100 pb-2">
            Business Logo
          </h2>
          <div className="flex flex-col items-center gap-4 py-3">
            <OilDropLogo size={96} logoUrl={logoUrl} />
            <input
              ref={logoInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/heic,.png,.jpg,.jpeg,.webp,.heic"
              className="sr-only"
              tabIndex={-1}
              disabled={uploadingLogo}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => void handleLogoUpload(e)}
            />
            <button
              type="button"
              disabled={uploadingLogo}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                logoInputRef.current?.click();
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-gold-500 hover:bg-gold-600 text-navy-950 font-semibold text-sm cursor-pointer transition disabled:opacity-60"
            >
              <Upload className="w-4 h-4" />
              {uploadingLogo ? 'Uploading...' : 'Upload Custom Logo'}
            </button>
            {shop?.logo_path && (
              <button
                type="button"
                disabled={uploadingLogo}
                onClick={() => void handleClearLogo()}
                className="text-xs text-slate-500 hover:text-red-600 underline cursor-pointer"
              >
                Use Default Oil-Drop Logo
              </button>
            )}
            <p className="text-xs text-slate-500 text-center">
              Stored privately in Supabase Storage (<code>business-attachments</code>) and rendered with signed URLs on all printouts.
            </p>
          </div>
        </div>
      </div>

      {/* Staff & Role Access Management */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-navy-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-gold-600" />
              Staff &amp; Role Access (<code>shop_members</code>)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Staff accounts can create Sales Bills, view inventory, and view the public Rate List — database RLS blocks them from viewing private <strong>B.P</strong> codes, purchases, payments, ledgers, expenses, and edit history.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-full border border-emerald-200">
            <Shield className="w-3.5 h-3.5" />
            DB RLS Enforced
          </span>
        </div>

        <form onSubmit={handleAddMember} className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
          <div className="text-xs font-bold text-navy-900 uppercase tracking-wider">
            Create New Staff / Manager Account
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input
              type="text"
              required
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              placeholder="Staff Name *"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <input
              type="email"
              required
              value={newMemberEmail}
              onChange={(e) => setNewMemberEmail(e.target.value)}
              placeholder="Email Address *"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <input
              type="password"
              required
              minLength={6}
              value={newMemberPassword}
              onChange={(e) => setNewMemberPassword(e.target.value)}
              placeholder="Password (min 6 chars) *"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <input
              type="password"
              required
              minLength={6}
              value={newMemberConfirm}
              onChange={(e) => setNewMemberConfirm(e.target.value)}
              placeholder="Confirm Password *"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <select
              value={newMemberRole}
              onChange={(e) => {
                const r = e.target.value as StaffRoleChoice;
                setNewMemberRole(r);
                setNewMemberPerms(defaultPermissionsForRole(r));
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="staff">Staff</option>
              <option value="manager">Manager</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          <div>
            <div className="text-[11px] font-semibold text-slate-600 mb-1.5">Permissions:</div>
            <div className="flex flex-wrap gap-2">
              {ALL_PERMISSIONS.map((perm) => {
                const checked = newMemberPerms.includes(perm);
                return (
                  <label
                    key={perm}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                      checked
                        ? 'bg-navy-900 text-white border-navy-900'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setNewMemberPerms((prev) =>
                          prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
                        )
                      }
                      className="hidden"
                    />
                    <span>{perm}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingMember}
              className="inline-flex items-center gap-1.5 bg-navy-900 hover:bg-navy-800 text-white px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              <UserPlus className="w-3.5 h-3.5 text-gold-400" />
              {savingMember ? 'Creating Account...' : 'Create Staff Account'}
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Email</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Permissions</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {members.map((m) => {
                const isPrimaryOwner = m.user_id === shop?.owner_id;
                const meta = getStaffMetaMap()[m.user_id];
                const roleDisplay = isPrimaryOwner
                  ? 'Admin'
                  : meta?.roleLabel ?? (m.role === 'owner' ? 'Admin' : 'Staff');
                const permsDisplay = isPrimaryOwner
                  ? ['All Access']
                  : meta?.permissions ?? defaultPermissionsForRole(m.role === 'owner' ? 'admin' : 'staff');
                return (
                  <tr key={m.id}>
                    <td className="py-2.5 pr-3 font-medium text-slate-800">
                      {m.full_name || 'Unnamed User'}
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-600">
                      {meta?.email || (isPrimaryOwner ? shop?.email || 'Owner Account' : 'Linked Account')}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-xs font-semibold uppercase ${
                          roleDisplay === 'Admin' || m.role === 'owner'
                            ? 'bg-navy-900 text-gold-400'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {roleDisplay}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-600 max-w-xs truncate">
                      {permsDisplay.join(', ')}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`text-xs font-semibold ${
                          m.is_active ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {m.is_active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                      {isPrimaryOwner ? (
                        <span className="text-xs text-slate-400">Primary Owner</span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditMember(m)}
                            className="text-xs font-semibold text-navy-800 hover:underline cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 inline mr-0.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleMemberActive(m)}
                            className="text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                          >
                            {m.is_active ? 'Deactivate' : 'Activate'}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Staff Modal */}
      {editingMember && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="bg-navy-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="font-bold text-sm">Edit Staff Access</div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="p-1 rounded hover:bg-navy-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEditMember(e)} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Staff Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editMemberName}
                    onChange={(e) => setEditMemberName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
                  <select
                    value={editMemberRole}
                    onChange={(e) => {
                      const r = e.target.value as StaffRoleChoice;
                      setEditMemberRole(r);
                      setEditMemberPerms(defaultPermissionsForRole(r));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    <option value="staff">Staff</option>
                    <option value="manager">Manager</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-1.5">Permissions</div>
                <div className="flex flex-wrap gap-2">
                  {ALL_PERMISSIONS.map((perm) => {
                    const checked = editMemberPerms.includes(perm);
                    return (
                      <label
                        key={perm}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                          checked
                            ? 'bg-navy-900 text-white border-navy-900'
                            : 'bg-white text-slate-700 border-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setEditMemberPerms((prev) =>
                              prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
                            )
                          }
                          className="hidden"
                        />
                        <span>{perm}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingMember(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
