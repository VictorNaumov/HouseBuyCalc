import { createServer } from "http";
import { readFile } from "fs/promises";
import { extname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const PORT = process.env.PORT || 3000;
const MYFIN_PAGE = "https://myfin.by/kredity/kalkulyator-ipoteki";
const MYFIN_API = "https://myfin.by/ajaxnew/credit-calculator";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
};

let csrfCache = { token: "", fetchedAt: 0 };

async function getCsrfToken() {
  if (Date.now() - csrfCache.fetchedAt < 5 * 60 * 1000 && csrfCache.token) {
    return csrfCache.token;
  }
  const html = await fetch(MYFIN_PAGE).then((r) => r.text());
  const token = html.match(/name="_csrf" value="([^"]+)"/)?.[1] || "";
  csrfCache = { token, fetchedAt: Date.now() };
  return token;
}

function buildMyfinBody(params, csrf) {
  const body = new URLSearchParams();
  body.set("_csrf", csrf);
  body.set("type_id", String(params.type_id ?? "1"));
  body.set("type", params.type ?? "zhile");

  if (params.calcMode === "amount") {
    body.set("amount", String(params.amount ?? params.credit ?? 100000));
    body.set("CreditsListCalcZhileForm[amount]", String(params.amount ?? params.credit ?? 100000));
  } else {
    const price = String(params.amount_price ?? 100000);
    const down = String(params.initialPayment ?? 0);
    body.set("amount_price", price);
    body.set("initialPayment", down);
    body.set("CreditsListCalcZhileForm[amount_price]", price);
    body.set("CreditsListCalcZhileForm[initialPayment]", down);
  }

  body.set("CreditsListCalcZhileForm[period]", String(params.period ?? 180));
  body.set("CreditsListCalcZhileForm[rate]", String(params.rate ?? 19));
  body.set(
    "CreditsListCalcZhileForm[payment_type]",
    String(params.payment_type ?? "1")
  );
  body.set(
    "CreditsListCalcZhileForm[additional_type]",
    String(params.additional_type ?? "0")
  );
  body.set(
    "CreditsListCalcZhileForm[is_grace_period]",
    String(params.is_grace_period ?? "0")
  );

  if (params.is_grace_period === "1" || params.is_grace_period === 1) {
    body.set(
      "CreditsListCalcZhileForm[grace_period]",
      String(params.grace_period ?? "1")
    );
    body.set(
      "CreditsListCalcZhileForm[grace_period_rate]",
      String(params.grace_period_rate ?? "")
    );
  }

  return body;
}

async function fetchMyfin(params) {
  const csrf = await getCsrfToken();
  const body = buildMyfinBody(params, csrf);

  const response = await fetch(MYFIN_API, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest",
      Accept: "application/json, text/javascript, */*; q=0.01",
      Referer: MYFIN_PAGE,
    },
    body,
  });

  const text = await response.text();
  if (!text.startsWith("{")) {
    throw new Error(text.slice(0, 200) || "Myfin API error");
  }

  const json = JSON.parse(text);
  if (json.status !== "OK") {
    throw new Error(json.message || "Myfin calculation failed");
  }

  return json;
}

async function serveStatic(pathname) {
  const safePath = pathname === "/" ? "/mortgage-schedule.html" : pathname;
  const filePath = join(__dirname, safePath.replace(/^\//, ""));
  const data = await readFile(filePath);
  return { data, type: MIME[extname(filePath)] || "application/octet-stream" };
}

const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    if (req.method === "POST" && req.url === "/api/myfin/calculate") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const params = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      const result = await fetchMyfin(params);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(result));
      return;
    }

    const { data, type } = await serveStatic(new URL(req.url, "http://local").pathname);
    res.writeHead(200, { "Content-Type": type });
    res.end(data);
  } catch (err) {
    if (err.code === "ENOENT") {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: err.message }));
  }
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.log(`Порт ${PORT} уже занят. Сервер уже запущен → http://localhost:${PORT}`);
    process.exit(0);
  }
  throw err;
});

server.listen(PORT, () => {
  console.log(`http://localhost:${PORT}`);
});
