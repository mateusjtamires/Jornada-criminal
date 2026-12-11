import assert from "node:assert/strict";
import { config } from "../config.js";

const { supabaseUrl, supabaseKey } = config;
const origin = "https://mateusjtamires.github.io";
const signedHeaders = {apikey: supabaseKey, "Content-Type": "application/json", Origin: origin};

async function json(path, body, token) {
  const headers = {...signedHeaders};
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(supabaseUrl + path, {
    headers, method: body ? "POST" : "GET", body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  });
  return {status: response.status, data: await response.json(), cors: response.headers.get("access-control-allow-origin")};
}

async function signIn() {
  const {status, data} = await json("/auth/v1/signup", {});
  assert.equal(status, 200, "O Supabase deve aceitar sessões anônimas: " + (data.error_code ?? ""));
  assert.ok(data.access_token);
  return data.access_token;
}

async function room(token, action, id, value, caseId, expected = 200) {
  const {status, data, cors} = await json("/functions/v1/jornada", {action, id, value, caseId}, token);
  assert.equal(status, expected, action + ": " + (data.error || data.code || ""));
  assert.equal(cors, origin);
  return data;
}

const settings = await json("/auth/v1/settings");
assert.equal(settings.status, 200);
assert.equal(settings.data.external?.anonymous_users, true, "Ative a entrada anônima no Supabase");
const [host, guest, stranger] = await Promise.all([signIn(), signIn(), signIn()]);
const initial = await room(host, "create", undefined, {name: "Mateus", remote: true});
const {id, dossier} = initial;
assert.equal(initial.joined, false);
assert.ok(initial.invite);
assert.equal(dossier.suspects.length, 4);
assert.equal(dossier.solution, undefined);
await room(stranger, "state", id, undefined, dossier.id, 404);
assert.equal((await room(guest, "join", undefined, initial.invite)).joined, true);
await room(stranger, "join", undefined, initial.invite, dossier.id, 409);
await room(host, "notes", id, {text: "Nota de verificação automatizada.", previous: ""}, dossier.id);
await room(guest, "message", id, "Mensagem de verificação automatizada.", dossier.id);
const current = await room(host, "state", id);
assert.equal(current.state.rounds[dossier.id].notes, "Nota de verificação automatizada.");
assert.equal(current.state.chat.at(-1).actor, "Tamires");
const suspect = dossier.suspects[0].id;
await room(host, "accuse", id, suspect, dossier.id);
const confirmed = await room(guest, "accuse", id, suspect, dossier.id);
assert.equal(confirmed.state.rounds[dossier.id].attempts.length, 1);
console.log("Supabase remoto validado: Auth, CORS, convite, privacidade, caderno, chat e confirmação dupla.");

if (process.argv.includes("--gemini")) {
  const local = await room(host, "create", undefined, {name: "Mateus", remote: false});
  const witness = local.dossier.suspects[0].id;
  const answer = await room(host, "ask", local.id, {suspect: witness, question: "Onde você estava no momento do ocorrido?"}, local.dossier.id);
  assert.ok(answer.state.rounds[local.dossier.id].interviews.at(-1).answer.trim());
  console.log("Gemini remoto validado: resposta gravada no histórico.");
}
