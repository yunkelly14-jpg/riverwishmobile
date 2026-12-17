const MAX = 50;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/wishes") {
      if (request.method === "GET") {
        const { results } = await env.DB.prepare(
          "SELECT id, text, ratio, glow_dur AS glowDur FROM wishes ORDER BY created_at DESC LIMIT 300"
        ).all();
        return json(results.reverse());
      }

      if (request.method === "POST") {
        let body;
        try {
          body = await request.json();
        } catch {
          return json({ error: "bad json" }, 400);
        }
        const text = Array.from(String(body.text ?? "").trim()).slice(0, MAX).join("");
        if (!text) return json({ error: "empty" }, 400);

        const item = {
          id: crypto.randomUUID(),
          text,
          ratio: 0.04 + Math.random() * 0.018,
          glowDur: 1.8 + Math.random() * 1.2,
        };
        await env.DB.prepare(
          "INSERT INTO wishes (id, text, ratio, glow_dur, created_at) VALUES (?, ?, ?, ?, ?)"
        )
          .bind(item.id, item.text, item.ratio, item.glowDur, Date.now())
          .run();
        return json(item, 201);
      }

      return json({ error: "method not allowed" }, 405);
    }

    // 그 밖의 주소는 원래 사이트 파일을 보여줍니다
    return env.ASSETS.fetch(request);
  },
};
