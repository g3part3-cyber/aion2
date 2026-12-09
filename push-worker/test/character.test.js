import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const origin = "https://app.example";
const env = { ALLOWED_ORIGIN: origin };
const request = (path) => new Request(`https://worker.example${path}`, { headers: { Origin: origin } });

test("공식 검색 결과와 페이지 정보를 전달한다", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
        assert.equal(url.origin, "https://api-search.plaync.com");
        assert.equal(url.searchParams.get("keyword"), "테스트");
        assert.equal(url.searchParams.get("page"), "2");
        assert.equal(url.searchParams.get("serverId"), "1015");
        return Response.json({ list: [{ name: "<strong>테스트</strong>", serverId: 1015 }], pagination: { endPage: 3 } });
    };
    try {
        const response = await worker.fetch(request("/characters/search?name=%ED%85%8C%EC%8A%A4%ED%8A%B8&serverId=1015&page=2"), env);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("access-control-allow-origin"), origin);
        assert.deepEqual(await response.json(), {
            list: [{ name: "<strong>테스트</strong>", serverId: 1015 }], endPage: 3,
        });
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("인코딩된 ID로 공식 상세 정보를 조회한다", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
        assert.equal(url.origin, "https://aion2.plaync.com");
        assert.equal(url.searchParams.get("characterId"), "abc_123=");
        assert.equal(url.searchParams.get("serverId"), "1015");
        return Response.json({
            profile: { characterName: "테스트", serverName: "카사카", raceName: "천족", className: "검성", characterLevel: 50, combatPower: 12345 },
            stat: { statList: [{ type: "ItemLevel", value: 5800 }] },
        });
    };
    try {
        const response = await worker.fetch(request("/characters/info?serverId=1015&characterId=abc_123%253D"), env);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), {
            name: "테스트", server: "카사카", race: "천족", className: "검성",
            level: 50, combatPower: 12345, itemLevel: 5800,
        });
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("잘못된 입력과 공식 API 오류를 성공으로 처리하지 않는다", async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
        calls++;
        return new Response(null, { status: 503 });
    };
    try {
        assert.equal((await worker.fetch(request("/characters/search?name=&page=1"), env)).status, 400);
        assert.equal((await worker.fetch(request("/characters/search?name=test&serverId=invalid"), env)).status, 400);
        assert.equal((await worker.fetch(request("/characters/info?serverId=1015&characterId=%2Fetc"), env)).status, 400);
        assert.equal(calls, 0);
        assert.equal((await worker.fetch(request("/characters/search?name=test"), env)).status, 502);
        assert.equal((await worker.fetch(new Request("https://worker.example/characters/search?name=test"), env)).status, 403);
    } finally {
        globalThis.fetch = originalFetch;
    }
});
