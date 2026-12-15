import LoadingBar from "../LoadingBar";
import { Eagle } from "./Logo";

/** Shown while a page's code downloads: the same mark as the first-load preloader, smaller and in place. */
export default function RouteLoader() {
    return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-ink dark:text-[#ece8e1]" role="status">
            <LoadingBar force />
            <Eagle className="h-10 w-auto animate-pulse" />
            <p className="mt-4 font-serif text-[18px] tracking-[0.42em] mr-[-0.42em]" aria-hidden="true">EXTRACT</p>
            <p className="mt-2 text-[14px] text-slate-500 dark:text-slate-400">Loading page…</p>
        </div>
    );
}
