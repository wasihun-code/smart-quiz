(function () {
  const state = {
    source: null,
    sourceLabel: null,
    extractedText: "",
    latestQuizSet: [],
    stagedQuizName: "",
    active: false,
    queue: [],
    questions: [],
    history: [],
    historyCursor: 0,
    correctCount: 0,
    incorrectCount: 0,
    activeSessionKey: null,
  };

  const elements = {
    // Import View Elements
    urlInput: document.getElementById("urlInput"),
    pdfInput: document.getElementById("pdfInput"),
    extractBtn: document.getElementById("extractBtn"),
    generateAiBtn: document.getElementById("generateAiBtn"),
    resetAllBtn: document.getElementById("resetAllBtn"),
    processingState: document.getElementById("processingState"),
    messageBox: document.getElementById("messageBox"),
    
    // Batch Import
    batchCollectionName: document.getElementById("batchCollectionName"),
    batchSubjectSelect: document.getElementById("batchSubjectSelect"),
    batchNewSubjectName: document.getElementById("batchNewSubjectName"),
    batchDuplicateAction: document.getElementById("batchDuplicateAction"),
    batchUrlsInput: document.getElementById("batchUrlsInput"),
    batchPdfInput: document.getElementById("batchPdfInput"),
    batchImportBtn: document.getElementById("batchImportBtn"),
    batchProcessingState: document.getElementById("batchProcessingState"),

    // Preview Elements
    previewCard: document.getElementById("previewCard"),
    previewSummary: document.getElementById("previewSummary"),
    previewQuestions: document.getElementById("previewQuestions"),
    previewValidation: document.getElementById("previewValidation"),
    quizNameInput: document.getElementById("quizNameInput"),
    singleCollectionName: document.getElementById("singleCollectionName"),
    singleSubjectSelect: document.getElementById("singleSubjectSelect"),
    singleNewSubjectName: document.getElementById("singleNewSubjectName"),
    saveCollectionBtn: document.getElementById("saveCollectionBtn"),
    startQuizBtn: document.getElementById("startQuizBtn"),

    // Full Page Quiz Elements
    fullPageQuiz: document.getElementById("fullPageQuiz"),
    quizTitle: document.getElementById("quizTitle"),
    quizProgress: document.getElementById("quizProgress"),
    questionText: document.getElementById("questionText"),
    qNumBadge: document.getElementById("qNumBadge"),
    optionsList: document.getElementById("optionsList"),
    confidentInput: document.getElementById("confidentInput"),
    quizForm: document.getElementById("quizForm"),
    feedbackBox: document.getElementById("feedbackBox"),
    prevQuestionBtn: document.getElementById("prevQuestionBtn"),
    nextQuestionBtn: document.getElementById("nextQuestionBtn"),
    exitQuizBtn: document.getElementById("exitQuizBtn"),
    submitAnswerBtn: document.getElementById("submitAnswerBtn"),
    quizMainContent: document.querySelector(".quiz-main-content"),
    statDone: document.getElementById("statDone"),
    statLeft: document.getElementById("statLeft"),
    statTotal: document.getElementById("statTotal"),
  };

  let lastDigitKey = "";
  let lastDigitAt = 0;
  const SESSION_PREFIX = "smart_quiz_session_";

  function cloneQuestions(questions) {
    return questions.map((q) => ({
      question: q.question,
      options: [...q.options],
      correct: q.correct,
      explanation: q.explanation || "",
    }));
  }

  function saveSession() {
    if (!state.active || !state.activeSessionKey) return;
    const data = {
      questions: state.questions,
      queue: state.queue,
      history: state.history,
      historyCursor: state.historyCursor,
      stagedQuizName: state.stagedQuizName,
      correctCount: state.correctCount,
      incorrectCount: state.incorrectCount
    };
    window.localStorage.setItem(SESSION_PREFIX + state.activeSessionKey, JSON.stringify(data));
  }

  function loadSession(key) {
    const saved = window.localStorage.getItem(SESSION_PREFIX + key);
    if (!saved) return null;
    try { return JSON.parse(saved); } catch (e) { return null; }
  }

  function clearSession(key) {
    window.localStorage.removeItem(SESSION_PREFIX + key);
  }

  function showMessage(kind, text) {
    elements.messageBox.className = `alert alert-${kind} mt-3 mb-0`;
    elements.messageBox.textContent = text;
    elements.messageBox.classList.remove("d-none");
  }

  function hideMessage() { elements.messageBox.classList.add("d-none"); }

  function showValidation(message) {
    elements.previewValidation.textContent = message;
    elements.previewValidation.classList.remove("d-none");
  }

  function hideValidation() { elements.previewValidation.classList.add("d-none"); }

  function showFeedback(kind, html) {
    elements.feedbackBox.className = `alert alert-${kind} shadow-sm border-0 p-4 mb-5 animate__animated animate__fadeIn`;
    elements.feedbackBox.innerHTML = "";
    if (typeof html === "string") {
      const block = document.createElement("div");
      block.className = "text-pre";
      block.textContent = html;
      elements.feedbackBox.appendChild(block);
    } else if (html) {
      elements.feedbackBox.appendChild(html);
    }
    elements.feedbackBox.classList.remove("d-none");
  }

  function hideFeedback() { elements.feedbackBox.classList.add("d-none"); }

  function setProcessing(active) {
    elements.processingState.classList.toggle("d-none", !active);
    elements.extractBtn.disabled = active;
    elements.generateAiBtn.disabled = active || !state.extractedText;
  }

  function setBatchProcessing(active) {
    elements.batchProcessingState.classList.toggle("d-none", !active);
    elements.batchImportBtn.disabled = active;
  }

  function clearPreview() {
    state.latestQuizSet = [];
    state.stagedQuizName = "";
    elements.previewCard.classList.add("d-none");
    elements.previewSummary.textContent = "";
    elements.previewQuestions.innerHTML = "";
    elements.quizNameInput.value = "";
    elements.singleCollectionName.value = "";
    elements.singleNewSubjectName.value = "";
    hideValidation();
  }

  function renderPreview() {
    if (!state.latestQuizSet.length) {
      clearPreview();
      return;
    }

    elements.previewSummary.textContent = `${state.latestQuizSet.length} question(s) extracted from ${state.sourceLabel}.`;
    elements.previewQuestions.innerHTML = "";
    state.latestQuizSet.slice(0, 3).forEach((q, i) => {
      const div = document.createElement("div");
      div.className = "border rounded-3 p-3 bg-light-subtle";
      div.innerHTML = `
        <div class="fw-bold mb-2">Question ${i + 1}</div>
        <div class="text-pre mb-2">${escapeHtml(q.question)}</div>
        <ul class="small text-muted mb-0">
          ${q.options.map(opt => `<li>${escapeHtml(opt)}</li>`).join("")}
        </ul>
      `;
      elements.previewQuestions.appendChild(div);
    });
    
    elements.previewCard.classList.remove("d-none");
    elements.saveCollectionBtn.disabled = false;
    elements.startQuizBtn.disabled = false;
    elements.previewCard.scrollIntoView({ behavior: 'smooth' });
  }

  function escapeHtml(value) {
    return String(value || "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function renderFormattedText(text) {
    if (!text) return "";
    
    // 1. Escape HTML first
    let escaped = escapeHtml(text);
    
    // 2. Identify code blocks (more refined heuristic)
    const codeMarkers = [';', '{', '}', '#include', 'int ', 'public ', 'def ', 'function', 'var ', 'let ', 'const '];
    const lines = escaped.split('\n');
    let result = [];
    let inCode = false;
    let currentBlock = [];

    lines.forEach(line => {
      const trimmed = line.trim();
      // Only start code block if it has a marker AND is either indented or contains common code symbols
      const isCodeLine = codeMarkers.some(m => line.includes(m)) && (trimmed.endsWith(';') || trimmed.endsWith('{') || trimmed.endsWith('}') || line.startsWith('  ') || line.startsWith('\t'));
      
      if (isCodeLine || (inCode && trimmed === "")) {
        if (!inCode) inCode = true;
        currentBlock.push(line);
      } else {
        if (inCode) {
          if (currentBlock.length > 0) {
            result.push(`<pre class="code-block"><code>${currentBlock.join('\n')}</code></pre>`);
          }
          currentBlock = [];
          inCode = false;
        }
        result.push(line);
      }
    });
    
    if (inCode && currentBlock.length > 0) {
      result.push(`<pre class="code-block"><code>${currentBlock.join('\n')}</code></pre>`);
    }

    // Join and handle line breaks for non-code parts
    return result.map(part => {
      if (part.startsWith('<pre')) return part;
      return part.replace(/\n/g, '<br>');
    }).join('\n');
  }

  function buildOptionCard(option, index, stateClass = "", selected = false, disabled = false) {
    const label = document.createElement("label");
    label.className = `option-card${stateClass ? ` ${stateClass}` : ""}${selected ? " selected" : ""}`;

    const input = document.createElement("input");
    input.className = "form-check-input d-none";
    input.type = "radio";
    input.name = "answer";
    input.value = String(index);
    input.checked = selected;
    input.disabled = disabled;

    const letter = document.createElement("span");
    letter.className = "option-letter";
    letter.textContent = String.fromCharCode(65 + index);

    const text = document.createElement("span");
    text.className = "option-text text-pre";
    text.innerHTML = renderFormattedText(option);

    label.appendChild(input);
    label.appendChild(letter);
    label.appendChild(text);
    
    let lastTap = 0;
    if (!disabled) {
      label.onclick = (e) => {
        const now = Date.now();
        const isDoubleClick = now - lastTap < 400;
        
        elements.optionsList.querySelectorAll(".option-card").forEach(c => c.classList.remove("selected"));
        label.classList.add("selected");
        input.checked = true;
        
        if (isDoubleClick) {
          lastTap = 0; // Reset
          elements.quizForm.requestSubmit();
        } else {
          lastTap = now;
        }
      };
    }
    
    return label;
  }

  function buildFeedbackNode(step) {
    const wrapper = document.createElement("div");
    const correctLetter = String.fromCharCode(65 + step.question.correct);
    const selectedLetter = String.fromCharCode(65 + step.selectedIndex);

    wrapper.innerHTML = `
      <div class="fw-bold h5 mb-2 ${step.isCorrect ? 'text-success' : 'text-danger'}">
        ${step.isCorrect ? "✓ Correct!" : "✗ Incorrect"}
      </div>
      <div class="mb-2">
        ${step.isCorrect 
          ? `The answer is indeed <strong>${correctLetter}</strong>.` 
          : `You chose ${selectedLetter}, but the correct answer is <strong>${correctLetter}</strong>.`}
      </div>
      <div class="small text-muted mb-3">${step.statusText}</div>
    `;

    if (!step.isCorrect && step.question.explanation) {
      const exp = document.createElement("div");
      exp.className = "mt-3 pt-3 border-top";
      exp.innerHTML = `
        <div class="fw-bold small text-primary mb-2">EXPLANATION</div>
        <div class="text-pre text-body-secondary">${renderFormattedText(step.question.explanation)}</div>
      `;
      wrapper.appendChild(exp);
    }

    return wrapper;
  }

  function renderQuiz() {
    if (!state.active) {
      elements.fullPageQuiz.classList.add("d-none");
      document.body.style.overflow = "";
      return;
    }

    elements.fullPageQuiz.classList.remove("d-none");
    document.body.style.overflow = "hidden";
    
    elements.quizTitle.textContent = state.stagedQuizName;
    
    const doneCount = state.questions.length - state.queue.length;
    const progress = (doneCount / state.questions.length) * 100;
    elements.quizProgress.style.width = `${progress}%`;

    elements.statDone.textContent = doneCount;
    elements.statLeft.textContent = state.queue.length;
    elements.statTotal.textContent = state.questions.length;

    elements.optionsList.innerHTML = "";
    elements.feedbackBox.classList.add("d-none");

    if (state.historyCursor < state.history.length) {
      // Viewing feedback/history
      const step = state.history[state.historyCursor];
      elements.qNumBadge.textContent = state.historyCursor + 1;
      elements.questionText.innerHTML = renderFormattedText(step.question.question);
      
      step.question.options.forEach((opt, i) => {
        let cls = "";
        if (i === step.question.correct) cls = "correct";
        else if (i === step.selectedIndex) cls = "incorrect";
        elements.optionsList.appendChild(buildOptionCard(opt, i, cls, i === step.selectedIndex, true));
      });

      elements.confidentInput.checked = step.confident;
      elements.confidentInput.disabled = true;
      elements.submitAnswerBtn.classList.add("d-none");
      showFeedback(step.isCorrect ? "success" : "danger", buildFeedbackNode(step));
      
      // Auto-scroll to feedback if it's not the first load of the history item
      elements.feedbackBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      // Prompting for new answer
      elements.quizMainContent.scrollTop = 0;
      const qIndex = state.queue[0];
      if (qIndex === undefined) {
        state.active = false;
        if (state.activeSessionKey) clearSession(state.activeSessionKey);
        alert("Congratulations! You've mastered all questions in this session.");
        renderQuiz();
        return;
      }
      
      const q = state.questions[qIndex];
      elements.qNumBadge.textContent = state.history.length + 1;
      elements.questionText.innerHTML = renderFormattedText(q.question);
      
      q.options.forEach((opt, i) => {
        elements.optionsList.appendChild(buildOptionCard(opt, i));
      });

      elements.confidentInput.checked = true;
      elements.confidentInput.disabled = false;
      elements.submitAnswerBtn.classList.remove("d-none");
    }

    elements.prevQuestionBtn.disabled = state.historyCursor === 0;
    elements.nextQuestionBtn.disabled = state.historyCursor >= state.history.length;
    
    saveSession();
  }

  async function handleExtraction() {
    const url = elements.urlInput.value.trim();
    const file = elements.pdfInput.files[0];
    if (!url && !file) return;

    const formData = new FormData();
    if (url) formData.append("url", url);
    if (file) formData.append("file", file);

    setProcessing(true);
    try {
      const response = await fetch("/extract", { method: "POST", body: formData });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);

      state.source = payload.source.toUpperCase();
      state.sourceLabel = payload.source_label || state.source;
      state.extractedText = payload.text;
      state.latestQuizSet = cloneQuestions(payload.questions);
      
      if (state.latestQuizSet.length) {
        showMessage("success", `Found ${state.latestQuizSet.length} questions.`);
        renderPreview();
      } else {
        showMessage("warning", payload.parse_warning || "No MCQs found.");
      }
    } catch (e) {
      showMessage("danger", e.message);
    } finally {
      setProcessing(false);
    }
  }

  async function handleAiGeneration() {
    if (!state.extractedText) return;
    setProcessing(true);
    try {
      const response = await fetch("/generate-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: state.extractedText }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);

      state.latestQuizSet = cloneQuestions(payload.questions);
      showMessage("success", `Generated ${state.latestQuizSet.length} questions.`);
      renderPreview();
    } catch (e) {
      showMessage("danger", e.message);
    } finally {
      setProcessing(false);
    }
  }

  async function handleBatchImport() {
    const colName = elements.batchCollectionName.value.trim();
    if (!colName) return;

    const urls = elements.batchUrlsInput.value.split("\n").filter(u => u.trim());
    const files = [...elements.batchPdfInput.files];
    if (!urls.length && !files.length) return;

    setBatchProcessing(true);
    const formData = new FormData();
    formData.append("collection_name", colName);
    urls.forEach(u => formData.append("urls", u));
    files.forEach(f => formData.append("files", f));

    try {
      const res = await fetch("/batch-extract", { method: "POST", body: formData });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error);

      await window.SmartCollections.saveBatchResults({
        subjectId: elements.batchSubjectSelect.value,
        newSubjectName: elements.batchNewSubjectName.value,
        collectionName: colName,
        duplicateAction: elements.batchDuplicateAction.value,
        results: payload.results,
      });

      window.AppUI.showView("subjectsSection");
    } catch (e) {
      showMessage("danger", e.message);
    } finally {
      setBatchProcessing(false);
    }
  }

  function startQuizSession(questions, title, sessionKey = null) {
    if (sessionKey) {
      const saved = loadSession(sessionKey);
      if (saved) {
        state.active = true;
        state.activeSessionKey = sessionKey;
        state.questions = saved.questions;
        state.queue = saved.queue;
        state.history = saved.history;
        state.historyCursor = saved.historyCursor;
        state.stagedQuizName = saved.stagedQuizName;
        state.correctCount = saved.correctCount || 0;
        state.incorrectCount = saved.incorrectCount || 0;
        renderQuiz();
        return;
      }
    }

    state.active = true;
    state.activeSessionKey = sessionKey;
    state.questions = cloneQuestions(questions);
    state.queue = state.questions.map((_, i) => i);
    state.history = [];
    state.historyCursor = 0;
    state.stagedQuizName = title;
    state.correctCount = 0;
    state.incorrectCount = 0;
    renderQuiz();
  }

  let autoProgressionTimer = null;

  function handleSubmit(e) {
    e.preventDefault();
    if (!state.active || state.historyCursor < state.history.length) return;

    const selected = document.querySelector('input[name="answer"]:checked');
    if (!selected) return;

    const idx = Number(selected.value);
    const qIndex = state.queue.shift();
    const q = state.questions[qIndex];
    const isCorrect = idx === q.correct;
    const confident = elements.confidentInput.checked;

    let status = "";
    if (isCorrect) {
      state.correctCount++;
      if (!confident) {
        state.queue.push(qIndex);
        status = "Correct, but since you weren't confident, it stays in the loop.";
      } else {
        status = "Correct and confident! This question has been mastered.";
      }
    } else {
      state.incorrectCount++;
      state.queue.push(qIndex);
      status = "Incorrect. This question will return later in the session.";
    }

    state.history.push({
      question: q,
      selectedIndex: idx,
      isCorrect,
      confident,
      statusText: status
    });
    
    state.historyCursor = state.history.length - 1;
    renderQuiz();

    // Auto-progress if correct
    if (isCorrect) {
      if (autoProgressionTimer) clearTimeout(autoProgressionTimer);
      autoProgressionTimer = setTimeout(() => {
        if (state.active && state.historyCursor === state.history.length - 1) {
          state.historyCursor = state.history.length;
          renderQuiz();
        }
      }, 800);
    }
  }

  function handleNavigation(key) {
    if (!state.active) return false;
    const lower = key.toLowerCase();

    if (autoProgressionTimer) {
      clearTimeout(autoProgressionTimer);
      autoProgressionTimer = null;
    }

    if (key === "Escape") {
      state.active = false;
      renderQuiz();
      return true;
    }

    if (state.historyCursor < state.history.length) {
      if (lower === "n" || key === "ArrowRight") {
        if (state.historyCursor < state.history.length - 1) {
          state.historyCursor++;
        } else {
          state.historyCursor = state.history.length;
        }
        renderQuiz();
        return true;
      }
      if (lower === "p" || key === "ArrowLeft") {
        if (state.historyCursor > 0) state.historyCursor--;
        renderQuiz();
        return true;
      }
    } else {
      if (["1", "2", "3", "4"].includes(key)) {
        const i = Number(key) - 1;
        const opts = elements.optionsList.querySelectorAll("input");
        if (opts[i]) {
          opts[i].checked = true;
          elements.optionsList.querySelectorAll(".option-card").forEach(c => c.classList.remove("selected"));
          opts[i].parentElement.classList.add("selected");
          
          const now = Date.now();
          if (lastDigitKey === key && now - lastDigitAt < 500) {
            elements.quizForm.requestSubmit();
          }
          lastDigitKey = key;
          lastDigitAt = now;
          return true;
        }
      }
      
      if (lower === "y") {
        elements.confidentInput.checked = !elements.confidentInput.checked;
        return true;
      }

      if (key === "Enter") {
        elements.quizForm.requestSubmit();
        return true;
      }
    }
    return false;
  }

  elements.extractBtn.onclick = handleExtraction;
  elements.generateAiBtn.onclick = handleAiGeneration;
  elements.batchImportBtn.onclick = handleBatchImport;
  elements.saveCollectionBtn.onclick = async () => {
    const qName = elements.quizNameInput.value.trim();
    const cName = elements.singleCollectionName.value.trim();
    if (!qName || !cName) return showValidation("Quiz and Collection names are required.");
    
    await window.SmartCollections.saveSingleQuiz({
      subjectId: elements.singleSubjectSelect.value,
      newSubjectName: elements.singleNewSubjectName.value,
      collectionName: cName,
      quiz: { title: qName, questions: state.latestQuizSet }
    });
    window.AppUI.showView("subjectsSection");
  };

  elements.startQuizBtn.onclick = () => {
    const qName = elements.quizNameInput.value.trim() || "Unsaved Quiz";
    startQuizSession(state.latestQuizSet, qName);
  };

  elements.exitQuizBtn.onclick = () => {
    state.active = false;
    renderQuiz();
  };

  elements.quizForm.onsubmit = handleSubmit;
  elements.prevQuestionBtn.onclick = () => { if (state.historyCursor > 0) { state.historyCursor--; renderQuiz(); } };
  elements.nextQuestionBtn.onclick = () => { 
    if (state.historyCursor < state.history.length - 1) {
      state.historyCursor++;
    } else {
      state.historyCursor = state.history.length;
    }
    renderQuiz();
  };

  window.SmartQuiz = {
    startQuizFromSaved(quizzes, title, sessionKey = null) {
      const questions = quizzes.flatMap(q => q.questions);
      startQuizSession(questions, title, sessionKey);
    },
    handleNavigationShortcut: handleNavigation,
    refreshSubjectOptions() {
      const opts = window.SmartCollections.getSubjectOptions();
      elements.singleSubjectSelect.innerHTML = opts;
      elements.batchSubjectSelect.innerHTML = opts;
    }
  };
})();
