import { Navigate, useSearchParams } from "react-router-dom";
import usePageTitle from "../hooks/usePageTitle";

// Register page now redirects to the unified login flow
export default function Register() {
    usePageTitle("Create account", { noindex: true });
    const [searchParams] = useSearchParams();
    const redirect = searchParams.get("redirect") || "/";
    return <Navigate to={`/login${redirect !== "/" ? `?redirect=${encodeURIComponent(redirect)}` : ""}`} replace />;
}
