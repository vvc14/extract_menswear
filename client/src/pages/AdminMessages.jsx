import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { showAlert } from "../redux/alertSlice";
import API, { apiErrorMessage } from "../services/api";
import { TICKET_STATUS } from "../utils/ticketStatus";

const formatDate = (d) => new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export default function AdminMessages() {
    const dispatch = useDispatch();
    const [messages, setMessages] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [filter, setFilter] = useState("all");
    const [savingIds, setSavingIds] = useState(() => new Set());
    const abortRef = useRef(null);

    const load = useCallback(async () => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setLoadError("");
        try {
            const { data } = await API.get("/admin/messages", { signal: controller.signal });
            if (controller.signal.aborted) return;
            setMessages(Array.isArray(data) ? data : []);
        } catch (err) {
            if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
            setLoadError(apiErrorMessage(err, "Could not load messages. Please try again."));
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
        return () => { abortRef.current?.abort(); };
    }, [load]);

    const changeStatus = async (id, status) => {
        if (savingIds.has(id)) return;
        setSavingIds((prev) => new Set(prev).add(id));
        try {
            const { data } = await API.put(`/admin/messages/${id}`, { status });
            setMessages((prev) => prev.map((m) => (m._id === id ? data : m)));
        } catch (err) {
            dispatch(showAlert({ title: "Could not update ticket", message: apiErrorMessage(err, "Please try again.") }));
        } finally {
            setSavingIds((prev) => {
                const next = new Set(prev);
                next.delete(id);
                return next;
            });
        }
    };

    const shown = messages.filter((m) => filter === "all" || (m.status || "received") === filter);

    return (
        <div>
            <div className="mb-8">
                <h2 className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-slate-900 mb-1.5">Messages</h2>
                <p className="text-[16px] text-slate-600">Sent from the Contact page. Customers see the status you set here.</p>
            </div>

            {loadError && (
                <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] font-semibold text-rose-700">
                    <span>{loadError}</span>
                    <button type="button" onClick={() => { setLoading(true); load(); }} className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold">Retry</button>
                </div>
            )}

            <div className="flex w-fit gap-1.5 bg-white border border-line rounded-xl p-1.5 mb-6 overflow-x-auto max-w-full">
                {Object.entries({ all: "All", ...TICKET_STATUS }).map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
                        className={`shrink-0 whitespace-nowrap min-h-[44px] px-4 py-2.5 text-[14px] font-bold rounded-lg transition-all ${filter === key ? "bg-primary text-white shadow-sm" : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"}`}>
                        {label}
                    </button>
                ))}
            </div>

            {loading ? (
                <p role="status" className="text-[15px] text-slate-600">Loading messages...</p>
            ) : shown.length === 0 ? (
                !loadError && <p className="text-[15px] text-slate-600">No messages here.</p>
            ) : (
                <ul className="flex flex-col gap-4">
                    {shown.map((m) => (
                        <li key={m._id} className="bg-white border border-line rounded-xl p-5">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="text-[16px] font-bold text-slate-900">{m.ticketNumber || "No ticket number"}</p>
                                    <p className="text-[14px] text-slate-600 break-words">
                                        {m.name} · <a href={`mailto:${m.email}?subject=${encodeURIComponent(m.ticketNumber || "Your message to EXTRACT")}`} className="text-primary underline underline-offset-4 break-all">{m.email}</a>
                                    </p>
                                    <p className="text-[14px] text-slate-600">{formatDate(m.createdAt)}</p>
                                </div>
                                <select aria-label={`Status of ${m.ticketNumber || `message from ${m.name}`}`} value={m.status || "received"} disabled={savingIds.has(m._id)}
                                    onChange={(e) => changeStatus(m._id, e.target.value)}
                                    className="min-h-[44px] px-3 bg-white border border-control rounded-lg text-[15px] text-slate-900">
                                    {Object.entries(TICKET_STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                                </select>
                            </div>
                            <p className="mt-3 text-[15px] leading-relaxed text-slate-800 whitespace-pre-wrap break-words">{m.message}</p>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
