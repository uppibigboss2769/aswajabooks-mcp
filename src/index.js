// =====================================================================
//  Pelayan MCP untuk www.aswajabooks.com (مكتبة أهل السنة والجماعة)
//  Cloudflare Worker satu fail — tiada pakej tambahan diperlukan.
//  Alamat connector: https://<nama-worker>.<akaun>.workers.dev/mcp
//  Hanya membaca data awam laman (suapan Blogger + halaman kitab).
// =====================================================================

const SITE = "https://www.aswajabooks.com";
const SITE_HOSTS = ["www.aswajabooks.com", "aswajabooks.com"];
const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "aswajabooks", title: "Aswaja Books", version: "1.0.0" };
const MAX_LIMIT = 25;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Authorization",
};

// Medan jadual maklumat kitab di setiap halaman → nama medan dalam jawapan
const FIELD_MAP = {
  "الكتاب": "kitab",
  "المؤلف": "pengarang",
  "المحقق": "muhaqqiq",
  "عدد المجلدات": "jilid",
  "عدد الصفحات": "halaman",
  "الناشر": "penerbit",
  "الطبعة": "cetakan",
  "حجم الملف": "saiz_fail",
};

// ---------------------------------------------------------------------
// Takrif alat (tools)
// ---------------------------------------------------------------------
const TOOLS = [
  {
    name: "cari_kitab",
    title: "Cari kitab",
    description:
      "Cari kitab di aswajabooks.com mengikut kata kunci (tajuk, pengarang, topik). " +
      "Kata kunci Arab paling tepat kerana tajuk di laman ditulis dalam bahasa Arab, " +
      "tetapi transliterasi Latin juga boleh kerana alamat halaman memakai rumi " +
      "(cth. 'al-wajiz', 'ajurrumiyyah').",
    inputSchema: {
      type: "object",
      properties: {
        kata_kunci: { type: "string", description: "Perkataan yang dicari, cth. 'الآجرومية' atau 'النووي'." },
        had: { type: "integer", minimum: 1, maximum: MAX_LIMIT, default: 10, description: "Bilangan hasil (maks 25)." },
        mula: { type: "integer", minimum: 1, default: 1, description: "Indeks hasil pertama (untuk halaman seterusnya)." },
      },
      required: ["kata_kunci"],
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "kitab_terbaru",
    title: "Kitab terbaru",
    description: "Senarai kitab yang paling baru dimuat naik ke aswajabooks.com.",
    inputSchema: {
      type: "object",
      properties: {
        had: { type: "integer", minimum: 1, maximum: MAX_LIMIT, default: 10 },
        mula: { type: "integer", minimum: 1, default: 1 },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "senarai_kategori",
    title: "Senarai kategori",
    description:
      "Semua kategori (label) di aswajabooks.com, cth. 'فقه الشافعي', 'النحو', 'شرح الحديث'. " +
      "Guna nama tepat daripada senarai ini untuk alat kitab_mengikut_kategori.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "kitab_mengikut_kategori",
    title: "Kitab mengikut kategori",
    description: "Senarai kitab dalam satu kategori (label) di aswajabooks.com.",
    inputSchema: {
      type: "object",
      properties: {
        kategori: { type: "string", description: "Nama label tepat, cth. 'فقه الشافعي'." },
        had: { type: "integer", minimum: 1, maximum: MAX_LIMIT, default: 10 },
        mula: { type: "integer", minimum: 1, default: 1 },
      },
      required: ["kategori"],
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "butiran_kitab",
    title: "Butiran kitab",
    description:
      "Butiran penuh satu kitab: pengarang, muhaqqiq, penerbit, cetakan, bilangan jilid dan halaman, " +
      "saiz fail, ringkasan (نبذة عن الكتاب) dan pautan muat turun. Beri alamat halaman kitab " +
      "yang diperoleh daripada alat lain.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Alamat halaman kitab, cth. https://www.aswajabooks.com/2026/12/....html" },
      },
      required: ["url"],
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
];

// ---------------------------------------------------------------------
// Utiliti HTML
// ---------------------------------------------------------------------
function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&amp;/g, "&");
}

function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<\/(td|th)>/gi, " | ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(tr|p|div|li|h[1-6]|table)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

// Ambil medan jadual (الكتاب، المؤلف، ...) daripada HTML badan kiriman
function parseFields(html) {
  const text = htmlToText(html);
  const out = {};
  for (const line of text.split("\n")) {
    const parts = line.split("|").map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const key = parts[0].replace(/\s*[:：]\s*$/, "").trim();
      const field = FIELD_MAP[key];
      if (field && !out[field]) out[field] = parts.slice(1).join(" ").replace(/^[:：]\s*/, "");
    }
  }
  // Sandaran: format "المؤلف: ..." dalam satu baris
  for (const [ar, field] of Object.entries(FIELD_MAP)) {
    if (out[field]) continue;
    const m = text.match(new RegExp("(?:^|\\n)\\s*" + ar + "\\s*[:：]\\s*([^\\n|]+)"));
    if (m) out[field] = m[1].trim();
  }
  for (const k of Object.keys(out)) if (/^-+$/.test(out[k])) out[k] = null; // "--" = tiada
  return { fields: out, text };
}

function extractLinks(html) {
  const links = [];
  const seen = new Set();
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = decodeEntities(m[1]);
    const label = htmlToText(m[2]);
    if (/drive\.google\.com|docs\.google\.com|mediafire|archive\.org|mega\.nz|\.pdf(\?|$)/i.test(href) && !seen.has(href)) {
      seen.add(href);
      links.push({ teks: label || null, url: href });
    }
  }
  // Pautan Drive dalam iframe/embed (pratonton fail)
  const iframeRe = /<iframe\b[^>]*src=["']([^"']*drive\.google\.com[^"']*)["']/gi;
  while ((m = iframeRe.exec(html))) {
    const href = decodeEntities(m[1]);
    if (!seen.has(href)) {
      seen.add(href);
      links.push({ teks: "pratonton fail", url: href });
    }
  }
  // Buang pautan aplikasi Android laman (bukan fail kitab)
  return links.filter((l) => !/تطبيق|أندرويد|android/i.test(l.teks || ""));
}

// ---------------------------------------------------------------------
// Akses suapan Blogger
// ---------------------------------------------------------------------
async function fetchFeed(path, params = {}) {
  const u = new URL(SITE + path);
  u.searchParams.set("alt", "json");
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
  const r = await fetch(u.toString(), {
    headers: { "User-Agent": "aswajabooks-mcp/1.0 (+Claude connector)" },
    cf: { cacheTtl: 600, cacheEverything: true },
  });
  if (!r.ok) throw new Error(`aswajabooks.com membalas HTTP ${r.status}`);
  const data = await r.json();
  return data.feed || {};
}

function entryToBook(e) {
  const alt = (e.link || []).find((l) => l.rel === "alternate");
  const html = (e.content || e.summary || {}).$t || "";
  const { fields } = parseFields(html);
  return {
    tajuk: e.title ? decodeEntities(e.title.$t) : null,
    url: alt ? alt.href : null,
    tarikh: e.published ? e.published.$t.slice(0, 10) : null,
    kategori: (e.category || []).map((c) => c.term),
    pengarang: fields.pengarang || null,
    penerbit: fields.penerbit || null,
    halaman: fields.halaman || null,
  };
}

function listResult(feed, mula) {
  const total = feed["openSearch$totalResults"] ? +feed["openSearch$totalResults"].$t : null;
  const kitab = (feed.entry || []).map(entryToBook);
  const seterusnya = total !== null && mula + kitab.length <= total ? mula + kitab.length : null;
  return { jumlah_hasil: total, mula, bilangan: kitab.length, mula_seterusnya: seterusnya, kitab };
}

function clampLimit(n) {
  n = parseInt(n, 10);
  if (!Number.isFinite(n) || n < 1) return 10;
  return Math.min(n, MAX_LIMIT);
}
function clampStart(n) {
  n = parseInt(n, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

// ---------------------------------------------------------------------
// Pelaksanaan alat
// ---------------------------------------------------------------------
async function callTool(name, args = {}) {
  switch (name) {
    case "cari_kitab": {
      const q = String(args.kata_kunci || "").trim();
      if (!q) throw new Error("kata_kunci diperlukan.");
      const mula = clampStart(args.mula);
      const feed = await fetchFeed("/feeds/posts/default", { q, "max-results": clampLimit(args.had), "start-index": mula });
      return { kata_kunci: q, ...listResult(feed, mula) };
    }
    case "kitab_terbaru": {
      const mula = clampStart(args.mula);
      const feed = await fetchFeed("/feeds/posts/default", { "max-results": clampLimit(args.had), "start-index": mula });
      return listResult(feed, mula);
    }
    case "senarai_kategori": {
      const feed = await fetchFeed("/feeds/posts/summary", { "max-results": 0 });
      const kategori = (feed.category || []).map((c) => c.term).sort((a, b) => a.localeCompare(b, "ar"));
      return { bilangan: kategori.length, kategori };
    }
    case "kitab_mengikut_kategori": {
      const label = String(args.kategori || "").trim();
      if (!label) throw new Error("kategori diperlukan.");
      const mula = clampStart(args.mula);
      const feed = await fetchFeed("/feeds/posts/default/-/" + encodeURIComponent(label), {
        "max-results": clampLimit(args.had),
        "start-index": mula,
      });
      return { kategori: label, ...listResult(feed, mula) };
    }
    case "butiran_kitab": {
      let u;
      try {
        u = new URL(String(args.url || ""));
      } catch {
        throw new Error("url tidak sah.");
      }
      if (!SITE_HOSTS.includes(u.hostname)) throw new Error("Hanya halaman www.aswajabooks.com dibenarkan.");
      u.protocol = "https:";
      u.hostname = "www.aswajabooks.com";
      u.searchParams.delete("m");
      const r = await fetch(u.toString(), {
        headers: { "User-Agent": "aswajabooks-mcp/1.0 (+Claude connector)" },
        cf: { cacheTtl: 3600, cacheEverything: true },
      });
      if (!r.ok) throw new Error(`aswajabooks.com membalas HTTP ${r.status}`);
      const page = await r.text();

      const titleM = page.match(/<title>([\s\S]*?)<\/title>/i);
      const tajuk = titleM ? decodeEntities(titleM[1]).split("|")[0].trim() : null;

      // Hadkan kepada badan kiriman jika boleh dikesan
      let body = page;
      const start = page.search(/class=["'][^"']*post-body/i);
      if (start >= 0) {
        body = page.slice(start);
        const end = body.search(/class=["'][^"']*(post-footer|related|comments)/i);
        if (end > 0) body = body.slice(0, end);
      }

      const { fields, text } = parseFields(body);
      let ringkasan = null;
      const idx = text.indexOf("نبذة عن الكتاب");
      if (idx >= 0) {
        ringkasan = text.slice(idx + "نبذة عن الكتاب".length).replace(/^[\s:：]+/, "");
        const stop = ringkasan.search(/\n\s*(الكتاب|المؤلف)\s*\|/);
        if (stop > 0) ringkasan = ringkasan.slice(0, stop);
        ringkasan = ringkasan.trim().slice(0, 1500) || null;
      }

      const kategori = [];
      const labRe = /\/search\/label\/([^"'?#]+)/g;
      let m;
      const bodyLabels = new Set();
      while ((m = labRe.exec(body))) {
        try { bodyLabels.add(decodeURIComponent(m[1]).replace(/\+/g, " ")); } catch { /* abaikan */ }
      }
      kategori.push(...bodyLabels);

      return {
        tajuk: fields.kitab || tajuk,
        url: u.toString(),
        ...fields,
        kategori: kategori.length ? kategori : undefined,
        ringkasan,
        pautan_muat_turun: extractLinks(body),
      };
    }
    default:
      throw new Error(`Alat tidak dikenali: ${name}`);
  }
}

// ---------------------------------------------------------------------
// JSON-RPC / MCP (Streamable HTTP, tanpa sesi)
// ---------------------------------------------------------------------
function ok(id, result) {
  return { jsonrpc: "2.0", id, result };
}
function err(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function handle(msg) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") return err(null, -32600, "Invalid Request");
  const { id, method, params } = msg;
  const isNotification = id === undefined;
  if (isNotification) return null; // cth. notifications/initialized

  switch (method) {
    case "initialize": {
      const v = params && params.protocolVersion;
      return ok(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(v) ? v : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          "Connector baca sahaja untuk perpustakaan kitab Islam www.aswajabooks.com (Blogger). " +
          "Gunakan cari_kitab atau kitab_mengikut_kategori untuk mendapatkan url kitab, kemudian butiran_kitab " +
          "untuk maklumat penuh dan pautan muat turun. Tajuk dan label ditulis dalam bahasa Arab.",
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: TOOLS });
    case "tools/call": {
      const name = params && params.name;
      if (!TOOLS.some((t) => t.name === name)) return err(id, -32602, `Alat tidak dikenali: ${name}`);
      try {
        const result = await callTool(name, (params && params.arguments) || {});
        return ok(id, {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
        });
      } catch (e) {
        return ok(id, { content: [{ type: "text", text: "Ralat: " + (e && e.message ? e.message : String(e)) }], isError: true });
      }
    }
    default:
      return err(id, -32601, `Kaedah tidak disokong: ${method}`);
  }
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (url.pathname !== "/mcp") {
      return new Response(
        "Pelayan MCP aswajabooks berjalan. Alamat connector: " + url.origin + "/mcp\n",
        { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8", ...CORS } }
      );
    }

    if (request.method !== "POST") {
      // Tiada strim SSE berasingan; pelayan ini tanpa sesi
      return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST, OPTIONS", ...CORS } });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return json(err(null, -32700, "Parse error"), 400);
    }

    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map(handle))).filter(Boolean);
      return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
    }

    const res = await handle(body);
    return res ? json(res) : new Response(null, { status: 202, headers: CORS });
  },
};
