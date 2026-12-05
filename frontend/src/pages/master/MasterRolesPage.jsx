import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import SEO from "../../seo/SEO";
import ConfirmModal from "../../components/ui/ConfirmModal";
import apiClient from "../../services/api/apiClient";
import { useRemoteList } from "../../hooks/useRemoteList";
import { adminService } from "../../services/adminService";
import { bentoToast } from "../../utils/bentoToast";

export default function MasterRolesPage() {
  const orgs = useRemoteList(adminService.getOrganizations);

  const [faculties, setFaculties] = useState([]);
  const [users, setUsers] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Form Buat Akun Dosen / Staff Baru (berbasis Fakultas dari Direktori Kampus)
  const [staffName, setStaffName] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffFacultyId, setStaffFacultyId] = useState("");
  const [showStaffPass, setShowStaffPass] = useState(false);
  const [creatingStaff, setCreatingStaff] = useState(false);

  // Form Tugaskan Peran (Ormawa atau Dosen/Staff)
  const [userSearch, setUserSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [targetRole, setTargetRole] = useState("event_admin");
  const [organizationId, setOrganizationId] = useState("");
  const [assignFacultyId, setAssignFacultyId] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(null);

  // Tab & filter tabel
  const [activeTab, setActiveTab] = useState("lecturers");
  const [tableSearch, setTableSearch] = useState("");
  const [orgFilter, setOrgFilter] = useState("all");

  const loadMasterData = useCallback(async () => {
    setLoadingData(true);
    setLoadError("");
    try {
      const [userRes, roleRes, facRes] = await Promise.all([
        apiClient.get("/master/users"),
        apiClient.get("/master/user-roles"),
        apiClient.get("/master/faculties"),
      ]);
      setUsers(userRes.data?.data || []);
      setAssignments(roleRes.data?.data || []);
      setFaculties(facRes.data?.data || []);
    } catch (err) {
      setLoadError(err.message || "Gagal memuat data pengguna, fakultas, dan penugasan peran.");
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    loadMasterData();
  }, [loadMasterData]);

  const activeFaculties = useMemo(
    () => faculties.filter((f) => f.is_active !== false),
    [faculties]
  );

  const ormawaOrganizations = useMemo(
    () =>
      orgs.items.filter(
        (o) => o.is_active !== false && String(o.organization_type || "").toLowerCase() !== "faculty"
      ),
    [orgs.items]
  );

  const lecturerAssignments = useMemo(
    () => assignments.filter((item) => item.role_slug === "lecturer"),
    [assignments]
  );

  const eventAdminAssignments = useMemo(
    () => assignments.filter((item) => item.role_slug === "event_admin"),
    [assignments]
  );

  const userRolesMap = useMemo(() => {
    const map = {};
    assignments.forEach((item) => {
      if (!["lecturer", "event_admin"].includes(item.role_slug)) return;
      if (!map[item.user_id]) map[item.user_id] = [];
      map[item.user_id].push(item);
    });
    return map;
  }, [assignments]);

  const visibleUsers = useMemo(
    () => users.filter((u) => !u.is_super_admin),
    [users]
  );

  const staffAndOrmawaAccounts = useMemo(
    () => visibleUsers.filter((u) => !u.is_student && !u.nim),
    [visibleUsers]
  );

  const filteredAccountsForSelect = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return staffAndOrmawaAccounts;
    return staffAndOrmawaAccounts.filter(
      (u) => u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q)
    );
  }, [staffAndOrmawaAccounts, userSearch]);

  const selectedUser = useMemo(
    () => staffAndOrmawaAccounts.find((u) => String(u.id) === String(selectedUserId)) || null,
    [staffAndOrmawaAccounts, selectedUserId]
  );

  const activeRoleRows = useMemo(() => {
    const source = activeTab === "lecturers" ? lecturerAssignments : eventAdminAssignments;
    const q = tableSearch.trim().toLowerCase();
    return source.filter((item) => {
      const matchFilter =
        orgFilter === "all" ||
        (activeTab === "lecturers"
          ? String(item.faculty_id || "") === String(orgFilter) ||
            String(item.organization_name || "").toLowerCase() ===
              String(activeFaculties.find((f) => String(f.id) === String(orgFilter))?.name || "").toLowerCase()
          : String(item.organization_id) === String(orgFilter));
      const matchText =
        !q ||
        item.user_name?.toLowerCase().includes(q) ||
        item.user_email?.toLowerCase().includes(q) ||
        item.organization_name?.toLowerCase().includes(q) ||
        item.faculty_name?.toLowerCase().includes(q);
      return matchFilter && matchText;
    });
  }, [activeTab, lecturerAssignments, eventAdminAssignments, tableSearch, orgFilter, activeFaculties]);

  const filteredAllUsers = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return visibleUsers.filter((u) => {
      if (!q) return true;
      return (
        u.name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        String(u.nim || "").toLowerCase().includes(q)
      );
    });
  }, [visibleUsers, tableSearch]);

  async function handleCreateStaff(event) {
    event.preventDefault();
    if (staffPassword.length < 8) {
      bentoToast.error("Password terlalu pendek", "Minimal 8 karakter.");
      return;
    }
    if (!staffFacultyId) {
      bentoToast.error("Fakultas belum dipilih", "Pilih salah satu fakultas dari Direktori Kampus.");
      return;
    }

    setCreatingStaff(true);
    try {
      await apiClient.post("/master/staff-accounts", {
        name: staffName.trim(),
        email: staffEmail.trim().toLowerCase(),
        password: staffPassword,
        faculty_id: Number(staffFacultyId),
      });
      const facName = activeFaculties.find((f) => String(f.id) === String(staffFacultyId))?.name || "Fakultas";
      bentoToast.success(
        "Akun Dosen / Staff Dibuat",
        `${staffName.trim()} (${facName}) siap login untuk mengelola Sempro.`
      );
      setStaffName("");
      setStaffEmail("");
      setStaffPassword("");
      setStaffFacultyId("");
      setActiveTab("lecturers");
      await loadMasterData();
      orgs.refresh();
    } catch (err) {
      const msg = Object.values(err.errors || {}).flat()[0] || err.message || "Gagal membuat akun Dosen / Staff.";
      bentoToast.error("Gagal Membuat Akun", msg);
    } finally {
      setCreatingStaff(false);
    }
  }

  async function handleAssign(event) {
    event.preventDefault();
    const isLecturerTarget = targetRole === "lecturer";
    if (!selectedUserId || (isLecturerTarget ? !assignFacultyId : !organizationId)) {
      bentoToast.error(
        "Data belum lengkap",
        isLecturerTarget ? "Pilih akun dan fakultas terlebih dahulu." : "Pilih akun dan organisasi Ormawa terlebih dahulu."
      );
      return;
    }

    setBusy(true);
    try {
      const payload = isLecturerTarget
        ? { user_id: Number(selectedUserId), role_slug: "lecturer", faculty_id: Number(assignFacultyId) }
        : { user_id: Number(selectedUserId), role_slug: "event_admin", organization_id: Number(organizationId) };

      await apiClient.post("/master/user-roles", payload);

      const unitName = isLecturerTarget
        ? activeFaculties.find((f) => String(f.id) === String(assignFacultyId))?.name || "Fakultas"
        : ormawaOrganizations.find((o) => String(o.id) === String(organizationId))?.name || "Ormawa";
      const roleTitle = isLecturerTarget ? "Dosen / Staff Sempro" : "Event Admin Ormawa";

      bentoToast.updated(
        "Peran Diberikan",
        `${selectedUser?.name || "Akun"} kini bertugas sebagai ${roleTitle} di ${unitName}.`
      );
      setSelectedUserId("");
      setOrganizationId("");
      setAssignFacultyId("");
      setUserSearch("");
      await loadMasterData();
      orgs.refresh();
    } catch (err) {
      const msg = Object.values(err.errors || {}).flat()[0] || err.message || "Gagal memberikan peran.";
      bentoToast.error("Penugasan Gagal", msg);
    } finally {
      setBusy(false);
    }
  }

  async function executeRevoke() {
    if (!confirmRevoke) return;
    const item = confirmRevoke;
    const roleTitle = item.role_slug === "lecturer" ? "Dosen / Staff" : "Event Admin";

    setBusy(true);
    try {
      await adminService.revokeRole(item.id);
      setConfirmRevoke(null);
      bentoToast.updated("Peran Dicabut", `Akses ${roleTitle} untuk ${item.user_name} telah dicabut.`);
      await loadMasterData();
    } catch (err) {
      const msg = Object.values(err.errors || {}).flat()[0] || err.message || "Gagal mencabut peran.";
      bentoToast.error("Gagal Mencabut Peran", msg);
    } finally {
      setBusy(false);
    }
  }

  function handleQuickPickUser(user) {
    setSelectedUserId(String(user.id));
    setUserSearch("");
    window.scrollTo({ top: 380, behavior: "smooth" });
  }

  const inputCls =
    "w-full px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-sm font-bold text-[#102B69] dark:text-white focus:outline-none";

  return (
    <div className="space-y-6">
      <SEO title="Pengguna, Ormawa & Dosen | UPA TIK" noIndex />

      {/* Header */}
      <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EAF1FF] dark:bg-[#090F1E] border border-[#102B69]/30 dark:border-[#D6F45A]/40 text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
            <ShieldCheck className="w-3.5 h-3.5" /> Kontrol Akses Ormawa &amp; Dosen
          </div>
          <h1 className="font-display text-2xl font-extrabold text-[#102B69] dark:text-white">
            Pengguna &amp; Penugasan Peran
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Kelola akun Dosen / Staff per Fakultas (khusus Seminar Proposal) dan akun Event Admin Ormawa (khusus kegiatan SKP).
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            loadMasterData();
            orgs.refresh();
          }}
          disabled={loadingData}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-white dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] shadow-[0_3px_0_0_#102B69] shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loadingData ? "animate-spin" : ""}`} />
          Muat Ulang
        </button>
      </div>

      {loadError && (
        <div className="rounded-3xl bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-500 p-4 text-sm font-semibold text-rose-700 dark:text-rose-300">
          {loadError}
        </div>
      )}

      {/* Card 1: Buat Akun Dosen / Staff Prodi Baru */}
      <form
        onSubmit={handleCreateStaff}
        autoComplete="off"
        className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-[#102B69] text-[#D6F45A] flex items-center justify-center">
              <GraduationCap className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
                Buat Akun Dosen / Staff Prodi (Pengelola Sempro)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pilih Fakultas dari Direktori Kampus. Jadwal Sempro yang dibuat hanya akan tampil untuk mahasiswa Fakultas tersebut.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#102B69] text-[#D6F45A] text-xs font-extrabold">
            <KeyRound className="w-3.5 h-3.5" /> Peran: Dosen / Staff
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-1">
              Nama Dosen / Staff *
            </label>
            <input
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="Contoh: Dr. Made Dosen, M.Kom"
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-1">
              Email Login *
            </label>
            <input
              required
              type="email"
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              placeholder="dosen.ftk@undiksha.ac.id"
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-1">
              Password Login *
            </label>
            <div className="relative">
              <input
                required
                type={showStaffPass ? "text" : "password"}
                minLength={8}
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className={`${inputCls} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowStaffPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500"
              >
                {showStaffPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-1">
              Fakultas (Direktori Kampus) *
            </label>
            <select
              required
              value={staffFacultyId}
              onChange={(e) => setStaffFacultyId(e.target.value)}
              className={inputCls}
            >
              <option value="">
                {loadingData
                  ? "Memuat daftar fakultas..."
                  : `Pilih Fakultas (${activeFaculties.length} tersedia)`}
              </option>
              {activeFaculties.map((fac) => (
                <option key={fac.id} value={fac.id}>
                  {fac.name} {fac.code ? `(${fac.code})` : ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={creatingStaff || activeFaculties.length === 0}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#102B69] dark:bg-[#D6F45A] text-[#D6F45A] dark:text-[#102B69] border-2 border-[#102B69] font-extrabold text-xs shadow-[0_3px_0_0_#102B69] hover:opacity-95 disabled:opacity-50"
          >
            <GraduationCap className="w-4 h-4" />
            {creatingStaff ? "Membuat Akun..." : "Buat Akun Dosen / Staff"}
          </button>
        </div>
      </form>

      {/* Card 2: Tugaskan Peran ke Akun Ormawa / Staff yang Sudah Ada */}
      <form
        onSubmit={handleAssign}
        className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow p-6 space-y-5"
      >
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-2xl bg-[#D6F45A] border-2 border-[#102B69] flex items-center justify-center text-[#102B69]">
            <UserPlus className="w-5 h-5" />
          </span>
          <div>
            <h2 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
              Tugaskan Peran Tambahan (Ormawa / Dosen)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Hanya menampilkan akun Ormawa dan Dosen / Staff (akun Mahasiswa tidak ditampilkan di sini).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-extrabold uppercase tracking-wide text-[#102B69] dark:text-[#D6F45A]">
              1. Pilih Akun Pengelola
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Filter nama atau email..."
                className="w-full pl-9 pr-3 py-2 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/30 text-xs font-medium text-[#102B69] dark:text-white focus:outline-none"
              />
            </div>
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              required
              className={inputCls}
            >
              <option value="">
                {loadingData
                  ? "Memuat daftar akun..."
                  : `Pilih akun (${filteredAccountsForSelect.length} tersedia)`}
              </option>
              {filteredAccountsForSelect.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2 flex flex-col justify-end">
            <label className="block text-xs font-extrabold uppercase tracking-wide text-[#102B69] dark:text-[#D6F45A]">
              2. Pilih Peran
            </label>
            <select
              value={targetRole}
              onChange={(e) => {
                setTargetRole(e.target.value);
                setOrganizationId("");
                setAssignFacultyId("");
              }}
              className={inputCls}
            >
              <option value="event_admin">Event Admin (Ormawa - SKP)</option>
              <option value="lecturer">Dosen / Staff (Khusus Sempro)</option>
            </select>
          </div>

          <div className="space-y-2 flex flex-col justify-end">
            <label className="block text-xs font-extrabold uppercase tracking-wide text-[#102B69] dark:text-[#D6F45A]">
              {targetRole === "lecturer" ? "3. Pilih Fakultas (Direktori Kampus)" : "3. Pilih Organisasi Ormawa"}
            </label>
            {targetRole === "lecturer" ? (
              <select
                value={assignFacultyId}
                onChange={(e) => setAssignFacultyId(e.target.value)}
                required
                className={inputCls}
              >
                <option value="">Pilih Fakultas</option>
                {activeFaculties.map((fac) => (
                  <option key={fac.id} value={fac.id}>
                    {fac.name} {fac.code ? `(${fac.code})` : ""}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={organizationId}
                onChange={(e) => setOrganizationId(e.target.value)}
                required
                className={inputCls}
              >
                <option value="">Pilih organisasi Ormawa</option>
                {ormawaOrganizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
            {selectedUser ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Terpilih: <strong className="text-[#102B69] dark:text-white">{selectedUser.name}</strong> ({selectedUser.email})
                </span>
              </>
            ) : (
              <span>Pilih akun, peran, dan {targetRole === "lecturer" ? "fakultas" : "organisasi"} di atas.</span>
            )}
          </div>

          <button
            type="submit"
            disabled={
              busy ||
              !selectedUserId ||
              (targetRole === "lecturer" ? !assignFacultyId : !organizationId)
            }
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] font-extrabold text-xs shadow-[0_3px_0_0_#102B69] hover:brightness-95 disabled:opacity-50"
          >
            <UserCheck className="w-4 h-4" />
            {busy ? "Menyimpan..." : "Berikan Peran"}
          </button>
        </div>
      </form>

      {/* Tab Daftar Penugasan & Pengguna */}
      <div className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab("lecturers");
                setOrgFilter("all");
              }}
              className={`px-4 py-2 rounded-full text-xs font-extrabold border-2 border-[#102B69] dark:border-[#D6F45A] transition ${
                activeTab === "lecturers"
                  ? "bg-[#D6F45A] text-[#102B69] shadow-[0_3px_0_0_#102B69]"
                  : "bg-white dark:bg-[#111A2E] text-[#102B69] dark:text-slate-200 hover:bg-[#EAF1FF]"
              }`}
            >
              Dosen / Staff Sempro ({lecturerAssignments.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("event_admins");
                setOrgFilter("all");
              }}
              className={`px-4 py-2 rounded-full text-xs font-extrabold border-2 border-[#102B69] dark:border-[#D6F45A] transition ${
                activeTab === "event_admins"
                  ? "bg-[#D6F45A] text-[#102B69] shadow-[0_3px_0_0_#102B69]"
                  : "bg-white dark:bg-[#111A2E] text-[#102B69] dark:text-slate-200 hover:bg-[#EAF1FF]"
              }`}
            >
              Event Admin Ormawa ({eventAdminAssignments.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("users");
                setOrgFilter("all");
              }}
              className={`px-4 py-2 rounded-full text-xs font-extrabold border-2 border-[#102B69] dark:border-[#D6F45A] transition ${
                activeTab === "users"
                  ? "bg-[#D6F45A] text-[#102B69] shadow-[0_3px_0_0_#102B69]"
                  : "bg-white dark:bg-[#111A2E] text-[#102B69] dark:text-slate-200 hover:bg-[#EAF1FF]"
              }`}
            >
              Semua Akun ({visibleUsers.length})
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            {activeTab === "lecturers" && (
              <select
                value={orgFilter}
                onChange={(e) => setOrgFilter(e.target.value)}
                className="px-4 py-2.5 rounded-full bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-white shadow-[0_3px_0_0_#102B69] focus:outline-none"
              >
                <option value="all">Semua Fakultas</option>
                {activeFaculties.map((fac) => (
                  <option key={fac.id} value={fac.id}>
                    {fac.name}
                  </option>
                ))}
              </select>
            )}

            {activeTab === "event_admins" && (
              <select
                value={orgFilter}
                onChange={(e) => setOrgFilter(e.target.value)}
                className="px-4 py-2.5 rounded-full bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-white shadow-[0_3px_0_0_#102B69] focus:outline-none"
              >
                <option value="all">Semua Ormawa</option>
                {ormawaOrganizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            )}

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A] absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Cari nama, email, atau fakultas..."
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] text-sm font-medium text-[#102B69] dark:text-white focus:outline-none shadow-[0_3px_0_0_#102B69]"
              />
            </div>
          </div>
        </div>

        {activeTab !== "users" ? (
          <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#EAF1FF] dark:bg-[#0B1222] border-b-2 border-[#102B69] dark:border-[#D6F45A]/50 text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] uppercase">
                <tr>
                  <th className="p-4">{activeTab === "lecturers" ? "Dosen / Staff" : "Akun Ormawa"}</th>
                  <th className="p-4">{activeTab === "lecturers" ? "Fakultas" : "Organisasi"}</th>
                  <th className="p-4">Peran</th>
                  <th className="p-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {loadingData ? (
                  <tr>
                    <td colSpan={4} className="p-8 text-center text-sm font-semibold text-slate-500">Memuat data...</td>
                  </tr>
                ) : activeRoleRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-10 text-center">
                      <Users className="w-8 h-8 mx-auto text-slate-400 mb-2" />
                      <p className="text-sm font-bold text-[#102B69] dark:text-white">
                        Belum ada data penugasan pada tab ini.
                      </p>
                    </td>
                  </tr>
                ) : (
                  activeRoleRows.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F5F7FC] dark:hover:bg-slate-800/40">
                      <td className="p-4">
                        <p className="font-extrabold text-[#102B69] dark:text-white">{item.user_name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{item.user_email}</p>
                      </td>
                      <td className="p-4">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#102B69] dark:text-slate-200">
                          <Building2 className="w-3.5 h-3.5 text-[#1649B8] dark:text-[#D6F45A]" />
                          {item.role_slug === "lecturer"
                            ? (item.faculty_name || item.organization_name || "-")
                            : (item.organization_name || "-")}
                        </span>
                      </td>
                      <td className="p-4">
                        {item.role_slug === "lecturer" ? (
                          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-extrabold border-2 bg-[#102B69] text-[#D6F45A] border-[#102B69]">
                            <GraduationCap className="w-3.5 h-3.5" /> Dosen / Staff Sempro
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-extrabold border-2 bg-[#D6F45A] text-[#102B69] border-[#102B69]">
                            Event Admin Ormawa
                          </span>
                        )}
                      </td>
                      <td className="p-4 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmRevoke(item)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-rose-50 dark:bg-rose-950/50 border-2 border-rose-600 text-xs font-extrabold text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white disabled:opacity-50 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Cabut Peran
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#EAF1FF] dark:bg-[#0B1222] border-b-2 border-[#102B69] dark:border-[#D6F45A]/50 text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] uppercase">
                <tr>
                  <th className="p-4">Pengguna</th>
                  <th className="p-4">NIM</th>
                  <th className="p-4">Status Akses</th>
                  <th className="p-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {loadingData ? (
                  <tr>
                    <td colSpan={4} className="p-8 text-center text-sm font-semibold text-slate-500">Memuat daftar akun...</td>
                  </tr>
                ) : filteredAllUsers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-10 text-center text-sm font-bold text-slate-500">Tidak ada akun pengguna yang cocok.</td>
                  </tr>
                ) : (
                  filteredAllUsers.map((u) => {
                    const activeRoles = userRolesMap[u.id] || [];
                    const isStudentAccount = Boolean(u.is_student || u.nim);

                    return (
                      <tr key={u.id} className="hover:bg-[#F5F7FC] dark:hover:bg-slate-800/40">
                        <td className="p-4">
                          <p className="font-extrabold text-[#102B69] dark:text-white">{u.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{u.email}</p>
                        </td>
                        <td className="p-4 text-xs font-bold text-slate-600 dark:text-slate-300">{u.nim || "-"}</td>
                        <td className="p-4">
                          <div className="flex flex-wrap gap-1.5">
                            {activeRoles.length > 0 ? (
                              activeRoles.map((r) => (
                                <span
                                  key={r.id}
                                  className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-extrabold border-2 ${
                                    r.role_slug === "lecturer"
                                      ? "bg-[#102B69] text-[#D6F45A] border-[#102B69]"
                                      : "bg-[#D6F45A] text-[#102B69] border-[#102B69]"
                                  }`}
                                >
                                  {r.role_slug === "lecturer" ? "Dosen / Staff" : "Event Admin"} ({r.faculty_name || r.organization_name})
                                </span>
                              ))
                            ) : isStudentAccount ? (
                              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-extrabold border bg-[#EAF1FF] dark:bg-[#090F1E] text-[#102B69] dark:text-slate-200 border-[#102B69]/30">
                                Mahasiswa
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-extrabold border bg-amber-100 text-amber-900 border-amber-400">
                                Pengelola Nonaktif
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-4 text-right">
                          {isStudentAccount ? (
                            <span className="text-xs font-semibold text-slate-400">Khusus Mahasiswa</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleQuickPickUser(u)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] hover:bg-[#D6F45A] hover:text-[#102B69] transition"
                            >
                              <UserPlus className="w-3.5 h-3.5" /> Tugaskan
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(confirmRevoke)}
        title="Cabut Peran Pengelola?"
        description={
          confirmRevoke
            ? `Akses ${confirmRevoke.role_slug === "lecturer" ? "Dosen / Staff" : "Event Admin"} milik ${confirmRevoke.user_name} pada ${confirmRevoke.faculty_name || confirmRevoke.organization_name || "unit ini"} akan dicabut.`
            : ""
        }
        confirmLabel="Ya, Cabut Peran"
        cancelLabel="Batal"
        loading={busy}
        onConfirm={executeRevoke}
        onClose={() => setConfirmRevoke(null)}
      />
    </div>
  );
}