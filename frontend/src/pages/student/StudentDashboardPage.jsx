import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Award,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  Lock,
  MapPin,
  ShieldAlert,
  Sparkles,
  Ticket,
  Upload,
  X,
} from "lucide-react";
import SEO from "../../seo/SEO";
import { useAuth } from "../../contexts/AuthContext";
import { uiText, getStatusLabel } from "../../content/uiText";
import { registrationService } from "../../services/registrationService";
import { notificationService } from "../../services/notificationService";
import apiClient from "../../services/api/apiClient";
import { formatDateTimeWITA } from "../../utils/dateFormatter";
import { EventCardSkeleton } from "../../components/ui/StateViews";
import { bentoToast } from "../../utils/bentoToast";

const MAX_SKP_FILES = 3;
const MAX_SEMPRO_FILES = 2;
const MAX_SIZE_BYTES = 3 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

function isEventStarted(item) {
  if (typeof item?.is_event_started === "boolean") return item.is_event_started;
  if (!item?.start_at) return false;
  const startMs = new Date(item.start_at).getTime();
  return !Number.isNaN(startMs) && Date.now() >= startMs;
}

export default function StudentDashboardPage() {
  const { user, setUnreadNotifications } = useAuth();

  const [registrations, setRegistrations] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [skpFilter, setSkpFilter] = useState("all");
  const [skpError, setSkpError] = useState("");
  const [skpData, setSkpData] = useState({
    approved_skp: 0,
    pending_skp: 0,
    skp_target: 100,
    progress_percent: 0,
    faculty_name: user?.faculty || "Fakultas",
    items: [],
  });
  const [semproData, setSemproData] = useState({
    attended_count: 0,
    pending_count: 0,
    target_count: 10,
    progress_percent: 0,
    items: [],
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const [skpTarget, setSkpTarget] = useState(null);
  const [skpFiles, setSkpFiles] = useState([]);
  const [skpNotes, setSkpNotes] = useState("");
  const [uploadingSkp, setUploadingSkp] = useState(false);

  const [semproTarget, setSemproTarget] = useState(null);
  const [watchedTitle, setWatchedTitle] = useState("");
  const [presenterName, setPresenterName] = useState("");
  const [summaryNotes, setSummaryNotes] = useState("");
  const [semproFiles, setSemproFiles] = useState([]);
  const [uploadingSempro, setUploadingSempro] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");
    setSkpError("");
    try {
      const [regs, skpRes, semproRes] = await Promise.all([
        registrationService.getMyRegistrations("all"),
        apiClient.get("/me/skp").catch((err) => {
          setSkpError(err.message || "Gagal memuat data SKP.");
          return null;
        }),
        apiClient.get("/me/sempro").catch(() => null),
      ]);
      setRegistrations(regs);
      if (skpRes?.data?.data) setSkpData(skpRes.data.data);
      if (semproRes?.data?.data) setSemproData(semproRes.data.data);

      const notifs = await notificationService.getNotifications();
      setNotifications(notifs);
      setUnreadNotifications(notifs.filter((n) => !n.is_read).length);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setLoading(false);
    }
  }, [setUnreadNotifications]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const validateAndAppendFiles = (incoming, setter, maxFiles) => {
    const valid = [];
    for (const file of incoming) {
      if (!ALLOWED_TYPES.includes(file.type)) {
        bentoToast.error("Format tidak didukung", `${file.name} harus berformat JPG, PNG, atau WEBP.`);
        continue;
      }
      if (file.size > MAX_SIZE_BYTES) {
        bentoToast.error("Ukuran file terlalu besar", `${file.name} melebihi batas maksimal 3 MB.`);
        continue;
      }
      valid.push(file);
    }

    setter((prev) => {
      const combined = [...prev, ...valid];
      if (combined.length > maxFiles) {
        bentoToast.error(`Maksimal ${maxFiles} foto`, `Hanya ${maxFiles} foto pertama yang akan disimpan.`);
        return combined.slice(0, maxFiles);
      }
      return combined;
    });
  };

  const handleSubmitSkp = async (event) => {
    event.preventDefault();
    if (!skpTarget || skpFiles.length === 0) {
      bentoToast.error("Foto belum dipilih", "Unggah minimal 1 foto bukti kehadiran.");
      return;
    }

    setUploadingSkp(true);
    try {
      const formData = new FormData();
      formData.append("event_id", String(skpTarget.event_id));
      if (skpTarget.registration_id) {
        formData.append("registration_id", String(skpTarget.registration_id));
      }
      skpFiles.forEach((file) => formData.append("proofs[]", file));
      if (skpNotes.trim()) formData.append("student_notes", skpNotes.trim());

      await apiClient.post("/me/skp/claims", formData);
      bentoToast.success("Bukti SKP Terkirim", "Menunggu validasi dari Event Admin penyelenggara.");
      setSkpTarget(null);
      setSkpFiles([]);
      setSkpNotes("");
      await loadDashboard();
    } catch (err) {
      const msg = Object.values(err.errors || {}).flat()[0] || err.message || "Gagal mengunggah bukti SKP.";
      bentoToast.error("Upload Gagal", msg);
    } finally {
      setUploadingSkp(false);
    }
  };

  const handleSubmitSempro = async (event) => {
    event.preventDefault();
    if (!semproTarget || semproFiles.length === 0) {
      bentoToast.error("Foto belum dipilih", "Unggah minimal 1 foto bukti kehadiran Sempro.");
      return;
    }

    setUploadingSempro(true);
    try {
      const formData = new FormData();
      formData.append("registration_id", String(semproTarget.registration_id));
      formData.append("watched_title", watchedTitle.trim());
      formData.append("presenter_name", presenterName.trim());
      formData.append("summary_notes", summaryNotes.trim());
      semproFiles.forEach((file) => formData.append("proofs[]", file));

      await apiClient.post("/me/sempro/submissions", formData);
      bentoToast.success(
        "Bukti Kehadiran Sempro Terkirim",
        "Menunggu ACC dari Dosen / Admin Prodi."
      );
      setSemproTarget(null);
      setWatchedTitle("");
      setPresenterName("");
      setSummaryNotes("");
      setSemproFiles([]);
      await loadDashboard();
    } catch (err) {
      const msg = Object.values(err.errors || {}).flat()[0] || err.message || "Gagal mengirim bukti Sempro.";
      bentoToast.error("Pengajuan Gagal", msg);
    } finally {
      setUploadingSempro(false);
    }
  };

  const activeRegs = registrations.filter((r) => r.status === "registered");
  const isVerified = user?.verification_status === "verified";
  const allSkpItems = skpData.items || [];
  const filteredSkpItems = allSkpItems.filter((item) => {
    if (skpFilter === "all") return true;
    return (item.event_domain || "academic") === skpFilter;
  });

  return (
    <div className="space-y-6">
      <SEO title="Student Dashboard | GANESPACE" noIndex />

      <section className="rounded-[2rem] bg-[#1649B8] dark:bg-[#132B66] text-white border-2 border-[#102B69] dark:border-[#D6F45A] p-6 sm:p-8 bento-shadow flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#102B69] text-[#D6F45A] text-xs font-extrabold">
            {isVerified ? <CheckCircle2 className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
            NIM: {getStatusLabel(user?.verification_status || "pending")}
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold">
            {uiText.student.greeting({ name: user?.name || uiText.student.defaultName })}
          </h1>
          <p className="text-xs sm:text-sm text-[#EAF1FF]/90">
            {user?.study_program || uiText.student.defaultProdi} | {skpData.faculty_name || user?.faculty || "Undiksha"}
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Link
            to="/events/academic?tab=seminar-proposal"
            className="px-5 py-2.5 rounded-full bg-[#102B69] border border-white/20 text-xs font-extrabold hover:opacity-90 transition"
          >
            {uiText.student.findSempro}
          </Link>
          <Link
            to="/student/ai"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-xs font-extrabold hover:brightness-95 transition"
          >
            <Sparkles className="w-4 h-4" /> {uiText.student.openGaneai}
          </Link>
        </div>
      </section>

      {error && <p role="alert" className="text-sm font-bold text-rose-600">{error}</p>}

      {!error && (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-3xl bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A]/80 p-5 bento-shadow flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs font-extrabold text-slate-500 dark:text-slate-400 uppercase">
                <span>{uiText.student.activeBookings}</span>
                <Ticket className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A]" />
              </div>
              <p className="font-display text-3xl font-extrabold text-[#102B69] dark:text-white mt-3">
                {activeRegs.length}
              </p>
              <Link
                to="/student/registrations"
                className="text-xs font-extrabold text-[#1649B8] dark:text-[#D6F45A] hover:underline mt-2 inline-flex items-center gap-1"
              >
                {uiText.student.manageBookings} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A]/80 p-5 bento-shadow flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs font-extrabold text-slate-500 dark:text-slate-400 uppercase">
                <span>Progress Sempro</span>
                <GraduationCap className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A]" />
              </div>
              <div className="mt-3">
                <div className="flex items-baseline justify-between">
                  <span className="font-display text-2xl font-extrabold text-[#102B69] dark:text-white">
                    {semproData.attended_count} / {semproData.target_count}
                  </span>
                  <span className="text-xs font-extrabold text-[#1649B8] dark:text-[#D6F45A]">
                    {semproData.progress_percent}%
                  </span>
                </div>
                <div className="w-full h-3 rounded-full bg-[#EAF1FF] dark:bg-slate-800 border border-[#102B69]/20 overflow-hidden mt-2">
                  <div
                    className="h-full bg-[#1649B8] dark:bg-[#D6F45A] rounded-full transition-all duration-500"
                    style={{ width: `${semproData.progress_percent}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
                  {semproData.pending_count > 0
                    ? `${semproData.pending_count} bukti menunggu ACC Dosen / Prodi.`
                    : "Naik otomatis setelah bukti kehadiran di-ACC."}
                </p>
              </div>
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A]/80 p-5 bento-shadow flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs font-extrabold text-slate-500 dark:text-slate-400 uppercase">
                <span className="truncate pr-2">SKP Kegiatan ({skpData.faculty_name})</span>
                <Award className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A] shrink-0" />
              </div>
              <div className="mt-3">
                <div className="flex items-baseline justify-between">
                  <span className="font-display text-2xl font-extrabold text-[#102B69] dark:text-white">
                    {skpData.approved_skp} / {skpData.skp_target}
                  </span>
                  <span className="text-xs font-extrabold text-[#1649B8] dark:text-[#D6F45A]">
                    {skpData.progress_percent}%
                  </span>
                </div>
                <div className="w-full h-3 rounded-full bg-[#EAF1FF] dark:bg-slate-800 border border-[#102B69]/20 overflow-hidden mt-2">
                  <div
                    className="h-full bg-emerald-600 dark:bg-[#D6F45A] rounded-full transition-all duration-500"
                    style={{ width: `${skpData.progress_percent}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
                  {skpData.pending_skp > 0
                    ? `+${skpData.pending_skp} SKP menunggu validasi Event Admin.`
                    : "Khusus SKP Kegiatan (SKP Prestasi di Simkatmawa)."}
                </p>
              </div>
            </div>

            <div className="rounded-3xl bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] p-5 bento-shadow flex flex-col justify-between">
              <div className="flex items-center gap-3">
                <img
                  src="/assets/ganeai-mascot.jpeg"
                  alt="GANEAI"
                  className="w-11 h-11 rounded-2xl object-cover border-2 border-[#102B69]"
                />
                <div>
                  <p className="font-display font-extrabold text-sm">GANEAI Companion</p>
                  <p className="text-[11px] font-semibold opacity-80">{uiText.student.ganeaiSub}</p>
                </div>
              </div>
              <Link
                to="/student/ai"
                className="mt-4 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full bg-[#102B69] text-[#D6F45A] text-xs font-extrabold hover:bg-[#1649B8] hover:text-white transition"
              >
                {uiText.student.startChat} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </section>

          {/* Panel Bukti Kehadiran Sempro */}
          {semproData.items?.length > 0 && (
            <section className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A]/80 p-6 bento-shadow space-y-4">
              <div>
                <h2 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white flex items-center gap-2">
                  <GraduationCap className="w-5 h-5 text-[#1649B8] dark:text-[#D6F45A]" />
                  Bukti Kehadiran Seminar Proposal (Sempro)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Tombol upload bukti otomatis terbuka tepat pada Hari-H sesuai jam dimulainya kegiatan.
                </p>
              </div>

              <div className="space-y-3">
                {semproData.items.map((item) => {
                  const started = isEventStarted(item);
                  const canUploadNow = Boolean(item.can_submit) && started;

                  return (
                    <div
                      key={item.registration_id}
                      className="rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/15 dark:border-slate-700 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#102B69] text-[#D6F45A] text-[11px] font-extrabold">
                            +1 Sempro
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                              item.status === "approved"
                                ? "bg-emerald-100 text-emerald-700"
                                : item.status === "pending"
                                ? "bg-amber-100 text-amber-800"
                                : item.status === "rejected"
                                ? "bg-rose-100 text-rose-700"
                                : !started
                                ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                : "bg-[#EAF1FF] text-[#102B69]"
                            }`}
                          >
                            {item.status === "approved"
                              ? "Disetujui (ACC)"
                              : item.status === "pending"
                              ? "Menunggu ACC Dosen / Prodi"
                              : item.status === "rejected"
                              ? `Ditolak (Sisa upload: ${item.max_submissions - item.submission_count}x)`
                              : !started
                              ? (
                                <>
                                  <Clock className="w-3 h-3" /> Belum Dimulai
                                </>
                              )
                              : "Belum Upload Bukti"}
                          </span>
                        </div>
                        <h3 className="font-display font-bold text-sm text-[#102B69] dark:text-white">
                          {item.event_title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {item.organization_name} | {formatDateTimeWITA(item.start_at)}
                        </p>
                        {item.watched_title && (
                          <p className="text-xs font-semibold text-[#102B69] dark:text-slate-200">
                            Judul ditonton: {item.watched_title} ({item.presenter_name})
                          </p>
                        )}
                        {item.rejection_reason && (
                          <p className="text-xs font-semibold text-rose-600">
                            Alasan penolakan: {item.rejection_reason}
                          </p>
                        )}
                      </div>

                      {canUploadNow ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSemproTarget(item);
                            setWatchedTitle(item.watched_title || "");
                            setPresenterName(item.presenter_name || "");
                            setSummaryNotes(item.summary_notes || "");
                            setSemproFiles([]);
                          }}
                          className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-xs font-extrabold shadow-[0_3px_0_0_#102B69] hover:brightness-95 transition"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {item.status === "rejected" ? "Upload Ulang Bukti Sempro" : "Upload Bukti Sempro"}
                        </button>
                      ) : !started && item.status === "not_submitted" ? (
                        <span className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-2 border-slate-300 dark:border-slate-700 text-xs font-extrabold cursor-not-allowed">
                          <Lock className="w-3.5 h-3.5" />
                          Dibuka {formatDateTimeWITA(item.start_at)}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Panel Klaim SKP Kegiatan (Akademik & Non-Akademik) */}
          <section
            id="skp-kegiatan"
            className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A]/80 p-6 bento-shadow space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white flex items-center gap-2">
                  <Award className="w-5 h-5 text-[#1649B8] dark:text-[#D6F45A]" />
                  Klaim SKP Kegiatan &amp; Upload Bukti
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Mencakup event Akademik terdaftar dan event Non-Akademik ber-SKP. Upload bukti terbuka otomatis pada Hari-H sesuai jam mulai.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { key: "all", label: "Semua" },
                  { key: "academic", label: "Akademik" },
                  { key: "non_academic", label: "Non-Akademik" },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setSkpFilter(tab.key)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold border-2 transition ${
                      skpFilter === tab.key
                        ? "bg-[#D6F45A] text-[#102B69] border-[#102B69]"
                        : "bg-[#F5F7FC] dark:bg-[#090F1E] text-[#102B69] dark:text-slate-300 border-[#102B69]/25 dark:border-slate-700 hover:border-[#102B69]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {skpError ? (
              <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-300 dark:border-rose-800 p-4 text-xs font-bold text-rose-700 dark:text-rose-300">
                {skpError}
              </div>
            ) : filteredSkpItems.length === 0 ? (
              <div className="rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-dashed border-[#102B69]/20 dark:border-slate-700 p-6 text-center space-y-2">
                <p className="text-xs font-bold text-[#102B69] dark:text-slate-200">
                  Belum ada kegiatan ber-SKP pada kategori ini.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Daftar ke kegiatan Akademik berlabel <strong>+SKP</strong> atau ikuti kegiatan Non-Akademik yang menyediakan poin SKP Kegiatan.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredSkpItems.map((item) => {
                  const started = isEventStarted(item);
                  const canUploadNow = Boolean(item.can_submit) && started;
                  const isNonAcademic = item.event_domain === "non_academic";

                  return (
                    <div
                      key={item.registration_id ? `reg-${item.registration_id}` : `ev-${item.event_id}`}
                      className="rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/15 dark:border-slate-700 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#D6F45A] text-[#102B69] border border-[#102B69] text-[11px] font-extrabold">
                            +{item.skp_points} SKP
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                              isNonAcademic
                                ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
                                : "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200"
                            }`}
                          >
                            {isNonAcademic ? "Non-Akademik" : "Akademik"}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                              item.status === "approved"
                                ? "bg-emerald-100 text-emerald-700"
                                : item.status === "pending"
                                ? "bg-amber-100 text-amber-800"
                                : item.status === "rejected"
                                ? "bg-rose-100 text-rose-700"
                                : !started
                                ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                : "bg-[#EAF1FF] text-[#102B69]"
                            }`}
                          >
                            {item.status === "approved"
                              ? "Disetujui"
                              : item.status === "pending"
                              ? "Menunggu Validasi"
                              : item.status === "rejected"
                              ? `Ditolak (Sisa upload: ${item.max_submissions - item.submission_count}x)`
                              : !started
                              ? (
                                <>
                                  <Clock className="w-3 h-3" /> Belum Dimulai
                                </>
                              )
                              : "Belum Upload Bukti"}
                          </span>
                        </div>
                        <h3 className="font-display font-bold text-sm text-[#102B69] dark:text-white">
                          {item.event_title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {item.organization_name} | {formatDateTimeWITA(item.start_at)}
                        </p>
                        {item.rejection_reason && (
                          <p className="text-xs font-semibold text-rose-600">
                            Alasan penolakan: {item.rejection_reason}
                          </p>
                        )}
                      </div>

                      {canUploadNow ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSkpTarget(item);
                            setSkpFiles([]);
                            setSkpNotes("");
                          }}
                          className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#102B69] dark:bg-[#D6F45A] text-[#D6F45A] dark:text-[#102B69] text-xs font-extrabold hover:opacity-90 transition"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {item.status === "rejected" ? "Upload Ulang Bukti" : "Upload Bukti SKP"}
                        </button>
                      ) : !started && item.status === "not_submitted" ? (
                        <span className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-2 border-slate-300 dark:border-slate-700 text-xs font-extrabold cursor-not-allowed">
                          <Lock className="w-3.5 h-3.5" />
                          Dibuka {formatDateTimeWITA(item.start_at)}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Daftar Event & Notifikasi */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A]/80 p-6 bento-shadow space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
                  {uiText.student.registeredEvents}
                </h2>
                <Link
                  to="/student/registrations"
                  className="text-xs font-extrabold text-[#1649B8] dark:text-[#D6F45A] hover:underline"
                >
                  {uiText.common.seeAll}
                </Link>
              </div>

              {loading ? (
                <EventCardSkeleton />
              ) : activeRegs.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  {uiText.student.noActiveBookings}
                </p>
              ) : (
                <div className="space-y-3">
                  {activeRegs.map((reg) => (
                    <div
                      key={reg.id}
                      className="rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/15 dark:border-slate-700 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <span className="text-[11px] font-extrabold text-[#1649B8] dark:text-[#D6F45A]">
                          {reg.event_category}
                        </span>
                        <h3 className="font-display font-bold text-sm text-[#102B69] dark:text-white">
                          {reg.event_title}
                        </h3>
                        <div className="flex flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-400">
                          <span className="flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-[#1649B8] dark:text-[#D6F45A]" />
                            {formatDateTimeWITA(reg.start_datetime)}
                          </span>
                          <span className="flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-[#1649B8] dark:text-[#D6F45A]" />
                            {reg.location}
                          </span>
                        </div>
                      </div>
                      <Link
                        to={`/student/registrations/${reg.id}`}
                        className="shrink-0 px-4 py-2 rounded-full bg-[#102B69] dark:bg-[#D6F45A] text-[#D6F45A] dark:text-[#102B69] text-xs font-extrabold text-center"
                      >
                        Receipt
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A]/80 p-6 bento-shadow space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A]" />{" "}
                  {uiText.student.notifications}
                </h2>
                <Link
                  to="/student/notifications"
                  className="text-xs font-extrabold text-[#1649B8] dark:text-[#D6F45A] hover:underline"
                >
                  {uiText.common.all}
                </Link>
              </div>

              <div className="space-y-3">
                {notifications.slice(0, 4).map((n) => (
                  <Link
                    key={n.id}
                    to={n.link || "/student/notifications"}
                    className={`block rounded-2xl p-3.5 border-2 transition ${
                      n.is_read
                        ? "bg-[#F5F7FC] dark:bg-[#090F1E] border-transparent"
                        : "bg-[#EAF1FF] dark:bg-[#132B66]/40 border-[#102B69]/25 dark:border-[#D6F45A]/50"
                    }`}
                  >
                    <p className="text-xs font-extrabold text-[#102B69] dark:text-white">{n.title}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">{n.message}</p>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        </>
      )}

      {/* Modal Upload Bukti Kehadiran Sempro */}
      {semproTarget && (
        <div className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmitSempro}
            className="bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow rounded-3xl max-w-lg w-full p-6 space-y-4 my-auto max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
                  Upload Bukti Kehadiran Sempro
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{semproTarget.event_title}</p>
              </div>
              <button
                type="button"
                onClick={() => setSemproTarget(null)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
              Judul Sempro yang Ditonton *
              <input
                required
                minLength={10}
                maxLength={250}
                value={watchedTitle}
                onChange={(e) => setWatchedTitle(e.target.value)}
                placeholder="Contoh: Implementasi IndoBERT untuk Penilaian Jawaban Singkat..."
                className="mt-1 w-full px-3.5 py-2.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/25 dark:border-slate-700 text-sm font-medium text-[#102B69] dark:text-white focus:outline-none"
              />
            </label>

            <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
              Nama Penyaji / Mahasiswa yang Sempro *
              <input
                required
                minLength={3}
                maxLength={160}
                value={presenterName}
                onChange={(e) => setPresenterName(e.target.value)}
                placeholder="Contoh: I Made Contoh Pratama"
                className="mt-1 w-full px-3.5 py-2.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/25 dark:border-slate-700 text-sm font-medium text-[#102B69] dark:text-white focus:outline-none"
              />
            </label>

            <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
              Ringkasan Singkat Materi (min. 20 karakter) *
              <textarea
                required
                minLength={20}
                maxLength={500}
                rows={3}
                value={summaryNotes}
                onChange={(e) => setSummaryNotes(e.target.value)}
                placeholder="Tuliskan poin utama latar belakang, metode, atau masukan dosen penguji yang kamu simak..."
                className="mt-1 w-full px-3.5 py-2.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/25 dark:border-slate-700 text-sm font-medium text-[#102B69] dark:text-white focus:outline-none"
              />
            </label>

            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                Foto Bukti Kehadiran ({semproFiles.length} / {MAX_SEMPRO_FILES} foto, maks. 3 MB/foto) *
              </label>
              <label className="flex flex-col items-center justify-center gap-1.5 p-4 rounded-2xl border-2 border-dashed border-[#102B69]/40 dark:border-[#D6F45A]/50 bg-[#F5F7FC] dark:bg-[#090F1E] cursor-pointer hover:bg-[#EAF1FF] transition">
                <Upload className="w-5 h-5 text-[#1649B8] dark:text-[#D6F45A]" />
                <span className="text-xs font-bold text-[#102B69] dark:text-white">
                  Klik untuk memilih foto (JPG, PNG, WEBP)
                </span>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  disabled={semproFiles.length >= MAX_SEMPRO_FILES}
                  onChange={(e) => {
                    const incoming = Array.from(e.target.files || []);
                    e.target.value = "";
                    validateAndAppendFiles(incoming, setSemproFiles, MAX_SEMPRO_FILES);
                  }}
                  className="hidden"
                />
              </label>

              {semproFiles.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {semproFiles.map((file, index) => (
                    <div
                      key={`${file.name}-${index}`}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#EAF1FF] dark:bg-[#090F1E] text-xs font-bold text-[#102B69] dark:text-slate-200"
                    >
                      <span className="truncate pr-2">
                        {file.name} ({(file.size / 1024 / 1024).toFixed(2)} MB)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSemproFiles((prev) => prev.filter((_, idx) => idx !== index))
                        }
                        className="text-rose-600 hover:underline shrink-0"
                      >
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSemproTarget(null)}
                className="px-4 py-2 rounded-full border-2 border-[#102B69] text-xs font-extrabold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={uploadingSempro || semproFiles.length === 0}
                className="px-5 py-2 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-xs font-extrabold shadow-[0_3px_0_0_#102B69] disabled:opacity-50"
              >
                {uploadingSempro ? "Mengirim..." : "Kirim Bukti Sempro"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Upload Bukti SKP */}
      {skpTarget && (
        <div className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitSkp}
            className="bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow rounded-3xl max-w-lg w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
                  Upload Bukti SKP (+{skpTarget.skp_points} SKP)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{skpTarget.event_title}</p>
              </div>
              <button
                type="button"
                onClick={() => setSkpTarget(null)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                Pilih Foto Bukti ({skpFiles.length} / {MAX_SKP_FILES} foto, maks. 3 MB/foto)
              </label>
              <label className="flex flex-col items-center justify-center gap-1.5 p-5 rounded-2xl border-2 border-dashed border-[#102B69]/40 dark:border-[#D6F45A]/50 bg-[#F5F7FC] dark:bg-[#090F1E] cursor-pointer hover:bg-[#EAF1FF] transition">
                <Upload className="w-6 h-6 text-[#1649B8] dark:text-[#D6F45A]" />
                <span className="text-xs font-bold text-[#102B69] dark:text-white">
                  Klik untuk memilih foto (JPG, PNG, WEBP)
                </span>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  disabled={skpFiles.length >= MAX_SKP_FILES}
                  onChange={(e) => {
                    const incoming = Array.from(e.target.files || []);
                    e.target.value = "";
                    validateAndAppendFiles(incoming, setSkpFiles, MAX_SKP_FILES);
                  }}
                  className="hidden"
                />
              </label>

              {skpFiles.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {skpFiles.map((file, index) => (
                    <div
                      key={`${file.name}-${index}`}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#EAF1FF] dark:bg-[#090F1E] text-xs font-bold text-[#102B69] dark:text-slate-200"
                    >
                      <span className="truncate pr-2">
                        {file.name} ({(file.size / 1024 / 1024).toFixed(2)} MB)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSkpFiles((prev) => prev.filter((_, idx) => idx !== index))
                        }
                        className="text-rose-600 hover:underline shrink-0"
                      >
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
              Catatan tambahan (opsional, maks. 300 karakter)
              <textarea
                rows={3}
                maxLength={300}
                value={skpNotes}
                onChange={(e) => setSkpNotes(e.target.value)}
                placeholder="Contoh: Hadir penuh sesi 1 dan 2, terlampir swafoto dan screenshot presensi."
                className="mt-1 w-full px-3.5 py-2.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/25 dark:border-slate-700 text-sm font-medium text-[#102B69] dark:text-white focus:outline-none"
              />
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSkpTarget(null)}
                className="px-4 py-2 rounded-full border-2 border-[#102B69] text-xs font-extrabold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={uploadingSkp || skpFiles.length === 0}
                className="px-5 py-2 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-xs font-extrabold shadow-[0_3px_0_0_#102B69] disabled:opacity-50"
              >
                {uploadingSkp ? "Mengunggah..." : "Kirim Bukti SKP"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}