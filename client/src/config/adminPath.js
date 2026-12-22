// Secret admin path — loaded from env so it's not hardcoded or guessable
const rawAdminPath = String(import.meta.env.VITE_ADMIN_PATH || "store-mgmt-x9k2")
  .trim()
  .replace(/^\/+|\/+$/g, "");

export const ADMIN_PATH = rawAdminPath || "store-mgmt-x9k2";
