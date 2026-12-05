import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Calendar, CheckCircle2, Clock, GraduationCap, Plus } from "lucide-react";
import SEO from "../../seo/SEO";
import { useAuth } from "../../contexts/AuthContext";
import apiClient, { unwrapCollection } from "../../services/api/apiClient";

export default function LecturerDashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState({
    totalSempro: 0,
    pendingValidation: 0,
    approvedValidation: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [evRes, subRes] = await Promise.all([
          apiClient.get("/admin/events", { params: { scope: "lecturer", per_page: 100 } }),
          apiClient.get("/admin/sempro-attendances", { params: { status: "all" } }),
        ]);
        if (!active) return;
        const events = unwrapCollection(evRes.data);
        const submissions = subRes.data?.data || [];
        setStats({
          totalSempro: events.length,
          pendingValidation: submissions.filter((s) => s.status === "pending").length,
          approvedValidation: submissions.filter((s) => s.status === "approved").length,
        });
      } catch {
        // biarkan nol jika belum ada data
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, []);

  return (
    <div className="space-y-6">
      <SEO title="Dashboard Dosen & Staff | GANESPACE" noIndex />

      <section className="rounded-[2rem] bg-[#1649B8] dark:bg-[#132B66] text-white border-2 border-[#102B69] dark:border-[#D6F45A] p-6 sm:p-8 bento-shadow flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#102B69] text-[#D6F45A] text-xs font-extrabold">
            <GraduationCap className="w-3.5 h-3.5" /> Portal Dosen &amp; Staff Prodi
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold">
            Halo, {user?.name || "Dosen / Staff"}
          </h1>
          <p className="text-xs sm:text-sm text-[#EAF1FF]/90">
            Kelola jadwal Seminar Proposal dan validasi bukti kehadiran mahasiswa agar progress Sempro tercatat akurat.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Link
            to="/lecturer/events/new"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-xs font-extrabold hover:brightness-95 transition"
          >
            <Plus className="w-4 h-4" /> Buat Jadwal Sempro
          </Link>
          <Link
            to="/lecturer/sempro-validation"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#102B69] border border-white/20 text-xs font-extrabold hover:opacity-90 transition"
          >
            Validasi Kehadiran <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="rounded-3xl bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] p-5 bento-shadow">
          <div className="flex items-center justify-between text-xs font-extrabold text-slate-500 uppercase">
            <span>Jadwal Sempro Dikelola</span>
            <Calendar className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A]" />
          </div>
          <p className="font-display text-3xl font-extrabold text-[#102B69] dark:text-white mt-3">
            {loading ? "..." : stats.totalSempro}
          </p>
          <Link to="/lecturer/events" className="text-xs font-extrabold text-[#1649B8] dark:text-[#D6F45A] hover:underline mt-2 inline-flex items-center gap-1">
            Lihat semua jadwal <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="rounded-3xl bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] p-5 bento-shadow">
          <div className="flex items-center justify-between text-xs font-extrabold text-slate-500 uppercase">
            <span>Menunggu ACC Kehadiran</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="font-display text-3xl font-extrabold text-[#102B69] dark:text-white mt-3">
            {loading ? "..." : stats.pendingValidation}
          </p>
          <Link to="/lecturer/sempro-validation" className="text-xs font-extrabold text-[#1649B8] dark:text-[#D6F45A] hover:underline mt-2 inline-flex items-center gap-1">
            Periksa bukti sekarang <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="rounded-3xl bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] p-5 bento-shadow">
          <div className="flex items-center justify-between text-xs font-extrabold text-slate-500 uppercase">
            <span>Kehadiran Sudah Di-ACC</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="font-display text-3xl font-extrabold text-[#102B69] dark:text-white mt-3">
            {loading ? "..." : stats.approvedValidation}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            Tercatat otomatis di progress Sempro mahasiswa.
          </p>
        </div>
      </section>
    </div>
  );
}