const { createServer } = require("node:http");
const { readFileSync, writeFileSync, renameSync } = require("node:fs");
const { readFile } = require("node:fs/promises");
const { join } = require("node:path");
const { randomBytes, scrypt, scryptSync, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");

const adminPath = join(__dirname, "admin-credencial.json");
const deriveKey = promisify(scrypt);

if (process.argv.includes("--configurar-admin")) {
  const { email, senha } = JSON.parse(readFileSync(0, "utf8"));
  if (typeof email !== "string" || !/^[^\s@:]+@[^\s@:]+\.[^\s@:]+$/.test(email) ||
      typeof senha !== "string" || senha.length < 8 || senha.length > 256) {
    throw new Error("Indica um e-mail válido e uma senha entre 8 e 256 caracteres.");
  }
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(senha, salt, 32).toString("hex");
  writeFileSync(adminPath, JSON.stringify({ email: email.toLowerCase(), salt, hash }, null, 2) + "\n", { mode: 0o600 });
  console.log("Credencial administrativa configurada.");
  return;
}

if (process.argv.includes("--preparar-local")) {
  const json = readFileSync(join(__dirname, "provas.json"), "utf8").replace(/^\uFEFF/, "");
  const catalogue = JSON.parse(json);
  writeFileSync(join(__dirname, "catalogo-local.js"),
    "// Gerado a partir de provas.json.\nwindow.catalogoLocal = " + JSON.stringify(catalogue, null, 2) + ";\n");
  console.log("Catálogo actualizado para abrir o index.html directamente.");
  return;
}

const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/styles.css", ["styles.css", "text/css"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/provas.json", ["provas.json", "application/json"]]
]);

const resultPath = join(__dirname, "resultados.json");
const nameKey = (name) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

function readResults() {
  try {
    return JSON.parse(readFileSync(resultPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

function escapeHtml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, (character) => entities[character]);
}

const adminDate = new Intl.DateTimeFormat("pt-PT", {
  dateStyle: "short", timeStyle: "short", timeZone: "Africa/Luanda"
});
const adminGrade = new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 2 });

function renderAdmin(results) {
  const rows = results.slice().reverse().map(({ nome, curso, classe, nota, registadoEm }) => {
    const date = new Date(registadoEm);
    const formattedDate = Number.isFinite(date.getTime()) ? adminDate.format(date) : "—";
    return `<tr><th scope="row">${escapeHtml(nome)}</th><td>${escapeHtml(curso ?? "—")}</td><td>${escapeHtml(classe ?? "—")}</td><td>${escapeHtml(adminGrade.format(nota))}</td><td>${escapeHtml(formattedDate)}</td></tr>`;
  }).join("");
  const content = rows ? `
    <div class="results-table" tabindex="0" role="region" aria-label="Resultados por aluno">
      <table>
        <thead><tr><th scope="col">Nome do aluno</th><th scope="col">Curso</th><th scope="col">Classe</th><th scope="col">Nota (0 a 20)</th><th scope="col">Registado em (Angola)</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>` : '<p class="schedule">Ainda não há resultados registados.</p>';
  return `<!doctype html>
<html lang="pt-AO">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Resultados da prova | Prova Online</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <header class="top"><div class="shell top-inner">
    <div class="brand"><span class="brand-icon" aria-hidden="true">✓</span> Prova<span>Online</span></div>
    <a class="portal-link" href="/">Portal do estudante</a>
  </div></header>
  <main class="shell admin-layout"><section class="card" aria-labelledby="admin-title">
    <p class="eyebrow">ADMINISTRAÇÃO</p>
    <h1 id="admin-title">Resultados da prova</h1>
    <p>${results.length} ${results.length === 1 ? "aluno com nota registada" : "alunos com nota registada"}</p>
    ${content}
  </section></main>
  <footer class="shell">Desenvolvido por <strong>Eng. Felisbero Rodrigues</strong></footer>
</body>
</html>`;
}

async function handleAdmin(request, response) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "GET") {
    response.writeHead(405, { Allow: "GET" }).end();
    return;
  }
  let credentials;
  try {
    credentials = JSON.parse(await readFile(adminPath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    response.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" }).end("A conta administrativa ainda não foi configurada.");
    return;
  }
  const authorization = request.headers.authorization || "";
  const decoded = authorization.startsWith("Basic ") ? Buffer.from(authorization.slice(6), "base64").toString("utf8") : "";
  const separator = decoded.indexOf(":");
  if (separator > 0 && decoded.slice(0, separator).toLowerCase() === credentials.email) {
    const password = decoded.slice(separator + 1);
    if (password.length <= 256) {
      const key = await deriveKey(password, credentials.salt, 32);
      const expected = Buffer.from(credentials.hash, "hex");
      if (expected.length === key.length && timingSafeEqual(key, expected)) {
        const html = renderAdmin(readResults());
        response.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": "default-src 'none'; style-src 'self'; frame-ancestors 'none'",
          "X-Content-Type-Options": "nosniff"
        }).end(html);
        return;
      }
    }
  }
  response.writeHead(401, {
    "WWW-Authenticate": 'Basic realm="Prova Online - Admin", charset="UTF-8"',
    "Content-Type": "text/plain; charset=utf-8"
  }).end("Credenciais administrativas necessárias.");
}

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  }).end(JSON.stringify(data));
}

async function handleResults(request, response, register) {
  if (request.method !== "POST") return sendJson(response, 405, {});
  request.setEncoding("utf8");
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 4096) return sendJson(response, 413, {});
  }
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return sendJson(response, 400, {});
  }
  if (typeof data?.nome !== "string" || !nameKey(data.nome) || data.nome.length > 120) {
    return sendJson(response, 400, {});
  }
  const results = readResults();
  const existing = results.find((result) => nameKey(result.nome) === nameKey(data.nome));
  if (!register) return sendJson(response, 200, { existe: Boolean(existing) });
  if (!Number.isFinite(data.nota) || data.nota < 0 || data.nota > 20 ||
      typeof data.tentativa !== "string" || !/^[a-f0-9]{32}$/.test(data.tentativa)) {
    return sendJson(response, 400, {});
  }
  if ([data.curso, data.classe].some((value) => value !== undefined &&
      (typeof value !== "string" || !value.trim()))) {
    return sendJson(response, 400, {});
  }
  if (existing) return sendJson(response, existing.tentativa === data.tentativa ? 200 : 409, {});
  results.push({
    nome: data.nome.trim().replace(/\s+/g, " "),
    curso: data.curso?.trim(),
    classe: data.classe?.trim(),
    nota: data.nota,
    tentativa: data.tentativa,
    registadoEm: new Date().toISOString()
  });
  writeFileSync(resultPath + ".tmp", JSON.stringify(results, null, 2) + "\n");
  renameSync(resultPath + ".tmp", resultPath);
  sendJson(response, 201, {});
}

createServer(async (request, response) => {
  const path = request.url.split("?")[0];
  if (path === "/admin" || path === "/admin/") {
    try {
      await handleAdmin(request, response);
    } catch (error) {
      console.error("Erro na área administrativa:", error);
      response.writeHead(500).end();
    }
    return;
  }
  if (path === "/api/resultados/consultar" || path === "/api/resultados/registar") {
    try {
      await handleResults(request, response, path.endsWith("/registar"));
    } catch (error) {
      console.error("Erro no registo de resultados:", error);
      sendJson(response, 500, {});
    }
    return;
  }
  const file = files.get(path);
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  const [name, type] = file;
  try {
    const body = await readFile(join(__dirname, name));
    response.writeHead(200, {
      "Content-Type": type + "; charset=utf-8",
      "Cache-Control": "no-store"
    }).end(body);
  } catch (error) {
    response.writeHead(error.code === "ENOENT" ? 404 : 500).end();
  }
}).listen(Number(process.env.PROVA_PORT || 8080), process.env.PROVA_HOST || "127.0.0.1", () => {
  console.log("Prova Online disponível na porta " + (process.env.PROVA_PORT || 8080) + ".");
});
