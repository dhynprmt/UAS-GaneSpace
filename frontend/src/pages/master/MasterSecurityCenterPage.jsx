import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Eye, RefreshCw, Search, ShieldAlert, ShieldCheck, X } from "lucide-react";
import SEO from "../../seo/SEO";
import BentoIcon from "../../components/ui/BentoIcons";
import { adminService } from "../../services/adminService";
import { formatDateTimeWITA } from "../../utils/dateFormatter";
import { uiText } from "../../content/uiText";

export default function MasterSecurityCenterPage() {

  const [logs, setLogs] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [stats, setStats] = useState({ total_logs: 0, high_alerts: 0, medium_alerts: 0, active_editors_24h: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [selectedLog, setSelectedLog] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminService.getAuditAndSecurity();
      const rows = Array.isArray(res) ? res : (res?.data || []);
      setLogs(rows);
      setAlerts(res?.alerts || []);
      setStats(res?.stats || { total_logs: rows.length, high_alerts: 0, medium_alerts: 0, active_editors_24h: 0 });
    } catch (err) {
      setError(err.message || "Gagal memuat log keamanan dan audit.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = logs.filter((l) => {
    const q = search.toLowerCase();
    const matchText =
      String(l.actor || "").toLowerCase().includes(q) ||
      String(l.action || "").toLowerCase().includes(q) ||
      String(l.target || "").toLowerCase().includes(q) ||
      String(l.ip_address || "").toLowerCase().includes(q);
    const matchCat = category === "all" || l.category === category;
    return matchText && matchCat;
  });

  return (
    <div className="space-y-6">
      <SEO title={`${uiText.master.security} | UPA TIK`} noIndex />

      {/* Header & Ringkasan Risiko */}
      <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF1FF] dark:bg-[#090F1E] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-2">
              <ShieldAlert className="w-3.5 h-3.5" /> Pusat Keamanan &amp; Audit UPA TIK
            </div>
            <h1 className="font-display text-2xl font-extrabold text-[#102B69] dark:text-white">
              Audit Aktivitas &amp; Deteksi Mencurigakan
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
              Pantau siapa saja yang mengedit data sistem serta peringatan otomatis untuk aktivitas mencurigakan (edit massal, multi-IP, dan brute force).
            </p>
          </div>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] shadow-[0_3px_0_0_#102B69] shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} /> Muat Ulang
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border border-[#102B69]/20 p-4">
            <p className="text-[11px] font-extrabold text-slate-500 uppercase">Total Log Tercatat</p>
            <p className="font-display text-2xl font-extrabold text-[#102B69] dark:text-white mt-1">{stats.total_logs}</p>
          </div>
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 p-4">
            <p className="text-[11px] font-extrabold text-rose-700 dark:text-rose-300 uppercase">Risiko Tinggi</p>
            <p className="font-display text-2xl font-extrabold text-rose-700 dark:text-rose-300 mt-1">{stats.high_alerts}</p>
          </div>
          <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-4">
            <p className="text-[11px] font-extrabold text-amber-800 dark:text-amber-300 uppercase">Aksi Sensitif (24 Jam)</p>
            <p className="font-display text-2xl font-extrabold text-amber-800 dark:text-amber-300 mt-1">{stats.medium_alerts}</p>
          </div>
          <div className="rounded-2xl bg-[#EAF1FF] dark:bg-[#090F1E] border border-[#102B69]/20 p-4">
            <p className="text-[11px] font-extrabold text-[#1649B8] dark:text-[#D6F45A] uppercase">Editor Aktif (24 Jam)</p>
            <p className="font-display text-2xl font-extrabold text-[#102B69] dark:text-white mt-1">{stats.active_editors_24h}</p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-3xl bg-rose-50 border-2 border-rose-500 p-4 text-sm font-bold text-rose-700">{error}</div>
      )}

      {/* Panel Deteksi Pergerakan Mencurigakan */}
      <section className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow p-6 space-y-4">
        <div className="flex items-center gap-2">
          {alerts.length > 0 ? (
            <AlertTriangle className="w-5 h-5 text-rose-600" />
          ) : (
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
          )}
          <h2 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
            Deteksi Pergerakan Mencurigakan ({alerts.length})
          </h2>
        </div>

        {alerts.length === 0 ? (
          <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 p-4 text-xs font-bold text-emerald-800 dark:text-emerald-300">
            Tidak ada pergerakan mencurigakan yang terdeteksi saat ini. Sistem memantau edit massal, login multi-IP, brute force, dan aksi sensitif secara otomatis.
          </div>
        ) : (
          <div className="space-y-3">
            {alerts.map((alert) => (
              <div
                key={alert.id}
                className={`rounded-2xl p-4 border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  alert.severity === "high"
                    ? "bg-rose-50 dark:bg-rose-950/40 border-rose-500"
                    : "bg-amber-50 dark:bg-amber-950/40 border-amber-400"
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                        alert.severity === "high" ? "bg-rose-600 text-white" : "bg-amber-500 text-[#102B69]"
                      }`}
                    >
                      {alert.severity === "high" ? "Risiko Tinggi" : "Perlu Perhatian"}
                    </span>
                    <span className="text-xs font-extrabold text-[#102B69] dark:text-white">{alert.type}</span>
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">({alert.actor})</span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200">{alert.description}</p>
                </div>
                <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                  {formatDateTimeWITA(alert.detected_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Filter & Tabel Log */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: "all", label: uiText.master.allLogs },
            { key: "security", label: "Security & Role" },
            { key: "verification", label: uiText.master.verificationLog },
            { key: "event", label: "Events & Data" },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setCategory(tab.key)}
              className={`px-4 py-2 rounded-full text-xs font-extrabold border-2 border-[#102B69] dark:border-[#D6F45A] transition ${
                category === tab.key
                  ? "bg-[#D6F45A] text-[#102B69] shadow-[0_3px_0_0_#102B69]"
                  : "bg-white dark:bg-[#111A2E] text-[#102B69] dark:text-slate-200 hover:bg-[#EAF1FF]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A] absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari pelaku, aksi, target, atau IP..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] text-sm font-medium focus:outline-none shadow-[0_3px_0_0_#102B69]"
          />
        </div>
      </div>

      <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#EAF1FF] dark:bg-[#0B1222] border-b-2 border-[#102B69] dark:border-[#D6F45A]/50 text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] uppercase">
            <tr>
              <th className="p-4">{uiText.master.colTime}</th>
              <th className="p-4">{uiText.master.colActor}</th>
              <th className="p-4">{uiText.master.colActionTarget}</th>
              <th className="p-4">{uiText.master.colDeviceIp}</th>
              <th className="p-4 text-right">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-slate-500">Memuat log audit...</td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-slate-500">Belum ada log aktivitas yang cocok.</td>
              </tr>
            ) : (
              filtered.map((l) => (
                <tr key={l.id} className="hover:bg-[#F5F7FC] dark:hover:bg-slate-800/40">
                  <td className="p-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {formatDateTimeWITA(l.created_at)}
                  </td>
                  <td className="p-4">
                    <p className="text-xs font-extrabold text-[#102B69] dark:text-white">{l.actor}</p>
                    {l.actor_email && <p className="text-[11px] text-slate-400">{l.actor_email}</p>}
                  </td>
                  <td className="p-4">
                    <div className="flex items-center gap-2.5">
                      <BentoIcon
                        name={l.severity === "high" ? "alert" : "security"}
                        tone={l.severity === "high" ? "danger" : "royal"}
                        size="sm"
                      />
                      <div>
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border border-[#102B69] ${
                            l.severity === "high"
                              ? "bg-[#FF5A5F] text-white"
                              : "bg-[#D6F45A] text-[#102B69]"
                          }`}
                        >
                          {l.action}
                        </span>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{l.target}</p>
                      </div>
                    </div>
                  </td>
                  <td className="p-4 text-xs text-slate-500 dark:text-slate-400">
                    <p className="font-semibold">{l.device}</p>
                    <p className="font-mono text-[11px]">{l.ip_address}</p>
                  </td>
                  <td className="p-4 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedLog(l)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] hover:bg-[#D6F45A] hover:text-[#102B69]"
                    >
                      <Eye className="w-3.5 h-3.5" /> Cek
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Detail Perubahan Data */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow rounded-3xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
                  Detail Audit: {selectedLog.action}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedLog.actor} | {formatDateTimeWITA(selectedLog.created_at)} | IP {selectedLog.ip_address}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedLog(null)} className="p-1.5 rounded-full hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] p-4 border border-slate-200 dark:border-slate-700">
                <p className="font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-2">Nilai Sebelumnya</p>
                <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {JSON.stringify(selectedLog.old_values || {}, null, 2)}
                </pre>
              </div>
              <div className="rounded-2xl bg-[#EAF1FF] dark:bg-[#090F1E] p-4 border border-[#102B69]/20 dark:border-slate-700">
                <p className="font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-2">Nilai Baru / Perubahan</p>
                <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {JSON.stringify(selectedLog.new_values || {}, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}