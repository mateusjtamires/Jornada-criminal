import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const project = new URL("../", import.meta.url);
const migration = "20261211000100_rooms";

async function read(path) {
  return readFile(new URL(path, project), "utf8");
}

export async function deploy({ref, token, catalogKey, geminiKey, request = fetch, log = console.log}) {
  if (!/^[a-z]{20}$/.test(ref ?? "")) throw new Error("Referência do projeto Supabase inválida.");
  if (!token || !catalogKey) throw new Error("Forneça SUPABASE_ACCESS_TOKEN e JORNADA_CASE_KEY pelo ambiente.");

  const base = "https://api.supabase.com/v1/projects/" + ref;
  async function management(path, method = "GET", data) {
    const headers = {Authorization: "Bearer " + token};
    const multipart = data instanceof FormData;
    if (data && !multipart) headers["Content-Type"] = "application/json";
    const response = await request(base + path, {method, headers, body: multipart ? data : JSON.stringify(data)});
    if (!response.ok) throw new Error(method + " " + path + " retornou HTTP " + response.status + ".");
    const body = await response.text();
    return body ? JSON.parse(body) : null;
  }

  const history = await management("/database/migrations");
  if (!history.some(item => item.name === migration || item.version === migration.split("_")[0])) {
    await management("/database/migrations", "POST", {
      name: migration, query: await read("supabase/migrations/" + migration + ".sql"),
    });
  }
  log("Migração Jornada registrada.");
  const auth = await management("/config/auth");
  if (!auth.external_anonymous_users_enabled) {
    await management("/config/auth", "PATCH", {external_anonymous_users_enabled: true});
  }
  log("Autenticação anônima habilitada.");

  const secrets = [{name: "JORNADA_CASE_KEY", value: catalogKey}];
  if (geminiKey) secrets.push({name: "GEMINI_API_KEY", value: geminiKey});
  await management("/secrets", "POST", secrets);

  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify({name: "jornada", entrypoint_path: "index.ts", verify_jwt: false})], {type: "application/json"}));
  for (const file of ["index.ts", "game.mjs", "sealed.mjs"]) {
    form.append("file", new Blob([await read("supabase/functions/jornada/" + file)], {type: "application/typescript"}), file);
  }
  await management("/functions/deploy?slug=jornada", "POST", form);
  log("Função Edge publicada. O Gemini pode ser ativado pelos segredos do projeto.");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { SUPABASE_PROJECT_REF, SUPABASE_ACCESS_TOKEN, JORNADA_CASE_KEY, GEMINI_API_KEY } = process.env;
  try {
    await deploy({ref: SUPABASE_PROJECT_REF, token: SUPABASE_ACCESS_TOKEN, catalogKey: JORNADA_CASE_KEY, geminiKey: GEMINI_API_KEY});
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
