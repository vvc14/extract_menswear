import { Link } from "react-router-dom";

const TONES = {
    yellow: "bg-sign text-ink border border-line/60",
    white: "bg-white dark:bg-[#efeae0] text-ink border border-line/60",
    blue: "bg-[#2c2a26]/82 dark:bg-[#ece8e1]/[0.07] bg-gradient-to-br from-[#ffffff]/[0.11] via-[#ffffff]/[0.04] to-transparent dark:from-[#ece8e1]/[0.13] dark:via-[#ece8e1]/[0.06] dark:to-[#ece8e1]/[0.02] text-[#f2eee7] dark:text-[#e6e1d8] backdrop-blur-xl border border-[#ffffff]/[0.16] dark:border-[#ece8e1]/[0.2] shadow-[0_20px_48px_-24px_rgba(20,18,16,0.45),inset_0_1px_0_rgba(255,255,255,0.22)]",
    red: "bg-hot text-white",
};

/**
 * Swing tag, the shop's price-tag motif. Renders a Link when `to` is set, otherwise a div.
 * `hole` is the colour behind the tag so the punched eyelet looks see-through.
 *
 *   <HangTag to="/shirts?price=under-500" tone="yellow" hole="var(--blue)">...</HangTag>
 */
export default function HangTag({ to, tone = "yellow", hole, className = "", tagClassName = "", style, children, ...rest }) {
    const Wrap = to ? Link : "div";
    return (
        <Wrap
            to={to}
            className={`hang-tag-wrap ${className}`}
            style={{ ...(hole ? { "--tag-hole": hole } : null), ...style }}
            {...rest}
        >
            <div className={`hang-tag ${TONES[tone] || TONES.yellow} ${tagClassName}`}>{children}</div>
        </Wrap>
    );
}
