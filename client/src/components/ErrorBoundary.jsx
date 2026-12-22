import { Component } from "react";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error("UI ErrorBoundary caught an error:", error, info?.componentStack || "");
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && this.props.resetKey !== prevProps.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main className="min-h-[65dvh] bg-[var(--page)] text-[#1c1a17] dark:text-[#ece8e1] flex items-center justify-center px-6 py-20">
        <div className="max-w-md w-full text-center border border-line bg-[var(--surface)] p-8 sm:p-10">
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-600 dark:text-slate-400 font-semibold">
            Something went wrong
          </p>
          <h1 className="display text-[28px] sm:text-[34px] mt-3">
            We hit an unexpected snag.
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-3 leading-relaxed">
            Your bag and account are safe. Reload the page to pick up where you left off.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary !px-6"
            >
              Reload page
            </button>
            <button
              type="button"
              onClick={() => window.location.assign("/")}
              className="btn-outline !px-6"
            >
              Go to home
            </button>
          </div>
        </div>
      </main>
    );
  }
}
