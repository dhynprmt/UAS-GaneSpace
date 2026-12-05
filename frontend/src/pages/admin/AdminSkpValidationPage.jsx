import { useCallback, useEffect, useState } from "react";
import { Award, CheckCircle2, Eye, RefreshCw, X, XCircle } from "lucide-react";
import SEO from "../../seo/SEO";
import apiClient from "../../services/api/apiClient";
import { bentoToast } from "../../utils/bentoToast";
import { formatDateTimeWITA } from "../../utils/dateFormatter";

const STATUS_TABS = [
  { key: "pending", label: "Menunggu Validasi" },
  { key: "approved", label: "Disetujui (ACC)" },
  { key: "rejected", label: "Ditolak" },
  { key: "all", label: "Semua" },
];

export default function AdminSkpValidationPage() {
  const [claims, setClaims] = useState([]);
  const [statusFilter, setStatusFilter] = useState("pending");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const [previewImage, setPreviewImage] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  const loadClaims = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get("/admin/skp-claims", {
        params: { status: statusFilter },
      });
      setClaims(data.data || []);
    } catch (error) {
      bentoToast.error("Gagal memuat pengajuan SKP", error.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadClaims();
  }, [loadClaims]);

  const handleApprove = async (claim) => {
    if (!window.confirm(`Setujui +${claim.skp_points} SKP untuk ${claim.student_name}?`)) return;
    setBusyId(claim.id);
    try {
      await apiClient.patch(`/admin/skp-claims/${claim.id}/review`, {
        decision: "approved",
      });
      bentoToast.success("SKP Disetujui", `${claim.student_name} mendapatkan +${claim.skp_points} SKP.`);
      await loadClaims();
    } catch (error) {
      bentoToast.error("Gagal menyetujui SKP", error.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectSubmit = async (event) => {
    event.preventDefault();
    if (!rejectTarget || rejectReason.trim().length < 5) return;
    setBusyId(rejectTarget.id);
    try {
      await apiClient.patch(`/admin/skp-claims/${rejectTarget.id}/review`, {
        decision: "rejected",
        rejection_reason: rejectReason.trim(),
      });
      bentoToast.updated(
        "Pengajuan SKP Ditolak",
        `Notifikasi penolakan dikirim ke ${rejectTarget.student_name}.`
      );
      setRejectTarget(null);
      setRejectReason("");
      await loadClaims();
    } catch (error) {
      bentoToast.error("Gagal menolak SKP", error.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <SEO title="Validasi SKP Kegiatan | Event Admin" noIndex />

      <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF1FF] dark:bg-[#090F1E] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-2">
            <Award className="w-3.5 h-3.5" /> Validasi Bukti Peserta
          </div>
          <h1 className="font-display text-2xl font-extrabold text-[#102B69] dark:text-white">
            Validasi SKP Kegiatan
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Periksa bukti foto partisipasi mahasiswa. Pilih ACC jika sesuai atau Reject beserta alasan agar mahasiswa dapat mengunggah ulang.
          </p>
        </div>

        <button
          type="button"
          onClick={loadClaims}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] shadow-[0_3px_0_0_#102B69] shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Muat Ulang
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`px-4 py-2 rounded-full text-xs font-extrabold border-2 border-[#102B69] dark:border-[#D6F45A] transition ${
              statusFilter === tab.key
                ? "bg-[#D6F45A] text-[#102B69] shadow-[0_3px_0_0_#102B69]"
                : "bg-white dark:bg-[#111A2E] text-[#102B69] dark:text-slate-200 hover:bg-[#EAF1FF]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Memuat pengajuan bukti SKP...</p>
      ) : claims.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm font-semibold text-slate-500">
          Belum ada pengajuan SKP pada kategori ini.
        </div>
      ) : (
        <div className="space-y-4">
          {claims.map((claim) => (
            <article
              key={claim.id}
              className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow p-5 sm:p-6 space-y-4"
            >
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-[#D6F45A] text-[#102B69] border border-[#102B69] text-xs font-extrabold">
                      +{claim.skp_points} SKP
                    </span>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                        claim.status === "approved"
                          ? "bg-emerald-100 text-emerald-700"
                          : claim.status === "rejected"
                          ? "bg-rose-100 text-rose-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {claim.status === "approved"
                        ? "Disetujui"
                        : claim.status === "rejected"
                        ? "Ditolak"
                        : "Menunggu Validasi"}
                    </span>
                    <span className="text-xs font-bold text-[#1649B8] dark:text-[#D6F45A]">
                      {claim.event_title}
                    </span>
                  </div>

                  <h2 className="font-display font-extrabold text-base text-[#102B69] dark:text-white pt-1">
                    {claim.student_name} {claim.student_nim ? `(${claim.student_nim})` : ""}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {claim.student_email} | Kode Tiket: {claim.registration_code || "-"} | Percobaan ke-{claim.submission_count}
                  </p>
                  {claim.student_notes && (
                    <p className="text-xs text-slate-700 dark:text-slate-200 bg-[#F5F7FC] dark:bg-[#090F1E] rounded-xl px-3 py-2 mt-2">
                      Catatan mahasiswa: {claim.student_notes}
                    </p>
                  )}
                  {claim.rejection_reason && (
                    <p className="text-xs font-semibold text-rose-600 mt-1">
                      Alasan penolakan: {claim.rejection_reason}
                    </p>
                  )}
                </div>

                {claim.status === "pending" && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === claim.id}
                      onClick={() => handleApprove(claim)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-emerald-500 text-white border-2 border-[#102B69] text-xs font-extrabold hover:brightness-95 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" /> ACC (+{claim.skp_points} SKP)
                    </button>
                    <button
                      type="button"
                      disabled={busyId === claim.id}
                      onClick={() => {
                        setRejectTarget(claim);
                        setRejectReason("");
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-rose-500 text-white border-2 border-[#102B69] text-xs font-extrabold hover:brightness-95 disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" /> Reject
                    </button>
                  </div>
                )}
              </div>

              {/* Galeri Foto Bukti */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                <p className="text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-2">
                  Bukti Foto ({claim.proof_urls?.length || 0} file) - Klik foto untuk memperbesar:
                </p>
                <div className="flex flex-wrap gap-3">
                  {(claim.proof_urls || []).map((url, idx) => (
                    <button
                      key={url}
                      type="button"
                      onClick={() => setPreviewImage(url)}
                      className="group relative w-28 h-28 rounded-2xl overflow-hidden border-2 border-[#102B69] dark:border-[#D6F45A] bg-slate-100"
                    >
                      <img src={url} alt={`Bukti ${idx + 1}`} className="w-full h-full object-cover" />
                      <span className="absolute inset-0 bg-[#102B69]/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                        <Eye className="w-5 h-5" />
                      </span>
                    </button>
                  ))}
                </div>
                {claim.reviewed_at && (
                  <p className="text-[11px] text-slate-400 mt-2">
                    Divalidasi pada {formatDateTimeWITA(claim.reviewed_at)}
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Modal Preview Foto */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <div className="relative max-w-4xl max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="absolute -top-3 -right-3 w-9 h-9 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] flex items-center justify-center font-extrabold"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={previewImage}
              alt="Preview Bukti SKP"
              className="max-h-[85vh] rounded-2xl border-2 border-white object-contain"
            />
          </div>
        </div>
      )}

      {/* Modal Reject */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleRejectSubmit}
            className="bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow rounded-3xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
              Tolak Bukti SKP
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Mahasiswa: <strong>{rejectTarget.student_name}</strong> ({rejectTarget.event_title})
            </p>
            <label className="block text-xs font-bold text-[#102B69] dark:text-[#D6F45A]">
              Alasan penolakan (minimal 5 karakter)
              <textarea
                required
                minLength={5}
                maxLength={500}
                rows={4}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Contoh: Foto buram dan wajah peserta tidak terlihat di dokumentasi acara."
                className="mt-1 w-full px-4 py-3 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/30 dark:border-slate-700 text-sm text-[#102B69] dark:text-white focus:outline-none"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-full border-2 border-[#102B69] text-xs font-extrabold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyId === rejectTarget.id || rejectReason.trim().length < 5}
                className="px-5 py-2 rounded-full bg-rose-600 text-white border-2 border-[#102B69] text-xs font-extrabold disabled:opacity-50"
              >
                Konfirmasi Tolak
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}