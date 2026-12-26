/*
Copyright 2026 Abu Sufyan

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type CSSProperties, type JSX, useEffect, useRef, useState } from "react";

import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, RecaptchaVerifier, signInWithPhoneNumber } from "firebase/auth";

import { type IMatrixClientCreds } from "../../../utils/createMatrixClient";

/**
 * Sufyan Chat phone-number login (WhatsApp flow order, Element X visual style).
 * Screen 1: welcome. Screen 2: phone number. Screen 3: OTP code (Firebase).
 * After Firebase verifies the number, a Matrix account is created/restored on
 * the configured homeserver with generated credentials stored on this device.
 */

const FIREBASE_CONFIG = {
    apiKey: "AIzaSyD7mqmWeI5QDmMft1avR7kgiwEoddhN2JU",
    authDomain: "sufyan-chat-c523d.firebaseapp.com",
    projectId: "sufyan-chat-c523d",
    appId: "1:310267765121:web:6ab12db0c235290266c880",
};

interface IProps {
    hsUrl: string;
    isUrl?: string;
    onLoggedIn(data: IMatrixClientCreds): void;
}

type Step = "welcome" | "number" | "otp";

const page: CSSProperties = {
    minHeight: "100dvh",
    width: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: "48px 28px 36px",
    boxSizing: "border-box",
    color: "#ffffff",
    fontFamily: "Inter, -apple-system, 'Segoe UI', Roboto, sans-serif",
    textAlign: "center",
    background:
        "radial-gradient(ellipse 90% 55% at 8% 38%, rgba(0,150,150,0.85) 0%, rgba(0,110,120,0.45) 42%, rgba(0,0,0,0) 72%)," +
        "radial-gradient(ellipse 90% 60% at 96% 30%, rgba(0,70,180,0.9) 0%, rgba(0,50,140,0.45) 45%, rgba(0,0,0,0) 75%)," +
        "linear-gradient(180deg, #04121f 0%, #06283d 26%, #041a26 52%, #000000 82%)",
};

const tile: CSSProperties = {
    width: 248,
    height: 248,
    maxWidth: "62vw",
    aspectRatio: "1",
    borderRadius: 56,
    border: "1px solid rgba(255,255,255,0.55)",
    background: "linear-gradient(145deg, rgba(120,180,220,0.32), rgba(40,90,140,0.28))",
    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35), 0 24px 60px rgba(0,0,0,0.45)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 44,
};

const logoCircle: CSSProperties = {
    width: 172,
    height: 172,
    maxWidth: "44vw",
    aspectRatio: "1",
    borderRadius: "50%",
    background: "radial-gradient(circle at 35% 30%, #2fe0b0 0%, #0dbd8f 55%, #079b78 100%)",
    boxShadow: "0 14px 34px rgba(0,0,0,0.4), inset 0 -6px 14px rgba(0,0,0,0.18)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "#ffffff",
    fontSize: 96,
    fontWeight: 800,
    lineHeight: 1,
};

const heading: CSSProperties = { fontSize: 40, fontWeight: 800, letterSpacing: -0.5, margin: "0 0 14px" };
const subtext: CSSProperties = { fontSize: 19, lineHeight: 1.45, color: "rgba(255,255,255,0.92)", margin: "0 0 52px", maxWidth: 520 };
const pill: CSSProperties = {
    width: "min(560px, 100%)",
    padding: "19px 24px",
    borderRadius: 999,
    border: "none",
    background: "#eef1f6",
    color: "#10141c",
    fontSize: 19,
    fontWeight: 600,
    cursor: "pointer",
    marginBottom: 18,
};
const linkBtn: CSSProperties = {
    background: "none",
    border: "none",
    color: "#ffffff",
    fontSize: 19,
    fontWeight: 600,
    cursor: "pointer",
    marginTop: 22,
};
const version: CSSProperties = { marginTop: 64, fontSize: 15, color: "rgba(255,255,255,0.55)" };
const field: CSSProperties = {
    width: "min(560px, 100%)",
    display: "flex",
    gap: 12,
    marginBottom: 18,
};
const input: CSSProperties = {
    flex: 1,
    minWidth: 0,
    padding: "18px 20px",
    borderRadius: 18,
    border: "1px solid rgba(255,255,255,0.4)",
    background: "rgba(10,30,45,0.55)",
    color: "#ffffff",
    fontSize: 19,
    outline: "none",
    boxSizing: "border-box",
};
const errorBox: CSSProperties = {
    width: "min(560px, 100%)",
    color: "#ffb4b4",
    fontSize: 15,
    lineHeight: 1.5,
    marginBottom: 16,
};

async function sha256Hex(text: string): Promise<string> {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function PhoneLogin({ hsUrl, isUrl, onLoggedIn }: IProps): JSX.Element {
    const [step, setStep] = useState<Step>("welcome");
    const [mode, setMode] = useState<"signin" | "create">("signin");
    const [phone, setPhone] = useState("");
    const [code, setCode] = useState(["", "", "", "", "", ""]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [resendIn, setResendIn] = useState(0);
    const confirmationRef = useRef<{ confirm(code: string): Promise<unknown> } | null>(null);
    const codeRefs = useRef<Array<HTMLInputElement | null>>([]);

    useEffect(() => {
        if (resendIn <= 0) return;
        const t = setTimeout(() => setResendIn(resendIn - 1), 1000);
        return () => clearTimeout(t);
    }, [resendIn]);

    const fullNumber = (): string => "+92" + phone.replace(/\D/g, "").replace(/^0/, "");

    const sendCode = async (): Promise<void> => {
        setError("");
        if (phone.replace(/\D/g, "").replace(/^0/, "").length < 10) {
            setError("Sahi mobile number likhein, maslan 0327 6354377.");
            return;
        }
        setBusy(true);
        try {
            const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
            const auth = getAuth(app);
            const verifier = new RecaptchaVerifier(auth, "sufyan-recaptcha", { size: "invisible" });
            confirmationRef.current = await signInWithPhoneNumber(auth, fullNumber(), verifier);
            setStep("otp");
            setResendIn(30);
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            setError(
                "Code nahi bheja ja saka (" + msg + "). Agar domain allow nahi hai to Firebase Console mein " +
                    window.location.hostname +
                    " ko Authorized domains mein add karein.",
            );
        } finally {
            setBusy(false);
        }
    };

    const matrixLoginOrRegister = async (): Promise<void> => {
        const hash = await sha256Hex(fullNumber());
        const username = "sc_" + hash.slice(0, 16);
        const storageKey = "sufyan_chat_creds_" + hash.slice(0, 16);
        let password = localStorage.getItem(storageKey);
        const login = async (pw: string): Promise<Response> =>
            fetch(hsUrl + "/_matrix/client/v3/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: "m.login.password",
                    identifier: { type: "m.id.user", user: username },
                    password: pw,
                    initial_device_display_name: "Sufyan Chat",
                }),
            });
        if (password) {
            const res = await login(password);
            const data = await res.json();
            if (res.ok) {
                onLoggedIn({ homeserverUrl: hsUrl, identityServerUrl: isUrl, userId: data.user_id, deviceId: data.device_id, accessToken: data.access_token, freshLogin: true });
                return;
            }
            throw new Error("Purana account login nahi hua. Dobara koshish karein.");
        }
        password = crypto.randomUUID() + crypto.randomUUID();
        const reg = await fetch(hsUrl + "/_matrix/client/v3/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password, auth: { type: "m.login.dummy" }, initial_device_display_name: "Sufyan Chat" }),
        });
        const regData = await reg.json();
        if (!reg.ok) {
            if (regData.errcode === "M_USER_IN_USE") {
                throw new Error("Ye number pehle se registered hai lekin is device par us ki chabi nahi. Purane device se login karein.");
            }
            throw new Error(
                "Matrix account nahi bana (" + (regData.error || reg.status) + "). Homeserver captcha/email mang sakta hai — apna server lagne par ye rukawat khatam ho jayegi.",
            );
        }
        localStorage.setItem(storageKey, password);
        onLoggedIn({ homeserverUrl: hsUrl, identityServerUrl: isUrl, userId: regData.user_id, deviceId: regData.device_id, accessToken: regData.access_token, freshLogin: true });
    };

    const verify = async (): Promise<void> => {
        const otp = code.join("");
        if (otp.length < 6) return;
        setBusy(true);
        setError("");
        try {
            if (!confirmationRef.current) throw new Error("Pehle code mangwayein.");
            await confirmationRef.current.confirm(otp);
            await matrixLoginOrRegister();
        } catch (e) {
            setError(e instanceof Error ? e.message : "Code galat hai, dobara likhein.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <div style={page}>
            <div id="sufyan-recaptcha" />
            {step === "welcome" && (
                <>
                    <div style={tile}>
                        <div style={logoCircle}>S</div>
                    </div>
                    <h1 style={heading}>Welcome to Sufyan Chat</h1>
                    <p style={subtext}>
                        Fast, secure messaging for you and your friends.
                        <br />
                        Read our Privacy Policy. Tap Agree and continue to accept the Terms of Service.
                    </p>
                    <button
                        style={pill}
                        onClick={() => {
                            setMode("signin");
                            setStep("number");
                        }}
                    >
                        📱&nbsp; Sign in with phone number
                    </button>
                    <button
                        style={linkBtn}
                        onClick={() => {
                            setMode("create");
                            setStep("number");
                        }}
                    >
                        Create account
                    </button>
                    <div style={version}>Version 1.0 · by Sufyan</div>
                </>
            )}

            {step === "number" && (
                <>
                    <div style={{ ...tile, width: 168, height: 168, borderRadius: 42, marginBottom: 36 }}>
                        <div style={{ ...logoCircle, width: 116, height: 116, fontSize: 64 }}>S</div>
                    </div>
                    <h1 style={heading}>Enter your phone number</h1>
                    <p style={subtext}>
                        {mode === "create" ? "Create your account with your mobile number." : "Sign in with your mobile number."}{" "}
                        We will send a 6-digit code by SMS.
                    </p>
                    {error && <div style={errorBox}>{error}</div>}
                    <div style={field}>
                        <div style={{ ...input, flex: "0 0 128px", textAlign: "center" }}>🇵🇰 +92</div>
                        <input
                            style={input}
                            inputMode="tel"
                            placeholder="327 6354377"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && void sendCode()}
                        />
                    </div>
                    <button style={{ ...pill, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void sendCode()}>
                        {busy ? "Code bhej rahe hain…" : "Agree and continue"}
                    </button>
                    <button style={linkBtn} onClick={() => setStep("welcome")}>
                        Back
                    </button>
                    <div style={version}>Version 1.0 · by Sufyan</div>
                </>
            )}

            {step === "otp" && (
                <>
                    <div style={{ ...tile, width: 168, height: 168, borderRadius: 42, marginBottom: 36 }}>
                        <div style={{ ...logoCircle, width: 116, height: 116, fontSize: 64 }}>S</div>
                    </div>
                    <h1 style={heading}>Enter verification code</h1>
                    <p style={subtext}>Code sent to {fullNumber()}. Enter the 6-digit code.</p>
                    {error && <div style={errorBox}>{error}</div>}
                    <div style={{ display: "flex", gap: 10, marginBottom: 26 }}>
                        {code.map((digit, i) => (
                            <input
                                key={i}
                                ref={(el) => {
                                    codeRefs.current[i] = el;
                                }}
                                style={{ ...input, flex: "0 0 54px", width: 54, textAlign: "center", fontSize: 26, padding: "16px 0" }}
                                inputMode="numeric"
                                maxLength={1}
                                value={digit}
                                onChange={(e) => {
                                    const v = e.target.value.replace(/\D/g, "").slice(-1);
                                    const next = [...code];
                                    next[i] = v;
                                    setCode(next);
                                    if (v && i < 5) codeRefs.current[i + 1]?.focus();
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === "Backspace" && !code[i] && i > 0) codeRefs.current[i - 1]?.focus();
                                    if (e.key === "Enter") void verify();
                                }}
                            />
                        ))}
                    </div>
                    <button style={{ ...pill, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void verify()}>
                        {busy ? "Check kar rahe hain…" : "Verify"}
                    </button>
                    <button
                        style={{ ...linkBtn, opacity: resendIn > 0 ? 0.55 : 1 }}
                        disabled={resendIn > 0 || busy}
                        onClick={() => void sendCode()}
                    >
                        {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
                    </button>
                    <div style={version}>Version 1.0 · by Sufyan</div>
                </>
            )}
        </div>
    );
}
