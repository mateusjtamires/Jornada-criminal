import { api, configured, subscribe } from "./api.js";
import { catalog } from "./catalog.js";

const $ = id => document.getElementById(id);
const maxScore = catalog.length * 100;
const roomKey = "jornada.room";
let view;
let invite = "";
let disconnect;
let poll;
let syncing = false;
let activeCase;
let activeAudio;
let hiddenAnswer;
let audioTimer;
let noteBase = "";
let noteTimer;
let saving = false;
let writing = false;
let installPrompt;

function node(tag, label, className) {
  const element = document.createElement(tag);
  element.textContent = label;
  if (className) element.className = className;
  return element;
}

function options(select, suspects, selected) {
  if (Array.from(select.options).map(option => option.value).join() !== suspects.map(item => item.id).join()) {
    select.replaceChildren(...suspects.map(({id, name}) => new Option(name, id)));
  }
  if (selected && suspects.some(item => item.id === selected)) select.value = selected;
}

function progress() {
  const state = view?.state;
  const results = Object.values(state?.rounds ?? {}).flatMap(round => round.result ? [round.result] : []);
  const total = results.reduce((sum, result) => sum + result.score, 0);
  $("stats").textContent = total + " / " + maxScore + " pontos";
  $("bar").max = maxScore;
  $("bar").value = total;
  const ratio = total / maxScore;
  $("rank").textContent = results.length === catalog.length
    ? "Classificação final · " + (ratio >= .9 ? "Dupla de elite" : ratio >= .7 ? "Inspetores veteranos" : ratio >= .4 ? "Investigadores" : "Detetives em treinamento")
    : results.length + " de " + catalog.length + " casos encerrados";
  $("cases").replaceChildren(...catalog.map(({id, title}, index) => {
    const result = state?.rounds[id]?.result;
    const status = result ? result.correct ? result.score + " pontos" : "Encerrado · 0 pontos" : index > (state?.index ?? 0) ? "Bloqueado" : "Em aberto";
    const item = node("li", title + " · " + status);
    if (index === state?.index) item.setAttribute("aria-current", "step");
    return item;
  }));
}

function finishAudio(refresh = true) {
  clearTimeout(audioTimer);
  activeAudio = undefined;
  hiddenAnswer = undefined;
  globalThis.speechSynthesis?.cancel();
  $("stop").disabled = true;
  if (refresh) renderLog();
}

function speak(text, conceal) {
  finishAudio(false);
  if (!globalThis.speechSynthesis || !globalThis.SpeechSynthesisUtterance) {
    $("notice").textContent = "Síntese de voz indisponível neste navegador.";
    renderLog();
    return;
  }
  hiddenAnswer = conceal;
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = "pt-BR";
  speech.voice = speechSynthesis.getVoices().find(voice => voice.lang.replace("_", "-").toLowerCase() === "pt-br") ?? null;
  activeAudio = speech;
  const done = () => { if (activeAudio === speech) finishAudio(); };
  speech.onend = done;
  speech.onerror = () => {
    if (activeAudio !== speech) return;
    $("notice").textContent = "A voz não pôde ser reproduzida. A transcrição está disponível.";
    done();
  };
  audioTimer = setTimeout(done, 110_000);
  $("stop").disabled = false;
  renderLog();
  speechSynthesis.speak(speech);
}

function renderLog() {
  const round = view?.state.rounds[view.dossier.id];
  const selected = $("suspect").value;
  const entries = (round?.interviews ?? []).filter(entry => entry.suspect === selected);
  $("log").replaceChildren(...entries.map(entry => {
    const row = node("article", "", "entry");
    row.append(node("p", entry.actor + " · " + entry.question));
    if (entry === hiddenAnswer || (hiddenAnswer && entry.time === hiddenAnswer.time && entry.question === hiddenAnswer.question)) {
      row.append(node("p", "Resposta em áudio. A transcrição aparece ao final."));
    } else {
      const repeat = node("button", "Repetir áudio", "secondary");
      repeat.onclick = () => speak(entry.answer);
      row.append(node("p", entry.answer), repeat);
    }
    return row;
  }));
}

function profile() {
  const person = view?.dossier.suspects.find(suspect => suspect.id === $("suspect").value);
  $("profile").textContent = person ? person.role + " · " + person.personality : "";
  renderLog();
}

function render() {
  progress();
  $("lobby").hidden = Boolean(view);
  $("connection").hidden = !view;
  $("investigation").hidden = !view;
  $("resume").hidden = !configured || !localStorage.getItem(roomKey);
  if (!view) return;
  const { dossier, state, joined, player, remote } = view;
  const round = state.rounds[dossier.id] ?? { attempts: [], notes: "", interviews: [] };
  $("room-status").textContent = remote
    ? player + (joined ? " · Dupla conectada à sala" : " · Aguardando a outra pessoa")
    : "Mateus e Tamires · Mesmo aparelho";
  $("share").hidden = !invite || joined;
  if (joined) $("invite-link").textContent = "";
  $("chat-panel").hidden = !remote;
  if (activeCase !== dossier.id) {
    finishAudio(false);
    activeCase = dossier.id;
    $("title").textContent = dossier.title;
    $("crime").textContent = dossier.crime;
    $("brief").textContent = dossier.brief;
    $("evidence").replaceChildren(...dossier.evidence.map(([label, text]) => {
      const detail = node("details", "");
      detail.append(node("summary", label), node("p", text));
      return detail;
    }));
    options($("suspect"), dossier.suspects);
    noteBase = round.notes;
    const draft = JSON.parse(localStorage.getItem(draftKey()) || "null");
    if (draft) noteBase = draft.previous;
    $("notes").value = draft?.text ?? round.notes;
    $("notes-status").textContent = draft ? "Rascunho recuperado neste aparelho." : "";
  }
  profile();
  if ($("notes").value === noteBase) {
    $("notes").value = round.notes;
    noteBase = round.notes;
  }
  $("reload-notes").hidden = noteBase === round.notes;
  if (noteBase !== round.notes) $("notes-status").textContent = "A outra pessoa atualizou o caderno. Seu rascunho continua neste campo.";
  $("chat").replaceChildren(...state.chat.map(entry => node("p", entry.actor + " · " + entry.text, "entry")));
  const proposal = round.proposal;
  options($("accused"), dossier.suspects.filter(item => !round.attempts.includes(item.id)), proposal?.suspect);
  $("accused").disabled = Boolean(proposal);
  $("accuse").disabled = (remote && !joined) || proposal?.actor === player;
  $("withdraw").hidden = !proposal;
  $("accuse").textContent = proposal ? "Confirmar acusação" : "Acusar";
  $("attempts").textContent = round.attempts.length + " de 3 tentativas usadas" +
    (proposal ? " · " + proposal.actor + " propôs acusar " + dossier.suspects.find(person => person.id === proposal.suspect).name : "");
  $("accusation").hidden = Boolean(round.result);
  $("ask").disabled = Boolean(round.result);
  $("result").textContent = round.result ? (round.result.correct ? "Caso resolvido. " : "Tentativas esgotadas. ") + round.result.solution
    : round.attempts.length ? "Acusação incorreta. Revisem as evidências." : "";
  $("next").hidden = !round.result || state.index === catalog.length - 1;
}

function accept(data) {
  if (view?.id === data.id && view.revision > data.revision) return;
  const changedRoom = view?.id !== data.id;
  view = data;
  if (changedRoom) {
    const stored = JSON.parse(localStorage.getItem(roomKey) || "null");
    invite = data.invite ?? (stored?.id === data.id ? stored.invite : "") ?? "";
    localStorage.setItem(roomKey, JSON.stringify({id: data.id, invite}));
    disconnect?.();
    clearInterval(poll);
    if (data.remote) {
      disconnect = subscribe(data.id, refresh);
      poll = setInterval(refresh, 5000);
    }
  }
  render();
}

async function refresh() {
  if (!view || syncing || writing || document.hidden) return;
  syncing = true;
  const id = view.id;
  try {
    const data = await api("state", id);
    if (view?.id === id && data.revision > view.revision) accept(data);
  } catch {
    if (view?.id === id) $("room-status").textContent = "Sincronização temporariamente interrompida.";
  } finally {
    syncing = false;
  }
}

async function send(action, value) {
  if (writing) return;
  writing = true;
  $("notice").textContent = action === "ask" ? "Aguardando resposta do suspeito…" : "";
  const previous = view;
  try {
    const next = await api(action, previous?.id, value, previous?.dossier.id);
    if (previous && view?.id !== previous.id) return;
    if (action === "ask") {
      const entry = next.state.rounds[next.dossier.id].interviews.at(-1);
      hiddenAnswer = entry;
      accept(next);
      speak(entry.answer, entry);
    } else {
      if (action === "notes") noteBase = value.text;
      accept(next);
    }
    return next;
  } catch (error) {
    $("notice").textContent = error.message;
  } finally {
    writing = false;
  }
}

const draftKey = () => "jornada.draft." + view.id + "." + view.dossier.id;

async function saveNotes() {
  if (!view || saving || $("notes").value === noteBase) return;
  if (writing) {
    noteTimer = setTimeout(saveNotes, 1000);
    return;
  }
  saving = true;
  const text = $("notes").value;
  const next = await send("notes", {text, previous: noteBase});
  if (next) {
    if ($("notes").value === text) localStorage.removeItem(draftKey());
    else localStorage.setItem(draftKey(), JSON.stringify({text: $("notes").value, previous: noteBase}));
    $("notes-status").textContent = "Anotações salvas.";
  }
  saving = false;
}

const inviteParam = new URLSearchParams(location.hash.slice(1)).get("convite");
if (inviteParam) $("invite").value = inviteParam;
$("resume").onclick = () => resume();
$("local").onclick = () => send("create", {remote: false, name: $("player").value});
$("remote").onclick = () => send("create", {remote: true, name: $("player").value});
$("join-form").onsubmit = async event => {
  event.preventDefault();
  if (await send("join", $("invite").value.trim().toLowerCase())) history.replaceState(null, "", location.pathname);
};
$("leave").onclick = async () => {
  await saveNotes();
  disconnect?.();
  clearInterval(poll);
  clearTimeout(noteTimer);
  finishAudio(false);
  view = undefined;
  activeCase = undefined;
  $("notice").textContent = "";
  render();
};
$("share").onclick = async () => {
  const url = new URL(location.pathname, location.origin);
  url.hash = "convite=" + invite;
  $("invite-link").textContent = url.href;
  try {
    await navigator.clipboard.writeText(url.href);
    $("notice").textContent = "Convite copiado.";
  } catch {}
};
$("suspect").onchange = profile;
$("ask-form").onsubmit = async event => {
  event.preventDefault();
  const question = $("question").value;
  $("notice").textContent = "Aguardando resposta do suspeito…";
  if (await send("ask", {suspect: $("suspect").value, question}) && $("question").value === question) $("question").value = "";
};
$("stop").onclick = () => finishAudio();
$("notes").oninput = () => {
  clearTimeout(noteTimer);
  localStorage.setItem(draftKey(), JSON.stringify({text: $("notes").value, previous: noteBase}));
  $("notes-status").textContent = "Alterações aguardando salvamento.";
  noteTimer = setTimeout(saveNotes, 900);
};
$("save").onclick = saveNotes;
$("reload-notes").onclick = () => {
  localStorage.removeItem(draftKey());
  noteBase = view.state.rounds[view.dossier.id]?.notes ?? "";
  $("notes").value = noteBase;
  $("notes-status").textContent = "";
  $("reload-notes").hidden = true;
};
$("chat-form").onsubmit = async event => {
  event.preventDefault();
  const text = $("message").value;
  if (await send("message", text) && $("message").value === text) $("message").value = "";
};
$("accuse").onclick = () => send("accuse", $("accused").value);
$("withdraw").onclick = () => send("withdraw");
$("next").onclick = async () => {
  await saveNotes();
  if ($("notes").value === noteBase) await send("next");
};
$("install").onclick = async () => {
  if (installPrompt) {
    await installPrompt.prompt();
    installPrompt = undefined;
  } else {
    $("install-help").showModal();
  }
};
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
});
document.addEventListener("visibilitychange", refresh);
window.addEventListener("online", refresh);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
render();
function resume() {
  const storedRoom = JSON.parse(localStorage.getItem(roomKey) || "null");
  if (storedRoom && configured) api("state", storedRoom.id).then(accept).catch(error => { $("notice").textContent = error.message; });
}
if (!inviteParam) resume();
if (!configured) $("notice").textContent = "O servidor de jogo ainda precisa ser ativado. A instalação já está disponível.";
