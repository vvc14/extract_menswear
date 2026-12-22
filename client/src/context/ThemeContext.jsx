import { createContext, useContext, useState, useEffect } from "react";

const ThemeContext = createContext();

// Light by default. Only a press of the theme button is remembered; the old "extract-theme"
// key was written on every visit (copying the device setting), so it is ignored and cleared.
const CHOICE_KEY = "extract-theme-choice";
const readChoice = () => {
    try {
        localStorage.removeItem("extract-theme");
        return localStorage.getItem(CHOICE_KEY) === "dark";
    } catch {
        return false;
    }
};

export function ThemeProvider({ children }) {
    const [isDark, setIsDark] = useState(readChoice);

    useEffect(() => {
        const root = document.documentElement;
        if (isDark) {
            root.classList.add("dark");
        } else {
            root.classList.remove("dark");
        }
    }, [isDark]);

    const toggleTheme = () => setIsDark((prev) => {
        try { localStorage.setItem(CHOICE_KEY, prev ? "light" : "dark"); } catch { /* private mode: still toggles */ }
        return !prev;
    });

    return (
        <ThemeContext.Provider value={{ isDark, toggleTheme }}>
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    const context = useContext(ThemeContext);
    if (!context) throw new Error("useTheme must be used within ThemeProvider");
    return context;
}
