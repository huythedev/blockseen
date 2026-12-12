import assert from "node:assert/strict";
import test from "node:test";
import worker, { validateTicket } from "../support-worker/src/index.js";

const ORIGIN = "https://huythedev.com";
const good = {
    kind: "Bug",
    platform: "TikTok",
    title: "Seen still sent",
    details: "1. open chat 2. sender sees Seen",
    version: "0.2.0",
    ua: "test",
    turnstileToken: "tok",
};

function makeEnv() {
    const sent = [];
    return {
        sent,
        TO_EMAIL: "contact@huythedev.com",
        FROM_EMAIL: "support@huythedev.com",
        ALLOWED_ORIGINS: "https://huythedev.com,https://www.huythedev.com",
        TURNSTILE_SECRET: "secret",
        EMAIL: { send: async (m) => { sent.push(m); return { messageId: "1" }; } },
    };
}

function post(body, origin = ORIGIN) {
    return new Request("https://support-api.huythedev.com/ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin },
        body: JSON.stringify(body),
    });
}

test("support worker: validates, checks Turnstile and origin, emails only valid tickets", async (t) => {
    const realFetch = globalThis.fetch;
    let captchaOk = true;
    globalThis.fetch = async () => new Response(JSON.stringify({ success: captchaOk }));
    t.after(() => { globalThis.fetch = realFetch; });

    const env = makeEnv();

    const ok = await worker.fetch(post({ ...good, email: "user@example.com" }), env);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("Access-Control-Allow-Origin"), ORIGIN);
    assert.equal(env.sent.length, 1);
    assert.equal(env.sent[0].to, "contact@huythedev.com");
    assert.equal(env.sent[0].replyTo, "user@example.com");
    assert.match(env.sent[0].subject, /^\[BlockSeen\]\[Bug\]\[TikTok\] Seen still sent$/);

    const preflight = await worker.fetch(new Request("https://x/ticket", { method: "OPTIONS", headers: { Origin: ORIGIN } }), env);
    assert.equal(preflight.status, 204);

    assert.equal((await worker.fetch(post(good, "https://evil.example"), env)).status, 403, "foreign origin rejected");
    assert.equal((await worker.fetch(post({ ...good, title: "" }), env)).status, 400, "missing title rejected");
    assert.equal((await worker.fetch(post({ ...good, kind: "Spam" }), env)).status, 400, "unknown kind rejected");
    assert.equal((await worker.fetch(post({ ...good, email: "not an email" }), env)).status, 400, "bad reply email rejected");
    captchaOk = false;
    assert.equal((await worker.fetch(post(good), env)).status, 403, "failed Turnstile rejected");
    assert.equal(env.sent.length, 1, "only the valid ticket was emailed");

    const failing = { ...makeEnv(), EMAIL: { send: async () => { throw Object.assign(new Error("x"), { code: "E_DELIVERY_FAILED" }); } } };
    captchaOk = true;
    assert.equal((await worker.fetch(post(good), failing)).status, 502, "send failure surfaces as 502");
});

test("support worker: validateTicket strips control chars and caps lengths", () => {
    const { ticket } = validateTicket({ ...good, title: "a\u0007b  c", details: "x".repeat(9000) });
    assert.equal(ticket.title, "ab c");
    assert.equal(ticket.details.length, 4000);
});
