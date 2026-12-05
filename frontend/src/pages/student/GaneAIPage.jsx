import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import SEO from "../../seo/SEO";
import ConfirmModal from "../../components/ui/ConfirmModal";
import { useAuth } from "../../contexts/AuthContext";
import { uiText, getStatusLabel } from "../../content/uiText";
import { aiService } from "../../services/aiService";
import { ErrorState } from "../../components/ui/StateViews";
import { bentoToast } from "../../utils/bentoToast";

function renderFormattedContent(text) {
  const lines = String(text || "").split("\n");
  return lines.map((line, lineIdx) => {
    const tokens = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
    return (
      <Fragment key={lineIdx}>
        {tokens.map((token, idx) => {
          if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
            return <strong key={idx} className="font-extrabold">{token.slice(2, -2)}</strong>;
          }
          if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
            return <em key={idx}>{token.slice(1, -1)}</em>;
          }
          return <Fragment key={idx}>{token}</Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </Fragment>
    );
  });
}

function sortConversations(list) {
  return [...list].sort((a, b) => {
    const pinDiff = Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned));
    if (pinDiff !== 0) return pinDiff;
    const timeA = new Date(a.updated_at || 0).getTime();
    const timeB = new Date(b.updated_at || 0).getTime();
    return timeB - timeA;
  });
}

export default function GaneAIPage() {
  const { user } = useAuth();
  const isVerified = user?.verification_status === "verified";

  const suggestedPrompts = [
    uiText.student.prompt1,
    uiText.student.prompt2,
    uiText.student.prompt3,
    uiText.student.prompt4,
  ];

  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [input, setInput] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [sending, setSending] = useState(false);
  const [busyTabId, setBusyTabId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [confirmDeleteConv, setConfirmDeleteConv] = useState(null);
  const [error, setError] = useState(null);
  const endRef = useRef(null);

  const activeConv = conversations.find((c) => c.id === activeId) || null;

  const loadConversations = useCallback(() =>
    aiService.getConversations().then((list) => {
      const sorted = sortConversations(list || []);
      setConversations(sorted);
      setError(null);
      setActiveId((id) => (sorted.some((c) => c.id === id) ? id : sorted[0]?.id || null));
    }).catch((err) => setError(err.message || uiText.student.ganeaiLoadError))
      .finally(() => setLoadingList(false)), []);

  useEffect(() => {
    if (isVerified) loadConversations();
  }, [isVerified, loadConversations]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeConv?.messages?.length, sending]);

  const handleNewConversation = async () => {
    try {
      const created = await aiService.createConversation(null, uiText.student.newChat);
      setConversations((prev) => sortConversations([created, ...prev]));
      setActiveId(created.id);
    } catch (err) {
      bentoToast.error("Gagal membuat percakapan", err.message);
    }
  };

  const handleStartRename = (conv, e) => {
    e.stopPropagation();
    setEditingId(conv.id);
    setEditTitle(conv.title || "");
  };

  const handleSaveRename = async (convId, e) => {
    if (e) e.stopPropagation();
    const clean = editTitle.trim();
    if (!clean) {
      setEditingId(null);
      return;
    }
    setBusyTabId(convId);
    try {
      await aiService.updateConversation(convId, { title: clean });
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, title: clean } : c))
      );
      setEditingId(null);
      bentoToast.updated(
        "Nama tab diubah",
        clean
      );
    } catch (err) {
      bentoToast.error("Gagal mengubah nama tab", err.message);
    } finally {
      setBusyTabId(null);
    }
  };

  const handleTogglePin = async (conv, e) => {
    e.stopPropagation();
    const nextPinned = !conv.is_pinned;
    setBusyTabId(conv.id);
    try {
      await aiService.updateConversation(conv.id, { is_pinned: nextPinned });
      setConversations((prev) =>
        sortConversations(
          prev.map((c) => (c.id === conv.id ? { ...c, is_pinned: nextPinned } : c))
        )
      );
      bentoToast.updated(
        nextPinned
          ? "Tab disematkan"
          : "Sematan tab dilepas",
        conv.title
      );
    } catch (err) {
      bentoToast.error("Gagal mengubah pin tab", err.message);
    } finally {
      setBusyTabId(null);
    }
  };

  const handleConfirmDeleteConversation = async () => {
    if (!confirmDeleteConv) return;
    const conv = confirmDeleteConv;
    setBusyTabId(conv.id);
    try {
      await aiService.deleteConversation(conv.id);
      const remaining = conversations.filter((c) => c.id !== conv.id);
      setConversations(remaining);
      if (editingId === conv.id) setEditingId(null);
      if (activeId === conv.id) setActiveId(remaining[0]?.id || null);
      setConfirmDeleteConv(null);
      bentoToast.deleted(uiText.student.chatDeletedTitle, uiText.student.chatDeletedDesc);
    } catch (err) {
      bentoToast.error("Gagal menghapus percakapan", err.message);
    } finally {
      setBusyTabId(null);
    }
  };

  const handleSend = async (promptOverride = null) => {
    const text = (promptOverride ?? input).trim();
    if (!text || sending) return;

    setSending(true);
    setError(null);
    setInput("");

    try {
      let targetId = activeId;
      if (!targetId) {
        const created = await aiService.createConversation(null, text.slice(0, 36));
        setConversations((prev) => sortConversations([created, ...prev]));
        targetId = created.id;
        setActiveId(targetId);
      }

      await aiService.sendMessage(targetId, text);
      const updated = await aiService.getConversations();
      setConversations(sortConversations(updated || []));
    } catch (err) {
      setError(err.message || uiText.student.ganeaiSendError);
    } finally {
      setSending(false);
    }
  };

  if (!isVerified) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <SEO title="GANEAI | GANESPACE" noIndex />
        <div className="rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#FFD166] border-2 border-[#102B69] text-[#102B69] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="font-display font-extrabold text-2xl text-[#102B69] dark:text-white">
            {uiText.student.ganeaiLockedTitle}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {uiText.student.ganeaiLockedDesc({
              status: getStatusLabel(user?.verification_status || "pending"),
            })}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[600px] md:h-[calc(100vh-8rem)] rounded-[2rem] bg-white dark:bg-[#111A2E] border-2 border-[#102B69] dark:border-[#D6F45A] bento-shadow overflow-hidden grid grid-cols-1 md:grid-cols-12">
      <SEO title="GANEAI Assistant | GANESPACE" noIndex />

      <aside className="md:col-span-4 lg:col-span-3 max-h-64 md:max-h-none bg-[#F5F7FC] dark:bg-[#0B1222] border-b-2 md:border-b-0 md:border-r-2 border-[#102B69]/15 dark:border-slate-800 flex flex-col">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2.5">
            <img src="/assets/ganeai-mascot.jpeg" alt="GANEAI" className="w-9 h-9 rounded-xl object-cover border border-[#102B69]" />
            <div>
              <p className="font-display font-extrabold text-sm text-[#102B69] dark:text-white leading-none">GANEAI</p>
              <p className="text-[10px] font-bold text-[#1649B8] dark:text-[#D6F45A]">Campus Companion</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleNewConversation}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full bg-[#D6F45A] text-[#102B69] border-2 border-[#102B69] text-xs font-extrabold hover:brightness-95 transition"
          >
            <Plus className="w-4 h-4" /> {uiText.student.newChat}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {loadingList ? (
            <p className="text-xs text-slate-500 p-2">{uiText.student.loadingHistory}</p>
          ) : conversations.length === 0 ? (
            <p className="text-xs text-slate-500 p-3 text-center">{uiText.student.noChatHistory}</p>
          ) : (
            conversations.map((conv) => {
              const isEditing = editingId === conv.id;
              const isActive = conv.id === activeId;
              const isBusy = busyTabId === conv.id;

              return (
                <div
                  key={conv.id}
                  onClick={() => !isEditing && setActiveId(conv.id)}
                  className={`group flex items-center justify-between gap-1.5 px-3 py-2.5 rounded-2xl cursor-pointer text-xs font-bold border-2 transition ${
                    isActive
                      ? "bg-white dark:bg-[#111A2E] border-[#102B69] dark:border-[#D6F45A] text-[#102B69] dark:text-white shadow-[0_2px_0_0_#102B69]"
                      : conv.is_pinned
                        ? "bg-[#EAF1FF]/70 dark:bg-[#132B66]/40 border-[#102B69]/25 dark:border-[#D6F45A]/30 text-[#102B69] dark:text-slate-100"
                        : "border-transparent text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800"
                  }`}
                >
                  {isEditing ? (
                    <div
                      className="flex items-center gap-1 w-full"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        autoFocus
                        maxLength={120}
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveRename(conv.id, e);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[#F5F7FC] dark:bg-[#090F1E] border border-[#102B69] dark:border-[#D6F45A] text-xs font-bold text-[#102B69] dark:text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={(e) => handleSaveRename(conv.id, e)}
                        title="Simpan"
                        className="p-1 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingId(null);
                        }}
                        title="Batal"
                        className="p-1 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="flex items-center gap-1.5 truncate min-w-0">
                        {conv.is_pinned ? (
                          <Pin className="w-3.5 h-3.5 shrink-0 text-[#1649B8] dark:text-[#D6F45A] fill-current" />
                        ) : (
                          <MessageSquare className="w-3.5 h-3.5 shrink-0 text-[#1649B8] dark:text-[#D6F45A]" />
                        )}
                        <span className="truncate">{conv.title}</span>
                      </span>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={(e) => handleTogglePin(conv, e)}
                          title={conv.is_pinned ? "Lepas sematan" : "Sematkan tab"}
                          className={`p-1 rounded-lg transition ${
                            conv.is_pinned
                              ? "text-[#1649B8] dark:text-[#D6F45A] hover:bg-[#EAF1FF] dark:hover:bg-slate-700"
                              : "text-slate-400 hover:text-[#1649B8] dark:hover:text-[#D6F45A] hover:bg-slate-100 dark:hover:bg-slate-700"
                          }`}
                        >
                          {conv.is_pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={(e) => handleStartRename(conv, e)}
                          title="Ubah nama tab"
                          className="p-1 rounded-lg text-slate-400 hover:text-[#102B69] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteConv(conv);
                          }}
                          title="Hapus tab"
                          aria-label={uiText.student.deleteChatAria}
                          className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      <section className="md:col-span-8 lg:col-span-9 flex flex-col min-h-[420px] md:min-h-0">
        <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display font-extrabold text-base text-[#102B69] dark:text-white flex items-center gap-1.5 truncate">
              <Sparkles className="w-4 h-4 text-[#1649B8] dark:text-[#D6F45A] shrink-0" />
              <span className="truncate">{activeConv ? activeConv.title : "GANEAI Chat"}</span>
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {uiText.student.chatSubtitle}
            </p>
          </div>
          {activeConv?.is_pinned && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#D6F45A] text-[#102B69] border border-[#102B69] text-[10px] font-extrabold shrink-0">
              <Pin className="w-3 h-3 fill-current" /> Disematkan
            </span>
          )}
        </header>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 bg-white dark:bg-[#111A2E]">
          {error && <ErrorState message={error} onRetry={loadConversations} />}

          {!activeConv || activeConv.messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto space-y-6 py-6">
              <img
                src="/assets/ganeai-mascot.jpeg"
                alt="GANEAI"
                className="w-16 h-16 rounded-2xl object-cover border-2 border-[#102B69] shadow-[0_4px_0_0_#102B69]"
              />
              <div>
                <h2 className="font-display font-extrabold text-2xl text-[#102B69] dark:text-white">
                  {uiText.student.ganeaiWelcome({
                    name: user?.name?.split(" ")[0] || uiText.student.defaultName,
                  })}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                  {uiText.student.ganeaiWelcomeSub}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
                {suggestedPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => handleSend(prompt)}
                    className="text-left p-3.5 rounded-2xl bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/25 dark:border-slate-700 text-xs font-bold text-[#102B69] dark:text-slate-200 hover:border-[#102B69] dark:hover:border-[#D6F45A] transition"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {activeConv.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.sender === "user" ? "justify-end" : "justify-start gap-2.5"}`}
                >
                  {msg.sender !== "user" && (
                    <img src="/assets/ganeai-mascot.jpeg" alt="GANEAI" className="w-8 h-8 rounded-xl object-cover border border-[#102B69] shrink-0 mt-0.5" />
                  )}
                  <div
                    className={`max-w-[82%] px-4 py-3 rounded-2xl text-sm leading-relaxed ${
                      msg.sender === "user"
                        ? "bg-[#102B69] dark:bg-[#D6F45A] text-white dark:text-[#102B69] font-medium rounded-br-sm whitespace-pre-line"
                        : "bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/15 dark:border-slate-700 text-[#172033] dark:text-slate-200 rounded-bl-sm"
                    }`}
                  >
                    {msg.sender === "user" ? msg.content : renderFormattedContent(msg.content)}
                  </div>
                </div>
              ))}

              {sending && (
                <div className="flex items-center gap-2.5">
                  <img src="/assets/ganeai-mascot.jpeg" alt="GANEAI" className="w-8 h-8 rounded-xl object-cover border border-[#102B69]" />
                  <div className="px-4 py-3 rounded-2xl bg-[#EAF1FF] dark:bg-slate-800 text-xs font-extrabold text-[#102B69] dark:text-[#D6F45A] animate-pulse">
                    {uiText.student.ganeaiTyping}
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] flex items-center gap-2.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
            placeholder={uiText.student.ganeaiInputPh}
            className="flex-1 px-4 py-3 rounded-full bg-[#F5F7FC] dark:bg-[#090F1E] border-2 border-[#102B69]/25 dark:border-slate-700 text-sm focus:border-[#102B69] dark:focus:border-[#D6F45A] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send"
            className="p-3 rounded-full bg-[#102B69] dark:bg-[#D6F45A] text-[#D6F45A] dark:text-[#102B69] border-2 border-[#102B69] disabled:opacity-40 transition"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </section>

      <ConfirmModal
        open={Boolean(confirmDeleteConv)}
        title="Hapus Percakapan?"
        description={
          confirmDeleteConv
            ? `Percakapan "${confirmDeleteConv.title}" beserta seluruh riwayat pesannya akan dihapus permanen.`
            : ""
        }
        confirmLabel="Ya, Hapus"
        cancelLabel="Batal"
        loading={Boolean(confirmDeleteConv && busyTabId === confirmDeleteConv.id)}
        onConfirm={handleConfirmDeleteConversation}
        onClose={() => setConfirmDeleteConv(null)}
      />
    </div>
  );
}