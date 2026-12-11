import assert from "node:assert/strict";
import { config } from "../config.js";
import { catalog } from "../catalog.js";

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

const full = process.argv.includes("--full");
const checkGemini = process.argv.includes("--gemini");
const local = full || checkGemini
  ? await room(host, "create", undefined, {name: "Mateus", remote: false})
  : undefined;

if (checkGemini) {
  const witness = local.dossier.suspects[0].id;
  const answer = await room(host, "ask", local.id, {suspect: witness, question: "Onde você estava no momento do ocorrido?"}, local.dossier.id);
  assert.ok(answer.state.rounds[local.dossier.id].interviews.at(-1).answer.trim());
  console.log("Gemini remoto validado: resposta gravada no histórico.");
}


if (full) {
  async function finishCampaign(snapshot, partner) {
    const campaignId = snapshot.id;
    for (const expected of catalog) {
      assert.equal(snapshot.dossier.id, expected.id);
      const currentRound = snapshot.state.rounds[expected.id];
      if (!currentRound?.result) {
        await room(host, "next", campaignId, undefined, expected.id, 400);
      }
      for (const {id: suspect} of snapshot.dossier.suspects) {
        const current = snapshot.state.rounds[expected.id];
        if (current?.result) break;
        if (current?.attempts.includes(suspect)) continue;
        snapshot = await room(host, "accuse", campaignId, suspect, expected.id);
        if (partner) {
          const proposed = snapshot.state.rounds[expected.id];
          assert.equal(proposed.proposal.suspect, suspect);
          assert.equal(proposed.attempts.length, current?.attempts.length ?? 0);
          snapshot = await room(partner, "accuse", campaignId, suspect, expected.id);
        }
      }
      const {attempts, result} = snapshot.state.rounds[expected.id];
      assert.ok(result);
      assert.ok(attempts.length <= 3);
      assert.equal(result.score, result.correct ? [100, 70, 40][attempts.length - 1] : 0);
      assert.equal((await room(host, "state", campaignId)).state.rounds[expected.id].result.score, result.score);
      if (expected !== catalog.at(-1)) snapshot = await room(host, "next", campaignId, undefined, expected.id);
    }
    await room(host, "next", campaignId, undefined, snapshot.dossier.id, 400);
  }

  await finishCampaign(confirmed, guest);
  await finishCampaign(local);
  console.log("Os cinco casos foram concluídos nos modos presencial e remoto.");
}
