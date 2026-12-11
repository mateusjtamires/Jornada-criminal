import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMove, initialState } from "../supabase/functions/jornada/game.mjs";
import { catalog } from "../catalog.js";

const suspects = [["a"], ["b"], ["c"], ["d"]];
const cases = catalog.map(({id}) => ({id, suspects, culprit: "d", solution: "Solução de teste"}));

test("aplica as pontuações de todas as tentativas, inclusive esgotamento", () => {
  for (const [attempts, expected] of [
    [["d"], 100], [["a", "d"], 70], [["a", "b", "d"], 40], [["a", "b", "c"], 0],
  ]) {
    const state = initialState();
    for (const id of attempts) applyMove(state, cases, "Mateus", "accuse", id, false);
    assert.equal(state.rounds[cases[0].id].result.score, expected);
    assert.throws(() => applyMove(state, cases, "Mateus", "accuse", "d", false), /Caso encerrado/);
  }
});

test("só registra uma tentativa remota após confirmação da outra pessoa", () => {
  const state = initialState();
  applyMove(state, cases, "Mateus", "accuse", "d", true);
  assert.equal(state.rounds[cases[0].id].attempts.length, 0);
  assert.throws(() => applyMove(state, cases, "Mateus", "accuse", "d", true), /outra pessoa/);
  assert.throws(() => applyMove(state, cases, "Tamires", "accuse", "c", true), /outra pessoa/);
  applyMove(state, cases, "Tamires", "withdraw", null, true);
  assert.equal(state.rounds[cases[0].id].proposal, undefined);
  assert.equal(state.rounds[cases[0].id].attempts.length, 0);
  applyMove(state, cases, "Mateus", "accuse", "d", true);
  applyMove(state, cases, "Tamires", "accuse", "d", true);
  assert.equal(state.rounds[cases[0].id].result.score, 100);
});

test("desbloqueia a campanha um caso de cada vez", () => {
  const state = initialState();
  for (let index = 0; index < cases.length; index++) {
    assert.throws(() => applyMove(state, cases, "Mateus", "next", null, false), /Conclua/);
    assert.equal(state.index, index);
    applyMove(state, cases, "Mateus", "accuse", "d", false);
    if (index < cases.length - 1) applyMove(state, cases, "Tamires", "next", null, false);
  }
  assert.throws(() => applyMove(state, cases, "Mateus", "next", null, false), /Conclua/);
});

test("preserva caderno, chat e memória do suspeito e rejeita sobrescrita de notas", () => {
  const state = initialState();
  const record = {suspect: "a", question: "Onde estava?", answer: "No balcão."};
  applyMove(state, cases, "Mateus", "ask", record, true);
  applyMove(state, cases, "Tamires", "notes", {previous: "", text: "Conferir o balcão."}, true);
  applyMove(state, cases, "Mateus", "message", "Vou verificar.", true);
  assert.throws(() => applyMove(state, cases, "Mateus", "notes", {previous: "", text: "Ocorrência."}, true), /mudou/);
  const round = state.rounds[cases[0].id];
  assert.equal(round.notes, "Conferir o balcão.");
  assert.equal(round.interviews[0].answer, record.answer);
  assert.equal(state.chat[0].text, "Vou verificar.");
});
