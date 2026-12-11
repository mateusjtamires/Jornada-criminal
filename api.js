import { config } from "./config.js";

const sessionKey = "jornada.auth";
export const configured = Boolean(config.supabaseUrl && config.supabaseKey);
let pendingSession;
const base = config.supabaseUrl.replace(/\/$/, "");
const readSession = () => JSON.parse(localStorage.getItem(sessionKey) || "null");

async function getSession() {
  const current = readSession();
  if (current?.expires_at > Date.now() / 1000 + 60) return current;
  pendingSession ??= (async () => {
    const refresh = Boolean(current?.refresh_token);
    const response = await fetch(base + (refresh ? "/auth/v1/token?grant_type=refresh_token" : "/auth/v1/signup"), {
      method: "POST",
      headers: { apikey: config.supabaseKey, "Content-Type": "application/json" },
      body: JSON.stringify(refresh ? { refresh_token: current.refresh_token } : {}),
    });
    const session = await response.json();
    if (session.error_code === "anonymous_provider_disabled") {
      throw new Error("O projeto está conectado. A entrada anônima ainda precisa ser ativada no Supabase.");
    }
    if (!response.ok || !session.access_token) throw new Error(refresh
      ? "Não foi possível renovar a sessão deste aparelho."
      : "Não foi possível criar uma sessão. Verifique a conexão e a configuração do Supabase.");
    localStorage.setItem(sessionKey, JSON.stringify(session));
    return session;
  })().finally(() => { pendingSession = undefined; });
  return pendingSession;
}

export async function api(action, id, value, caseId) {
  if (!configured) throw new Error("O servidor de jogo ainda precisa ser ativado. Você já pode instalar o aplicativo.");
  const session = await getSession();
  const response = await fetch(base + "/functions/v1/jornada", {
    method: "POST",
    headers: { Authorization: "Bearer " + session.access_token, apikey: config.supabaseKey, "Content-Type": "application/json" },
    body: JSON.stringify({action, id, value, caseId}),
    signal: AbortSignal.timeout ? AbortSignal.timeout(30_000) : undefined,
  });
  const result = await response.json();
  if (response.status === 404 && result.code === "NOT_FOUND") {
    throw new Error("A função de jogo ainda precisa ser publicada no Supabase.");
  }
  if (!response.ok) throw new Error(result.error || "O servidor está indisponível.");
  return result;
}

export function subscribe(id, onChange) {
  let socket;
  let closed = false;
  let sequence = 0;
  const heartbeat = setInterval(() => send("phoenix", "heartbeat", {}), 25_000);
  const topic = "realtime:room-" + id;
  function send(channel, event, payload) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({topic: channel, event, payload, ref: String(++sequence)}));
  }
  getSession().then(session => {
    if (closed) return;
    const endpoint = new URL(base + "/realtime/v1/websocket");
    endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
    endpoint.searchParams.set("apikey", config.supabaseKey);
    endpoint.searchParams.set("vsn", "1.0.0");
    socket = new WebSocket(endpoint);
    socket.onopen = () => send(topic, "phx_join", {
      config: { postgres_changes: [{event: "UPDATE", schema: "public", table: "jornada_signals", filter: "id=eq." + id}] },
      access_token: session.access_token,
    });
    socket.onmessage = event => {
      if (JSON.parse(event.data).event === "postgres_changes") onChange();
    };
  }).catch(() => {});
  return () => {
    closed = true;
    clearInterval(heartbeat);
    socket?.close();
  };
}
