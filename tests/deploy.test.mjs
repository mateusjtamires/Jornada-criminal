import { test } from "node:test";
import assert from "node:assert/strict";
import { deploy } from "../scripts/deploy.mjs";

test("implanta sem senha do banco e permite ativar o Gemini depois", async () => {
  const calls = [];
  const request = async (url, options) => {
    const path = new URL(url).pathname.split("/projects/")[1].slice(20);
    calls.push([path, options.method, options.body]);
    if (options.method === "GET") return Response.json(path === "/config/auth" ? {} : []);
    return new Response(null, {status: 204});
  };
  await deploy({ref: "abcdefghijklmnopqrst", token: "test-token", catalogKey: "test-catalog", request, log() {}});
  assert.deepEqual(calls.map(call => call.slice(0, 2)), [
    ["/database/migrations", "GET"], ["/database/migrations", "POST"],
    ["/config/auth", "GET"], ["/config/auth", "PATCH"], ["/secrets", "POST"], ["/functions/deploy", "POST"],
  ]);
  assert.match(JSON.parse(calls[1][2]).query, /jornada_rooms/);
  assert.deepEqual(JSON.parse(calls[4][2]).map(secret => secret.name), ["JORNADA_CASE_KEY"]);
  assert.deepEqual(calls[5][2].getAll("file").map(file => file.name), ["index.ts", "game.mjs", "sealed.mjs"]);
  assert.equal(JSON.parse(await calls[5][2].get("metadata").text()).verify_jwt, false);
});

test("preserva migração e autenticação em uma segunda implantação", async () => {
  const writes = [];
  await deploy({
    ref: "abcdefghijklmnopqrst", token: "test-token", catalogKey: "test-catalog", geminiKey: "test-gemini", log() {},
    request: async (url, {method, body}) => {
      const path = new URL(url).pathname.split("/projects/")[1].slice(20);
      if (path === "/database/migrations") return Response.json([{name: "20261211000100_rooms"}]);
      if (path === "/config/auth") return Response.json({external_anonymous_users_enabled: true});
      writes.push([path, method, body]);
      return new Response(null, {status: 204});
    },
  });
  assert.deepEqual(writes.map(call => call.slice(0, 2)), [["/secrets", "POST"], ["/functions/deploy", "POST"]]);
  assert.equal(JSON.parse(writes[0][2]).at(-1).name, "GEMINI_API_KEY");
});
