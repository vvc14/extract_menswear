import jwt from "jsonwebtoken";

// Every token type gets its own audience so one kind can never be replayed as another
// (e.g. an OTP proof token used as a login session).
const AUD = {
    user: "extract:user",
    signup: "extract:otp-signup",
    reset: "extract:otp-reset",
};

export const signUserToken = (user) =>
    jwt.sign(
        { id: String(user._id), email: user.email, role: user.role, type: "user", tv: user.tokenVersion || 0 },
        process.env.JWT_SECRET,
        { algorithm: "HS256", expiresIn: user.role === "admin" ? "12h" : "7d", audience: AUD.user } // admin rights: a short session
    );

// `tv` binds a reset token to the account's token version, making it single-use
// (a successful reset increments tokenVersion).
export const signOtpToken = (email, purpose, tv = 0) =>
    jwt.sign({ email, purpose, tv }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "15m", audience: AUD[purpose] });

export const verifyOtpToken = (token, email, purpose, tv = 0) => {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"], audience: AUD[purpose] });
    return decoded.purpose === purpose && decoded.email === email && (decoded.tv || 0) === (tv || 0);
};

// Verify a session token. Returns the decoded payload or throws.
export const verifySessionToken = (token) =>
    jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"], audience: AUD.user });
