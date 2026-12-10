import React, { useEffect, useState } from 'react';
import { Building2, CheckCircle2, Shield, Upload, UserPlus, Users } from 'lucide-react';
import { BusinessHeader } from '../components/BusinessHeader';
import { OilDropLogo } from '../components/OilDropLogo';
import { useAuth } from '../context/AuthContext';
import { ATTACHMENTS_BUCKET, supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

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
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [members, setMembers] = useState<Tables<'shop_members'>[]>([]);
  const [newMemberUserId, setNewMemberUserId] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<'staff' | 'owner'>('staff');
  const [savingMember, setSavingMember] = useState(false);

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
    const file = e.target.files?.[0];
    if (!file || !shop) return;

    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setMessage({ type: 'error', text: 'Logo must be PNG, JPEG, or WebP.' });
      return;
    }

    setUploadingLogo(true);
    setMessage(null);

    const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
    const filePath = `${shop.id}/logo/shop-logo-${Date.now()}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .upload(filePath, file, { upsert: true, contentType: file.type });

    if (uploadErr) {
      setMessage({ type: 'error', text: uploadErr.message });
      setUploadingLogo(false);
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
    setUploadingLogo(false);
    e.target.value = '';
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
    if (!shop || !newMemberUserId.trim()) return;
    setSavingMember(true);
    setMessage(null);

    const { error } = await supabase.from('shop_members').insert({
      shop_id: shop.id,
      user_id: newMemberUserId.trim(),
      role: newMemberRole,
      full_name: newMemberName.trim() || null,
      is_active: true,
    });

    if (error) {
      setMessage({ type: 'error', text: error.message });
    } else {
      setNewMemberUserId('');
      setNewMemberName('');
      await loadMembers();
      setMessage({ type: 'success', text: 'Shop member access added.' });
    }
    setSavingMember(false);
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
            <label className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-gold-500 hover:bg-gold-600 text-navy-950 font-semibold text-sm cursor-pointer transition">
              <Upload className="w-4 h-4" />
              {uploadingLogo ? 'Uploading...' : 'Upload Custom Logo'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                disabled={uploadingLogo}
                onChange={(e) => void handleLogoUpload(e)}
              />
            </label>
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

        <form onSubmit={handleAddMember} className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200">
          <input
            type="text"
            required
            value={newMemberUserId}
            onChange={(e) => setNewMemberUserId(e.target.value)}
            placeholder="Supabase Auth User UUID"
            className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
          />
          <input
            type="text"
            value={newMemberName}
            onChange={(e) => setNewMemberName(e.target.value)}
            placeholder="Staff Full Name"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          />
          <div className="flex gap-2">
            <select
              value={newMemberRole}
              onChange={(e) => setNewMemberRole(e.target.value as 'staff' | 'owner')}
              className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs flex-1"
            >
              <option value="staff">Staff</option>
              <option value="owner">Owner</option>
            </select>
            <button
              type="submit"
              disabled={savingMember}
              className="inline-flex items-center gap-1 bg-navy-900 text-white px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Auth User ID</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {members.map((m) => {
                const isPrimaryOwner = m.user_id === shop?.owner_id;
                return (
                  <tr key={m.id}>
                    <td className="py-2.5 pr-3 font-medium text-slate-800">
                      {m.full_name || 'Unnamed User'}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-slate-500">
                      {m.user_id}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-xs font-semibold uppercase ${
                          m.role === 'owner'
                            ? 'bg-navy-900 text-gold-400'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {m.role}
                      </span>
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
                    <td className="py-2.5 text-right">
                      {isPrimaryOwner ? (
                        <span className="text-xs text-slate-400">Primary Owner</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void toggleMemberActive(m)}
                          className="text-xs font-semibold text-navy-800 hover:underline cursor-pointer"
                        >
                          {m.is_active ? 'Disable' : 'Enable'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
