"use strict";

const QUESTION_COUNT = 60;
const QUESTION_MS = 30_000;
const STORAGE_KEY = "prova-online-tentativa";
const RESULTS_KEY = "prova-online-resultados";
const localMode = location.protocol === "file:";
const $ = (id) => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat("pt-PT", {
  dateStyle: "short", timeStyle: "short", timeZone: "Africa/Luanda"
});
const gradeFormat = new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 2 });
let exams = [];
let attempt = null;
let checkingName = false;
let currentResult = null;
let savingResult = false;
let catalogueStatus = "A carregar as avaliações…";

function requiredText(value) {
  return typeof value === "string" && value.trim() !== "";
}

function parseDate(value) {
  if (typeof value !== "string") return NaN;
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return NaN;
  const local = Date.parse(match[1] + "T" + match[2] + (match[3] || ":00") + "Z");
  if (!Number.isFinite(local) || !new Date(local).toISOString().startsWith(match[1] + "T" + match[2])) return NaN;
  return Date.parse(value);
}

function validate(data) {
  if (!Array.isArray(data?.provas) || !data.provas.length) {
    throw new Error("O ficheiro deve incluir uma lista «provas» com pelo menos uma avaliação.");
  }

  const catalogue = data.provas.map((exam, index) => {
    const label = "Prova " + (index + 1);
    if (!requiredText(exam?.curso) || !requiredText(exam.classe)) {
      throw new Error(label + " deve indicar o curso e a classe como texto.");
    }
    const start = parseDate(exam.inicio);
    const end = parseDate(exam.fim);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      throw new Error(label + " precisa de um intervalo válido com fuso horário, por exemplo 2026-12-04T09:00:00+01:00.");
    }
    if (!Array.isArray(exam.perguntas) || exam.perguntas.length < QUESTION_COUNT) {
      throw new Error(label + " deve ter pelo menos " + QUESTION_COUNT + " perguntas.");
    }
    exam.perguntas.forEach((question, position) => {
      if (!requiredText(question?.enunciado) || !Array.isArray(question.opcoes) ||
          question.opcoes.length < 2 || !Array.from(question.opcoes).every(requiredText) ||
          !Number.isInteger(question.correta) || question.correta < 0 || question.correta >= question.opcoes.length) {
        throw new Error(label + ", pergunta " + (position + 1) + " tem dados inválidos. Confirma o enunciado, as opções e o índice da resposta correcta.");
      }
    });
    return { ...exam, curso: exam.curso.trim(), classe: exam.classe.trim(), start, end };
  }).sort((first, second) => first.start - second.start);

  const groups = new Map();
  for (const exam of catalogue) {
    const key = JSON.stringify([exam.curso, exam.classe]);
    if (groups.get(key) > exam.start) {
      throw new Error("Há horários sobrepostos para " + exam.curso + " / " + exam.classe + ".");
    }
    groups.set(key, exam.end);
  }
  return catalogue;
}

function populate(select, values, placeholder) {
  const unique = [...new Set(values)].sort((first, second) => first.localeCompare(second, "pt"));
  select.replaceChildren(new Option(placeholder, ""), ...unique.map((value) => new Option(value, value)));
  select.disabled = !unique.length;
  if (unique.length === 1) select.value = unique[0];
}

function refreshClasses() {
  populate($("class"), exams.filter((exam) => exam.curso === $("course").value).map((exam) => exam.classe), "Escolhe a classe");
  refreshSchedule();
}

function setCatalogue(catalogue) {
  exams = catalogue;
  populate($("course"), exams.map((exam) => exam.curso), "Escolhe o curso");
  refreshClasses();
}

function matchingExams() {
  return exams.filter((exam) => exam.curso === $("course").value && exam.classe === $("class").value);
}

function activeExam(now) {
  return matchingExams().find((exam) => exam.start <= now && now < exam.end);
}

function selectQuestions(bank) {
  if (bank.length === QUESTION_COUNT) return bank;
  const questions = bank.slice();
  for (let index = 0; index < QUESTION_COUNT; index++) {
    const randomIndex = index + Math.floor(Math.random() * (questions.length - index));
    [questions[index], questions[randomIndex]] = [questions[randomIndex], questions[index]];
  }
  return questions.slice(0, QUESTION_COUNT);
}

function refreshSchedule() {
  if ($("entry").hidden) return;
  const now = Date.now();
  const matches = matchingExams();
  const active = activeExam(now);
  const upcoming = matches.find((exam) => now < exam.start);
  const scheduled = active || upcoming || matches.at(-1);
  let message = "Selecciona o curso e a classe para veres o horário.";
  if (catalogueStatus) message = catalogueStatus;
  else if (scheduled) {
    const status = active ? "Prova disponível" : upcoming ? "A prova ainda não começou" : "Horário encerrado";
    message = status + "\n" + dateFormat.format(scheduled.start) + " a " + dateFormat.format(scheduled.end) + " (Angola)";
    if (active && active.end - now < QUESTION_COUNT * QUESTION_MS) message += "\nA prova termina à hora marcada.";
  }
  if ($("schedule").textContent !== message) $("schedule").textContent = message;
  $("start").disabled = checkingName || !active || !$("name").value.trim();
}

async function loadCatalogue() {
  try {
    let data;
    if (localMode) {
      data = await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "catalogo-local.js";
        script.onload = () => resolve(window.catalogoLocal);
        script.onerror = () => reject(new Error("Catálogo local indisponível."));
        document.head.append(script);
      });
    } else {
      const response = await fetch("provas.json", { cache: "no-store" });
      if (!response.ok) throw new Error("Catálogo indisponível.");
      data = await response.json();
    }
    const catalogue = validate(data);
    catalogueStatus = "";
    setCatalogue(catalogue);
  } catch (error) {
    console.error("Erro ao carregar provas.json:", error);
    catalogueStatus = "Não foi possível carregar as avaliações. Actualiza a página ou contacta o responsável pela prova.";
    refreshSchedule();
  }
}

function show(stage) {
  document.body.dataset.stage = stage;
  for (const id of ["entry", "exam", "result"]) $(id).hidden = id !== stage;
  if (stage === "entry") refreshSchedule();
}

function renderQuestion() {
  const question = attempt.exam.perguntas[attempt.index];
  $("exam-label").textContent = "PERGUNTA " + (attempt.index + 1) + " DE " + QUESTION_COUNT;
  $("progress").value = attempt.index + 1;
  $("question-title").textContent = question.enunciado;
  $("answers").replaceChildren(...question.opcoes.map((option, index) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    const text = document.createElement("span");
    label.className = "option";
    input.type = "radio";
    input.name = "answer";
    input.value = index;
    text.textContent = option;
    label.append(input, text);
    return label;
  }));
  $("next").textContent = attempt.index === QUESTION_COUNT - 1 ? "Concluir prova" : "Confirmar resposta";
  $("next").disabled = true;
  $("question-title").focus();
}

function formatClock(ms) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

function renderClock(id, ms) {
  const clock = $(id);
  clock.textContent = formatClock(ms);
  clock.classList.toggle("urgent", ms <= 10_000);
}

function resultData(reason) {
  return {
    id: attempt.id,
    total: attempt.exam.perguntas.length,
    name: attempt.name, course: attempt.exam.curso, group: attempt.exam.classe,
    correct: attempt.correct, answered: attempt.answered, reason
  };
}

function nameKey(name) {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

function localResults() {
  return JSON.parse(localStorage.getItem(RESULTS_KEY) || "[]");
}

function resultRequest(action, data) {
  return fetch("api/resultados/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    keepalive: true
  });
}

async function alreadyRegistered(name) {
  if (localMode) return localResults().some((row) => nameKey(row.nome) === nameKey(name));
  const response = await resultRequest("consultar", { nome: name });
  if (!response.ok) throw new Error("Consulta indisponível.");
  return (await response.json()).existe;
}

async function registerResult(data) {
  const record = {
    nome: data.name, nota: Number((data.correct * 20 / (data.total ?? 30)).toFixed(2)),
    curso: data.course, classe: data.group,
    tentativa: data.id
  };
  if (localMode) {
    const rows = localResults();
    const existing = rows.find((row) => nameKey(row.nome) === nameKey(record.nome));
    if (existing) return existing.tentativa === record.tentativa;
    rows.push({ ...record, registadoEm: new Date().toISOString() });
    localStorage.setItem(RESULTS_KEY, JSON.stringify(rows));
    return true;
  }
  const response = await resultRequest("registar", record);
  if (response.status === 409) return false;
  if (!response.ok) throw new Error("Registo indisponível.");
  return true;
}

async function persistCurrentResult() {
  if (!currentResult?.id || currentResult.registered || savingResult) return;
  savingResult = true;
  $("back").disabled = true;
  $("retry-save").hidden = true;
  $("save-status").textContent = "A guardar a nota…";
  try {
    const saved = await registerResult(currentResult);
    currentResult.registered = true;
    currentResult.duplicate = !saved;
    saveResult(currentResult);
    renderSaveStatus(currentResult);
  } catch {
    $("save-status").textContent = "Não foi possível guardar a nota. Tenta novamente.";
    $("retry-save").hidden = false;
  } finally {
    savingResult = false;
  }
}

function renderSaveStatus(data) {
  $("save-status").textContent = data.duplicate ? "Este aluno já tem uma nota registada. A nota anterior foi preservada." :
    data.registered ? (localMode ? "Nota guardada neste navegador." : "Nota guardada no registo de resultados.") : "";
  $("back").disabled = false;
  $("export-results").hidden = !localMode || !data.registered;
}

function saveResult(data) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // A prova continua quando o navegador bloqueia o armazenamento.
  }
}

function showResult(data) {
  currentResult = data;
  const total = data.total ?? 30;
  $("student-name").textContent = data.name;
  $("student").textContent = [data.course, data.group].join(" · ");
  $("grade").textContent = gradeFormat.format(data.correct * 20 / total);
  $("reason").textContent = data.reason;
  $("breakdown").replaceChildren(...[
    [data.correct, "certas"], [data.answered - data.correct, "erradas"],
    [total - data.answered, "sem resposta"]
  ].map(([value, title]) => {
    const group = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = value;
    description.textContent = title;
    group.append(term, description);
    return group;
  }));
  show("result");
  renderSaveStatus(data);
  persistCurrentResult();
  $("result-title").focus();
}

function finish(reason) {
  if (!attempt) return;
  const data = resultData(reason);
  attempt = null;
  saveResult(data);
  showResult(data);
}

const interrupted = "A prova foi encerrada porque saíste da janela ou mudaste de aba.";

function updateTimer(now = Date.now()) {
  if (!attempt) return false;
  if (now >= attempt.endAt) {
    finish("O tempo da prova terminou.");
    return false;
  }
  if (now >= attempt.questionEnd) {
    const expired = Math.floor((now - attempt.questionEnd) / QUESTION_MS) + 1;
    attempt.index += expired;
    if (attempt.index >= QUESTION_COUNT) {
      finish("Chegaste ao fim das perguntas.");
      return false;
    }
    attempt.questionEnd += expired * QUESTION_MS;
    renderQuestion();
    renderClock("question-clock", Math.min(attempt.questionEnd, attempt.endAt) - now);
    renderClock("exam-clock", attempt.endAt - now);
    return false;
  }
  renderClock("question-clock", Math.min(attempt.questionEnd, attempt.endAt) - now);
  renderClock("exam-clock", attempt.endAt - now);
  return true;
}

$("course").addEventListener("change", refreshClasses);
$("class").addEventListener("change", refreshSchedule);
function entryMessage(message) {
  $("entry-message").textContent = message;
  $("entry-message").hidden = !message;
}

$("name").addEventListener("input", () => {
  entryMessage("");
  refreshSchedule();
});
$("entry-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $("name").value.trim();
  if (attempt || checkingName || !activeExam(Date.now()) || !name) {
    refreshSchedule();
    return;
  }
  checkingName = true;
  entryMessage("");
  refreshSchedule();
  try {
    if (await alreadyRegistered(name)) {
      if (nameKey($("name").value) === nameKey(name)) {
        entryMessage("Este aluno já tem uma nota registada e não pode iniciar outra prova.");
      }
      return;
    }
  } catch {
    entryMessage("Não foi possível consultar o registo de alunos. Tenta novamente.");
    return;
  } finally {
    checkingName = false;
    refreshSchedule();
  }
  const now = Date.now();
  const exam = activeExam(now);
  if (!exam || nameKey($("name").value) !== nameKey(name)) return;
  attempt = {
    id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    exam: { ...exam, perguntas: selectQuestions(exam.perguntas) },
    name, index: 0, answered: 0, correct: 0,
    endAt: Math.min(exam.end, now + QUESTION_COUNT * QUESTION_MS),
    questionEnd: now + QUESTION_MS
  };
  saveResult(resultData(interrupted));
  show("exam");
  renderQuestion();
  updateTimer();
});
$("answers").addEventListener("change", () => {
  $("next").disabled = !$("answers").querySelector(":checked");
});
$("answer-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const now = Date.now();
  if (!updateTimer(now)) return;
  const selected = $("answers").querySelector(":checked");
  if (!selected) return;
  attempt.answered++;
  if (Number(selected.value) === attempt.exam.perguntas[attempt.index].correta) attempt.correct++;
  attempt.index++;
  if (attempt.index === QUESTION_COUNT) {
    finish("Concluíste a prova.");
    return;
  }
  saveResult(resultData(interrupted));
  attempt.questionEnd = now + QUESTION_MS;
  renderQuestion();
  updateTimer();
});

window.addEventListener("blur", () => finish(interrupted));
window.addEventListener("pagehide", () => finish(interrupted));
window.addEventListener("online", persistCurrentResult);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) finish(interrupted);
});
$("back").addEventListener("click", () => {
  currentResult = null;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // O botão continua a funcionar sem armazenamento.
  }
  show("entry");
  $("name").focus();
});
$("retry-save").addEventListener("click", persistCurrentResult);
$("export-results").addEventListener("click", () => {
  const link = document.createElement("a");
  const blob = new Blob([JSON.stringify(localResults(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = "resultados.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

setCatalogue([]);
$("admin-link").hidden = localMode;
try {
  const previous = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
  if (previous) showResult(previous);
} catch {
  // O portal pode ser usado mesmo sem recuperar a tentativa anterior.
}

loadCatalogue();
setInterval(() => {
  if (attempt) updateTimer();
  else refreshSchedule();
}, 200);
