import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, generateKeyPairSync, randomBytes } from "node:crypto";
import worker from "../src/index.js";

test("5분 간격 실행에서 선택한 일정의 도착한 알림만 보내고 중복을 막는다", async () => {
    const now = Date.parse("2026-11-06T00:05:49Z");
    const occurrence = (id, offset) => ({
        occurrenceId: id,
        definitionId: "boss",
        name: id,
        startAt: now + offset,
    });
    const schedule = { occurrences: [
        occurrence("due", 0),
        occurrence("late", -6 * 60_000),
        occurrence("too-late", -7 * 60_000),
        occurrence("future", 6 * 60_000),
        occurrence("unselected", 0),
    ] };
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    const subscription = {
        endpoint: "https://push.example.test/endpoint",
        keys: {
            p256dh: ecdh.getPublicKey().toString("base64url"),
            auth: randomBytes(16).toString("base64url"),
        },
    };
    const jwk = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
        .privateKey.export({ format: "jwk" });
    const publicKey = Buffer.concat([
        Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url"),
    ]).toString("base64url");
    const data = new Map([
        ["schedule:data", JSON.stringify(schedule)],
        ["schedule:fetched-at", String(now)],
        ["sub:test", JSON.stringify({ subscription, occurrenceIds: ["due", "late", "too-late", "future"] })],
    ]);
    const env = {
        VAPID_PUBLIC_KEY: publicKey,
        VAPID_PRIVATE_KEY: jwk.d,
        VAPID_SUBJECT: "mailto:test@example.com",
        PUSH_DATA: {
            async get(key, type) {
                const value = data.get(key);
                return value && type === "json" ? JSON.parse(value) : value ?? null;
            },
            async put(key, value) { data.set(key, value); },
            async delete(key) { data.delete(key); },
            async list() { return { keys: [{ name: "sub:test" }], list_complete: true }; },
        },
    };
    const originalNow = Date.now;
    const originalFetch = globalThis.fetch;
    let sent = 0;
    Date.now = () => now;
    globalThis.fetch = async () => { sent++; return new Response(null, { status: 201 }); };
    try {
        const run = async () => {
            let task;
            worker.scheduled({}, env, { waitUntil(promise) { task = promise; } });
            await task;
        };
        await run();
        assert.equal(sent, 3);
        assert.equal([...data.keys()].filter((key) => key.startsWith("fired:")).length, 3);
        await run();
        assert.equal(sent, 3);
    } finally {
        Date.now = originalNow;
        globalThis.fetch = originalFetch;
    }
});
