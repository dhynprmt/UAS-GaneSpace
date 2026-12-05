import { useCallback, useEffect, useState } from "react";
import { Activity, RefreshCw, Trash2 } from "lucide-react";
import SEO from "../../seo/SEO";
import BentoIcon from "../../components/ui/BentoIcons";
import { adminService } from "../../services/adminService";
import { formatDateTimeWITA } from "../../utils/dateFormatter";
import { bentoToast } from "../../utils/bentoToast";
import { uiText } from "../../content/uiText";

export default function MasterSessionsPage() {

  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmRevoke, setConfirmRevoke] = useState(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setSessions(await adminService.getSessions());
    } catch (err) {
      setError(err.message || "Gagal memuat daftar sesi aktif.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const handleRevoke = async () => {
    const target = confirmRevoke;
    try {
      const updated = await adminService.revokeSession(target.id);
      setSessions(updated);
      setConfirmRevoke(null);
      bentoToast.deleted(
        uiText.master.sessionRevokedTitle,
        uiText.master.sessionRevokedDesc({ device: target.device, ip: target.ip_address })
      );
    } catch (err) {
      bentoToast.error("Gagal memutus sesi", err.message);
    }
  };

  return (
    <div className="space-y-6">
      <SEO title={`${uiText.master.sessions} | UPA TIK`} noIndex />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#102B69] dark:text-white">
            {uiText.master.sessionsTitle}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Pantau sesi aktif, riwayat edit tiap sesi, dan putus akses secara paksa jika terdeteksi pergerakan mencurigakan.
          </p>
        </div>

        <button
          type="button"
          onClick={loadSessions}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] shadow-[0_3px_0_0_#102B69] shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} /> Muat Ulang
        </button>
      </div>

      {error && (
        <div className="rounded-3xl bg-rose-50 border-2 border-rose-500 p-4 text-sm font-bold text-rose-700">{error}</div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Memuat daftar sesi aktif...</p>
      ) : sessions.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
          Belum ada sesi aktif di database. Pastikan SESSION_DRIVER=database di backend/.env lalu login ulang.
        </div>
      ) : (
        <div className="space-y-4">
          {sessions.map((s) => (
            <div
              key={s.id}
              className={`rounded-[2rem] p-5 border-2 bento-shadow flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                s.is_suspicious
                  ? "bg-[#FFF1F2] dark:bg-[#2A1219] border-[#FF5A5F]"
                  : "bg-white dark:bg-[#111A2E] border-[#102B69] dark:border-[#D6F45A]"
              }`}
            >
              <div className="flex items-start gap-3.5">
                <BentoIcon
                  name={s.is_suspicious ? "alert" : "device"}
                  tone={s.is_suspicious ? "danger" : "royal"}
                />

                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-display font-extrabold text-sm text-[#102B69] dark:text-white">
                      {s.user_name}
                    </p>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#EAF1FF] dark:bg-[#090F1E] border border-[#102B69]/30 dark:border-slate-700 text-[10px] font-extrabold uppercase text-[#102B69] dark:text-[#D6F45A]">
                      {s.role}
                    </span>
                    {s.is_current && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#D6F45A] border border-[#102B69] text-[#102B69] text-[10px] font-extrabold">
                        {uiText.master.currentBadge}
                      </span>
                    )}
                    {s.is_suspicious && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#FF5A5F] border border-[#102B69] text-white text-[10px] font-extrabold">
                        {uiText.master.suspiciousBadge}
                      </span>
                    )}
                  </div>

                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {s.device} | IP: <span className="font-mono">{s.ip_address}</span> ({s.location})
                  </p>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {uiText.master.lastActive} {formatDateTimeWITA(s.last_active)}
                  </p>

                  {s.edits_count > 0 && (
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1649B8] dark:text-[#D6F45A] pt-0.5">
                      <Activity className="w-3.5 h-3.5" />
                      Tercatat {s.edits_count} aktivitas edit (terakhir: {s.last_edit_action})
                    </p>
                  )}

                  {s.suspicious_reasons?.length > 0 && (
                    <ul className="pt-1 space-y-0.5 text-xs font-bold text-rose-700 dark:text-rose-300">
                      {s.suspicious_reasons.map((reason) => (
                        <li key={reason}>- {reason}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {!s.is_current && (
                <button
                  onClick={() => setConfirmRevoke(s)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#FF5A5F] text-white border-2 border-[#102B69] text-xs font-extrabold hover:brightness-95 transition shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" /> {uiText.master.revokeSessionBtn}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {confirmRevoke && (
        <div className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow rounded-3xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
              {uiText.master.revokeConfirmTitle}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {uiText.master.revokeConfirmDesc({
                device: confirmRevoke.device,
                ip: confirmRevoke.ip_address,
                user: confirmRevoke.user_name,
              })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmRevoke(null)}
                className="px-4 py-2 rounded-full border-2 border-[#102B69] dark:border-slate-600 text-xs font-extrabold"
              >
                {uiText.common.cancel}
              </button>
              <button
                onClick={handleRevoke}
                className="px-5 py-2 rounded-full bg-[#FF5A5F] text-white border-2 border-[#102B69] text-xs font-extrabold"
              >
                {uiText.master.yesRevoke}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}