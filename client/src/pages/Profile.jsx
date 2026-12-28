import { useState, useEffect, useCallback } from "react";
import { useSelector, useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { loginSuccess } from "../redux/authSlice";
import { showAlert } from "../redux/alertSlice";
import API, { apiErrorMessage } from "../services/api";
import { motion, AnimatePresence } from "framer-motion";
import { 
    HiOutlineUser, HiOutlineMail, HiOutlinePhone, HiOutlineHome, 
    HiOutlineCheckCircle, HiOutlineExclamationCircle, HiOutlinePlus, 
    HiOutlineTrash, HiOutlineCheck, HiOutlinePencil, HiOutlineLockClosed
} from "react-icons/hi";
import { useConfirm } from "../context/ConfirmContext";
import { suppressBackToTop } from "../components/BackToTop";
import usePageTitle from "../hooks/usePageTitle";
import { addressPrints, ADDRESS_LETTERS_MESSAGE } from "../utils/invoiceText";

export default function Profile() {
    usePageTitle("My profile", { noindex: true });
    const user = useSelector((s) => s.auth.user);
    const token = useSelector((s) => s.auth.token);
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const confirm = useConfirm();

    const [name, setName] = useState("");
    const [savedName, setSavedName] = useState("");
    const [password, setPassword] = useState("");
    const [currentPassword, setCurrentPassword] = useState("");
    // false for Google-created accounts that never set a password
    const [passwordSet, setPasswordSet] = useState(true);
    const [addresses, setAddresses] = useState([]);
    
    // Address form state
    const [showForm, setShowForm] = useState(false);
    const [editIndex, setEditIndex] = useState(null); // null if adding new
    const [addressForm, setAddressForm] = useState({
        name: "",
        phone: "",
        street: "",
        city: "",
        state: "",
        pincode: "",
        country: "India",
    });

    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState({ type: "", text: "" });

    useEffect(() => {
        if (!showForm) return;
        return suppressBackToTop();
    }, [showForm]);

    const fetchProfile = useCallback(async (signal) => {
        setLoadError("");
        try {
            const { data } = await API.get("/auth/profile", signal ? { signal } : undefined);
            if (signal?.aborted) return;
            const loadedName = data.name || "";
            setName(loadedName);
            setSavedName(loadedName);
            setAddresses(data.addresses || []);
            setPasswordSet(data.passwordSet !== false);
        } catch (err) {
            if (signal?.aborted || err?.code === "ERR_CANCELED") return;
            console.error("Failed to load profile:", err);
            setLoadError(apiErrorMessage(err, "Failed to load your profile. Check your connection and try again."));
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!token) {
            navigate("/login?redirect=profile");
            return;
        }
        const controller = new AbortController();
        fetchProfile(controller.signal);
        return () => controller.abort();
    }, [token, navigate, fetchProfile]);

    useEffect(() => {
        if (!loadError || !token) return;
        const onOnline = () => { setLoading(true); fetchProfile(); };
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, [loadError, token, fetchProfile]);

    const handleOpenAddForm = () => {
        setEditIndex(null);
        setAddressForm({
            name: savedName || user?.name || "",
            phone: "",
            street: "",
            city: "",
            state: "",
            pincode: "",
            country: "India",
        });
        setShowForm(true);
    };

    const handleOpenEditForm = (index) => {
        setEditIndex(index);
        setAddressForm({ ...addresses[index] });
        setShowForm(true);
    };

    const handleFormSubmit = (e) => {
        e.preventDefault();
        if (saving) return;
        
        // Strict Client Side Validations
        if (!/^[6-9]\d{9}$/.test(addressForm.phone)) {
            dispatch(showAlert({ title: "Validation Error", message: "Phone number must be 10 digits and start with 6, 7, 8 or 9." }));
            return;
        }
        if (!/^[1-9]\d{5}$/.test(addressForm.pincode)) {
            dispatch(showAlert({ title: "Validation Error", message: "Pin code must be 6 digits and cannot start with 0." }));
            return;
        }
        if (!addressPrints(addressForm)) {
            dispatch(showAlert({ title: "Validation Error", message: ADDRESS_LETTERS_MESSAGE }));
            return;
        }

        const prevAddresses = addresses;
        let updated = [...addresses];
        if (editIndex !== null) {
            // Edit existing
            updated[editIndex] = { ...addressForm };
        } else {
            // Add new
            // If this is the first address, make it default
            const isDefault = updated.length === 0;
            updated.push({ ...addressForm, isDefault });
        }

        setAddresses(updated);
        setShowForm(false);
        saveProfileChanges(savedName || name, "", updated, prevAddresses);
    };

    const handleRemoveAddress = async (index) => {
        if (saving) return;
        if (!(await confirm("Are you sure you want to delete this address?"))) return;
        
        const prevAddresses = addresses;
        const updated = addresses.filter((_, i) => i !== index);
        // If we deleted the default address, make the first remaining one default (copy, don't mutate state)
        if (addresses[index]?.isDefault && updated.length > 0) {
            updated[0] = { ...updated[0], isDefault: true };
        }

        setAddresses(updated);
        saveProfileChanges(savedName || name, "", updated, prevAddresses);
    };

    const handleSetDefault = (index) => {
        if (saving) return;
        const prevAddresses = addresses;
        const updated = addresses.map((addr, i) => ({
            ...addr,
            isDefault: i === index,
        }));
        setAddresses(updated);
        saveProfileChanges(savedName || name, "", updated, prevAddresses);
    };

    const handleProfileSubmit = (e) => {
        e.preventDefault();
        if (saving) return;
        saveProfileChanges(name, password, addresses, addresses);
    };

    const saveProfileChanges = async (updatedName, updatedPassword, updatedAddresses, rollbackAddresses) => {
        setMessage({ type: "", text: "" });
        setSaving(true);
        try {
            const payload = {
                name: updatedName,
                addresses: updatedAddresses,
            };
            if (updatedPassword) {
                if (updatedPassword.length < 6) {
                    setMessage({ type: "error", text: "Password must be at least 6 characters." });
                    setSaving(false);
                    return;
                }
                if (passwordSet && !currentPassword) {
                    setMessage({ type: "error", text: "Enter your current password to set a new one." });
                    setSaving(false);
                    return;
                }
                payload.password = updatedPassword;
                payload.currentPassword = currentPassword;
            }

            const { data } = await API.put("/auth/profile", payload);
            // Show exactly what the server saved
            setSavedName(data.name || updatedName);
            setAddresses(data.addresses || []);

            // A password change signs out other sessions and returns a fresh token for this one
            dispatch(loginSuccess({ token: data.token || token, user: { id: data._id, name: data.name, email: data.email, role: data.role } }));
            setMessage({ type: "success", text: updatedPassword ? "Password changed. Other devices have been signed out." : "Profile updated successfully!" });
            if (updatedPassword) setPasswordSet(true);
            setPassword(""); // Clear password fields after successful update
            setCurrentPassword("");
        } catch (err) {
            setMessage({ type: "error", text: apiErrorMessage(err, "Failed to update profile.") });
            // Roll back immediately from local snapshot so offline failures never leave phantom addresses
            if (Array.isArray(rollbackAddresses)) setAddresses(rollbackAddresses);
        } finally {
            setSaving(false);
        }
    };

    const inputClass = "w-full bg-white dark:bg-slate-900 border border-control text-slate-900 dark:text-white text-[16px] sm:text-[15px] px-4 py-3 pl-11 outline-none focus:border-primary dark:focus:border-sign transition-shadow relative focus:z-10";
    const labelClass = "block text-[14px] font-medium text-slate-700 dark:text-slate-300 mb-2";

    if (loading) {
        return (
            <main id="main-content" className="min-h-[70dvh] flex items-center justify-center">
                <div className="w-12 h-12 border border-line border-t-primary rounded-full animate-spin" role="status" aria-label="Loading profile"></div>
            </main>
        );
    }

    if (loadError) {
        return (
            <main id="main-content" className="page-wrap py-24 text-center max-w-lg min-h-[65dvh] flex flex-col items-center justify-center">
                <h1 className="display text-[36px] sm:text-[44px] text-slate-900 dark:text-white mb-3">Could not load profile</h1>
                <p className="text-[16px] text-slate-600 dark:text-slate-400 mb-7 leading-relaxed">{loadError}</p>
                <button
                    type="button"
                    onClick={() => { setLoading(true); fetchProfile(); }}
                    className="btn-primary"
                >
                    Try again
                </button>
            </main>
        );
    }

    return (
        <main id="main-content" className="page-wrap section-py-sm max-w-4xl">
            <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
                {/* Header */}
                <div className="mb-10 text-center md:text-left">
                    <h1 className="display text-[40px] sm:text-[60px] text-slate-900 dark:text-white mb-2">My Profile</h1>
                    <p className="text-[16px] text-slate-500 dark:text-slate-400">Manage your personal info and delivery addresses.</p>
                </div>

                {message.text && (
                    <motion.div
                        initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
                        className={`mb-8 p-4 rounded-xl flex items-center gap-3 border ${
                            message.type === "success"
                                ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                                : "bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-400"
                        }`}
                    >
                        {message.type === "success" ? (
                            <HiOutlineCheckCircle className="w-5 h-5 shrink-0" />
                        ) : (
                            <HiOutlineExclamationCircle className="w-5 h-5 shrink-0" />
                        )}
                        <span className="text-[15px] font-semibold">{message.text}</span>
                    </motion.div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                    {/* Left Column: Personal Info Card */}
                    <div className="lg:col-span-1">
                        <div className="bg-white dark:bg-slate-900 p-6">
                            <form onSubmit={handleProfileSubmit}>
                                <div className="flex flex-col items-center text-center mb-6">
                                    <div className="w-20 h-20 rounded-full flex items-center justify-center text-[28px] font-medium text-white mb-4"
                                        style={{ background: "var(--blue)" }}>
                                        {name?.charAt(0).toUpperCase() || "U"}
                                    </div>
                                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">{name}</h2>
                                    <p className="text-sm text-slate-400 truncate max-w-full mb-4">{user?.email}</p>
                                </div>

                                <div className="space-y-4">
                                    <div>
                                        <label htmlFor="profile-name" className={labelClass}>Full Name</label>
                                        <div className="relative">
                                            <HiOutlineUser className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 z-20 w-4.5 h-4.5 text-slate-400" aria-hidden="true" />
                                            <input
                                                id="profile-name"
                                                type="text"
                                                autoComplete="name"
                                                value={name}
                                                onChange={(e) => setName(e.target.value)}
                                                required
                                                placeholder="Your full name"
                                                className={inputClass}
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <label htmlFor="profile-email" className={labelClass}>Email Address</label>
                                        <div className="relative">
                                            <HiOutlineMail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 z-20 w-4.5 h-4.5 text-slate-400" aria-hidden="true" />
                                            <input
                                                id="profile-email"
                                                type="email"
                                                value={user?.email || ""}
                                                disabled
                                                className="w-full bg-slate-100 dark:bg-slate-900/50 border border-control text-slate-400 text-[16px] sm:text-[15px] rounded-xl px-4 py-3 pl-11 cursor-not-allowed"
                                            />
                                        </div>
                                    </div>

                                    {passwordSet && password && (
                                        <div>
                                            <label htmlFor="profile-current-password" className={labelClass}>Current password</label>
                                            <div className="relative">
                                                <HiOutlineLockClosed className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 z-20 w-4.5 h-4.5 text-slate-400" aria-hidden="true" />
                                                <input
                                                    id="profile-current-password"
                                                    type="password"
                                                    value={currentPassword}
                                                    onChange={(e) => setCurrentPassword(e.target.value)}
                                                    placeholder="Required to change your password"
                                                    autoComplete="current-password"
                                                    className={inputClass}
                                                />
                                            </div>
                                        </div>
                                    )}
                                    <div>
                                        <label htmlFor="profile-new-password" className={labelClass}>{passwordSet ? "New password (leave blank to keep unchanged)" : "Set a password (optional)"}</label>
                                        <div className="relative">
                                            <HiOutlineLockClosed className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 z-20 w-4.5 h-4.5 text-slate-400" aria-hidden="true" />
                                            <input
                                                id="profile-new-password"
                                                type="password"
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                                placeholder="Set or change password"
                                                autoComplete="new-password"
                                                className={inputClass}
                                            />
                                        </div>
                                    </div>
                                </div>

                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="btn-primary w-full mt-6 py-3 rounded-xl text-[14px] font-bold cursor-pointer"
                                >
                                    {saving ? "Saving..." : "Update Profile"}
                                </button>
                            </form>
                        </div>
                    </div>

                    {/* Right Column: Manage Addresses */}
                    <div className="lg:col-span-2 space-y-6">
                        {/* Address Form Toggle (Add/Edit) */}
                        <AnimatePresence mode="wait">
                            {showForm && (
                                <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: "auto" }}
                                    exit={{ opacity: 0, height: 0 }}
                                    className="bg-white dark:bg-slate-900 p-5 sm:p-6 overflow-hidden"
                                >
                                    <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-6 flex items-center gap-2.5">
                                        <HiOutlineHome className="w-5 h-5 text-primary dark:text-gold" aria-hidden="true" /> 
                                        {editIndex !== null ? "Edit Address" : "Add New Address"}
                                    </h2>

                                    <form onSubmit={handleFormSubmit} className="space-y-4">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <label htmlFor="profile-addr-name" className={labelClass}>Recipient Name</label>
                                                <input 
                                                    id="profile-addr-name"
                                                    type="text"
                                                    autoComplete="name"
                                                    value={addressForm.name} 
                                                    onChange={(e) => setAddressForm({...addressForm, name: e.target.value})}
                                                    placeholder="Full Name"
                                                    required
                                                    className={inputClass.replace(" pl-11", "")}
                                                />
                                            </div>
                                            <div>
                                                <label htmlFor="profile-addr-phone" className={labelClass}>Phone Number</label>
                                                <input 
                                                    id="profile-addr-phone"
                                                    type="tel"
                                                    autoComplete="tel-national"
                                                    inputMode="numeric"
                                                    value={addressForm.phone} 
                                                    onChange={(e) => setAddressForm({...addressForm, phone: e.target.value})}
                                                    placeholder="10-digit number"
                                                    required
                                                    className={inputClass.replace(" pl-11", "")}
                                                />
                                                <p className="text-[14px] text-slate-400 mt-1">10 digits, starting with 6, 7, 8 or 9.</p>
                                            </div>
                                        </div>

                                        <div>
                                            <label htmlFor="profile-addr-street" className={labelClass}>Street Address</label>
                                            <input 
                                                id="profile-addr-street"
                                                type="text"
                                                autoComplete="street-address"
                                                value={addressForm.street} 
                                                onChange={(e) => setAddressForm({...addressForm, street: e.target.value})}
                                                placeholder="Flat/House No., Street, Area"
                                                required
                                                className={inputClass.replace(" pl-11", "")}
                                            />
                                        </div>

                                        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-4 gap-4">
                                            <div>
                                                <label htmlFor="profile-addr-city" className={labelClass}>City</label>
                                                <input 
                                                    id="profile-addr-city"
                                                    type="text"
                                                    autoComplete="address-level2"
                                                    value={addressForm.city} 
                                                    onChange={(e) => setAddressForm({...addressForm, city: e.target.value})}
                                                    placeholder="City"
                                                    required
                                                    className={inputClass.replace(" pl-11", "")}
                                                />
                                            </div>
                                            <div>
                                                <label htmlFor="profile-addr-state" className={labelClass}>State</label>
                                                <input 
                                                    id="profile-addr-state"
                                                    type="text"
                                                    autoComplete="address-level1"
                                                    value={addressForm.state} 
                                                    onChange={(e) => setAddressForm({...addressForm, state: e.target.value})}
                                                    placeholder="State"
                                                    required
                                                    className={inputClass.replace(" pl-11", "")}
                                                />
                                            </div>
                                            <div>
                                                <label htmlFor="profile-addr-pincode" className={labelClass}>Pincode</label>
                                                <input 
                                                    id="profile-addr-pincode"
                                                    type="text"
                                                    autoComplete="postal-code"
                                                    inputMode="numeric"
                                                    value={addressForm.pincode} 
                                                    onChange={(e) => setAddressForm({...addressForm, pincode: e.target.value})}
                                                    placeholder="Pincode"
                                                    required
                                                    className={inputClass.replace(" pl-11", "")}
                                                />
                                                <p className="text-[14px] text-slate-400 mt-1">6 digits numeric.</p>
                                            </div>
                                            <div>
                                                <label htmlFor="profile-addr-country" className={labelClass}>Country</label>
                                                <input 
                                                    id="profile-addr-country"
                                                    type="text"
                                                    autoComplete="country-name"
                                                    value={addressForm.country} 
                                                    onChange={(e) => setAddressForm({...addressForm, country: e.target.value})}
                                                    placeholder="Country"
                                                    required
                                                    className={inputClass.replace(" pl-11", "")}
                                                />
                                            </div>
                                        </div>

                                        <div className="flex justify-end gap-3 pt-2">
                                            <button 
                                                type="button" 
                                                onClick={() => setShowForm(false)}
                                                className="min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-bold border border-line text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 cursor-pointer"
                                            >
                                                Cancel
                                            </button>
                                            <button 
                                                type="submit" 
                                                disabled={saving}
                                                className="btn-primary min-h-[44px] px-6 py-2.5 rounded-xl text-sm font-bold cursor-pointer disabled:opacity-50"
                                            >
                                                {saving ? "Saving..." : "Save Address"}
                                            </button>
                                        </div>
                                    </form>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* Saved Addresses list */}
                        <div className="bg-white dark:bg-slate-950 border border-line rounded-2xl p-5 sm:p-8 shadow-sm">
                            <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                                <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
                                    <HiOutlineHome className="w-5.5 h-5.5 text-primary dark:text-gold" aria-hidden="true" /> Delivery Addresses
                                </h2>
                                {!showForm && (
                                    <button 
                                        type="button"
                                        onClick={handleOpenAddForm}
                                        className="min-h-[44px] text-sm font-bold text-primary dark:text-gold hover:opacity-85 flex items-center gap-1.5 cursor-pointer bg-primary/5 dark:bg-gold/5 px-3.5 py-2 rounded-lg border border-primary/10 dark:border-gold/10"
                                    >
                                        <HiOutlinePlus className="w-4 h-4" aria-hidden="true" /> Add Address
                                    </button>
                                )}
                            </div>

                            {addresses.length === 0 ? (
                                <div className="text-center py-10 border border-line rounded-xl">
                                    <HiOutlineHome className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
                                    <p className="text-sm text-slate-500 dark:text-slate-400">No saved addresses yet.</p>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {addresses.map((addr, idx) => (
                                        <div 
                                            key={idx} 
                                            className={`p-5 rounded-xl border transition-all ${
                                                addr.isDefault 
                                                    ? "border-primary dark:border-gold bg-primary/5 dark:bg-gold/5" 
                                                    : "border-line  hover:bg-slate-50/50 dark:hover:bg-slate-900/50"
                                            }`}
                                        >
                                            <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                                                <div className="space-y-1 text-left">
                                                    <div className="flex items-center gap-2.5 flex-wrap">
                                                        <span className="font-bold text-slate-800 dark:text-white text-[15px]">{addr.name}</span>
                                                        {addr.isDefault && (
                                                            <span className="bg-primary dark:bg-gold text-white dark:text-slate-900 text-[14px] font-medium px-2 py-0.5 rounded-full uppercase tracking-wider">
                                                                Default
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-slate-500 dark:text-slate-400 text-[14px] leading-relaxed">
                                                        {addr.street}<br />
                                                        {addr.city}, {addr.state} - {addr.pincode}<br />
                                                        {addr.country}
                                                    </p>
                                                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 text-[14px] pt-1.5">
                                                        <HiOutlinePhone className="w-4 h-4" />
                                                        <span>{addr.phone}</span>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-1.5 self-stretch sm:self-auto justify-end">
                                                    {!addr.isDefault && (
                                                        <button
                                                            type="button"
                                                            disabled={saving}
                                                            onClick={() => handleSetDefault(idx)}
                                                            aria-label={`Set ${addr.name}'s address as default`}
                                                            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-primary dark:hover:text-gold hover:bg-primary/5 rounded-lg transition-all cursor-pointer disabled:opacity-40"
                                                            title="Set as Default"
                                                        >
                                                            <HiOutlineCheck className="w-4.5 h-4.5" aria-hidden="true" />
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        disabled={saving}
                                                        onClick={() => handleOpenEditForm(idx)}
                                                        aria-label={`Edit ${addr.name}'s address`}
                                                        className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-all cursor-pointer disabled:opacity-40"
                                                        title="Edit Address"
                                                    >
                                                        <HiOutlinePencil className="w-4.5 h-4.5" aria-hidden="true" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={saving}
                                                        onClick={() => handleRemoveAddress(idx)}
                                                        aria-label={`Delete ${addr.name}'s address`}
                                                        className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-500 hover:bg-rose-500/10 rounded-lg transition-all cursor-pointer disabled:opacity-40"
                                                        title="Delete Address"
                                                    >
                                                        <HiOutlineTrash className="w-4.5 h-4.5" aria-hidden="true" />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </motion.div>
        </main>
    );
}
