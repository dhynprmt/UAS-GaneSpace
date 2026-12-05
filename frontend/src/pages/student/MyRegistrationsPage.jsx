import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { Calendar, MapPin, QrCode, X, XCircle } from "lucide-react";
import { useRemoteList } from "../../hooks/useRemoteList";
import SEO from "../../seo/SEO";
import { registrationService } from "../../services/registrationService";
import { formatDateTimeWITA } from "../../utils/dateFormatter";
import { EmptyState, ErrorState, EventCardSkeleton } from "../../components/ui/StateViews";
import { uiText, getStatusLabel } from "../../content/uiText";
import { bentoToast } from "../../utils/bentoToast";

const QUICK_REASONS = [
  "Bentrok dengan jadwal kuliah",
  "Berhalangan hadir / kondisi kesehatan",
  "Salah memilih sesi kegiatan",
];

export default function MyRegistrationsPage() {

  const [filter, setFilter] = useState("all");
  const [confirmCancel, setConfirmCancel] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(() => registrationService.getMyRegistrations(filter), [filter]);
  const { items, error, loading, refresh } = useRemoteList(load);

  const openCancelModal = (reg) => {
    setConfirmCancel(reg);
    setCancelReason("");
  };

  const closeCancelModal = () => {
    if (cancelling) return;
    setConfirmCancel(null);
    setCancelReason("");
  };

  const executeCancel = async (event) => {
    event.preventDefault();
    if (!confirmCancel) return;

    const cleanReason = cancelReason.trim();
    if (cleanReason.length < 5) {
      bentoToast.error(
        "Alasan belum lengkap",
        "Tuliskan alasan pembatalan minimal 5 karakter."
      );
      return;
    }

    setCancelling(true);
    try {
      await registrationService.cancelRegistration(confirmCancel.id, cleanReason);
      bentoToast.deleted(
        uiText.student.bookingCancelledTitle,
        uiText.student.bookingCancelledDesc({ title: confirmCancel.event_title })
      );
      setConfirmCancel(null);
      setCancelReason("");
      refresh();
    } catch (err) {
      const msg = Object.values(err.errors || {}).flat()[0] || err.message || uiText.common.tryAgain;
      bentoToast.error(uiText.student.cancelFailedTitle, msg);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-6">
      <SEO title={uiText.student.bookingsSeo} noIndex />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#102B69] dark:text-white">
            {uiText.student.bookings}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {uiText.student.bookingsSub}
          </p>
        </div>

        <div className="flex gap-2">
          {[
            { key: "all", label: uiText.common.all },
            { key: "registered", label: uiText.student.filterActive },
            { key: "cancelled", label: uiText.student.filterCancelled },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`px-4 py-2 rounded-full text-xs font-extrabold border-2 border-[#102B69] dark:border-[#D6F45A] transition ${
                filter === tab.key
                  ? "bg-[#D6F45A] text-[#102B69] shadow-[0_3px_0_0_#102B69]"
                  : "bg-white dark:bg-[#111A2E] text-[#102B69] dark:text-slate-200 hover:bg-[#EAF1FF]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[1, 2].map((n) => <EventCardSkeleton key={n} />)}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => refresh()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={uiText.student.noRegTitle}
          description={uiText.student.noRegDesc}
          action={
            <Link to="/events/academic" className="px-5 py-2.5 rounded-full bg-[#102B69] text-[#D6F45A] text-xs font-extrabold">
              {uiText.student.browseAcademic}
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {items.map((reg) => (
            <article
              key={reg.id}
              className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A]/80 p-5 sm:p-6 bento-shadow flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-3 py-0.5 rounded-full bg-[#EAF1FF] dark:bg-slate-800 text-[#1649B8] dark:text-[#D6F45A] text-xs font-extrabold">
                    {reg.event_category}
                  </span>
                  <span
                    className={`px-3 py-0.5 rounded-full text-xs font-extrabold border border-[#102B69] ${
                      reg.status === "registered"
                        ? "bg-[#D6F45A] text-[#102B69]"
                        : "bg-[#FF5A5F] text-white"
                    }`}
                  >
                    {getStatusLabel(reg.status)}
                  </span>
                  <span className="text-xs font-mono text-slate-400">{reg.registration_code}</span>
                </div>

                <h2 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
                  {reg.event_title}
                </h2>

                <div className="flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#1649B8] dark:text-[#D6F45A]" />
                    {formatDateTimeWITA(reg.start_datetime)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#1649B8] dark:text-[#D6F45A]" />
                    {reg.location}
                  </span>
                </div>

                {reg.status === "cancelled" && reg.cancellation_reason && (
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl px-3 py-2">
                    Alasan pembatalan: {reg.cancellation_reason}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <Link
                  to={`/student/registrations/${reg.id}`}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#102B69] dark:bg-[#D6F45A] text-[#D6F45A] dark:text-[#102B69] text-xs font-extrabold hover:opacity-90 transition"
                >
                  <QrCode className="w-4 h-4" /> {uiText.student.viewReceipt}
                </Link>
                {reg.can_cancel && reg.status === "registered" && (
                  <button
                    type="button"
                    onClick={() => openCancelModal(reg)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#FF5A5F] text-white border-2 border-[#102B69] text-xs font-extrabold hover:brightness-95 transition"
                  >
                    <XCircle className="w-4 h-4" /> {uiText.student.cancelBooking}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {confirmCancel && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={closeCancelModal}
          className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={executeCancel}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow rounded-3xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
                  {uiText.student.cancelConfirmTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {confirmCancel.event_title}
                </p>
              </div>
              <button
                type="button"
                disabled={cancelling}
                onClick={closeCancelModal}
                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                Alasan Pembatalan *
                <textarea
                  required
                  minLength={5}
                  maxLength={500}
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Tuliskan alasan singkat mengapa kamu membatalkan pendaftaran ini..."
                  className="mt-1.5 w-full px-3.5 py-2.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/25 dark:border-slate-700 text-sm font-medium text-[#102B69] dark:text-white focus:border-[#102B69] dark:focus:border-[#D6F45A] focus:outline-none"
                />
              </label>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_REASONS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCancelReason(preset)}
                    className="px-2.5 py-1 rounded-full bg-[#EAF1FF] dark:bg-[#090F1E] border border-[#102B69]/25 dark:border-slate-700 text-[11px] font-bold text-[#102B69] dark:text-slate-300 hover:border-[#102B69] transition"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={closeCancelModal}
                className="px-4 py-2 rounded-full border-2 border-[#102B69] dark:border-slate-600 text-xs font-extrabold"
              >
                {uiText.student.keepBooking}
              </button>
              <button
                type="submit"
                disabled={cancelling || cancelReason.trim().length < 5}
                className="px-5 py-2 rounded-full bg-[#FF5A5F] text-white border-2 border-[#102B69] text-xs font-extrabold disabled:opacity-50"
              >
                {cancelling ? uiText.student.cancelling : uiText.student.yesCancel}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}