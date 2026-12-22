import { Eagle } from "./Logo";

/**
 * Tailored shop bill panel: crisp top ink rule, hairline border, and warm surface.
 * Used wherever money or order terms are summarised (bag total, payment confirmation, order history).
 */
export default function Receipt({ as: Tag = "div", className = "", paperClassName = "", children, ...rest }) {
    return (
        <Tag className={`receipt-wrap ${className}`} {...rest}>
            <div className={`receipt text-slate-900 dark:text-white ${paperClassName}`}>{children}</div>
        </Tag>
    );
}

/** One line on the bill: label on the left, amount/value on the right. */
export function ReceiptLine({ label, value, strong = false, tone = "", className = "" }) {
    return (
        <div className={`flex items-baseline justify-between gap-4 ${strong ? "text-[19px] sm:text-[20px] font-medium" : "text-[15px]"} ${className}`}>
            <dt className={strong ? "text-[14px] font-bold uppercase tracking-[0.14em] text-slate-900 dark:text-white" : "text-slate-600 dark:text-slate-300"}>
                {label}
            </dt>
            <dd className={`tabular-nums font-bold text-right ${tone}`}>{value}</dd>
        </div>
    );
}

export function ReceiptRule() {
    return <hr className="receipt-rule" />;
}

/** Bill letterhead: the eagle emblem, spaced serif wordmark, and subtitle. */
export function ReceiptHead({ title = "EXTRACT", sub = "Premium Wear · Hyderabad" }) {
    return (
        <div className="text-center">
            <div className="inline-flex items-center justify-center gap-2 text-slate-900 dark:text-white">
                <Eagle className="h-5 w-auto shrink-0" />
                <span className="font-serif text-[21px] font-medium uppercase leading-none tracking-[0.26em] mr-[-0.26em]">
                    {title}
                </span>
            </div>
            {sub && (
                <p className="mt-2 text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-600 dark:text-slate-300">
                    {sub}
                </p>
            )}
        </div>
    );
}
