import Logo from "../components/brand/Logo";
import AvaraButton from "../components/AvaraButton";
import { useState, useEffect, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { loginSuccess } from "../redux/authSlice";
import API, { apiErrorMessage } from "../services/api";
import { motion, AnimatePresence } from "framer-motion";
import { HiOutlineEye, HiOutlineEyeOff, HiOutlineMail, HiOutlineLockClosed, HiOutlineUser, HiOutlineShieldCheck } from "react-icons/hi";
import { GoogleOAuthProvider, useGoogleLogin, useGoogleOAuth } from "@react-oauth/google";
import usePageTitle from "../hooks/usePageTitle";
import { isOffline } from "../utils/network";

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

function GoogleIcon() {
    return (
        <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden="true">
            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
        </svg>
    );
}

function GoogleLoginAction({ disabled, googleLoading, setGoogleLoading, setError, onSignedIn, scriptLoadError }) {
    const { scriptLoadedSuccessfully } = useGoogleOAuth();
    const triggerGoogleLogin = useGoogleLogin({
        onSuccess: async (tokenResponse) => {
            setError("");
            setGoogleLoading(true);
            try {
                const { data } = await API.post("/auth/google", { accessToken: tokenResponse.access_token });
                onSignedIn(data);
            } catch (err) {
                setError(apiErrorMessage(err, "Google sign-in failed. Please try again."));
            } finally {
                setGoogleLoading(false);
            }
        },
        onError: () => {
            setGoogleLoading(false);
            setError("Google sign-in failed. Please try again.");
        },
        onNonOAuthError: (nonOAuthErr) => {
            setGoogleLoading(false);
            if (nonOAuthErr?.type === "popup_failed_to_open") {
                setError("Google sign-in pop-up was blocked. Allow pop-ups or continue with email.");
            }
        },
    });

    return (
        <AvaraButton
            variant="social"
            iconLeft={<GoogleIcon />}
            loading={googleLoading}
            disabled={disabled}
            onClick={() => {
                if (isOffline()) {
                    setError("You're offline. Reconnect to sign in with Google.");
                    return;
                }
                if (scriptLoadError) {
                    setError("Google sign-in could not load (check ad blockers or network). Please continue with email.");
                    return;
                }
                if (!scriptLoadedSuccessfully) {
                    setError("Google sign-in is still loading. Please wait a moment and try again, or continue with email.");
                    return;
                }
                setError("");
                setGoogleLoading(true);
                try {
                    triggerGoogleLogin();
                } catch {
                    setGoogleLoading(false);
                    setError("Google sign-in could not open. Check pop-up blockers or continue with email.");
                }
            }}
        >
            {googleLoading ? "Connecting to Google..." : "Continue with Google"}
        </AvaraButton>
    );
}

const STEP_EMAIL = "email";
const STEP_PASSWORD = "password";
const STEP_OTP = "otp";
const STEP_CREATE = "create";
const STEP_FORGOT_OTP = "forgot_otp";
const STEP_RESET_PASSWORD = "reset_password";

export default function Login() {
    usePageTitle("Sign in", { noindex: true });
    const [step, setStep] = useState(STEP_EMAIL);
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [name, setName] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [userName, setUserName] = useState("");
    const [googleLoading, setGoogleLoading] = useState(false);
    const [googleScriptError, setGoogleScriptError] = useState(false);
    const [otp, setOtp] = useState(["", "", "", "", "", ""]);
    const [emailVerificationToken, setEmailVerificationToken] = useState("");
    const [resendCooldown, setResendCooldown] = useState(0);
    const otpRefs = useRef([]);
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    // Where to go after signing in: strictly same-origin paths ("profile" → "/profile"; rejects //, \, and control chars)
    const redirect = (() => {
        const raw = (searchParams.get("redirect") || "/").trim();
        const hasControl = [...raw].some((ch) => {
            const c = ch.charCodeAt(0);
            return c <= 0x1f || c === 0x7f;
        });
        if (!raw || hasControl || raw.includes("\\")) return "/";
        if (raw === "cart") return "/cart";
        const candidate = raw.startsWith("/") ? raw : `/${raw}`;
        if (candidate.startsWith("//")) return "/";
        try {
            const parsed = new URL(candidate, window.location.origin);
            if (parsed.origin !== window.location.origin) return "/";
            return `${parsed.pathname}${parsed.search}${parsed.hash}`;
        } catch {
            return "/";
        }
    })();
    const { token, user } = useSelector((s) => s.auth);

    // Redirect if already logged in
    useEffect(() => {
        if (token && user) {
            navigate(redirect, { replace: true });
        }
    }, [token, user, navigate, redirect]);

    const goTo = (r) => navigate(r, { replace: true });

    // Resend cooldown timer
    useEffect(() => {
        if (resendCooldown <= 0) return;
        const timer = setInterval(() => setResendCooldown((c) => c - 1), 1000);
        return () => clearInterval(timer);
    }, [resendCooldown]);

    const handleSignedIn = (data) => {
        dispatch(loginSuccess(data));
        goTo(redirect);
    };

    const handleEmailContinue = async (e) => {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            const { data } = await API.post("/auth/check-email", { email });
            if (data.exists) {
                setUserName(data.name || "");
                setStep(STEP_PASSWORD);
            } else {
                // Email doesn't exist — send OTP for verification
                await sendOtpRequest();
            }
        } catch (err) {
            setError(apiErrorMessage(err, "Something went wrong. Please try again."));
        } finally {
            setLoading(false);
        }
    };

    const sendOtpRequest = async () => {
        setError("");
        setLoading(true);
        try {
            await API.post("/auth/send-otp", { email });
            setStep(STEP_OTP);
            setOtp(["", "", "", "", "", ""]);
            setResendCooldown(60);
            // Focus first OTP input after transition
            setTimeout(() => otpRefs.current[0]?.focus(), 300);
        } catch (err) {
            setError(apiErrorMessage(err, "Failed to send verification code"));
        } finally {
            setLoading(false);
        }
    };

    const handleForgotPasswordRequest = async () => {
        setError("");
        setLoading(true);
        try {
            await API.post("/auth/forgot-password-send-otp", { email });
            setStep(STEP_FORGOT_OTP);
            setOtp(["", "", "", "", "", ""]);
            setResendCooldown(60);
            setTimeout(() => otpRefs.current[0]?.focus(), 300);
        } catch (err) {
            setError(apiErrorMessage(err, "Failed to send reset code"));
        } finally {
            setLoading(false);
        }
    };

    const handleOtpChange = (index, value) => {
        const digits = value.replace(/\D/g, "");
        if (!digits && value) return;
        // Support OS 6-digit autofill / multi-digit paste into box 0
        if (digits.length > 1) {
            const slice = digits.slice(0, 6);
            const newOtp = Array.from({ length: 6 }, (_, i) => slice[i] || "");
            setOtp(newOtp);
            otpRefs.current[Math.min(slice.length, 5)]?.focus();
            return;
        }
        const newOtp = [...otp];
        newOtp[index] = digits;
        setOtp(newOtp);
        if (digits && index < 5) {
            otpRefs.current[index + 1]?.focus();
        }
    };

    const handleOtpKeyDown = (index, e) => {
        if (e.key === "Backspace" && !otp[index] && index > 0) {
            otpRefs.current[index - 1]?.focus();
        }
    };

    const handleOtpPaste = (e) => {
        e.preventDefault();
        const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
        if (!pasted) return;
        const newOtp = [...otp];
        for (let i = 0; i < 6; i++) {
            newOtp[i] = pasted[i] || "";
        }
        setOtp(newOtp);
        // Focus last filled or the next empty
        const focusIndex = Math.min(pasted.length, 5);
        otpRefs.current[focusIndex]?.focus();
    };

    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        const otpString = otp.join("");
        if (otpString.length !== 6) {
            setError("Please enter the complete 6-digit code");
            return;
        }
        setError("");
        setLoading(true);
        try {
            const { data } = await API.post("/auth/verify-otp", { email, otp: otpString, purpose: "signup" });
            if (data.verified) {
                setEmailVerificationToken(data.emailVerificationToken);
                setStep(STEP_CREATE);
            }
        } catch (err) {
            setError(apiErrorMessage(err, "Verification failed"));
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyForgotOtp = async (e) => {
        e.preventDefault();
        const otpString = otp.join("");
        if (otpString.length !== 6) {
            setError("Please enter the complete 6-digit code");
            return;
        }
        setError("");
        setLoading(true);
        try {
            const { data } = await API.post("/auth/verify-otp", { email, otp: otpString, purpose: "reset" });
            if (data.verified) {
                setEmailVerificationToken(data.emailVerificationToken);
                setStep(STEP_RESET_PASSWORD);
                setPassword("");
                setConfirmPassword("");
            }
        } catch (err) {
            setError(apiErrorMessage(err, "Verification failed"));
        } finally {
            setLoading(false);
        }
    };

    const handleResendOtp = async () => {
        if (resendCooldown > 0) return;
        if (step === STEP_FORGOT_OTP) {
            await handleForgotPasswordRequest();
        } else {
            await sendOtpRequest();
        }
    };

    const handleLogin = async (e) => {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            const { data } = await API.post("/auth/login", { email, password });
            dispatch(loginSuccess(data));
            goTo(redirect);
        } catch (err) {
            setError(apiErrorMessage(err, "Invalid password"));
        } finally {
            setLoading(false);
        }
    };

    const handleCreate = async (e) => {
        e.preventDefault();
        setError("");
        if (password.length < 6) { setError("Password must be at least 6 characters"); return; }
        setLoading(true);
        try {
            const { data } = await API.post("/auth/register", { name, email, password, emailVerificationToken });
            dispatch(loginSuccess(data));
            goTo(redirect);
        } catch (err) {
            setError(apiErrorMessage(err, "Registration failed"));
        } finally {
            setLoading(false);
        }
    };

    const handleResetPasswordSubmit = async (e) => {
        e.preventDefault();
        setError("");
        if (password.length < 6) {
            setError("Password must be at least 6 characters");
            return;
        }
        if (password !== confirmPassword) {
            setError("Passwords do not match");
            return;
        }
        setLoading(true);
        try {
            await API.post("/auth/forgot-password-reset", {
                email,
                emailVerificationToken,
                newPassword: password,
            });
        } catch (err) {
            setError(apiErrorMessage(err, "Password reset failed"));
            setLoading(false);
            return;
        }
        try {
            // Automatically log in user after successful password reset
            const { data } = await API.post("/auth/login", { email, password });
            dispatch(loginSuccess(data));
            goTo(redirect);
        } catch {
            // Password was already updated — let the user sign in with it rather than showing "reset failed"
            setStep(STEP_PASSWORD);
            setError("Password updated! Please sign in with your new password.");
        } finally {
            setLoading(false);
        }
    };

    const goBack = () => {
        if (step === STEP_CREATE || step === STEP_RESET_PASSWORD) {
            setStep(STEP_EMAIL);
        } else if (step === STEP_FORGOT_OTP) {
            setStep(STEP_PASSWORD);
        } else {
            setStep(STEP_EMAIL);
        }
        setPassword("");
        setConfirmPassword("");
        setName("");
        setError("");
        setOtp(["", "", "", "", "", ""]);
        setEmailVerificationToken("");
    };

    const inputClass = "w-full bg-white/[0.08] border border-white/50 text-white text-[16px] px-5 py-4 pl-12 focus:outline-none focus:border-sign transition-colors placeholder:text-white/70";
    const desktopAutoFocus = typeof window !== "undefined" && !window.matchMedia?.("(pointer: coarse)").matches;

    return (
        <main id="main-content" className="board min-h-dvh relative flex items-center justify-center overflow-x-clip py-8 sm:py-12">

            <motion.div
                initial={{ opacity: 0, y: 24, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.5, ease: "easeOut" }}
                className="relative w-full max-w-[460px] mx-4"
            >
                {/* Logo */}
                <div className="text-center mb-6 sm:mb-8">
                    <Link to="/" className="inline-block" aria-label="EXTRACT Premium Wear home">
                        <span className="inline-block sm:hidden"><Logo size="md" /></span>
                        <span className="hidden sm:inline-block"><Logo size="lg" /></span>
                    </Link>
                </div>

                {/* Card */}
                <div className="border border-line bg-ink dark:bg-[var(--surface)] p-5 sm:p-9">
                    <AnimatePresence mode="wait">
                        {/* ──────── STEP 1: EMAIL ──────── */}
                        {step === STEP_EMAIL && (
                            <motion.div key="email" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} transition={{ duration: 0.25 }}
                                className="flex flex-col gap-6"
                            >
                                <div className="text-center">
                                    <h1 className="text-[28px] sm:text-[32px] font-medium text-white tracking-tight mb-2">Welcome Back</h1>
                                    <p className="text-[16px] text-white/80">Sign in or create your account</p>
                                </div>

                                {/* AvaraUI Social Login pill button for Google — scoped here so GSI script only loads on /login */}
                                {GOOGLE_CLIENT_ID ? (
                                    <GoogleOAuthProvider
                                        clientId={GOOGLE_CLIENT_ID}
                                        onScriptLoadError={() => setGoogleScriptError(true)}
                                        onScriptLoadSuccess={() => setGoogleScriptError(false)}
                                    >
                                        <GoogleLoginAction
                                            disabled={loading}
                                            googleLoading={googleLoading}
                                            setGoogleLoading={setGoogleLoading}
                                            setError={setError}
                                            onSignedIn={handleSignedIn}
                                            scriptLoadError={googleScriptError}
                                        />
                                    </GoogleOAuthProvider>
                                ) : (
                                    <AvaraButton
                                        variant="social"
                                        iconLeft={<GoogleIcon />}
                                        disabled={loading}
                                        onClick={() => setError("Google sign-in is not configured. Please continue with email.")}
                                    >
                                        Continue with Google
                                    </AvaraButton>
                                )}

                                {/* Divider */}
                                <div className="flex items-center gap-4">
                                    <div className="flex-1 h-px bg-white/10" />
                                    <span className="text-[14px] text-white/70 font-semibold">or continue with email</span>
                                    <div className="flex-1 h-px bg-white/10" />
                                </div>

                                {error && (
                                    <div role="alert" className="bg-rose-50 dark:bg-rose-500/10 border border-rose-500 text-rose-700 dark:text-rose-300 text-[14px] font-semibold px-4 py-3 rounded-xl">{error}</div>
                                )}

                                <form onSubmit={handleEmailContinue} className="flex flex-col gap-5">
                                    <div>
                                        <label htmlFor="auth-email" className="block text-[14px] font-bold text-white/80 mb-2.5">Email address</label>
                                        <div className="relative">
                                            <HiOutlineMail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-white/70" />
                                            <input
                                                id="auth-email"
                                                type="email"
                                                value={email}
                                                onChange={(e) => setEmail(e.target.value)}
                                                required
                                                autoComplete="email"
                                                autoFocus={desktopAutoFocus}
                                                placeholder="you@example.com"
                                                className={inputClass}
                                            />
                                        </div>
                                    </div>
                                    <AvaraButton
                                        type="submit"
                                        variant="slide-icon"
                                        loading={loading}
                                        className="mt-1"
                                    >
                                        {loading ? "Checking..." : "Continue"}
                                    </AvaraButton>
                                </form>

                                <p className="text-[14px] text-white/75 text-center mt-2 leading-relaxed">
                                    By continuing, you agree to EXTRACT's{" "}
                                    <Link to="/terms" className="font-semibold text-white underline underline-offset-4 hover:text-sign transition-colors">Terms of Use</Link>
                                    {" "}and{" "}
                                    <Link to="/privacy" className="font-semibold text-white underline underline-offset-4 hover:text-sign transition-colors">Privacy Policy</Link>.
                                </p>
                            </motion.div>
                        )}

                        {/* ──────── STEP 2a: PASSWORD (existing user) ──────── */}
                        {step === STEP_PASSWORD && (
                            <motion.div key="password" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.25 }}
                                className="flex flex-col gap-6"
                            >
                                <div>
                                    <AvaraButton variant="back-pill" onClick={goBack} className="mb-4">
                                        Change email
                                    </AvaraButton>
                                    <h1 className="text-[28px] sm:text-[32px] font-medium text-white tracking-tight mb-2">
                                        Welcome back{userName ? `, ${userName.split(" ")[0]}` : ""}
                                    </h1>
                                    <p className="text-[15px] text-white/80 break-all"><span className="font-semibold text-white/70">{email}</span></p>
                                </div>

                                {error && (
                                    <div role="alert" className="bg-rose-50 dark:bg-rose-500/10 border border-rose-500 text-rose-700 dark:text-rose-300 text-[14px] font-semibold px-4 py-3 rounded-xl">{error}</div>
                                )}

                                <form onSubmit={handleLogin} className="flex flex-col gap-5">
                                    <div>
                                        <label htmlFor="auth-password" className="block text-[14px] font-bold text-white/80 mb-2.5">Password</label>
                                        <div className="relative">
                                            <HiOutlineLockClosed className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-white/70" />
                                            <input
                                                id="auth-password"
                                                type={showPassword ? "text" : "password"}
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                                required
                                                autoComplete="current-password"
                                                autoFocus
                                                placeholder="Enter your password"
                                                className={inputClass + " pr-14"}
                                            />
                                            <AvaraButton
                                                variant="icon-circle"
                                                onClick={() => setShowPassword(!showPassword)}
                                                aria-label={showPassword ? "Hide password" : "Show password"}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2"
                                                icon={showPassword ? <HiOutlineEyeOff className="w-5 h-5" /> : <HiOutlineEye className="w-5 h-5" />}
                                            />
                                        </div>
                                        <div className="flex justify-end mt-2.5">
                                            <AvaraButton
                                                variant="slide-text"
                                                onClick={handleForgotPasswordRequest}
                                                disabled={loading}
                                            >
                                                Forgot password?
                                            </AvaraButton>
                                        </div>
                                    </div>
                                    <AvaraButton
                                        type="submit"
                                        variant="slide-icon"
                                        loading={loading}
                                        className="mt-1"
                                    >
                                        {loading ? "Signing in..." : "Sign In"}
                                    </AvaraButton>
                                </form>
                            </motion.div>
                        )}

                        {/* ──────── STEP 2b: OTP VERIFICATION (new user) ──────── */}
                        {step === STEP_OTP && (
                            <motion.div key="otp" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.25 }}
                                className="flex flex-col gap-6"
                            >
                                <div>
                                    <AvaraButton variant="back-pill" onClick={goBack} className="mb-4">
                                        Change email
                                    </AvaraButton>
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="w-10 h-10 rounded-full flex items-center justify-center bg-[#1c1a17] text-[#f7f5f0] dark:bg-[#ece8e1] dark:text-[#12110f]">
                                            <HiOutlineShieldCheck className="w-5 h-5" />
                                        </div>
                                        <h1 className="text-[28px] sm:text-[32px] font-medium text-white tracking-tight">Verify your email</h1>
                                    </div>
                                    <p className="text-[15px] text-white/80 mt-2 break-words">
                                        We've sent a 6-digit code to <span className="font-semibold text-white/70 break-all">{email}</span>
                                    </p>
                                </div>

                                {error && (
                                    <div role="alert" className="bg-rose-50 dark:bg-rose-500/10 border border-rose-500 text-rose-700 dark:text-rose-300 text-[14px] font-semibold px-4 py-3 rounded-xl">{error}</div>
                                )}

                                <form onSubmit={handleVerifyOtp} className="flex flex-col gap-5">
                                    <div>
                                        <label className="block text-[14px] font-bold text-white/80 mb-3">Enter verification code</label>
                                        <div className="grid grid-cols-6 gap-1.5 sm:gap-2.5 max-w-[348px] mx-auto" onPaste={handleOtpPaste}>
                                            {otp.map((digit, i) => (
                                                <input
                                                    key={i}
                                                    ref={(el) => (otpRefs.current[i] = el)}
                                                    type="text"
                                                    inputMode="numeric"
                                                    autoComplete={i === 0 ? "one-time-code" : "off"}
                                                    aria-label={`Verification code digit ${i + 1} of 6`}
                                                    maxLength={i === 0 ? 6 : 1}
                                                    value={digit}
                                                    onChange={(e) => handleOtpChange(i, e.target.value)}
                                                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                                                    className="w-full h-12 sm:h-14 text-center text-[20px] sm:text-[22px] font-bold text-white bg-white/[0.08] border border-white/30 focus:outline-none focus:border-sign transition-colors"
                                                    autoFocus={i === 0}
                                                />
                                            ))}
                                        </div>
                                    </div>

                                    <AvaraButton
                                        type="submit"
                                        variant="spin-border"
                                        loading={loading}
                                        disabled={otp.join("").length !== 6}
                                        className="mt-1"
                                    >
                                        {loading ? "Verifying..." : "Verify & Continue"}
                                    </AvaraButton>
                                </form>

                                <div className="flex flex-wrap items-center justify-center gap-2 text-center">
                                    <span className="text-[14px] text-white/70">Didn't receive the code?</span>
                                    {resendCooldown > 0 ? (
                                        <span className="inline-flex h-9 items-center rounded-full bg-[#1c1a17]/[0.06] dark:bg-[#ece8e1]/[0.1] px-3.5 text-[13px] font-semibold tabular-nums text-white/70">
                                            Resend in {resendCooldown}s
                                        </span>
                                    ) : (
                                        <AvaraButton
                                            variant="slide-text"
                                            onClick={handleResendOtp}
                                            disabled={loading}
                                        >
                                            Resend code
                                        </AvaraButton>
                                    )}
                                </div>
                            </motion.div>
                        )}

                        {/* ──────── STEP 3: CREATE ACCOUNT (after OTP verified) ──────── */}
                        {step === STEP_CREATE && (
                            <motion.div key="create" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.25 }}
                                className="flex flex-col gap-6"
                            >
                                <div>
                                    <AvaraButton variant="back-pill" onClick={goBack} className="mb-4">
                                        Change email
                                    </AvaraButton>
                                    <h1 className="text-[28px] sm:text-[32px] font-medium text-white tracking-tight mb-2">Create your account</h1>
                                    <div className="flex items-start gap-2 mt-1 min-w-0">
                                        <HiOutlineShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                                        <p className="text-[14px] text-emerald-700 dark:text-emerald-400 font-semibold min-w-0 break-all">{email} verified</p>
                                    </div>
                                </div>

                                {error && (
                                    <div role="alert" className="bg-rose-50 dark:bg-rose-500/10 border border-rose-500 text-rose-700 dark:text-rose-300 text-[14px] font-semibold px-4 py-3 rounded-xl">{error}</div>
                                )}

                                <form onSubmit={handleCreate} className="flex flex-col gap-5">
                                    <div>
                                        <label htmlFor="auth-name" className="block text-[14px] font-bold text-white/80 mb-2.5">Your name</label>
                                        <div className="relative">
                                            <HiOutlineUser className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-white/70" />
                                            <input id="auth-name" type="text" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" autoFocus placeholder="First and last name"
                                                className={inputClass} />
                                        </div>
                                    </div>
                                    <div>
                                        <label htmlFor="create-password" className="block text-[14px] font-bold text-white/80 mb-2.5">Create password</label>
                                        <div className="relative">
                                            <HiOutlineLockClosed className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-white/70" />
                                            <input id="create-password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" placeholder="At least 6 characters"
                                                className={inputClass + " pr-14"} />
                                            <AvaraButton
                                                variant="icon-circle"
                                                onClick={() => setShowPassword(!showPassword)}
                                                aria-label={showPassword ? "Hide password" : "Show password"}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2"
                                                icon={showPassword ? <HiOutlineEyeOff className="w-5 h-5" /> : <HiOutlineEye className="w-5 h-5" />}
                                            />
                                        </div>
                                        <p className="text-[14px] text-white/70 mt-2">Must be at least 6 characters</p>
                                    </div>
                                    <AvaraButton
                                        type="submit"
                                        variant="spin-border"
                                        loading={loading}
                                        className="mt-1"
                                    >
                                        {loading ? "Creating account..." : "Create Account & Sign In"}
                                    </AvaraButton>
                                </form>

                                <p className="text-[13px] text-white/75 text-center leading-relaxed">
                                    By creating an account, you agree to EXTRACT's{" "}
                                    <Link to="/terms" className="font-semibold text-white underline underline-offset-4 hover:text-sign transition-colors">Terms of Use</Link>
                                    {" "}and{" "}
                                    <Link to="/privacy" className="font-semibold text-white underline underline-offset-4 hover:text-sign transition-colors">Privacy Policy</Link>.
                                </p>
                            </motion.div>
                        )}

                        {/* ──────── STEP 2c: OTP VERIFICATION (Forgot Password) ──────── */}
                        {step === STEP_FORGOT_OTP && (
                            <motion.div key="forgot-otp" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.25 }}
                                className="flex flex-col gap-6"
                            >
                                <div>
                                    <AvaraButton variant="back-pill" onClick={goBack} className="mb-4">
                                        Back to password
                                    </AvaraButton>
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="w-10 h-10 rounded-full flex items-center justify-center bg-[#1c1a17] text-[#f7f5f0] dark:bg-[#ece8e1] dark:text-[#12110f]">
                                            <HiOutlineShieldCheck className="w-5 h-5" />
                                        </div>
                                        <h1 className="text-[28px] sm:text-[32px] font-medium text-white tracking-tight">Verify Reset Code</h1>
                                    </div>
                                    <p className="text-[15px] text-white/80 mt-2 break-words">
                                        We've sent a 6-digit verification code to <span className="font-semibold text-white/70 break-all">{email}</span>
                                    </p>
                                </div>

                                {error && (
                                    <div role="alert" className="bg-rose-50 dark:bg-rose-500/10 border border-rose-500 text-rose-700 dark:text-rose-300 text-[14px] font-semibold px-4 py-3 rounded-xl">{error}</div>
                                )}

                                <form onSubmit={handleVerifyForgotOtp} className="flex flex-col gap-5">
                                    <div>
                                        <label className="block text-[14px] font-bold text-white/80 mb-3">Enter reset code</label>
                                        <div className="grid grid-cols-6 gap-1.5 sm:gap-2.5 max-w-[348px] mx-auto" onPaste={handleOtpPaste}>
                                            {otp.map((digit, i) => (
                                                <input
                                                    key={i}
                                                    ref={(el) => (otpRefs.current[i] = el)}
                                                    type="text"
                                                    inputMode="numeric"
                                                    autoComplete={i === 0 ? "one-time-code" : "off"}
                                                    aria-label={`Verification code digit ${i + 1} of 6`}
                                                    maxLength={i === 0 ? 6 : 1}
                                                    value={digit}
                                                    onChange={(e) => handleOtpChange(i, e.target.value)}
                                                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                                                    className="w-full h-12 sm:h-14 text-center text-[20px] sm:text-[22px] font-bold text-white bg-white/[0.08] border border-white/30 focus:outline-none focus:border-sign transition-colors"
                                                    autoFocus={i === 0}
                                                />
                                            ))}
                                        </div>
                                    </div>

                                    <AvaraButton
                                        type="submit"
                                        variant="spin-border"
                                        loading={loading}
                                        disabled={otp.join("").length !== 6}
                                        className="mt-1"
                                    >
                                        {loading ? "Verifying..." : "Verify Code"}
                                    </AvaraButton>
                                </form>

                                <div className="flex flex-wrap items-center justify-center gap-2 text-center">
                                    <span className="text-[14px] text-white/70">Didn't receive the code?</span>
                                    {resendCooldown > 0 ? (
                                        <span className="inline-flex h-9 items-center rounded-full bg-[#1c1a17]/[0.06] dark:bg-[#ece8e1]/[0.1] px-3.5 text-[13px] font-semibold tabular-nums text-white/70">
                                            Resend in {resendCooldown}s
                                        </span>
                                    ) : (
                                        <AvaraButton
                                            variant="slide-text"
                                            onClick={handleResendOtp}
                                            disabled={loading}
                                        >
                                            Resend code
                                        </AvaraButton>
                                    )}
                                </div>
                            </motion.div>
                        )}

                        {/* ──────── STEP 4: RESET PASSWORD ──────── */}
                        {step === STEP_RESET_PASSWORD && (
                            <motion.div key="reset-password" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.25 }}
                                className="flex flex-col gap-6"
                            >
                                <div>
                                    <AvaraButton variant="back-pill" onClick={goBack} className="mb-4">
                                        Cancel reset
                                    </AvaraButton>
                                    <h1 className="text-[28px] sm:text-[32px] font-medium text-white tracking-tight mb-2">Set New Password</h1>
                                    <div className="flex items-start gap-2 mt-1 min-w-0">
                                        <HiOutlineShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                                        <p className="text-[14px] text-emerald-700 dark:text-emerald-400 font-semibold min-w-0 break-all">{email} verified</p>
                                    </div>
                                </div>

                                {error && (
                                    <div role="alert" className="bg-rose-50 dark:bg-rose-500/10 border border-rose-500 text-rose-700 dark:text-rose-300 text-[14px] font-semibold px-4 py-3 rounded-xl">{error}</div>
                                )}

                                <form onSubmit={handleResetPasswordSubmit} className="flex flex-col gap-5">
                                    <div>
                                        <label htmlFor="reset-new-password" className="block text-[14px] font-bold text-white/80 mb-2.5">New password</label>
                                        <div className="relative">
                                            <HiOutlineLockClosed className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-white/70" />
                                            <input id="reset-new-password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" placeholder="At least 6 characters"
                                                className={inputClass + " pr-14"} />
                                            <AvaraButton
                                                variant="icon-circle"
                                                onClick={() => setShowPassword(!showPassword)}
                                                aria-label={showPassword ? "Hide password" : "Show password"}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2"
                                                icon={showPassword ? <HiOutlineEyeOff className="w-5 h-5" /> : <HiOutlineEye className="w-5 h-5" />}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label htmlFor="reset-confirm-password" className="block text-[14px] font-bold text-white/80 mb-2.5">Confirm password</label>
                                        <div className="relative">
                                            <HiOutlineLockClosed className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-white/70" />
                                            <input id="reset-confirm-password" type={showConfirmPassword ? "text" : "password"} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required autoComplete="new-password" placeholder="Confirm your new password"
                                                className={inputClass + " pr-14"} />
                                            <AvaraButton
                                                variant="icon-circle"
                                                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                                aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2"
                                                icon={showConfirmPassword ? <HiOutlineEyeOff className="w-5 h-5" /> : <HiOutlineEye className="w-5 h-5" />}
                                            />
                                        </div>
                                    </div>
                                    <AvaraButton
                                        type="submit"
                                        variant="spin-border"
                                        loading={loading}
                                        className="mt-1"
                                    >
                                        {loading ? "Resetting password..." : "Reset Password & Sign In"}
                                    </AvaraButton>
                                </form>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </motion.div>
        </main>
    );
}
