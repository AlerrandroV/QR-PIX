// Servidor local de desenvolvimento (node server.js → http://localhost:2007).
// Só serve arquivos de dentro da pasta do projeto; não é usado em produção.
const { createServer } = require("http");
const { readFile } = require("fs").promises;
const path = require("path");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 2007;

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};

const send = (res, code, body, type = "text/html; charset=utf-8") => {
  res.writeHead(code, { "Content-Type": type, "X-Content-Type-Options": "nosniff" });
  res.end(body);
};

const server = createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    return send(res, 400, "<h1>400 Bad Request</h1>");
  }
  if (pathname === "/") pathname = "/index.html";

  // Nada de pastas ocultas (.git, .env…), exceto .well-known, nem node_modules
  const segments = pathname.split("/").filter(Boolean);
  if (segments.some((s) => (s.startsWith(".") && s !== ".well-known") || s === "node_modules")) {
    return send(res, 404, "<h1>404 Not Found</h1>");
  }

  // O caminho final precisa continuar dentro da pasta do projeto
  const filePath = path.resolve(ROOT, "." + pathname);
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    return send(res, 403, "<h1>403 Forbidden</h1>");
  }

  try {
    const data = await readFile(filePath);
    send(res, 200, data, mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream");
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") return send(res, 404, "<h1>404 Not Found</h1>");
    console.error("Erro ao ler o arquivo:", error);
    send(res, 500, "<h1>500 Internal Server Error</h1>");
  }
});

server.listen(PORT, "localhost", () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});

server.on("error", (error) => {
  console.error("Erro no servidor:", error);
});
