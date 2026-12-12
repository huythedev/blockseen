/**
 * BlockSeen support ticket API (Cloudflare Worker).
 * POST /ticket from https://huythedev.com/blockseen/support.html
 * -> verifies Cloudflare Turnstile -> emails the ticket to TO_EMAIL via the send_email binding.
 * Nothing is stored. No GitHub token here on purpose: public issues stay user-created.
 */

const KINDS = ["Bug", "Feature request", "Question"];
const PLATFORMS = ["Messenger", "Facebook", "Instagram", "TikTok", "Other"];
const LIMITS = { title: 120, details: 4000, diag: 2000, email: 254, ua: 400 };
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

function cors(env, origin) {
    const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim());
    return {
        "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : allowed[0] || "",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
    };
}

function json(body, status, headers) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...headers, "Content-Type": "application/json" },
    });
}

function clean(value, max) {
    // Strip control chars except newline/tab; cap length.
    return String(value ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max);
}

export function validateTicket(input) {
    const t = {
        kind: clean(input?.kind, 40),
        platform: clean(input?.platform, 40),
        title: clean(input?.title, LIMITS.title).replace(/\s+/g, " "),
        details: clean(input?.details, LIMITS.details),
        diag: clean(input?.diag, LIMITS.diag),
        email: clean(input?.email, LIMITS.email),
        version: clean(input?.version, 20),
        ua: clean(input?.ua, LIMITS.ua),
    };
    if (!KINDS.includes(t.kind)) return { error: "kind" };
    if (!PLATFORMS.includes(t.platform)) return { error: "platform" };
    if (t.title.length < 3) return { error: "title" };
    if (t.details.length < 3) return { error: "details" };
    if (t.email && !EMAIL_RE.test(t.email)) return { error: "email" };
    return { ticket: t };
}

async function verifyTurnstile(env, token, ip) {
    if (!token) return false;
    const form = new FormData();
    form.append("secret", env.TURNSTILE_SECRET);
    form.append("response", token);
    if (ip) form.append("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body: form,
    });
    const data = await res.json().catch(() => ({}));
    return data.success === true;
}

export default {
    async fetch(request, env) {
        const origin = request.headers.get("Origin") || "";
        const headers = cors(env, origin);
        const url = new URL(request.url);

        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
        if (url.pathname !== "/ticket" || request.method !== "POST") {
            return json({ ok: false, error: "not_found" }, 404, headers);
        }
        if (!headers["Access-Control-Allow-Origin"] || headers["Access-Control-Allow-Origin"] !== origin) {
            return json({ ok: false, error: "origin" }, 403, headers);
        }
        if (Number(request.headers.get("Content-Length") || 0) > 16384) {
            return json({ ok: false, error: "too_large" }, 413, headers);
        }

        let input;
        try {
            input = await request.json();
        } catch (_err) {
            return json({ ok: false, error: "bad_json" }, 400, headers);
        }

        const human = await verifyTurnstile(env, input?.turnstileToken, request.headers.get("CF-Connecting-IP"));
        if (!human) return json({ ok: false, error: "captcha" }, 403, headers);

        const { ticket, error } = validateTicket(input);
        if (error) return json({ ok: false, error }, 400, headers);

        const text = [
            `Type: ${ticket.kind}`,
            `Platform: ${ticket.platform}`,
            `BlockSeen: v${ticket.version || "?"}`,
            `Browser: ${ticket.ua || "?"}`,
            `Reply to: ${ticket.email || "(not given)"}`,
            "",
            ticket.details,
            ticket.diag ? `\n--- Diagnostics ---\n${ticket.diag}` : "",
        ].join("\n");

        try {
            await env.EMAIL.send({
                to: env.TO_EMAIL,
                from: { email: env.FROM_EMAIL, name: "BlockSeen Support" },
                ...(ticket.email ? { replyTo: ticket.email } : {}),
                subject: `[BlockSeen][${ticket.kind}][${ticket.platform}] ${ticket.title}`,
                text,
            });
        } catch (err) {
            console.error("send failed", err?.code || err?.message);
            return json({ ok: false, error: "send_failed" }, 502, headers);
        }
        return json({ ok: true }, 200, headers);
    },
};
