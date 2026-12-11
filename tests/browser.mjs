import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { applyMove, initialState } from "../supabase/functions/jornada/game.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const dossier = {id: "meridiano", title: "Caso de teste", crime: "Furto", brief: "A peça desapareceu.",
  evidence: [["Registro", "O documento identifica o responsável."]],
  suspects: ["a", "b", "c", "d"].map((id, index) => ({id, name: "Pessoa " + index, role: "Teste", personality: "Reservada."}))};
const roomId = "11223344-aabb-4cee-8899-001122334455";
const match = { ...dossier, suspects: dossier.suspects.map(({id}) => [id]), culprit: "a", solution: "Solução fictícia." };
const code = "1".repeat(40);
const state = initialState();
let revision = 0;
let joined = false;
let remote = true;
let sessions = 0;
const types = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png"};

const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  const json = (value, status = 200) => {
    response.writeHead(status, {"Content-Type": "application/json"});
    response.end(JSON.stringify(value));
  };
  if (url.pathname === "/config.js") {
    response.writeHead(200, {"Content-Type": "text/javascript"});
    return response.end('export const config = { supabaseUrl: location.origin, supabaseKey: "test" };');
  }
  if (url.pathname === "/auth/v1/signup") return json({access_token: String(++sessions), expires_at: Date.now() / 1000 + 3600});
  if (url.pathname === "/functions/v1/jornada") {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const {action, value} = JSON.parse(raw);
    const host = request.headers.authorization === "Bearer 1";
    const player = host ? "Mateus" : "Tamires";
    try {
      if (action === "create") remote = value.remote;
      else if (action === "join") {
        assert.equal(value, code);
        joined = true;
      } else if (action === "ask") {
        applyMove(state, [match], player, action, {...value, answer: "Eu estava na oficina."}, remote);
      } else if (action !== "state") applyMove(state, [match], player, action, value, remote);
      if (action !== "state") revision++;
      return json({id: roomId, revision, remote, joined, host, player, state, dossier, invite: action === "create" ? code : undefined});
    } catch (error) {
      return json({error: error.message}, 400);
    }
  }
  const file = (url.pathname === "/" ? "/index.html" : url.pathname).slice(1);
  try {
    const data = await readFile(new URL("../" + file, import.meta.url));
    response.writeHead(200, {"Content-Type": types[extname(file)] || "text/plain"});
    response.end(data);
  } catch {
    response.writeHead(404).end();
  }
});

await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({executablePath: process.env.CHROMIUM_BIN || undefined, args: ["--no-sandbox"]});
  const url = "http://127.0.0.1:" + server.address().port + "/";
  const desktop = await browser.newContext({viewport: {width: 1366, height: 900}});
  const android = await browser.newContext({viewport: {width: 393, height: 873}, isMobile: true, hasTouch: true});
  const iphone = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  const host = await desktop.newPage();
  const guest = await android.newPage();
  const phone = await iphone.newPage();
  await host.addInitScript(() => {
    globalThis.speechSynthesis.speak = speech => {
      globalThis.lastSpeechLanguage = speech.lang;
      setTimeout(() => speech.onend(), 650);
    };
  });
  await host.goto(url);
  await guest.goto(url);
  await phone.goto(url);
  for (const page of [host, guest, phone]) {
    await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then(registration => Boolean(registration?.active)));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
  await phone.getByRole("button", {name: "Instalar", exact: true}).click();
  await phone.getByRole("dialog").getByText(/iPhone/).waitFor();
  await host.getByRole("button", {name: "Criar sala privada"}).click();
  await host.getByRole("button", {name: "Copiar link de convite"}).click();
  await guest.getByLabel("Código de convite").fill(code);
  await guest.getByRole("button", {name: "Entrar", exact: true}).click();
  await guest.getByText("Tamires · Dupla conectada à sala").waitFor();
  await host.getByText("Mateus · Dupla conectada à sala").waitFor();
  await host.getByLabel("Sua pergunta").fill("Onde estava?");
  await host.getByRole("button", {name: "Interrogar", exact: true}).click();
  await host.getByText("Resposta em áudio. A transcrição aparece ao final.").waitFor();
  assert.equal(await host.getByText("Eu estava na oficina.", {exact: true}).count(), 0);
  await host.getByText("Eu estava na oficina.", {exact: true}).waitFor();
  assert.equal(await host.evaluate(() => globalThis.lastSpeechLanguage), "pt-BR");
  await host.getByRole("button", {name: "Repetir áudio"}).click();
  await guest.getByLabel("Anotações do caso").fill("Nota compartilhada");
  await guest.getByText("Anotações salvas.").waitFor();
  await host.waitForFunction(() => document.querySelector("#notes").value === "Nota compartilhada");
  await host.getByLabel("Mensagem").fill("Vamos acusar.");
  await host.getByRole("button", {name: "Enviar", exact: true}).click();
  await guest.getByText("Mateus · Vamos acusar.").waitFor();
  await host.getByRole("button", {name: "Acusar", exact: true}).click();
  await guest.getByRole("button", {name: "Confirmar acusação"}).click();
  await host.getByText(/Caso resolvido/).waitFor();
  await host.reload();
  await host.getByText(/Caso resolvido/).waitFor();
  assert.equal(await host.locator("#notes").inputValue(), "Nota compartilhada");
  console.log("Chromium: telas desktop e móveis, instalação, sala em dois perfis, áudio simulado, caderno, chat, dupla confirmação e retomada.");
} finally {
  await browser?.close();
  server.close();
}
