(function () {
  const STORAGE_KEY = "smartQuizDataV2";
  const MIGRATED_KEY = "smartQuizMigrated";

  const elements = {
    subjectList: document.getElementById("subjectList"),
    subjectNameInput: document.getElementById("subjectNameInput"),
    createSubjectBtn: document.getElementById("createSubjectBtn"),
    subjectViewEmpty: document.getElementById("subjectViewEmpty"),
    subjectDetailView: document.getElementById("subjectDetailView"),
    subjectLoadingView: document.getElementById("subjectLoadingView"),
    activeSubjectName: document.getElementById("activeSubjectName"),
    collectionsList: document.getElementById("collectionsList"),
    renameSubjectBtn: document.getElementById("renameSubjectBtn"),
    deleteSubjectBtn: document.getElementById("deleteSubjectBtn"),
    takeSubjectBtn: document.getElementById("takeSubjectBtn"),
    combineSelectedCollectionsBtn: document.getElementById("combineSelectedCollectionsBtn"),
  };

  const state = {
    subjects: [], // Array of subject objects with collections and quizzes
    activeSubjectId: null,
  };

  function showToast(message, type = "success") {
    const container = document.querySelector(".toast-container");
    const toastEl = document.createElement("div");
    toastEl.className = `toast align-items-center text-white bg-${type} border-0 show`;
    toastEl.setAttribute("role", "alert");
    toastEl.setAttribute("aria-live", "assertive");
    toastEl.setAttribute("aria-atomic", "true");
    
    toastEl.innerHTML = `
      <div class="d-flex">
        <div class="toast-body">${message}</div>
        <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button>
      </div>
    `;
    
    container.appendChild(toastEl);
    setTimeout(() => {
      toastEl.classList.remove("show");
      setTimeout(() => toastEl.remove(), 500);
    }, 3000);
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
      },
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: "Unknown error" }));
      throw new Error(error.error || `Request failed with status ${res.status}`);
    }
    return res.status === 204 ? null : res.json();
  }

  async function loadData(showLoading = false) {
    if (showLoading && state.subjects.length === 0) {
      elements.subjectList.innerHTML = `
        <div class="p-4 text-center text-muted">
          <div class="spinner-border spinner-border-sm mb-2" role="status"></div>
          <div class="small">Loading subjects...</div>
        </div>`;
    }
    try {
      state.subjects = await api("/api/data");
      renderSubjects();
      if (state.activeSubjectId) {
        renderActiveSubject();
      }
    } catch (error) {
      console.error("Failed to load data:", error);
      showToast("Failed to load collections.", "danger");
    }
  }

  async function checkMigration() {
    const migrated = window.localStorage.getItem(MIGRATED_KEY);
    if (migrated) return;

    const localData = window.localStorage.getItem(STORAGE_KEY);
    if (!localData) {
      window.localStorage.setItem(MIGRATED_KEY, "true");
      return;
    }

    try {
      const data = JSON.parse(localData);
      await api("/api/migrate", {
        method: "POST",
        body: JSON.stringify(data),
      });
      window.localStorage.setItem(MIGRATED_KEY, "true");
      showToast("Successfully migrated data from local storage.");
      await loadData();
    } catch (error) {
      console.error("Migration failed:", error);
    }
  }

  function escapeHtml(value) {
    return String(value || "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function getSubjectOptions(selectedId = null, includeNewOption = true) {
    const options = state.subjects.map((s) => {
      const selected = s.id == selectedId ? "selected" : "";
      return `<option value="${s.id}" ${selected}>${escapeHtml(s.name)}</option>`;
    });

    if (includeNewOption) {
      options.unshift('<option value="">Create New Subject</option>');
    }
    return options.join("");
  }

  async function createSubject() {
    const name = elements.subjectNameInput.value.trim();
    if (!name) return;

    try {
      const newSubject = await api("/api/subjects", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      elements.subjectNameInput.value = "";
      state.activeSubjectId = newSubject.id;
      await loadData();
      showToast(`Subject "${name}" created.`);
    } catch (error) {
      showToast(error.message, "danger");
    }
  }

  async function renameSubject() {
    const subject = state.subjects.find(s => s.id == state.activeSubjectId);
    if (!subject) return;

    const nextName = window.prompt("Rename subject", subject.name);
    if (!nextName || !nextName.trim() || nextName.trim() === subject.name) return;

    try {
      await api(`/api/subjects/${subject.id}`, {
        method: "PUT",
        body: JSON.stringify({ name: nextName.trim() }),
      });
      await loadData();
      showToast("Subject renamed.");
    } catch (error) {
      showToast(error.message, "danger");
    }
  }

  async function deleteSubject() {
    if (!state.activeSubjectId) return;
    if (!window.confirm("Delete this subject and ALL its collections? This cannot be undone.")) return;

    try {
      await api(`/api/subjects/${state.activeSubjectId}`, { method: "DELETE" });
      state.activeSubjectId = null;
      await loadData();
      showToast("Subject deleted.");
    } catch (error) {
      showToast(error.message, "danger");
    }
  }

  async function saveSingleQuiz({ subjectId, newSubjectName, collectionName, quiz }) {
    let targetSubjectId = subjectId;

    if (newSubjectName && newSubjectName.trim()) {
      const newSub = await api("/api/subjects", {
        method: "POST",
        body: JSON.stringify({ name: newSubjectName.trim() }),
      });
      targetSubjectId = newSub.id;
    }

    if (!targetSubjectId) {
      let uncat = state.subjects.find(s => s.name.toLowerCase() === "uncategorized");
      if (!uncat) {
        uncat = await api("/api/subjects", { method: "POST", body: JSON.stringify({ name: "Uncategorized" }) });
      }
      targetSubjectId = uncat.id;
    }

    const payload = {
      name: collectionName,
      subject_id: targetSubjectId,
      quizzes: [quiz]
    };

    const newCol = await api("/api/collections", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    state.activeSubjectId = targetSubjectId;
    await loadData();
    showToast(`Saved to "${collectionName}".`);
    return { collectionName: newCol.name, collectionId: newCol.id };
  }

  async function saveBatchResults({ subjectId, newSubjectName, collectionName, duplicateAction, results }) {
    let targetSubjectId = subjectId;

    if (newSubjectName && newSubjectName.trim()) {
      const newSub = await api("/api/subjects", {
        method: "POST",
        body: JSON.stringify({ name: newSubjectName.trim() }),
      });
      targetSubjectId = newSub.id;
    }

    if (!targetSubjectId) {
      let uncat = state.subjects.find(s => s.name.toLowerCase() === "uncategorized");
      if (!uncat) {
        uncat = await api("/api/subjects", { method: "POST", body: JSON.stringify({ name: "Uncategorized" }) });
      }
      targetSubjectId = uncat.id;
    }

    const subject = state.subjects.find(s => s.id == targetSubjectId);
    let existingCol = subject ? subject.collections.find(c => c.name.toLowerCase() === collectionName.toLowerCase()) : null;

    if (existingCol && duplicateAction === "skip") {
      return { createdCount: 0, skippedDuplicates: results.length, collectionId: existingCol.id };
    }

    const quizRecords = results.map((result) => ({
      title: result.source_label || "Imported Quiz",
      source: result.source.toUpperCase(),
      createdAt: new Date().toISOString(),
      questions: result.questions,
    }));

    if (existingCol && duplicateAction === "overwrite") {
      await api(`/api/collections/${existingCol.id}`, { method: "DELETE" });
    }

    const finalName = (existingCol && duplicateAction === "copy") 
      ? `${collectionName} Copy ${Date.now()}` 
      : collectionName;

    const newCol = await api("/api/collections", {
      method: "POST",
      body: JSON.stringify({
        name: finalName,
        subject_id: targetSubjectId,
        quizzes: quizRecords
      })
    });

    state.activeSubjectId = targetSubjectId;
    await loadData();
    showToast(`Imported ${results.length} quizzes to "${finalName}".`);
    return { createdCount: results.length, skippedDuplicates: 0, collectionId: newCol.id };
  }

  async function deleteCollection(id) {
    if (!window.confirm("Delete this collection?")) return;
    try {
      await api(`/api/collections/${id}`, { method: "DELETE" });
      await loadData();
      showToast("Collection deleted.");
    } catch (error) {
      showToast(error.message, "danger");
    }
  }

  async function deleteQuiz(id) {
    if (!window.confirm("Delete this quiz set?")) return;
    try {
      await api(`/api/quizzes/${id}`, { method: "DELETE" });
      await loadData();
      showToast("Quiz set deleted.");
    } catch (error) {
      showToast(error.message, "danger");
    }
  }

  async function moveCollection(collectionId, targetSubjectId) {
    try {
      await api(`/api/collections/${collectionId}`, {
        method: "PUT",
        body: JSON.stringify({ subject_id: targetSubjectId })
      });
      await loadData();
      showToast("Collection moved.");
    } catch (error) {
      showToast(error.message, "danger");
    }
  }

  function renderSubjects() {
    elements.subjectList.innerHTML = state.subjects.map(s => `
      <button class="list-group-item list-group-item-action ${s.id == state.activeSubjectId ? 'active' : ''}" 
              data-id="${s.id}">
        <span>${escapeHtml(s.name)}</span>
        <span class="badge rounded-pill bg-light text-dark">${s.collections.length}</span>
      </button>
    `).join("") || '<p class="text-muted small p-2">No subjects yet.</p>';

    elements.subjectList.querySelectorAll(".list-group-item").forEach(item => {
      item.addEventListener("click", () => {
        if (state.activeSubjectId == item.dataset.id) {
          state.activeSubjectId = null;
        } else {
          state.activeSubjectId = item.dataset.id;
          elements.subjectLoadingView.classList.remove("d-none");
          elements.subjectViewEmpty.classList.add("d-none");
          elements.subjectDetailView.classList.add("d-none");
        }
        renderSubjects();
        renderActiveSubject();
      });
    });

    if (window.SmartQuiz) {
      window.SmartQuiz.refreshSubjectOptions();
    }
  }

  function renderActiveSubject() {
    elements.subjectLoadingView.classList.add("d-none");
    const subject = state.subjects.find(s => s.id == state.activeSubjectId);
    if (!subject) {
      elements.subjectViewEmpty.classList.remove("d-none");
      elements.subjectDetailView.classList.add("d-none");
      return;
    }

    elements.subjectViewEmpty.classList.add("d-none");
    elements.subjectDetailView.classList.remove("d-none");
    elements.activeSubjectName.textContent = subject.name;

    elements.collectionsList.innerHTML = subject.collections.map(c => `
      <div class="collection-card shadow-sm">
        <div class="d-flex justify-content-between align-items-start mb-2">
          <div class="collection-header flex-grow-1 cursor-pointer" data-id="${c.id}">
            <h4 class="h6 mb-0 fw-bold d-flex align-items-center gap-2">
              <span class="toggle-icon">▸</span>
              ${escapeHtml(c.name)}
            </h4>
            <div class="small text-muted ms-4">${c.quizzes.length} quiz set(s)</div>
          </div>
          <div class="dropdown">
            <button class="btn btn-sm btn-link text-muted p-0" type="button" data-bs-toggle="dropdown">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-three-dots-vertical" viewBox="0 0 16 16"><path d="M9.5 13a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm0-5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm0-5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z"/></svg>
            </button>
            <ul class="dropdown-menu">
              <li><button class="dropdown-item rename-col-btn" data-id="${c.id}" data-name="${escapeHtml(c.name)}">Rename</button></li>
              <li><button class="dropdown-item move-col-btn" data-id="${c.id}">Move to Subject...</button></li>
              <li><hr class="dropdown-divider"></li>
              <li><button class="dropdown-item text-danger delete-col-btn" data-id="${c.id}">Delete</button></li>
            </ul>
          </div>
        </div>
        <div id="quizsets_${c.id}" class="quiz-sets mb-3 d-none">
          ${c.quizzes.map(q => `
            <div class="saved-quiz-item">
              <div class="small">
                <div class="fw-medium">${escapeHtml(q.title)}</div>
                <div class="text-muted" style="font-size: 0.75rem;">${q.questions.length} questions · ${q.source}</div>
              </div>
              <div class="d-flex gap-1">
                <input class="form-check-input quiz-select-check" type="checkbox" value="${q.id}" data-col-id="${c.id}">
                <button class="btn btn-sm btn-link text-primary p-0 ms-2 redo-quiz-btn" data-id="${q.id}" title="Start Quiz">
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z"/><path d="M6.271 5.055a.5.5 0 0 1 .52.038l3.5 2.5a.5.5 0 0 1 0 .814l-3.5 2.5A.5.5 0 0 1 6 10.5v-5a.5.5 0 0 1 .271-.445z"/></svg>
                </button>
                <button class="btn btn-sm btn-link text-danger p-0 ms-1 delete-quiz-btn" data-id="${q.id}" title="Delete Quiz">
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/><path fill-rule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/></svg>
                </button>
              </div>
            </div>
          `).join("")}
        </div>
        <div class="d-flex gap-2">
          <button class="btn btn-sm btn-primary take-col-btn" data-id="${c.id}">Take Entire Collection</button>
          <button class="btn btn-sm btn-outline-primary combine-selected-btn" data-id="${c.id}">Combine Selected</button>
        </div>
      </div>
    `).join("") || '<p class="text-muted">No collections in this subject.</p>';

    // Events for collection actions
    elements.collectionsList.querySelectorAll(".collection-header").forEach(header => {
      header.addEventListener("click", () => {
        const id = header.dataset.id;
        const target = document.getElementById(`quizsets_${id}`);
        const icon = header.querySelector(".toggle-icon");
        const isHidden = target.classList.contains("d-none");
        
        target.classList.toggle("d-none");
        icon.textContent = isHidden ? "▾" : "▸";
      });
    });

    elements.collectionsList.querySelectorAll(".delete-col-btn").forEach(btn => {
      btn.addEventListener("click", (e) => { e.stopPropagation(); deleteCollection(btn.dataset.id); });
    });

    elements.collectionsList.querySelectorAll(".rename-col-btn").forEach(btn => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const nextName = window.prompt("Rename collection", btn.dataset.name);
        if (nextName && nextName.trim() && nextName.trim() !== btn.dataset.name) {
          await api(`/api/collections/${btn.dataset.id}`, {
            method: "PUT",
            body: JSON.stringify({ name: nextName.trim() })
          });
          await loadData();
          showToast("Collection renamed.");
        }
      });
    });

    elements.collectionsList.querySelectorAll(".move-col-btn").forEach(btn => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const targetId = window.prompt("Enter target Subject ID. Available IDs: " + state.subjects.map(s => `${s.id}: ${s.name}`).join(", "));
        if (targetId) {
          await moveCollection(btn.dataset.id, targetId);
        }
      });
    });

    elements.collectionsList.querySelectorAll(".redo-quiz-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const quiz = findQuizById(btn.dataset.id);
        if (quiz) {
          window.SmartQuiz.startQuizFromSaved([quiz], quiz.title, `quiz_${quiz.id}`);
        }
      });
    });

    elements.collectionsList.querySelectorAll(".delete-quiz-btn").forEach(btn => {
      btn.addEventListener("click", (e) => { e.stopPropagation(); deleteQuiz(btn.dataset.id); });
    });

    elements.collectionsList.querySelectorAll(".take-col-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const collection = findCollectionById(btn.dataset.id);
        if (collection) {
          window.SmartQuiz.startQuizFromSaved(collection.quizzes, collection.name, `col_${collection.id}`);
        }
      });
    });

    elements.collectionsList.querySelectorAll(".combine-selected-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const collectionId = btn.dataset.id;
        const selectedIds = [...elements.collectionsList.querySelectorAll(`.quiz-select-check[data-col-id="${collectionId}"]:checked`)]
          .map(el => el.value);
        
        if (!selectedIds.length) {
          showToast("Select at least one quiz.", "warning");
          return;
        }

        const collection = findCollectionById(collectionId);
        const selectedQuizzes = collection.quizzes.filter(q => selectedIds.includes(String(q.id)));
        window.SmartQuiz.startQuizFromSaved(selectedQuizzes, `${collection.name} (Combined)`, `combined_${collectionId}_${selectedIds.join("_")}`);
      });
    });
  }

  function findQuizById(id) {
    for (const s of state.subjects) {
      for (const c of s.collections) {
        const q = c.quizzes.find(quiz => quiz.id == id);
        if (q) return q;
      }
    }
    return null;
  }

  function findCollectionById(id) {
    for (const s of state.subjects) {
      const c = s.collections.find(col => col.id == id);
      if (c) return c;
    }
    return null;
  }

  elements.createSubjectBtn.addEventListener("click", createSubject);
  elements.renameSubjectBtn.addEventListener("click", renameSubject);
  elements.deleteSubjectBtn.addEventListener("click", deleteSubject);
  
  elements.takeSubjectBtn.addEventListener("click", () => {
    const subject = state.subjects.find(s => s.id == state.activeSubjectId);
    if (subject) {
      const allQuizzes = subject.collections.flatMap(c => c.quizzes);
      if (allQuizzes.length) {
        window.SmartQuiz.startQuizFromSaved(allQuizzes, subject.name, `sub_${subject.id}`);
      } else {
        showToast("No quizzes in this subject.", "warning");
      }
    }
  });

  elements.combineSelectedCollectionsBtn.addEventListener("click", () => {
    showToast("Feature coming soon: Combine across collections.");
  });

  window.SmartCollections = {
    getCollectionCount() {
      return state.subjects.reduce((acc, s) => acc + s.collections.length, 0);
    },
    getSubjectOptions,
    saveSingleQuiz,
    saveBatchResults,
    async refreshData() {
      await loadData(true);
    },
    makeId(prefix) {
      return `${prefix}_${Date.now()}`;
    }
  };

  (async () => {
    await loadData();
    await checkMigration();
  })();
})();
