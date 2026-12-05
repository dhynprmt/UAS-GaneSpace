import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Edit, Eye, EyeOff, Globe, Plus, Trash2, Users } from "lucide-react";
import SEO from "../../seo/SEO";
import StatusBadge from "../../components/ui/StatusBadge";
import ConfirmModal from "../../components/ui/ConfirmModal";
import apiClient, { unwrapCollection } from "../../services/api/apiClient";
import { adminService } from "../../services/adminService";
import { normalizeEventResource } from "../../services/eventMapper";
import { formatDateTimeWITA } from "../../utils/dateFormatter";
import { bentoToast } from "../../utils/bentoToast";

export default function LecturerEventsPage() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get("/admin/events", {
        params: { scope: "lecturer", per_page: 100 },
      });
      setEvents(unwrapCollection(data).map((ev) => normalizeEventResource(ev, "admin")));
    } catch (error) {
      bentoToast.error("Gagal memuat jadwal Sempro", error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const handleTogglePublish = async (ev) => {
    setBusyId(ev.id);
    try {
      const isPub = ev.publication_status === "published" || ev.is_published;
      await adminService.togglePublishEvent(ev.id, isPub);
      bentoToast.updated(
        isPub ? "Jadwal Di-unpublish" : "Jadwal Dipublikasikan",
        ev.title
      );
      await loadEvents();
    } catch (error) {
      bentoToast.error("Gagal mengubah status publikasi", error.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const ev = confirmDelete;
    setBusyId(ev.id);
    try {
      await adminService.deleteEvent(ev.id);
      setConfirmDelete(null);
      bentoToast.deleted("Jadwal Sempro Diarsipkan", ev.title);
      await loadEvents();
    } catch (error) {
      bentoToast.error("Gagal menghapus jadwal", error.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <SEO title="Jadwal Seminar Proposal | Dosen & Staff" noIndex />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#102B69] dark:text-white">
            Jadwal Seminar Proposal
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Publikasikan jadwal Sempro agar mahasiswa dapat melakukan booking kursi dan mengunggah bukti kehadiran.
          </p>
        </div>

        <Link
          to="/lecturer/events/new"
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-xs font-extrabold shadow-[0_3px_0_0_#102B69] hover:brightness-95 transition"
        >
          <Plus className="w-4 h-4" /> Buat Jadwal Sempro
        </Link>
      </div>

      <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#EAF1FF] dark:bg-[#0B1222] border-b-2 border-[#102B69] dark:border-[#D6F45A]/50 text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] uppercase">
            <tr>
              <th className="p-4">Judul &amp; Unit</th>
              <th className="p-4">Jadwal</th>
              <th className="p-4">Status</th>
              <th className="p-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={4} className="p-8 text-center text-slate-500">Memuat jadwal Sempro...</td>
              </tr>
            ) : events.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-10 text-center text-slate-500">
                  Belum ada jadwal Seminar Proposal. Klik "Buat Jadwal Sempro" untuk menambahkan.
                </td>
              </tr>
            ) : (
              events.map((ev) => {
                const isPub = ev.publication_status === "published" || ev.is_published;
                return (
                  <tr key={ev.id} className="hover:bg-[#F5F7FC] dark:hover:bg-slate-800/40">
                    <td className="p-4">
                      <p className="font-extrabold text-[#102B69] dark:text-white">{ev.title}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {ev.organizer || "-"} | {ev.location || ev.location_mode}
                      </p>
                    </td>
                    <td className="p-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {formatDateTimeWITA(ev.start_datetime)}
                    </td>
                    <td className="p-4">
                      <StatusBadge status={ev.status} />
                    </td>
                    <td className="p-4">
                      <div className="flex justify-end items-center flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyId === ev.id}
                          onClick={() => handleTogglePublish(ev)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border-2 border-[#102B69] text-xs font-extrabold transition disabled:opacity-50 ${
                            isPub
                              ? "bg-amber-100 text-amber-900 hover:bg-amber-200"
                              : "bg-[#D6F45A] text-[#102B69] hover:brightness-95 shadow-[0_2px_0_0_#102B69]"
                          }`}
                        >
                          {isPub ? (
                            <>
                              <EyeOff className="w-3.5 h-3.5" /> Unpublish
                            </>
                          ) : (
                            <>
                              <Globe className="w-3.5 h-3.5" /> Publish
                            </>
                          )}
                        </button>
                        <Link
                          to={`/events/${ev.slug}`}
                          title="Lihat Detail"
                          className="p-2 rounded-xl border-2 border-[#102B69] dark:border-[#D6F45A] bg-white dark:bg-[#090F1E] text-[#102B69] dark:text-[#D6F45A] hover:bg-[#EAF1FF]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </Link>
                        <Link
                          to={`/lecturer/events/${ev.id}/participants`}
                          title="Peserta"
                          className="p-2 rounded-xl border-2 border-[#102B69] dark:border-[#D6F45A] bg-white dark:bg-[#090F1E] text-[#102B69] dark:text-[#D6F45A] hover:bg-[#EAF1FF]"
                        >
                          <Users className="w-3.5 h-3.5" />
                        </Link>
                        <Link
                          to={`/lecturer/events/${ev.id}/edit`}
                          title="Edit"
                          className="p-2 rounded-xl border-2 border-[#102B69] dark:border-[#D6F45A] bg-white dark:bg-[#090F1E] text-[#102B69] dark:text-[#D6F45A] hover:bg-[#D6F45A] hover:text-[#102B69]"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </Link>
                        <button
                          type="button"
                          disabled={busyId === ev.id}
                          onClick={() => setConfirmDelete(ev)}
                          title="Hapus"
                          className="p-2 rounded-xl border-2 border-[#102B69] bg-[#FF5A5F] text-white hover:brightness-95 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title="Arsipkan Jadwal Sempro?"
        description={
          confirmDelete
            ? `Jadwal "${confirmDelete.title}" akan diarsipkan dan tidak lagi tampil di daftar publik.`
            : ""
        }
        confirmLabel="Ya, Arsipkan"
        cancelLabel="Batal"
        loading={Boolean(confirmDelete && busyId === confirmDelete.id)}
        onConfirm={handleConfirmDelete}
        onClose={() => setConfirmDelete(null)}
      />
    </div>
  );
}