import { EAGLE_PATH, EAGLE_VIEWBOX } from "./eaglePath";

export function Eagle({ className = "", title }) {
    return (
        <svg
            viewBox={EAGLE_VIEWBOX}
            className={className}
            fill="currentColor"
            role={title ? "img" : undefined}
            aria-hidden={title ? undefined : true}
            aria-label={title}
        >
            <path fillRule="evenodd" d={EAGLE_PATH} />
        </svg>
    );
}

/**
 * Horizontal lockup: the eagle, EXTRACT in spaced serif capitals,
 * PREMIUM WEAR underneath. Takes its colour from the board it sits on.
 */
export default function Logo({ size = "md", className = "" }) {
    const s = {
        sm: {
            gap: "gap-1.5 min-[380px]:gap-2",
            eagle: "h-5 min-[380px]:h-6 sm:h-7 w-auto",
            word: "text-[13px] min-[380px]:text-[15px] sm:text-[20px] !tracking-[0.16em] min-[380px]:!tracking-[0.2em] sm:!tracking-[0.28em] !mr-[-0.16em] min-[380px]:!mr-[-0.2em] sm:!mr-[-0.28em]",
            tag: "text-[6px] min-[380px]:text-[7px] sm:text-[8px] !tracking-[0.16em] min-[380px]:!tracking-[0.2em] sm:!tracking-[0.26em]",
        },
        md: { gap: "gap-3", eagle: "h-10 w-auto", word: "text-[27px]", tag: "text-[10px]" },
        lg: { gap: "gap-3", eagle: "h-16 w-auto", word: "text-[44px]", tag: "text-[15px]" },
    }[size];

    return (
        <span className={`flex w-fit items-center ${s.gap} ${className}`}>
            <Eagle className={`${s.eagle} text-white shrink-0`} />
            <span className="flex flex-col leading-none translate-y-px">
                <span className={`logo-word ${s.word}`}>EXTRACT</span>{" "}
                <span className={`logo-tag ${s.tag}`}>PREMIUM WEAR</span>
            </span>
        </span>
    );
}
