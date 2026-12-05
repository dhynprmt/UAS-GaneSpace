import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Award, Calendar, DoorOpen, GraduationCap, MapPin, User } from "lucide-react";
import { formatDateWITA } from "../../utils/dateFormatter";
import { uiText, getStatusLabel } from "../../content/uiText";
import { RotatingShape } from "../ui/MotionPrimitives";

const STATUS_DOT = {
  open: "bg-emerald-500",
  upcoming: "bg-blue-500",
  full: "bg-amber-500",
  closed: "bg-slate-400",
  cancelled: "bg-red-500",
  external: "bg-violet-500",
};

export default function EventCard({ event }) {

  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [event.poster_url]);

  const showPoster = Boolean(event.poster_url) && !imgFailed;

  return (
    <article className="group h-full rounded-[1.75rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A]/75 overflow-hidden flex flex-col bento-shadow-hover">
      {/* Area Poster Tetap (4:5) atau Kartu Grafis Bento */}
      <Link
        to={`/events/${event.slug}`}
        className="relative shrink-0 block w-full aspect-[4/5] bg-[#F5F7FC] dark:bg-[#0B1222] border-b-2 border-[#102B69]/15 dark:border-slate-800 overflow-hidden"
      >
        {event.has_skp && event.skp_points > 0 && (
          <span className="absolute top-3 left-3 z-20 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-[10px] font-extrabold shadow-[0_2px_0_0_#102B69]">
            <Award className="w-3 h-3" /> +{event.skp_points} SKP
          </span>
        )}

        {showPoster ? (
          <img
            src={event.poster_url}
            alt={event.title}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain transition-transform duration-500 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="relative w-full h-full p-6 flex flex-col justify-between bg-[#1649B8] dark:bg-[#132B66] text-white overflow-hidden">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  "radial-gradient(rgba(255,255,255,0.45) 1.2px, transparent 1.2px)",
                backgroundSize: "20px 20px",
              }}
            />
            <div className="pointer-events-none absolute -right-7 -top-7 opacity-25">
              <RotatingShape variant="flower" className="w-32 h-32 text-[#D6F45A]" />
            </div>
            <div className="pointer-events-none absolute -left-5 bottom-14 opacity-20">
              <RotatingShape variant="asterisk" reverse className="w-20 h-20 text-white" />
            </div>

            <div className="relative z-10 flex items-center justify-between gap-2">
              <span className="w-11 h-11 rounded-2xl bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] flex items-center justify-center shadow-[0_3px_0_0_#102B69]">
                <GraduationCap className="w-5 h-5" />
              </span>
              <span className="px-3 py-1 rounded-full bg-[#102B69]/80 border border-white/20 text-[10px] font-extrabold uppercase tracking-wider text-[#D6F45A]">
                {event.category}
              </span>
            </div>

            <div className="relative z-10 my-auto py-4 space-y-2">
              <p className="font-display font-extrabold text-xl leading-snug line-clamp-3">
                {event.title}
              </p>
              <p className="text-xs font-semibold text-[#EAF1FF]/85">
                {event.study_program || event.organizer}
              </p>
            </div>

            <div className="relative z-10 rounded-2xl bg-[#102B69]/75 border border-white/15 p-3 space-y-1.5 text-[11px] text-[#EAF1FF]">
              {event.student_presenter && (
                <p className="flex items-center gap-1.5 font-semibold truncate">
                  <User className="w-3.5 h-3.5 text-[#D6F45A] shrink-0" />
                  <span className="truncate">{event.student_presenter}</span>
                </p>
              )}
              <p className="flex items-center gap-1.5 font-medium truncate">
                <DoorOpen className="w-3.5 h-3.5 text-[#D6F45A] shrink-0" />
                <span className="truncate">{event.room || event.location || "Undiksha"}</span>
              </p>
            </div>
          </div>
        )}
      </Link>

      {/* Isi Ringkas dengan Tinggi Konsisten */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col gap-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
            <span className="text-[#1649B8] dark:text-[#D6F45A] truncate">
              {event.category}
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 shrink-0">
              <span className={`w-2 h-2 rounded-full ${STATUS_DOT[event.status] || "bg-slate-400"}`} />
              {getStatusLabel(event.status)}
            </span>
          </div>

          <Link to={`/events/${event.slug}`} className="block">
            <h3 className="font-display font-extrabold text-[15px] sm:text-base text-[#102B69] dark:text-white leading-snug line-clamp-2 min-h-[2.75rem] group-hover:text-[#1649B8] dark:group-hover:text-[#D6F45A] transition">
              {event.title}
            </h3>
          </Link>

          <div className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-400 min-h-[2.5rem]">
            <p className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 shrink-0 text-[#1649B8] dark:text-[#D6F45A]" />
              <span className="truncate">{formatDateWITA(event.start_datetime)}</span>
            </p>
            <p className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-[#1649B8] dark:text-[#D6F45A]" />
              <span className="truncate">{event.location || "-"}</span>
            </p>
          </div>
        </div>

        <div className="mt-auto pt-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
            {event.organizer}
          </span>
          <Link
            to={`/events/${event.slug}`}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#102B69] dark:bg-[#D6F45A] text-[#D6F45A] dark:text-[#102B69] text-xs font-extrabold hover:bg-[#1649B8] hover:text-white shrink-0 transition"
          >
            {uiText.common.viewDetails} <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </article>
  );
}