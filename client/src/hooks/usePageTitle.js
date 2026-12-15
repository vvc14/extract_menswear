import { useEffect } from "react";

const SHOP = "EXTRACT Premium Wear";

// Gives each route its own tab title, so history, screen readers and search can tell pages apart.
export default function usePageTitle(title) {
    useEffect(() => {
        document.title = title ? `${title} | ${SHOP}` : `${SHOP} | Shirts and Trousers, Hyderabad`;
    }, [title]);
}
