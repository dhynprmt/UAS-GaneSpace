import { useCallback, useMemo, useState } from "react";
import {
  Building2,
  FolderOpen,
  GraduationCap,
  Layers,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Tags,
  Trash2,
  X,
} from "lucide-react";
import SEO from "../../seo/SEO";
import { useRemoteList } from "../../hooks/useRemoteList";
import { adminService } from "../../services/adminService";
import { ErrorState } from "../../components/ui/StateViews";
import { bentoToast } from "../../utils/bentoToast";

const CATALOGS = {
  faculties: {
    title: "Fakultas",
    code: true,
    icon: Building2,
    desc: "Daftar fakultas resmi di lingkungan Universitas Pendidikan Ganesha.",
  },
  departments: {
    title: "Jurusan",
    code: true,
    parent: "faculties",
    field: "faculty_id",
    icon: Layers,
    desc: "Daftar jurusan yang bernaung di bawah masing-masing fakultas.",
  },
  "study-programs": {
    title: "Program Studi",
    code: true,
    parent: "departments",
    field: "department_id",
    icon: GraduationCap,
    desc: "Daftar program studi beserta jenjang pendidikan (D3, S1, S2, dst.).",
  },
  "event-categories": {
    title: "Kategori Acara",
    icon: Tags,
    desc: "Kategori utama kegiatan kampus (Akademik / Non-Akademik).",
  },
  "event-types": {
    title: "Tipe Acara",
    parent: "event-categories",
    field: "event_category_id",
    icon: Sparkles,
    desc: "Jenis kegiatan spesifik seperti Seminar, Workshop, Sempro, atau Lomba.",
  },
};

function CatalogSection({ kind }) {
  const schema = CATALOGS[kind];
  const [row, setRow] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const load = useCallback(() => adminService.catalogRows(kind), [kind]);
  const loadParents = useCallback(
    () => (schema.parent ? adminService.catalogRows(schema.parent) : Promise.resolve([])),
    [schema]
  );

  const listing = useRemoteList(load);
  const parents = useRemoteList(loadParents);

  const isCategory = kind === "event-categories";
  const isType = kind === "event-types";

  const parentMap = useMemo(() => {
    const map = {};
    parents.items.forEach((p) => {
      map[p.id] = p.name;
    });
    return map;
  }, [parents.items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return listing.items;
    return listing.items.filter(
      (item) =>
        item.name?.toLowerCase().includes(q) ||
        item.code?.toLowerCase().includes(q) ||
        item.degree_level?.toLowerCase().includes(q)
    );
  }, [listing.items, search]);

  async function save(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (!isCategory) values.is_active = values.is_active === "on";
    if (row.id && isType) delete values.event_category_id;

    setBusy(true);
    setError("");
    try {
      await adminService.saveCatalogRow(kind, row.id, values);
      bentoToast.updated(
        row.id ? `${schema.title} Diperbarui` : `${schema.title} Ditambahkan`,
        values.name
      );
      setRow(null);
      listing.refresh();
    } catch (err) {
      const msg = Object.values(err.errors || {}).flat()[0] || err.message;
      setError(msg);
      bentoToast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteType(item) {
    if (!window.confirm(`Hapus tipe acara "${item.name}"?`)) return;
    setBusy(true);
    setError("");
    try {
      await adminService.deleteEventType(item.id);
      bentoToast.updated("Tipe Acara Dihapus", item.name);
      setRow(null);
      listing.refresh();
    } catch (err) {
      setError(err.message);
      bentoToast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      {/* Toolbar: Search & Tambah */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A] absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Cari ${schema.title.toLowerCase()}...`}
            className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] text-sm font-medium text-[#102B69] dark:text-white focus:outline-none shadow-[0_3px_0_0_#102B69] dark:shadow-[0_3px_0_0_#D6F45A]"
          />
        </div>

        {!isCategory && (
          <button
            type="button"
            onClick={() => {
              setError("");
              setRow({});
            }}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-xs font-extrabold shadow-[0_3px_0_0_#102B69] hover:brightness-95 active:translate-y-0.5 transition shrink-0"
          >
            <Plus className="w-4 h-4" />
            Tambah {schema.title}
          </button>
        )}
      </div>

      {parents.error && <ErrorState message={parents.error} onRetry={parents.refresh} />}

      {/* Tabel Data */}
      {listing.error ? (
        <ErrorState message={listing.error} onRetry={listing.refresh} />
      ) : (
        <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#EAF1FF] dark:bg-[#0B1222] border-b-2 border-[#102B69] dark:border-[#D6F45A]/50 text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] uppercase">
              <tr>
                <th className="p-4">Nama {schema.title}</th>
                {schema.code && <th className="p-4">Kode</th>}
                {kind === "study-programs" && <th className="p-4">Jenjang</th>}
                {schema.parent && <th className="p-4">{CATALOGS[schema.parent].title}</th>}
                {!isCategory && <th className="p-4">Status</th>}
                <th className="p-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {listing.loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm font-semibold text-slate-500">
                    Memuat data {schema.title.toLowerCase()}...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center">
                    <FolderOpen className="w-8 h-8 mx-auto text-slate-400 mb-2" />
                    <p className="text-sm font-bold text-[#102B69] dark:text-white">
                      Belum ada data {schema.title.toLowerCase()}.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const parentId = item[schema.field] || item.category?.id;
                  const parentLabel =
                    item.category?.name ||
                    item.faculty?.name ||
                    item.department?.name ||
                    parentMap[parentId] ||
                    "—";

                  return (
                    <tr key={item.id} className="hover:bg-[#F5F7FC] dark:hover:bg-slate-800/40">
                      <td className="p-4 font-extrabold text-[#102B69] dark:text-white">
                        {item.name}
                      </td>
                      {schema.code && (
                        <td className="p-4">
                          <span className="inline-flex px-2.5 py-1 rounded-full bg-[#EAF1FF] dark:bg-[#090F1E] border border-[#102B69]/40 dark:border-[#D6F45A]/50 text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A]">
                            {item.code || "—"}
                          </span>
                        </td>
                      )}
                      {kind === "study-programs" && (
                        <td className="p-4 text-xs font-bold text-slate-600 dark:text-slate-300">
                          {item.degree_level || "—"}
                        </td>
                      )}
                      {schema.parent && (
                        <td className="p-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          {parentLabel}
                        </td>
                      )}
                      {!isCategory && (
                        <td className="p-4">
                          {item.is_active === false ? (
                            <span className="inline-flex px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-extrabold text-slate-500">
                              Nonaktif
                            </span>
                          ) : (
                            <span className="inline-flex px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-600/50 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                              Aktif
                            </span>
                          )}
                        </td>
                      )}
                      <td className="p-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setError("");
                              setRow(item);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] hover:bg-[#D6F45A] hover:text-[#102B69] transition"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Edit
                          </button>

                          {isType && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeleteType(item)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-rose-50 dark:bg-rose-950/50 border-2 border-rose-600 text-xs font-extrabold text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white disabled:opacity-50 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Hapus
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Tambah / Edit */}
      {row && (
        <div className="fixed inset-0 z-50 bg-[#102B69]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            key={row.id || "new"}
            onSubmit={save}
            className="bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow rounded-3xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display font-extrabold text-lg text-[#102B69] dark:text-white">
                {row.id ? `Edit ${schema.title}` : `Tambah ${schema.title}`}
              </h3>
              <button
                type="button"
                onClick={() => setRow(null)}
                className="w-8 h-8 rounded-full bg-[#EAF1FF] dark:bg-[#090F1E] border border-[#102B69]/40 flex items-center justify-center text-[#102B69] dark:text-slate-200 hover:bg-[#D6F45A] hover:text-[#102B69]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-500 px-3.5 py-2 text-xs font-bold text-rose-700 dark:text-rose-300"
              >
                {error}
              </p>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-1">
                  Nama {schema.title}
                </label>
                <input
                  name="name"
                  required
                  defaultValue={row.name || ""}
                  placeholder={`Masukkan nama ${schema.title.toLowerCase()}`}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-sm font-semibold text-[#102B69] dark:text-white focus:outline-none"
                />
              </div>

              {schema.code && (
                <div>
                  <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-1">
                    Kode
                  </label>
                  <input
                    name="code"
                    required
                    defaultValue={row.code || ""}
                    placeholder="Contoh: FTK, TI, ILKOM"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-sm font-semibold text-[#102B69] dark:text-white focus:outline-none"
                  />
                </div>
              )}

              {kind === "study-programs" && (
                <div>
                  <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-1">
                    Jenjang
                  </label>
                  <input
                    name="degree_level"
                    defaultValue={row.degree_level || ""}
                    placeholder="Contoh: S1, D4, S2"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-sm font-semibold text-[#102B69] dark:text-white focus:outline-none"
                  />
                </div>
              )}

              {schema.parent && (
                <div>
                  <label className="block text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] mb-1">
                    {CATALOGS[schema.parent].title}
                  </label>
                  <select
                    name={schema.field}
                    required
                    disabled={busy || (Boolean(row.id) && isType)}
                    defaultValue={row[schema.field] || row.category?.id || ""}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-[#D6F45A] text-sm font-semibold text-[#102B69] dark:text-white disabled:opacity-50 focus:outline-none"
                  >
                    <option value="">-- Pilih {CATALOGS[schema.parent].title} --</option>
                    {parents.items
                      .filter(
                        (p) =>
                          p.is_active !== false ||
                          p.id === row[schema.field] ||
                          p.id === row.category?.id
                      )
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {!isCategory && (
                <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    name="is_active"
                    defaultChecked={row.is_active ?? true}
                    className="w-4 h-4 accent-[#102B69] dark:accent-[#D6F45A]"
                  />
                  <span className="text-sm font-bold text-[#102B69] dark:text-slate-200">
                    Status Aktif
                  </span>
                </label>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setRow(null)}
                className="px-4 py-2 rounded-full bg-white dark:bg-[#090F1E] border-2 border-[#102B69] dark:border-slate-600 text-xs font-extrabold text-[#102B69] dark:text-slate-200 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-xs font-extrabold shadow-[0_3px_0_0_#102B69] hover:brightness-95 disabled:opacity-50"
              >
                {busy ? "Menyimpan..." : "Simpan"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

export default function MasterCatalogPage() {
  const [kind, setKind] = useState("faculties");
  const active = CATALOGS[kind];

  return (
    <div className="space-y-6">
      <SEO title="Direktori Kampus & Acara | UPA TIK" noIndex />

      {/* Header */}
      <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow p-6 space-y-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#102B69] dark:text-white">
            Direktori Kampus &amp; Acara
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{active.desc}</p>
        </div>

        {/* Tab Pill Navigasi Katalog */}
        <div className="flex flex-wrap items-center gap-2">
          {Object.entries(CATALOGS).map(([id, cfg]) => {
            const Icon = cfg.icon;
            const isActive = kind === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setKind(id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-extrabold border-2 border-[#102B69] dark:border-[#D6F45A] transition ${
                  isActive
                    ? "bg-[#D6F45A] text-[#102B69] shadow-[0_3px_0_0_#102B69]"
                    : "bg-white dark:bg-[#090F1E] text-[#102B69] dark:text-slate-200 hover:bg-[#EAF1FF] dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {cfg.title}
              </button>
            );
          })}
        </div>
      </div>

      <CatalogSection key={kind} kind={kind} />
    </div>
  );
}