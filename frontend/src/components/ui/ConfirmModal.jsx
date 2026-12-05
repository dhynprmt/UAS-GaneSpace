import { useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";

export default function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Ya, Lanjutkan",
  cancelLabel = "Batal",
  tone = "danger",
  loading = false,
  onConfirm,
  onClose,
}) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !loading) onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, loading, onClose]);

  if (!open) return null;

  const confirmStyle =
    tone === "danger"
      ? "bg-[#FF5A5F] text-white border-[#102B69]"
      : "bg-[#D6F45A] text-[#102B69] border-[#102B69]";

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={() => !loading && onClose?.()}
      className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow rounded-3xl max-w-md w-full p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={`w-10 h-10 rounded-2xl border-2 border-[#102B69] flex items-center justify-center shrink-0 ${
                tone === "danger"
                  ? "bg-[#FFE5E6] text-[#D92D20]"
                  : "bg-[#D6F45A] text-[#102B69]"
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </span>
            <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white leading-snug">
              {title}
            </h3>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Tutup"
            className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#102B69] dark:hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {description && (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {description}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="px-4 py-2 rounded-full border-2 border-[#102B69] dark:border-slate-600 text-xs font-extrabold text-[#102B69] dark:text-slate-200 hover:bg-[#EAF1FF] dark:hover:bg-slate-800 disabled:opacity-50 transition"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`px-5 py-2 rounded-full border-2 text-xs font-extrabold hover:brightness-95 disabled:opacity-50 transition ${confirmStyle}`}
          >
            {loading ? "Memproses..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}