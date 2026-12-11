export const scores = [100, 70, 40];

export function applyMove(state, cases, actor, action, value, remote) {
  const item = cases[state.index];
  if (!item) throw new Error("Caso indisponível.");
  const round = state.rounds[item.id] ??= { attempts: [], interviews: [], notes: "" };
  if (action === "message") {
    state.chat.push({ actor, text: value, time: Date.now() });
    return;
  }
  if (action === "notes") {
    if (round.notes !== value.previous) throw new Error("O caderno mudou. Revise a versão atual antes de salvar.");
    round.notes = value.text;
    return;
  }
  if (action === "next") {
    if (!round.result || state.index >= cases.length - 1) throw new Error("Conclua a investigação primeiro.");
    state.index++;
    return;
  }
  if (round.result) throw new Error("Caso encerrado.");
  if (action === "ask") {
    round.interviews.push({ actor, ...value, time: Date.now() });
    return;
  }
  if (action === "withdraw") {
    if (round.proposal) delete round.proposal;
    return;
  }
  if (action !== "accuse") throw new Error("Ação inválida.");
  if (!item.suspects.some(([id]) => id === value)) throw new Error("Escolha um suspeito.");
  if (round.attempts.includes(value)) throw new Error("Esse suspeito já foi descartado.");
  if (remote) {
    if (!round.proposal) {
      round.proposal = { suspect: value, actor };
      return;
    }
    if (round.proposal.actor === actor || round.proposal.suspect !== value) {
      throw new Error("A outra pessoa deve confirmar o suspeito proposto.");
    }
    delete round.proposal;
  }
  round.attempts.push(value);
  const correct = value === item.culprit;
  if (correct || round.attempts.length === scores.length) {
    round.result = { correct, score: correct ? scores[round.attempts.length - 1] : 0, solution: item.solution };
  }
}

export function initialState() {
  return { index: 0, rounds: {}, chat: [] };
}
