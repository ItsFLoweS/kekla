export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const rawUser = (url.searchParams.get("user") || "paaek").replace(/^@/, "").trim();

    if (!/^[a-zA-Z0-9_]{3,32}$/.test(rawUser)) {
      return new Response("Invalid Telegram username", {
        status: 400,
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    // Используем встроенный Edge Cache (работает бесплатно, без R2 и без привязки карты)
    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: "GET" });
    const cached = await cache.match(cacheKey);
    if (cached) {
      return cached;
    }

    let ogImageUrl = null;
    try {
      const tgResp = await fetch(`https://t.me/${rawUser}`, {
        headers: { "User-Agent": "TelegramBot (like TwitterBot)" },
      });
      if (tgResp.ok) {
        const html = await tgResp.text();
        const match = html.match(
          /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
        );
        if (match && match[1] && !match[1].includes("telegram.org/img/t_logo")) {
          ogImageUrl = match[1].replace(/&amp;/g, "&");
        }
      }
    } catch {
      // Fallback below
    }

    const upstreamUrl = ogImageUrl || `https://unavatar.io/telegram/${encodeURIComponent(rawUser)}`;
    const imageResp = await fetch(upstreamUrl, {
      headers: { "User-Agent": "Cloudflare-Telegram-Avatar-Worker" },
    });

    if (!imageResp.ok) {
      return new Response("Failed to fetch avatar", {
        status: imageResp.status,
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    }

    const response = new Response(imageResp.body, {
      status: 200,
      headers: {
        "Content-Type": imageResp.headers.get("Content-Type") || "image/jpeg",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=3600",
        "X-Avatar-Source": ogImageUrl ? "t.me-og" : "unavatar",
      },
    });

    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  },
};
