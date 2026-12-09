import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, Save, Upload, X } from "lucide-react";
import SEO from "../../seo/SEO";
import { uiText } from "../../content/uiText";
import apiClient, { unwrapCollection } from "../../services/api/apiClient";
import { adminService } from "../../services/adminService";
import { eventService } from "../../services/eventService";
import { bentoToast } from "../../utils/bentoToast";

const emptyForm = () => ({
  organization_id: "",
  event_type_id: "",
  title: "",
  description: "",
  objectives: "",
  topics: "",
  participant_requirements: "",
  start_at: "",
  end_at: "",
  location_mode: "onsite",
  venue_name: "",
  venue_address: "",
  meeting_url: "",
  capacity: "100",
  has_skp: false,
  skp_points: "10",
  registration_opens_at: "",
  registration_closes_at: "",
  external_registration_url: "",
  contact_name: "",
  contact_email: "",
  contact_phone: "",
  poster_file: null,
  poster_url: "",
  poster_id: null,
  poster_alt_text: "",
  remove_poster: false,
});

const toDateTimeLocal = (value) => {
  if (!value) return "";
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return raw;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw.slice(0, 16);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Makassar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value || "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
};

const toWitaDateTime = (value) => (value ? `${value}:00+08:00` : null);

function isSemproType(type) {
  const slug = String(type?.slug || "").toLowerCase();
  const name = String(type?.name || "").toLowerCase();
  return (
    slug.includes("sempro") ||
    slug.includes("seminar-proposal") ||
    slug.includes("proposal-seminar") ||
    name.includes("seminar proposal") ||
    name.includes("proposal seminar")
  );
}

export default function AdminEventFormPage({ mode = "admin" }) {
  const isLecturerMode = mode === "lecturer";
  const basePath = isLecturerMode ? "/lecturer/events" : "/admin/events";

  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const [form, setForm] = useState(emptyForm);
  const creationKey = useRef(null);
  const submissionPending = useRef(false);
  const [gallery, setGallery] = useState([]);
  const [posterRetry, setPosterRetry] = useState(null);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [organizations, setOrganizations] = useState([]);
  const [eventTypes, setEventTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState("");

  const selectedType = useMemo(
    () => eventTypes.find((item) => String(item.id) === String(form.event_type_id)),
    [eventTypes, form.event_type_id]
  );
  const isAcademic = selectedType?.category?.slug === "academic";
  const needsMeetingUrl = isAcademic && ["online", "hybrid"].includes(form.location_mode);
  const needsVenue = ["onsite", "hybrid"].includes(form.location_mode);

  const regScheduleWarning = useMemo(() => {
    if (!isAcademic || !form.start_at) return "";
    const startMs = new Date(form.start_at).getTime();
    const openMs = form.registration_opens_at ? new Date(form.registration_opens_at).getTime() : null;
    const closeMs = form.registration_closes_at ? new Date(form.registration_closes_at).getTime() : null;

    if (openMs !== null && !Number.isNaN(openMs) && openMs >= startMs) {
      return "Waktu buka registrasi harus sebelum waktu mulai kegiatan.";
    }
    if (closeMs !== null && !Number.isNaN(closeMs) && closeMs > startMs) {
      return "Waktu tutup registrasi tidak boleh melewati waktu mulai kegiatan.";
    }
    if (openMs !== null && closeMs !== null && !Number.isNaN(openMs) && !Number.isNaN(closeMs) && closeMs <= openMs) {
      return "Waktu tutup registrasi harus setelah waktu buka registrasi.";
    }
    return "";
  }, [isAcademic, form.start_at, form.registration_opens_at, form.registration_closes_at]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setLoadError("");
      try {
        const orgPromise = isLecturerMode
          ? apiClient.get("/lecturer/organizations").then((r) => unwrapCollection(r.data))
          : adminService.getAdminOrganizations();

        const [organizationRows, allTypeRows, event] = await Promise.all([
          orgPromise,
          eventService.getEventTypes(),
          isEdit ? adminService.getAdminEventById(id) : Promise.resolve(null),
        ]);
        if (!active) return;

        let filteredTypes;
        if (isLecturerMode) {
          const semproOnly = allTypeRows.filter(isSemproType);
          const preferred =
            semproOnly.find((tp) => tp.slug === "seminar-proposal") || semproOnly[0];
          filteredTypes = preferred ? [preferred] : [];
        } else {
          filteredTypes = allTypeRows.filter((tp) => !isSemproType(tp));
        }

        setOrganizations(organizationRows);
        setEventTypes(filteredTypes);

        if (event) {
          const existingTypeId = String(event.event_type_id || event.event_type?.id || "");
          const resolvedTypeId = filteredTypes.some((tp) => String(tp.id) === existingTypeId)
            ? existingTypeId
            : filteredTypes[0]
              ? String(filteredTypes[0].id)
              : existingTypeId;

          setGallery(event.gallery || []);
          setForm((previous) => ({
            ...previous,
            poster_file: null,
            remove_poster: false,
            organization_id: String(event.organization_id || event.organization?.id || ""),
            event_type_id: resolvedTypeId,
            title: event.title || "",
            description: event.description || "",
            objectives: event.objectives || "",
            topics: event.topics || "",
            participant_requirements: event.participant_requirements || "",
            start_at: toDateTimeLocal(event.start_datetime),
            end_at: toDateTimeLocal(event.end_datetime),
            location_mode: event.location_mode || "onsite",
            venue_name: event.venue_name || event.room || "",
            venue_address: event.venue_address || event.location || "",
            meeting_url: "",
            capacity: event.capacity ?? "",
            has_skp: isLecturerMode ? false : Boolean(event.has_skp),
            skp_points: String(event.skp_points || 10),
            registration_opens_at: toDateTimeLocal(event.registration_opens_at),
            registration_closes_at: toDateTimeLocal(event.registration_closes_at),
            external_registration_url: event.external_registration_url || "",
            contact_name: event.contact_name || "",
            contact_email: event.contact_email || "",
            contact_phone: event.contact_phone || "",
            poster_url: event.poster_url || "",
            poster_id: event.poster_id || null,
            poster_alt_text: event.poster_alt_text || "",
          }));
        } else {
          setForm((previous) => ({
            ...previous,
            organization_id: organizationRows.length === 1 ? String(organizationRows[0].id) : "",
            event_type_id: filteredTypes[0] ? String(filteredTypes[0].id) : "",
          }));
        }
      } catch (error) {
        if (active) setLoadError(error.message || "Gagal memuat data formulir event.");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [id, isEdit, isLecturerMode]);

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
  };

  const handlePosterUpload = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const accepted = ["image/jpeg", "image/png", "image/webp"];
    if (!accepted.includes(file.type)) {
      bentoToast.error("Format poster tidak didukung", "Gunakan JPG, PNG, atau WEBP.");
      event.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      bentoToast.error(uiText.admin.fileTooLargeTitle, "Ukuran poster maksimal 5 MB.");
      event.target.value = "";
      return;
    }
    const preview = URL.createObjectURL(file);
    setForm((previous) => ({
      ...previous,
      poster_file: file,
      poster_url: preview,
      remove_poster: false,
    }));
  };

  useEffect(() => {
    const url = form.poster_url;
    return () => { if (url.startsWith("blob:")) URL.revokeObjectURL(url); };
  }, [form.poster_url]);

  const removePoster = () => {
    setForm((previous) => ({
      ...previous,
      poster_file: null,
      poster_url: "",
      remove_poster: Boolean(previous.poster_id),
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submissionPending.current) return;
    if (!form.organization_id || !form.event_type_id) {
      bentoToast.error("Data belum lengkap", "Pilih unit/organisasi dan tipe kegiatan terlebih dahulu.");
      return;
    }
    if (needsVenue && !form.venue_name.trim() && !form.venue_address.trim()) {
      bentoToast.error("Lokasi belum lengkap", "Isi nama tempat atau alamat untuk kegiatan onsite/hybrid.");
      return;
    }
    if (!isLecturerMode && form.has_skp && (!form.skp_points || Number(form.skp_points) < 1)) {
      bentoToast.error("Poin SKP belum valid", "Isi jumlah poin SKP minimal 1 jika fitur SKP diaktifkan.");
      return;
    }
    if (new Date(form.end_at) <= new Date(form.start_at)) {
      bentoToast.error("Jadwal tidak valid", "Waktu selesai kegiatan harus setelah waktu mulai.");
      return;
    }
    if (isAcademic) {
      if (!form.capacity || !form.registration_opens_at || !form.registration_closes_at) {
        bentoToast.error("Data registrasi akademik belum lengkap", "Kapasitas, waktu buka, dan waktu tutup registrasi wajib diisi.");
        return;
      }
      if (new Date(form.registration_opens_at) >= new Date(form.start_at)) {
        bentoToast.error("Jadwal registrasi tidak valid", "Waktu buka registrasi harus sebelum kegiatan dimulai.");
        return;
      }
      if (new Date(form.registration_closes_at) <= new Date(form.registration_opens_at)) {
        bentoToast.error("Jadwal registrasi tidak valid", "Waktu tutup registrasi harus setelah waktu buka registrasi.");
        return;
      }
      if (new Date(form.registration_closes_at) > new Date(form.start_at)) {
        bentoToast.error("Jadwal registrasi tidak valid", "Waktu tutup registrasi tidak boleh melewati waktu mulai kegiatan.");
        return;
      }
      if (needsMeetingUrl && !form.meeting_url.trim()) {
        bentoToast.error("Meeting URL diperlukan", "Kegiatan online/hybrid wajib memiliki URL meeting.");
        return;
      }
    } else if (!form.external_registration_url.trim() && !form.contact_email.trim() && !form.contact_phone.trim()) {
      bentoToast.error("Informasi pendaftaran belum lengkap", "Isi URL pendaftaran eksternal atau email/telepon kontak.");
      return;
    }

    submissionPending.current = true;
    setSubmitting(true);
    try {
      const payload = {
        organization_id: Number(form.organization_id),
        event_type_id: Number(form.event_type_id),
        title: form.title.trim(),
        description: form.description.trim(),
        objectives: form.objectives.trim() || null,
        topics: form.topics.trim() || null,
        participant_requirements: form.participant_requirements.trim() || null,
        start_at: toWitaDateTime(form.start_at),
        end_at: toWitaDateTime(form.end_at),
        location_mode: form.location_mode,
        venue_name: form.venue_name.trim() || null,
        venue_address: form.venue_address.trim() || null,
        meeting_url: needsMeetingUrl ? form.meeting_url.trim() : null,
        capacity: isAcademic ? Number(form.capacity) : null,
        has_skp: isLecturerMode ? false : Boolean(form.has_skp),
        skp_points: isLecturerMode ? 0 : (form.has_skp ? Number(form.skp_points || 0) : 0),
        registration_opens_at: isAcademic ? toWitaDateTime(form.registration_opens_at) : null,
        registration_closes_at: isAcademic ? toWitaDateTime(form.registration_closes_at) : null,
        external_registration_url: isAcademic ? null : (form.external_registration_url.trim() || null),
        contact_name: form.contact_name.trim() || null,
        contact_email: form.contact_email.trim() || null,
        contact_phone: form.contact_phone.trim() || null,
      };

      const savedEvent = isEdit
        ? await adminService.updateEvent(id, payload)
        : await adminService.createEvent(payload, creationKey.current ??= globalThis.crypto?.randomUUID?.());

      if (form.remove_poster && form.poster_id) {
        await adminService.deleteEventMedia(savedEvent.id, form.poster_id);
      }
      if (form.poster_file) {
        try {
          await adminService.uploadEventMedia(savedEvent.id, form.poster_file, "poster", form.poster_alt_text);
        } catch (err) {
          bentoToast.error("Event tersimpan, poster gagal diunggah", err.message);
          setPosterRetry({ eventId: savedEvent.id, file: form.poster_file, altText: form.poster_alt_text });
          return;
        }
      }

      bentoToast.success(
        isEdit ? uiText.admin.changesSavedTitle : uiText.admin.eventCreatedTitle,
        form.title
      );
      navigate(basePath);
    } catch (error) {
      const validationMessages = error.errors
        ? Object.entries(error.errors).map(([field, messages]) => `${field}: ${messages.join(", ")}`).join("\n")
        : "";
      bentoToast.error(uiText.admin.saveFailedTitle, [error.message, validationMessages].filter(Boolean).join("\n") || uiText.common.tryAgain);
    } finally {
      submissionPending.current = false;
      setSubmitting(false);
    }
  };

  const retryPoster = async () => {
    if (submissionPending.current) return;
    submissionPending.current = true;
    setSubmitting(true);
    try {
      await adminService.uploadEventMedia(posterRetry.eventId, posterRetry.file, "poster", posterRetry.altText);
      bentoToast.success("Poster tersimpan", form.title);
      navigate(basePath);
    } catch (error) {
      bentoToast.error("Poster gagal diunggah", error.message);
    } finally {
      submissionPending.current = false;
      setSubmitting(false);
    }
  };

  const inputClass = "w-full px-4 py-2.5 rounded-xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/25 dark:border-slate-700 text-sm focus:border-[#102B69] dark:focus:border-[#D6F45A] focus:outline-none";
  const labelClass = "block text-xs font-extrabold text-[#102B69] dark:text-slate-200 mb-1";

  if (loading) return <div className="p-8 text-sm text-slate-500">Memuat formulir...</div>;
  if (loadError) return <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-5 text-sm text-red-700">{loadError}</div>;

  if (posterRetry) return (
    <section className="space-y-4 rounded-2xl border p-5">
      <h1 className="font-bold">Event tersimpan, poster belum terkonfirmasi</h1>
      <p>Anda dapat mengunggah ulang poster untuk “{form.title}”.</p>
      <button type="button" disabled={submitting} onClick={retryPoster} className="font-bold underline">
        {submitting ? "Mengunggah..." : "Coba unggah poster lagi"}
      </button>
      <Link to={basePath} className="block underline">Kembali ke daftar event</Link>
    </section>
  );

  return (
    <div className="max-w-5xl space-y-6">
      <SEO title={`${isEdit ? "Edit" : "Buat"} ${isLecturerMode ? "Jadwal Sempro" : "Event"} | GANESPACE`} noIndex />
      <Link to={basePath} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] hover:bg-[#D6F45A] hover:text-[#102B69] transition">
        <ArrowLeft className="w-4 h-4" /> Kembali ke Daftar
      </Link>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-4 rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] p-5 bento-shadow space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-extrabold text-base text-[#102B69] dark:text-white">
              {isLecturerMode ? "Poster / Banner Sempro" : "Poster event"}
            </h2>
            <span className="px-3 py-0.5 rounded-full bg-[#D6F45A] border border-[#102B69] text-[#102B69] text-[11px] font-extrabold">Opsional</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">JPG, PNG, WEBP maksimal 5 MB.</p>
          <div className="relative aspect-[4/5] w-full rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-dashed border-[#102B69]/40 dark:border-[#D6F45A]/50 overflow-hidden flex items-center justify-center">
            {form.poster_url ? (
              <>
                <img src={form.poster_url} alt={form.poster_alt_text || "Preview poster"} className="w-full h-full object-contain" />
                <button type="button" onClick={removePoster} className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-[#102B69] text-white hover:bg-[#FF5A5F] transition" aria-label="Hapus poster">
                  <X className="w-4 h-4" />
                </button>
              </>
            ) : (
              <label className="cursor-pointer text-center p-6 space-y-2">
                <Upload className="w-8 h-8 text-[#1649B8] dark:text-[#D6F45A] mx-auto" />
                <p className="text-xs font-extrabold text-[#102B69] dark:text-white">Pilih poster</p>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePosterUpload} className="hidden" />
              </label>
            )}
          </div>
          {form.poster_url && (
            <label className="block w-full text-center py-2.5 rounded-full bg-[#EAF1FF] dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-[#102B69] dark:text-[#D6F45A] text-xs font-extrabold cursor-pointer">
              Ganti poster
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePosterUpload} className="hidden" />
            </label>
          )}
          {isEdit && (
            <section className="space-y-2">
              <label className="text-xs font-bold block">
                Galeri acara
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={uploadingGallery || gallery.length >= 12}
                  className="mt-1 block text-xs"
                  onChange={async (e) => {
                    const file = e.target.files[0];
                    e.target.value = "";
                    if (!file) return;
                    setUploadingGallery(true);
                    try {
                      const item = await adminService.uploadEventMedia(id, file, "gallery");
                      setGallery((rows) => [...rows, item]);
                    } catch (err) {
                      bentoToast.error("Unggah galeri gagal", err.message);
                    } finally {
                      setUploadingGallery(false);
                    }
                  }}
                />
              </label>
              {gallery.map((item) => (
                <div key={item.id} className="flex gap-3 items-center">
                  <img src={item.url} alt={item.alt_text || "Foto acara"} className="w-16 rounded" />
                  <button
                    type="button"
                    className="underline text-xs text-rose-600"
                    onClick={async () => {
                      try {
                        await adminService.deleteEventMedia(id, item.id);
                        setGallery((rows) => rows.filter((row) => row.id !== item.id));
                      } catch (err) {
                        bentoToast.error("Foto gagal dihapus", err.message);
                      }
                    }}
                  >
                    Hapus foto
                  </button>
                </div>
              ))}
            </section>
          )}
          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
            Teks alternatif poster
            <input maxLength={220} value={form.poster_alt_text} onChange={(event) => setForm({ ...form, poster_alt_text: event.target.value })} className={`${inputClass} mt-1`} />
          </label>
        </aside>

        <section className="lg:col-span-8 rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] p-6 bento-shadow space-y-4">
          <div>
            <h1 className="font-display text-xl font-extrabold text-[#102B69] dark:text-white">
              {isLecturerMode
                ? (isEdit ? "Edit Jadwal Seminar Proposal" : "Buat Jadwal Seminar Proposal")
                : (isEdit ? uiText.admin.editEvent : uiText.admin.createEventFull)}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isLecturerMode
                ? "Tambahkan informasi jadwal, ruangan/Zoom, dan topik Sempro. Setelah disimpan, publikasikan dari halaman Jadwal Sempro."
                : "Event baru akan dibuat sebagai draft. Publikasikan setelah data dan poster siap."}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>{isLecturerMode ? "Fakultas / Prodi / Unit" : "Organisasi penyelenggara"}</span>
              <select required name="organization_id" value={form.organization_id} onChange={handleChange} className={inputClass}>
                <option value="">Pilih {isLecturerMode ? "unit / prodi" : "organisasi"}</option>
                {organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>{organization.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelClass}>Tipe kegiatan</span>
              <select required name="event_type_id" value={form.event_type_id} onChange={handleChange} className={inputClass}>
                <option value="">Pilih tipe kegiatan</option>
                {eventTypes.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name} ({type.category?.name || type.category?.slug || "Kategori"})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className={labelClass}>{isLecturerMode ? "Judul Sesi / Nama Penyaji Sempro" : "Judul event"}</span>
            <input
              required
              maxLength={220}
              name="title"
              value={form.title}
              onChange={handleChange}
              placeholder={isLecturerMode ? "Contoh: Seminar Proposal S1 Ilmu Komputer - Sesi Pagi (3 Penyaji)" : ""}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className={labelClass}>{isLecturerMode ? "Informasi Sempro (Daftar Judul, Penyaji & Dosen Penguji)" : "Deskripsi"}</span>
            <textarea required rows={4} name="description" value={form.description} onChange={handleChange} className={inputClass} />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block"><span className={labelClass}>Tujuan</span><textarea rows={3} name="objectives" value={form.objectives} onChange={handleChange} className={inputClass} /></label>
            <label className="block"><span className={labelClass}>Topik</span><textarea rows={3} name="topics" value={form.topics} onChange={handleChange} className={inputClass} /></label>
          </div>
          <label className="block"><span className={labelClass}>Persyaratan peserta</span><textarea rows={2} name="participant_requirements" value={form.participant_requirements} onChange={handleChange} className={inputClass} /></label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>Waktu mulai (WITA)</span>
              <input required type="datetime-local" name="start_at" value={form.start_at} onChange={handleChange} className={inputClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Waktu selesai (WITA)</span>
              <input required type="datetime-local" name="end_at" min={form.start_at || undefined} value={form.end_at} onChange={handleChange} className={inputClass} />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>Mode lokasi</span>
              <select name="location_mode" value={form.location_mode} onChange={handleChange} className={inputClass}>
                <option value="onsite">Onsite</option>
                <option value="online">Online</option>
                <option value="hybrid">Hybrid</option>
              </select>
            </label>
            <label className="block"><span className={labelClass}>Nama tempat / ruangan {needsVenue ? "*" : "(opsional)"}</span><input name="venue_name" value={form.venue_name} onChange={handleChange} className={inputClass} /></label>
          </div>
          <label className="block"><span className={labelClass}>Alamat tempat</span><textarea rows={2} name="venue_address" value={form.venue_address} onChange={handleChange} className={inputClass} /></label>

          {needsMeetingUrl && (
            <label className="block">
              <span className={labelClass}>Private meeting URL *</span>
              <input required type="url" name="meeting_url" value={form.meeting_url} onChange={handleChange} placeholder="https://zoom.us/..." className={inputClass} />
              <span className="block text-[11px] text-amber-700 dark:text-amber-300 mt-1">URL ini disimpan terenkripsi. Saat mengedit, masukkan ulang URL.</span>
            </label>
          )}

          {!isLecturerMode && (
            <div className="rounded-2xl bg-[#D6F45A]/25 dark:bg-[#090F1E] border-2 border-[#102B69]/30 dark:border-[#D6F45A]/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                    Bonus Poin SKP Kegiatan
                  </h2>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Aktifkan jika peserta yang mengunggah bukti kehadiran akan mendapatkan poin SKP Kegiatan.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.has_skp}
                    onChange={(e) => setForm((prev) => ({ ...prev, has_skp: e.target.checked }))}
                  />
                  {form.has_skp ? "SKP Aktif" : "Tanpa SKP"}
                </label>
              </div>

              {form.has_skp && (
                <div className="space-y-2 pt-1">
                  <label className="block">
                    <span className={labelClass}>Jumlah Poin SKP Kegiatan *</span>
                    <input
                      required
                      type="number"
                      min={1}
                      max={100}
                      name="skp_points"
                      value={form.skp_points}
                      onChange={handleChange}
                      className={inputClass}
                      placeholder="Contoh: 10"
                    />
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {[5, 10, 15, 20, 25].map((pts) => (
                      <button
                        key={pts}
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, skp_points: String(pts) }))}
                        className={`px-3 py-1 rounded-full text-xs font-extrabold border-2 transition ${
                          Number(form.skp_points) === pts
                            ? "bg-[#102B69] text-[#D6F45A] border-[#102B69]"
                            : "bg-white dark:bg-[#111A2E] text-[#102B69] dark:text-slate-200 border-[#102B69]/40"
                        }`}
                      >
                        +{pts} SKP
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {isAcademic ? (
            <div className="rounded-2xl bg-[#EAF1FF] dark:bg-[#090F1E] border border-[#102B69]/20 dark:border-slate-700 p-4 space-y-3">
              <div>
                <h2 className="text-sm font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                  {isLecturerMode ? "Pengaturan Booking Kursi Sempro" : "Pendaftaran internal akademik"}
                </h2>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                  Waktu buka dan tutup registrasi harus berada sebelum waktu mulai kegiatan.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className={labelClass}>Kapasitas *</span>
                  <input required type="number" min={1} name="capacity" value={form.capacity} onChange={handleChange} className={inputClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>Registrasi dibuka *</span>
                  <input
                    required
                    type="datetime-local"
                    name="registration_opens_at"
                    max={form.start_at || undefined}
                    value={form.registration_opens_at}
                    onChange={handleChange}
                    className={inputClass}
                  />
                </label>
                <label className="block">
                  <span className={labelClass}>Registrasi ditutup *</span>
                  <input
                    required
                    type="datetime-local"
                    name="registration_closes_at"
                    min={form.registration_opens_at || undefined}
                    max={form.start_at || undefined}
                    value={form.registration_closes_at}
                    onChange={handleChange}
                    className={inputClass}
                  />
                </label>
              </div>
              {regScheduleWarning && (
                <div className="flex items-start gap-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{regScheduleWarning}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-[#EAF1FF] dark:bg-[#090F1E] border border-[#102B69]/20 dark:border-slate-700 p-4 space-y-3">
              <h2 className="text-sm font-extrabold text-[#102B69] dark:text-[#D6F45A]">Pendaftaran eksternal</h2>
              <label className="block"><span className={labelClass}>URL pendaftaran eksternal</span><input type="url" name="external_registration_url" value={form.external_registration_url} onChange={handleChange} placeholder="https://..." className={inputClass} /></label>
              <p className="text-[11px] text-slate-500">Isi URL pendaftaran atau setidaknya satu metode kontak berupa email/telepon.</p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block"><span className={labelClass}>Nama kontak</span><input name="contact_name" maxLength={160} value={form.contact_name} onChange={handleChange} className={inputClass} /></label>
            <label className="block"><span className={labelClass}>Email kontak</span><input type="email" name="contact_email" maxLength={254} value={form.contact_email} onChange={handleChange} className={inputClass} /></label>
            <label className="block"><span className={labelClass}>Telepon kontak</span><input name="contact_phone" maxLength={40} value={form.contact_phone} onChange={handleChange} className={inputClass} /></label>
          </div>

          <button
            type="submit"
            disabled={submitting || Boolean(regScheduleWarning) || organizations.length === 0 || eventTypes.length === 0}
            className="w-full inline-flex items-center justify-center gap-2 py-3.5 rounded-full bg-[#102B69] dark:bg-[#D6F45A] text-[#D6F45A] dark:text-[#102B69] border-2 border-[#102B69] font-display font-extrabold text-sm hover:opacity-95 disabled:opacity-50 transition"
          >
            <Save className="w-4 h-4" />{submitting ? uiText.common.saving : uiText.admin.saveEventBtn}
          </button>
          {organizations.length === 0 && <p className="text-xs text-red-600">Akun ini belum memiliki organisasi/unit aktif yang ditugaskan. Hubungi UPA TIK.</p>}
          {eventTypes.length === 0 && <p className="text-xs text-red-600">Tipe kegiatan yang sesuai belum tersedia di Direktori Kampus.</p>}
        </section>
      </form>
    </div>
  );
}