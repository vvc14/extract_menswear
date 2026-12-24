import { Component } from "react";

const isNetworkOrChunkError = (error) => {
    const msg = String(error?.message || error || "");
    return (
        (typeof navigator !== "undefined" && navigator.onLine === false) ||
        /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(msg)
    );
};

export default class ErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, isOfflineError: false };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true, isOfflineError: isNetworkOrChunkError(error) };
    }

    componentDidUpdate(prevProps) {
        if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
            this.setState({ hasError: false, isOfflineError: false });
        }
    }

    componentDidCatch(error, info) {
        console.error("Unhandled render error:", error, info?.componentStack);
    }

    render() {
        if (this.state.hasError) {
            const offline = this.state.isOfflineError || (typeof navigator !== "undefined" && navigator.onLine === false);
            return (
                <main id="main-content" className="min-h-[70dvh] flex items-center justify-center px-4 py-16">
                    <div className="max-w-md w-full border border-line bg-white dark:bg-slate-900 p-8 text-center">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                            {offline ? "Connection interrupted" : "Something went wrong"}
                        </p>
                        <h1 className="display mt-2 text-[32px] sm:text-[38px] text-slate-900 dark:text-white">
                            {offline ? "This page needs a connection" : "We hit an unexpected snag"}
                        </h1>
                        <p className="mt-3 text-[15px] text-slate-600 dark:text-slate-400 leading-relaxed">
                            {offline
                                ? "Check your internet connection and try again. Your bag and saved session are still safe."
                                : "Try reloading this view. If the issue keeps happening, return to the home page."}
                        </p>
                        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                            <button
                                type="button"
                                onClick={() => {
                                    // React.lazy caches rejected dynamic-import promises, so chunk/offline errors need a full reload
                                    if (this.state.isOfflineError) {
                                        window.location.reload();
                                    } else {
                                        this.setState({ hasError: false, isOfflineError: false });
                                    }
                                }}
                                className="btn-primary"
                            >
                                Try again
                            </button>
                            {!offline && (
                                <button
                                    type="button"
                                    onClick={() => window.location.reload()}
                                    className="btn-outline"
                                >
                                    Reload page
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => window.location.assign("/")}
                                className="inline-flex items-center min-h-[44px] px-4 text-[14px] font-semibold text-slate-600 dark:text-slate-300 underline underline-offset-4"
                            >
                                Go home
                            </button>
                        </div>
                    </div>
                </main>
            );
        }
        return this.props.children;
    }
}
