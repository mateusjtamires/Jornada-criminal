import { test } from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, randomUUID } from "node:crypto";
import { sealedCases } from "../supabase/functions/jornada/sealed.mjs";
import { catalog } from "../catalog.js";

function unseal(key) {
  const bytes = Buffer.from(sealedCases.data, "base64");
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64"), Buffer.from(sealedCases.iv, "base64"));
  decipher.setAuthTag(bytes.subarray(-16));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]));
}

test("API protege salas e soluções, sincroniza os dois jogadores e envia memória à IA", async t => {
  const key = process.env.JORNADA_CASE_KEY;
  if (!key) return t.skip("Chave do catálogo requerida para testar a função completa");
  const [first, second] = unseal(key);
  const suspect = first.culprit;
  const rooms = new Map();
  const ai = [];
  let handle;
  globalThis.Deno = {
    env: { get: name => ({SUPABASE_URL: "https://database.test", SUPABASE_SERVICE_ROLE_KEY: "service", GEMINI_API_KEY: "fake-ai", JORNADA_CASE_KEY: key})[name] },
    serve: fn => { handle = fn; },
  };
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    if (url.pathname === "/auth/v1/user") {
      const token = options.headers.Authorization.slice(7);
      return Response.json({id: token}, {status: ["host", "guest", "intruder"].includes(token) ? 200 : 401});
    }
    if (url.pathname.includes("jornada_reserve_ai")) return Response.json(true);
    if (url.hostname === "generativelanguage.googleapis.com") {
      const payload = JSON.parse(options.body);
      ai.push(JSON.parse(payload.contents[0].parts[0].text));
      return Response.json({candidates: [{content: {parts: [{text: "Eu estava na oficina."}]}}]});
    }
    const wantedId = url.searchParams.get("id")?.slice(3);
    const invite = url.searchParams.get("invite_hash")?.slice(3);
    if (options.method === "POST") {
      const row = {id: randomUUID(), revision: 0, ...JSON.parse(options.body)};
      rooms.set(row.id, row);
      return Response.json([row]);
    }
    const row = wantedId ? rooms.get(wantedId) : [...rooms.values()].find(row => row.invite_hash === invite);
    if (!row) return Response.json([]);
    if (options.method === "PATCH") {
      if (url.searchParams.get("revision") !== "eq." + row.revision || (url.searchParams.has("guest_id") && row.guest_id)) return Response.json([]);
      Object.assign(row, JSON.parse(options.body));
    }
    return Response.json([row]);
  });
  await import("../supabase/functions/jornada/index.ts");
  async function call(user, action, id, value, caseId = first.id) {
    const result = await handle(new Request("https://edge.test/jornada", {
      method: "POST", headers: {Authorization: "Bearer " + user}, body: JSON.stringify({action, id, value, caseId}),
    }));
    return {status: result.status, data: await result.json()};
  }
  const {data: created} = await call("host", "create", undefined, {name: "Mateus", remote: true});
  assert.match(created.invite, /^[a-f0-9]{40}$/);
  assert.equal(created.dossier.suspects.length, 4);
  assert.equal(created.dossier.culprit, undefined);
  assert.equal(created.dossier.solution, undefined);
  assert.equal((await call("intruder", "state", created.id)).status, 404);
  assert.equal((await call("host", "accuse", created.id, suspect)).status, 400);
  assert.equal((await call("guest", "join", undefined, created.invite)).data.player, "Tamires");
  assert.equal((await call("intruder", "join", undefined, created.invite)).status, 409);
  assert.equal((await call("host", "ask", created.id, {suspect, question: "Onde estava?"})).status, 200);
  rooms.get(created.id).state.rounds[first.id].interviews[0].time -= 4000;
  assert.equal((await call("guest", "ask", created.id, {suspect, question: "Tinha testemunha?"})).status, 200);
  assert.deepEqual(ai[1].historico, [{question: "Onde estava?", answer: "Eu estava na oficina."}]);
  assert.equal((await call("guest", "notes", created.id, {previous: "", text: "Ver o vídeo."})).status, 200);
  assert.equal((await call("host", "message", created.id, "Vamos revisar.")).status, 200);
  assert.equal((await call("host", "accuse", created.id, suspect)).data.state.rounds[first.id].attempts.length, 0);
  assert.equal((await call("guest", "accuse", created.id, suspect)).data.state.rounds[first.id].result.score, 100);
  const state = (await call("host", "state", created.id)).data.state;
  assert.equal(state.rounds[first.id].notes, "Ver o vídeo.");
  assert.equal(state.chat[0].text, "Vamos revisar.");
  assert.equal((await call("host", "next", created.id)).data.dossier.id, second.id);
});

test("o catálogo privado contém cinco casos com quatro opções e uma solução consistente", t => {
  if (!process.env.JORNADA_CASE_KEY) return t.skip("Chave do catálogo requerida");
  const stories = unseal(process.env.JORNADA_CASE_KEY);
  assert.equal(stories.length, 5);
  assert.deepEqual(stories.map(({id, title, crime}) => ({id, title, crime})), catalog);
  for (const story of stories) {
    assert.equal(story.suspects.length, 4);
    assert.equal(new Set(story.suspects.map(([id]) => id)).size, 4);
    assert.equal(story.suspects.filter(([id]) => id === story.culprit).length, 1);
    assert.ok(story.evidence.length >= 4);
    assert.ok(story.solution.length > 50);
  }
});
