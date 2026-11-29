import React, { useEffect, useState } from 'react';
import { ShieldCheck, Trash2, UserPlus, Users, X } from 'lucide-react';
import {
  ROLE_META,
  type StaffBranchScope,
  type StaffMember,
  type StaffRole,
} from '../engine/firestoreValidation';
import { listStaffMembers, removeStaffMember, upsertStaffMember } from '../lib/firestoreRepo';
import type { Branch } from '../engine/types';

interface StaffRolesModalProps {
  open: boolean;
  ownerUid: string;
  branches?: Branch[];
  onInviteByEmail?: (params: {
    email: string;
    displayName: string;
    role: StaffRole;
    branchId: StaffBranchScope;
  }) => unknown;
  onClose: () => void;
}

export function StaffRolesModal({
  open,
  ownerUid,
  branches = [],
  onInviteByEmail,
  onClose,
}: StaffRolesModalProps) {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [uid, setUid] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('cashier');
  const [branchId, setBranchId] = useState<StaffBranchScope>('MAIN');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    listStaffMembers()
      .then((rows) => {
        if (!cancelled) setStaff(rows);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load staff.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Enter the staff member’s Full Name.');
      return;
    }
    if (!uid.trim() && !email.trim()) {
      setError('Enter either the staff member’s Google Email (for instant invite) or Firebase UID.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (!uid.trim() && email.trim() && onInviteByEmail) {
        onInviteByEmail({
          email: email.trim(),
          displayName: displayName.trim(),
          role,
          branchId,
        });
        setDisplayName('');
        setEmail('');
        return;
      }
      const updated = await upsertStaffMember(ownerUid, {
        uid: uid.trim(),
        displayName: displayName.trim(),
        role,
        branchId,
        active: true,
        email: email.trim() || undefined,
      });
      setStaff(updated);
      setUid('');
      setDisplayName('');
      setEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save staff member.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (member: StaffMember) => {
    if (member.uid === ownerUid) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await upsertStaffMember(ownerUid, {
        ...member,
        active: !member.active,
      });
      setStaff(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update staff status.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (targetUid: string) => {
    if (targetUid === ownerUid) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await removeStaffMember(ownerUid, targetUid);
      setStaff(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove staff member.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-roles-title"
    >
      <div
        className="matrics-surface w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-4 border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
              <ShieldCheck className="w-4 h-4" />
              <span>Nandini Delhi Sweets · Role-Based Access</span>
            </div>
            <h2 id="staff-roles-title" className="font-display font-bold text-lg mt-0.5">
              Staff Accounts (Owner · Branch Manager · Cashier · Halwai)
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Invite staff by Google email or activate by UID with exact role and branch permissions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close staff management"
            className="p-1.5 rounded-lg border"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg text-xs bg-red-500/10 text-red-700 dark:text-red-300 border border-red-500/30">
            {error}
          </div>
        )}

        {/* Add / Update Staff Form */}
        <form onSubmit={handleAddStaff} className="p-4 rounded-xl border space-y-3" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}>
          <div className="flex items-center gap-1.5 text-xs font-bold">
            <UserPlus className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
            <span>Invite or Authorize Staff Member</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs space-y-1">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Full Name *</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Master Rameshwar Sahu"
                className="w-full px-3 py-2 rounded-lg border text-xs bg-transparent"
                style={{ borderColor: 'var(--border-strong)' }}
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Google Email (Auto-activates on sign-in)</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. cashier@gmail.com"
                className="w-full px-3 py-2 rounded-lg border text-xs bg-transparent"
                style={{ borderColor: 'var(--border-strong)' }}
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Role</span>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as StaffRole)}
                className="w-full px-3 py-2 rounded-lg border text-xs"
                style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
              >
                <option value="cashier">Cashier — POS Billing &amp; Transfer Receipt</option>
                <option value="halwai">Halwai — Production Batches &amp; Dispatch</option>
                <option value="branch_manager">Branch Manager — Full Assigned Branch Ops</option>
                <option value="owner">Owner — Full Access &amp; Margins</option>
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Assigned Branch</span>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value as StaffBranchScope)}
                className="w-full px-3 py-2 rounded-lg border text-xs"
                style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
              >
                <option value="ALL">All Branches</option>
                {branches.length > 0 ? (
                  branches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.code} · {br.name}
                    </option>
                  ))
                ) : (
                  <option value="MAIN">HQ-01 · Main Production Centre</option>
                )}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <input
              type="text"
              value={uid}
              onChange={(e) => setUid(e.target.value)}
              placeholder="Optional: Firebase UID (leave blank to invite by email)"
              className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border text-xs bg-transparent"
              style={{ borderColor: 'var(--border-strong)' }}
            />
            <button
              type="submit"
              disabled={saving}
              className="matrics-cta px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-50"
            >
              {saving ? 'Saving…' : uid.trim() ? 'Save Staff Role' : 'Send Email Invite'}
            </button>
          </div>
        </form>

        {/* Active Staff Directory */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
              <span>Authorized Staff ({staff.length})</span>
            </span>
          </div>

          {loading ? (
            <div className="p-4 text-xs text-center" style={{ color: 'var(--text-muted)' }}>
              Loading staff directory…
            </div>
          ) : (
            <div className="divide-y rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border-subtle)' }}>
              {staff.map((m) => (
                <div
                  key={m.uid}
                  className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold flex items-center gap-2">
                      <span>{m.displayName}</span>
                      <span
                        className="px-2 py-0.5 rounded text-[10px] font-bold uppercase"
                        style={{
                          backgroundColor: 'var(--bg-surface-muted)',
                          color: 'var(--accent-primary)',
                        }}
                      >
                        {ROLE_META[m.role].label}
                      </span>
                      <span className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                        {m.branchId}
                      </span>
                    </div>
                    <div className="text-[11px] mt-0.5 font-mono-num" style={{ color: 'var(--text-muted)' }}>
                      UID: {m.uid}{m.email ? ` · ${m.email}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {m.uid !== ownerUid && (
                      <>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleToggleActive(m)}
                          className="px-2.5 py-1 rounded-md border text-[11px] font-semibold"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          {m.active ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleDelete(m.uid)}
                          aria-label={`Remove ${m.displayName}`}
                          className="p-1.5 rounded-md border text-red-600 dark:text-red-400"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
