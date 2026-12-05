import { useEffect, useState } from "react";
import {
  Building2,
  Check,
  Copy,
  Edit,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import SEO from "../../seo/SEO";
import BentoIcon from "../../components/ui/BentoIcons";
import apiClient from "../../services/api/apiClient";
import { adminService } from "../../services/adminService";
import { campusDirectoryService } from "../../services/campusDirectoryService";
import { bentoToast } from "../../utils/bentoToast";
import { uiText } from "../../content/uiText";

const emptyOrganization = () => ({
  name: "",
  organization_type: "student_organization",
  parent_id: "",
  faculty_id: "",
  contact_email: "",
  contact_phone: "",
  is_active: true,
  create_admin_account: true,
  admin_name: "",
  admin_email: "",
  admin_password: "",
});

function generateStrongPassword(length = 12) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$!";
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export default function MasterOrganizationsPage() {
  const [orgs, setOrgs] = useState([]);
  const [faculties, setFaculties] = useState([]);
  const [modalOrg, setModalOrg] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const [deleteOrphanAdmins, setDeleteOrphanAdmins] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Tampilkan / salin kredensial admin di tabel
  const [revealedIds, setRevealedIds] = useState({});
  const [copiedKey, setCopiedKey] = useState("");

  // Modal Edit Kredensial (Email & Password) Event Admin
  const [credModal, setCredModal] = useState(null);
  const [editEmail, setEditEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(true);
  const [savingCreds, setSavingCreds] = useState(false);

  // Modal Hapus Akun Event Admin (untuk hapus akun duplikat/lama)
  const [confirmDelAdmin, setConfirmDelAdmin] = useState(null);
  const [deletingAdmin, setDeletingAdmin] = useState(false);

  // Modal Tambah Akun Event Admin (hanya saat organisasi belum punya akun)
  const [addAdminModal, setAddAdminModal] = useState(null);
  const [newAdminForm, setNewAdminForm] = useState({
    admin_name: "",
    admin_email: "",
    admin_password: "",
  });
  const [showAddAdminPass, setShowAddAdminPass] = useState(true);
  const [savingNewAdmin, setSavingNewAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    const fetchData = async () => {
      try {
        const [organizations, facultyRows] = await Promise.all([
          adminService.getOrganizations(),
          campusDirectoryService.getFaculties(),
        ]);
        if (active) {
          setOrgs(organizations);
          setFaculties(facultyRows);
        }
      } catch (error) {
        if (active) bentoToast.error(uiText.common.actionFailed, error.message || uiText.common.tryAgain);
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchData();
    return () => { active = false; };
  }, []);

  const parentOptions = orgs.filter((organization) => organization.is_active && organization.id !== modalOrg?.id);

  const toggleReveal = (userId) => {
    setRevealedIds((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  const handleCopy = async (text, key, label) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      bentoToast.success(uiText.master.copiedTitle, uiText.master.copiedDesc({ label }));
      setTimeout(() => setCopiedKey((curr) => (curr === key ? "" : curr)), 1800);
    } catch {
      bentoToast.error(uiText.master.copyFailedTitle, uiText.master.copyFailedDesc);
    }
  };

  const openCreateModal = () => {
    setShowPassword(false);
    setModalOrg(emptyOrganization());
  };

  const openEditModal = (organization) => {
    setShowPassword(false);
    setModalOrg({
      id: organization.id,
      name: organization.name || "",
      organization_type: organization.organization_type || organization.type || "student_organization",
      parent_id: organization.parent_id ? String(organization.parent_id) : "",
      faculty_id: organization.faculty_id ? String(organization.faculty_id) : "",
      contact_email: organization.contact_email || "",
      contact_phone: organization.contact_phone || "",
      is_active: Boolean(organization.is_active),
      create_admin_account: false,
      admin_name: "",
      admin_email: "",
      admin_password: "",
    });
  };

  const openDeleteModal = (organization) => {
    setDeleteOrphanAdmins(true);
    setConfirmDel(organization);
  };

  const openCredModal = (organization, admin) => {
    setCredModal({ org: organization, admin });
    setEditEmail(admin.email || "");
    setNewPassword("");
    setShowNewPassword(true);
  };

  const openAddAdminModal = (organization) => {
    setAddAdminModal(organization);
    setNewAdminForm({
      admin_name: `Admin ${organization.name}`,
      admin_email: "",
      admin_password: generateStrongPassword(10),
    });
    setShowAddAdminPass(true);
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (!/^[a-z0-9_-]{1,40}$/.test(modalOrg.organization_type)) {
      bentoToast.error(uiText.master.invalidOrgTypeTitle, uiText.master.invalidOrgTypeDesc);
      return;
    }

    if (!modalOrg.id && modalOrg.create_admin_account) {
      if (!modalOrg.admin_name.trim() || !modalOrg.admin_email.trim()) {
        bentoToast.error(uiText.master.incompleteAdminTitle, uiText.master.incompleteAdminDesc);
        return;
      }
      if (modalOrg.admin_password.length < 8) {
        bentoToast.error(uiText.master.pwTooShortTitle, uiText.master.pwTooShortDesc);
        return;
      }
    }

    setSaving(true);
    try {
      const createdWithAccount = !modalOrg.id && modalOrg.create_admin_account;
      const createdEmail = modalOrg.admin_email.trim();
      const updated = await adminService.saveOrganization(modalOrg);
      setOrgs(updated);
      setModalOrg(null);
      bentoToast.success(
        modalOrg.id ? uiText.master.orgUpdatedTitle : uiText.master.orgCreatedTitle,
        createdWithAccount
          ? uiText.master.orgCreatedWithAdminDesc({ name: modalOrg.name, email: createdEmail })
          : modalOrg.name
      );
    } catch (error) {
      const detail = Object.values(error.errors || {}).flat()[0] || error.message || uiText.common.tryAgain;
      bentoToast.error(uiText.common.actionFailed, detail);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateCreds = async (event) => {
    event.preventDefault();
    if (!credModal) return;

    const cleanEmail = editEmail.trim().toLowerCase();
    const emailChanged = cleanEmail !== (credModal.admin.email || "").toLowerCase();

    if (newPassword.length > 0 && newPassword.length < 8) {
      bentoToast.error(uiText.master.pwTooShortTitle, uiText.master.pwTooShortDesc);
      return;
    }
    if (!emailChanged && newPassword.length < 8) {
      bentoToast.error(uiText.master.pwTooShortTitle, uiText.master.pwTooShortDesc);
      return;
    }

    setSavingCreds(true);
    try {
      const { org, admin } = credModal;
      const payload = { email: cleanEmail };
      if (newPassword.length >= 8) {
        payload.password = newPassword;
      }

      await apiClient.patch(`/master/organizations/${org.id}/admin-accounts/${admin.id}/password`, payload);
      const updated = await adminService.getOrganizations();
      setOrgs(updated);
      if (newPassword.length >= 8) {
        setRevealedIds((prev) => ({ ...prev, [admin.id]: true }));
      }
      setCredModal(null);
      setNewPassword("");
      bentoToast.updated(
        uiText.master.credsUpdatedTitle,
        uiText.master.credsUpdatedDesc({ email: cleanEmail })
      );
    } catch (error) {
      const detail = Object.values(error.errors || {}).flat()[0] || error.message || uiText.master.passUpdateFailedDesc;
      bentoToast.error(uiText.master.passUpdateFailedTitle, detail);
    } finally {
      setSavingCreds(false);
    }
  };

  const handleDeleteAdminAccount = async () => {
    if (!confirmDelAdmin || deletingAdmin) return;
    setDeletingAdmin(true);
    try {
      const { org, admin } = confirmDelAdmin;
      const res = await apiClient.delete(`/master/organizations/${org.id}/admin-accounts/${admin.id}`);
      const updated = await adminService.getOrganizations();
      setOrgs(updated);
      setConfirmDelAdmin(null);
      bentoToast.deleted(uiText.common.delete, res.data?.message || admin.email);
    } catch (error) {
      const detail = Object.values(error.errors || {}).flat()[0] || error.message || uiText.common.actionFailed;
      bentoToast.error(uiText.common.actionFailed, detail);
    } finally {
      setDeletingAdmin(false);
    }
  };

  const handleCreateAdminAccount = async (event) => {
    event.preventDefault();
    if (!addAdminModal) return;
    if (newAdminForm.admin_password.length < 8) {
      bentoToast.error(uiText.master.pwTooShortTitle, uiText.master.pwTooShortDesc);
      return;
    }

    setSavingNewAdmin(true);
    try {
      const res = await apiClient.post(
        `/master/organizations/${addAdminModal.id}/admin-accounts`,
        {
          admin_name: newAdminForm.admin_name.trim(),
          admin_email: newAdminForm.admin_email.trim().toLowerCase(),
          admin_password: newAdminForm.admin_password,
        }
      );
      const updated = await adminService.getOrganizations();
      setOrgs(updated);
      if (res.data?.data?.id) {
        setRevealedIds((prev) => ({ ...prev, [res.data.data.id]: true }));
      }
      const createdEmail = newAdminForm.admin_email.trim();
      setAddAdminModal(null);
      bentoToast.success(uiText.master.adminAddedTitle, uiText.master.adminAddedDesc({ email: createdEmail }));
    } catch (error) {
      const detail = Object.values(error.errors || {}).flat()[0] || error.message || uiText.master.adminAddFailedDesc;
      bentoToast.error(uiText.master.adminAddFailedTitle, detail);
    } finally {
      setSavingNewAdmin(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDel || deleting) return;
    setDeleting(true);
    try {
      const res = await apiClient.delete(`/master/organizations/${confirmDel.id}`, {
        params: { delete_orphan_admins: deleteOrphanAdmins ? 1 : 0 },
      });
      const updated = await adminService.getOrganizations();
      setOrgs(updated);
      const deletedName = confirmDel.name;
      setConfirmDel(null);
      bentoToast.deleted(
        uiText.master.orgDeletedTitle,
        res.data?.message || uiText.master.orgDeletedDesc({ name: deletedName })
      );
    } catch (error) {
      const detail = Object.values(error.errors || {}).flat()[0] || error.message || uiText.master.deleteOrgFailedDesc;
      bentoToast.error(uiText.master.deleteOrgFailedTitle, detail);
    } finally {
      setDeleting(false);
    }
  };

  const inputCls =
    "w-full px-4 py-2.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/25 dark:border-slate-700 text-sm text-[#102B69] dark:text-white focus:border-[#102B69] dark:focus:border-[#D6F45A] focus:outline-none";

  const credEmailChanged = credModal
    ? editEmail.trim().toLowerCase() !== (credModal.admin.email || "").toLowerCase()
    : false;
  const credCanSubmit =
    editEmail.trim().length > 0 &&
    (newPassword.length >= 8 || (newPassword.length === 0 && credEmailChanged));

  return (
    <div className="space-y-6">
      <SEO title={`${uiText.master.organizations} | UPA TIK`} noIndex />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <BentoIcon name="org" tone="lime" size="sm" />
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#102B69] dark:text-white">
              {uiText.master.orgPageTitle}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {uiText.master.orgPageSub}
            </p>
          </div>
        </div>
        <button
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-xs font-extrabold shadow-[0_3px_0_0_#102B69] hover:brightness-95 transition"
        >
          <Plus className="w-4 h-4" /> {uiText.master.addOrgBtn}
        </button>
      </div>

      <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#EAF1FF] dark:bg-[#0B1222] border-b-2 border-[#102B69] dark:border-[#D6F45A]/50 text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] uppercase">
            <tr>
              <th className="p-4">{uiText.master.colOrg}</th>
              <th className="p-4">{uiText.master.colParentFaculty}</th>
              <th className="p-4">{uiText.master.colAdminCreds}</th>
              <th className="p-4">{uiText.master.colStatus}</th>
              <th className="p-4 text-right">{uiText.admin.colActions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={5} className="p-6 text-center text-slate-500">{uiText.master.loadingOrgs}</td>
              </tr>
            ) : orgs.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-6 text-center text-slate-500">{uiText.master.noOrgs}</td>
              </tr>
            ) : orgs.map((organization) => {
              const admins = Array.isArray(organization.admin_accounts) ? organization.admin_accounts : [];
              return (
                <tr key={organization.id} className="hover:bg-[#F5F7FC] dark:hover:bg-slate-800/40 align-top">
                  <td className="p-4">
                    <p className="font-extrabold text-[#102B69] dark:text-white">{organization.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {organization.organization_type} • {organization.slug}
                    </p>
                  </td>
                  <td className="p-4 text-xs text-slate-600 dark:text-slate-300">
                    <p>{organization.parent_name || "-"}</p>
                    <p className="text-slate-400">{organization.faculty || "-"}</p>
                  </td>

                  {/* Kolom Bento Kredensial Event Admin (1 Organisasi = 1 Akun) */}
                  <td className="p-4 min-w-[320px]">
                    {admins.length === 0 ? (
                      <div className="rounded-2xl border-2 border-dashed border-black/40 dark:border-slate-600 bg-[#F5F7FC] dark:bg-[#090F1E] px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          {uiText.master.noAdminAccount}
                        </span>
                        <button
                          type="button"
                          onClick={() => openAddAdminModal(organization)}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#D6F45A] text-black border-2 border-black shadow-[0_2px_0_0_#000000] text-[11px] font-extrabold hover:brightness-95 transition shrink-0"
                        >
                          <UserPlus className="w-3 h-3" /> {uiText.master.createAccountBtn}
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {admins.map((admin) => {
                          const isRevealed = Boolean(revealedIds[admin.id]);
                          const hasPass = Boolean(admin.password_plain);
                          return (
                            <div
                              key={admin.id}
                              className="rounded-2xl bg-white dark:bg-[#0B1222] border-2 border-black dark:border-[#D6F45A] shadow-[0_3px_0_0_#000000] dark:shadow-[0_3px_0_0_#D6F45A] overflow-hidden"
                            >
                              {/* Strip Email */}
                              <div className="px-3 py-2 bg-[#EAF1FF]/70 dark:bg-[#13203B] border-b-2 border-black dark:border-[#D6F45A]/60 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Mail className="w-3.5 h-3.5 text-black dark:text-[#D6F45A] shrink-0" />
                                  <span className="text-xs font-extrabold text-black dark:text-white truncate">
                                    {admin.email}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(admin.email, `email-${admin.id}`, uiText.common.email)}
                                    title={uiText.master.copyEmailTooltip}
                                    className="p-1.5 rounded-lg bg-white dark:bg-[#090F1E] border border-black dark:border-[#D6F45A] text-black dark:text-[#D6F45A] hover:bg-[#D6F45A] hover:text-black transition"
                                  >
                                    {copiedKey === `email-${admin.id}` ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDelAdmin({ org: organization, admin })}
                                    title={uiText.master.deleteAdminTooltip}
                                    className="p-1.5 rounded-lg bg-[#FF5A5F] border border-black text-white hover:brightness-95 transition"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Strip Password & Aksi */}
                              <div className="px-3 py-2 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="px-1.5 py-0.5 rounded-md bg-black dark:bg-[#D6F45A] text-white dark:text-[#102B69] text-[10px] font-extrabold tracking-wider shrink-0">
                                    {uiText.master.passShortLabel}
                                  </span>
                                  {hasPass ? (
                                    <code className="text-xs font-mono font-extrabold text-[#1649B8] dark:text-[#D6F45A] truncate">
                                      {isRevealed ? admin.password_plain : "••••••••••"}
                                    </code>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 border border-black/50 dark:border-amber-400/60 text-[11px] font-bold text-amber-900 dark:text-amber-200 truncate">
                                      {uiText.master.passNotSaved}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {hasPass && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => toggleReveal(admin.id)}
                                        title={isRevealed ? uiText.master.hidePassTooltip : uiText.master.showPassTooltip}
                                        className="p-1.5 rounded-lg bg-white dark:bg-[#090F1E] border border-black dark:border-[#D6F45A] text-black dark:text-[#D6F45A] hover:bg-[#EAF1FF] dark:hover:bg-slate-800 transition"
                                      >
                                        {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleCopy(admin.password_plain, `pass-${admin.id}`, uiText.common.password)}
                                        title={uiText.master.copyPassTooltip}
                                        className="p-1.5 rounded-lg bg-white dark:bg-[#090F1E] border border-black dark:border-[#D6F45A] text-black dark:text-[#D6F45A] hover:bg-[#EAF1FF] dark:hover:bg-slate-800 transition"
                                      >
                                        {copiedKey === `pass-${admin.id}` ? (
                                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        ) : (
                                          <Copy className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openCredModal(organization, admin)}
                                    title={uiText.master.editCredsModalTitle}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#D6F45A] text-black border-2 border-black shadow-[0_2px_0_0_#000000] text-[11px] font-extrabold hover:brightness-95 active:translate-y-[1px] active:shadow-none transition"
                                  >
                                    <KeyRound className="w-3 h-3" /> {uiText.master.editCredsBtn}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </td>

                  <td className="p-4">
                    <span
                      className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-extrabold border-2 ${
                        organization.is_active
                          ? "bg-[#D6F45A] text-black border-black"
                          : "bg-slate-200 text-slate-600 border-slate-400"
                      }`}
                    >
                      {organization.is_active ? uiText.common.active : uiText.common.inactive}
                    </span>
                  </td>
                  <td className="p-4">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(organization)}
                        title={uiText.common.edit}
                        className="p-2 rounded-xl border-2 border-[#102B69] dark:border-[#D6F45A] bg-white dark:bg-[#090F1E] text-[#102B69] dark:text-[#D6F45A] hover:bg-[#D6F45A] hover:text-[#102B69] transition"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openDeleteModal(organization)}
                        title={uiText.common.delete}
                        className="p-2 rounded-xl border-2 border-[#102B69] bg-[#FF5A5F] text-white hover:brightness-95 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Modal Tambah / Edit Organisasi */}
      {modalOrg && (
        <div className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow rounded-3xl max-w-xl w-full p-6 space-y-4 my-auto max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#1649B8] dark:text-[#D6F45A]" />
              <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
                {modalOrg.id ? uiText.master.editOrgModal : uiText.master.addOrgModal}
              </h3>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                {uiText.master.orgNameLabel}
                <input
                  required
                  maxLength={160}
                  value={modalOrg.name}
                  onChange={(event) => setModalOrg({ ...modalOrg, name: event.target.value })}
                  className={`${inputCls} mt-1`}
                  placeholder={uiText.master.orgNamePh}
                />
              </label>

              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                {uiText.master.orgTypeLabel}
                <input
                  required
                  maxLength={40}
                  pattern="[a-z0-9_-]+"
                  value={modalOrg.organization_type}
                  onChange={(event) => setModalOrg({ ...modalOrg, organization_type: event.target.value })}
                  className={`${inputCls} mt-1`}
                  placeholder={uiText.master.orgTypePh}
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                  {uiText.master.parentOrgLabel}
                  <select
                    value={modalOrg.parent_id}
                    onChange={(event) => setModalOrg({ ...modalOrg, parent_id: event.target.value })}
                    className={`${inputCls} mt-1`}
                  >
                    <option value="">{uiText.common.none}</option>
                    {parentOptions.map((parent) => (
                      <option key={parent.id} value={parent.id}>{parent.name}</option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                  {uiText.master.facultyLabel}
                  <select
                    value={modalOrg.faculty_id}
                    onChange={(event) => setModalOrg({ ...modalOrg, faculty_id: event.target.value })}
                    className={`${inputCls} mt-1`}
                  >
                    <option value="">{uiText.master.noFacultyOption}</option>
                    {faculties.map((faculty) => (
                      <option key={faculty.id} value={faculty.id}>{faculty.name}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                  {uiText.master.contactEmailLabel}
                  <input
                    type="email"
                    maxLength={254}
                    value={modalOrg.contact_email}
                    onChange={(event) => setModalOrg({ ...modalOrg, contact_email: event.target.value })}
                    className={`${inputCls} mt-1`}
                    placeholder="hmj@undiksha.ac.id"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                  {uiText.master.contactPhoneLabel}
                  <input
                    maxLength={40}
                    value={modalOrg.contact_phone}
                    onChange={(event) => setModalOrg({ ...modalOrg, contact_phone: event.target.value })}
                    className={`${inputCls} mt-1`}
                    placeholder="08xxxxxxxxxx"
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={modalOrg.is_active}
                  onChange={(event) => setModalOrg({ ...modalOrg, is_active: event.target.checked })}
                />
                {uiText.master.orgActiveCheckbox}
              </label>
            </div>

            {!modalOrg.id && (
              <div className="rounded-2xl bg-[#EAF1FF] dark:bg-[#090F1E] border-2 border-black dark:border-[#D6F45A] p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A] shrink-0" />
                  <div>
                    <p className="text-xs font-extrabold text-[#102B69] dark:text-white">
                      {uiText.master.orgAdminSectionTitle}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      {uiText.master.orgAdminSectionSub}
                    </p>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-bold text-[#102B69] dark:text-[#D6F45A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={modalOrg.create_admin_account}
                    onChange={(event) =>
                      setModalOrg({ ...modalOrg, create_admin_account: event.target.checked })
                    }
                  />
                  {uiText.master.createAdminCheckbox}
                </label>

                {modalOrg.create_admin_account && (
                  <div className="space-y-3 pt-1">
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                      {uiText.master.adminNameLabel}
                      <input
                        required
                        maxLength={160}
                        value={modalOrg.admin_name}
                        onChange={(event) => setModalOrg({ ...modalOrg, admin_name: event.target.value })}
                        className={`${inputCls} mt-1 bg-white dark:bg-[#111A2E]`}
                        placeholder={uiText.master.adminNamePh}
                      />
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                        {uiText.master.adminEmailLabel}
                        <input
                          required
                          type="email"
                          maxLength={254}
                          value={modalOrg.admin_email}
                          onChange={(event) => setModalOrg({ ...modalOrg, admin_email: event.target.value })}
                          className={`${inputCls} mt-1 bg-white dark:bg-[#111A2E]`}
                          placeholder="admin.ormawa@undiksha.ac.id"
                        />
                      </label>

                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                        {uiText.master.adminPassLabel}
                        <div className="relative mt-1">
                          <input
                            required
                            type={showPassword ? "text" : "password"}
                            minLength={8}
                            maxLength={72}
                            value={modalOrg.admin_password}
                            onChange={(event) =>
                              setModalOrg({ ...modalOrg, admin_password: event.target.value })
                            }
                            className={`${inputCls} bg-white dark:bg-[#111A2E] pr-10`}
                            placeholder={uiText.master.adminPassPh}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={uiText.auth.togglePasswordAria}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-[#102B69] dark:hover:text-[#D6F45A]"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOrg(null)}
                className="px-4 py-2 rounded-full border-2 border-[#102B69] dark:border-slate-600 text-xs font-extrabold"
              >
                {uiText.common.cancel}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-full bg-[#102B69] dark:bg-[#D6F45A] text-[#D6F45A] dark:text-[#102B69] text-xs font-extrabold disabled:opacity-50"
              >
                {saving ? uiText.common.saving : uiText.common.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Kredensial (Email & Password) Event Admin */}
      {credModal && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => !savingCreds && setCredModal(null)}
          className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleUpdateCreds}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#111A2E] border-2 border-black dark:border-[#D6F45A] shadow-[0_6px_0_0_#000000] dark:shadow-[0_6px_0_0_#D6F45A] rounded-3xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-2xl bg-[#D6F45A] border-2 border-black text-black flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="font-display font-extrabold text-base text-[#102B69] dark:text-white">
                    {uiText.master.editCredsModalTitle}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {credModal.org.name} • {credModal.admin.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingCreds}
                onClick={() => setCredModal(null)}
                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                {uiText.master.adminEmailLabel} *
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className={`${inputCls} mt-1`}
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                    {credEmailChanged ? uiText.master.newPassOptionalLabel : uiText.master.newPassLabel}
                  </label>
                  <button
                    type="button"
                    onClick={() => setNewPassword(generateStrongPassword(12))}
                    className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#1649B8] dark:text-[#D6F45A] hover:underline"
                  >
                    <RefreshCw className="w-3 h-3" /> {uiText.master.generateAutoBtn}
                  </button>
                </div>
                <div className="relative">
                  <input
                    required={!credEmailChanged}
                    type={showNewPassword ? "text" : "password"}
                    minLength={newPassword.length > 0 ? 8 : undefined}
                    maxLength={72}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={uiText.master.newPassPh}
                    className={`${inputCls} pr-10 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {uiText.master.sessionRevokeNotice}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingCreds}
                onClick={() => setCredModal(null)}
                className="px-4 py-2 rounded-full border-2 border-[#102B69] dark:border-slate-600 text-xs font-extrabold"
              >
                {uiText.common.cancel}
              </button>
              <button
                type="submit"
                disabled={savingCreds || !credCanSubmit}
                className="px-5 py-2 rounded-full bg-[#102B69] dark:bg-[#D6F45A] text-[#D6F45A] dark:text-[#102B69] border-2 border-black text-xs font-extrabold disabled:opacity-50"
              >
                {savingCreds ? uiText.common.saving : uiText.common.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tambah Akun Event Admin (saat organisasi belum memiliki akun) */}
      {addAdminModal && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => !savingNewAdmin && setAddAdminModal(null)}
          className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateAdminAccount}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#111A2E] border-2 border-black dark:border-[#D6F45A] shadow-[0_6px_0_0_#000000] dark:shadow-[0_6px_0_0_#D6F45A] rounded-3xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-extrabold text-base text-[#102B69] dark:text-white">
                  {uiText.master.addAdminModalTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">{addAdminModal.name}</p>
              </div>
              <button
                type="button"
                disabled={savingNewAdmin}
                onClick={() => setAddAdminModal(null)}
                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                {uiText.master.adminNameLabel} *
                <input
                  required
                  maxLength={160}
                  value={newAdminForm.admin_name}
                  onChange={(e) => setNewAdminForm({ ...newAdminForm, admin_name: e.target.value })}
                  className={`${inputCls} mt-1`}
                />
              </label>

              <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                {uiText.master.adminEmailLabel} *
                <input
                  required
                  type="email"
                  maxLength={254}
                  value={newAdminForm.admin_email}
                  onChange={(e) => setNewAdminForm({ ...newAdminForm, admin_email: e.target.value })}
                  placeholder="admin.ormawa@undiksha.ac.id"
                  className={`${inputCls} mt-1`}
                />
              </label>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                    {uiText.master.adminPassLabel} *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setNewAdminForm({ ...newAdminForm, admin_password: generateStrongPassword(12) })
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#1649B8] dark:text-[#D6F45A] hover:underline"
                  >
                    <RefreshCw className="w-3 h-3" /> {uiText.master.randomizeBtn}
                  </button>
                </div>
                <div className="relative">
                  <input
                    required
                    type={showAddAdminPass ? "text" : "password"}
                    minLength={8}
                    maxLength={72}
                    value={newAdminForm.admin_password}
                    onChange={(e) =>
                      setNewAdminForm({ ...newAdminForm, admin_password: e.target.value })
                    }
                    className={`${inputCls} pr-10 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAddAdminPass((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500"
                  >
                    {showAddAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingNewAdmin}
                onClick={() => setAddAdminModal(null)}
                className="px-4 py-2 rounded-full border-2 border-[#102B69] dark:border-slate-600 text-xs font-extrabold"
              >
                {uiText.common.cancel}
              </button>
              <button
                type="submit"
                disabled={savingNewAdmin}
                className="px-5 py-2 rounded-full bg-[#D6F45A] text-black border-2 border-black shadow-[0_2px_0_0_#000000] text-xs font-extrabold disabled:opacity-50"
              >
                {savingNewAdmin ? uiText.common.saving : uiText.master.createAccountBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Akun Event Admin */}
      {confirmDelAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => !deletingAdmin && setConfirmDelAdmin(null)}
          className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#111A2E] border-2 border-black dark:border-[#D6F45A] shadow-[0_6px_0_0_#000000] dark:shadow-[0_6px_0_0_#D6F45A] rounded-3xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
              {uiText.master.deleteAdminTitle}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {uiText.master.deleteAdminDesc({
                email: confirmDelAdmin.admin.email,
                org: confirmDelAdmin.org.name,
              })}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingAdmin}
                onClick={() => setConfirmDelAdmin(null)}
                className="px-4 py-2 rounded-full border-2 border-[#102B69] dark:border-slate-600 text-xs font-extrabold disabled:opacity-50"
              >
                {uiText.common.cancel}
              </button>
              <button
                type="button"
                disabled={deletingAdmin}
                onClick={handleDeleteAdminAccount}
                className="px-5 py-2 rounded-full bg-[#FF5A5F] text-white border-2 border-black text-xs font-extrabold disabled:opacity-50"
              >
                {deletingAdmin ? uiText.common.deleting : uiText.common.yesDelete}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Organisasi */}
      {confirmDel && (
        <div className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111A2E] border-2 border-black dark:border-[#D6F45A] shadow-[0_6px_0_0_#000000] dark:shadow-[0_6px_0_0_#D6F45A] rounded-3xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
              {uiText.master.deleteOrgTitle}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {uiText.master.deleteOrgDesc({ name: confirmDel.name })}
            </p>

            <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#FFF5F5] dark:bg-rose-950/30 border-2 border-rose-300 dark:border-rose-900 text-xs font-bold text-[#102B69] dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={deleteOrphanAdmins}
                onChange={(e) => setDeleteOrphanAdmins(e.target.checked)}
                className="mt-0.5 shrink-0"
              />
              <span>{uiText.master.deleteOrphanAdminsLabel}</span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDel(null)}
                className="px-4 py-2 rounded-full border-2 border-[#102B69] dark:border-slate-600 text-xs font-extrabold disabled:opacity-50"
              >
                {uiText.common.cancel}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="px-5 py-2 rounded-full bg-[#FF5A5F] text-white border-2 border-black text-xs font-extrabold disabled:opacity-50"
              >
                {deleting ? uiText.common.deleting : uiText.common.delete}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}