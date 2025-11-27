// public/js/judge.js
const dashboardView = document.getElementById("dashboard-view");
const scoringView = document.getElementById("scoring-view");
const scoringEventTitle = document.getElementById("scoring-event-title");
const scoringEventSubtitle = document.getElementById("scoring-event-subtitle");
const studentListUl = document.getElementById("student-list-ul");
const studentListHeader = document.getElementById("student-list-header");
const studentProgressBar = document.getElementById("student-progress-bar");
const studentProgressText = document.getElementById("student-progress-text");
const scoringPanel = document.getElementById("scoring-panel");
const backBtn = document.getElementById("back-to-dashboard");
if (backBtn) {
  backBtn.addEventListener("click", () => {
    showDashboard();
  });
}

let currentEvent = null;
let currentStudent = null;
let livePollingInterval = null;

const closeBtn = document.getElementById("close-room-btn");
if (closeBtn) {
  closeBtn.addEventListener("click", async () => {
    try {
      // Nothing to send; server derives the judge's room from session.
      const data = await safeFetchJson("/api/close-room", { method: "POST" });

      if (data && data.redirect) {
        window.location.href = data.redirect; // to confetti page
      } else if (data && data.message) {
        alert(data.message);
      } else {
        alert("Close room processed.");
      }
    } catch (err) {
      console.error("Close room failed", err);
      alert("Failed to close room. Check console.");
    }
  });
}

/* ---------- Helpers ---------- */

function safeFeatherReplace() {
  if (typeof feather !== "undefined") {
    try {
      feather.replace();
    } catch (e) {
      console.warn("Feather icons could not be replaced.", e);
    }
  }
}

function genStudentId(s, idx) {
  return s.unique_id || s.id || s.uniqueId || `__stu_idx_${idx}`;
}

async function safeFetchJson(url, opts) {
  const res = await fetch(url, opts);
  const text = await res.text();
  if (!res.ok) {
    console.error(
      "Fetch error:",
      res.status,
      res.statusText,
      text.slice(0, 600)
    );
    throw new Error("HTTP error " + res.status);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    console.error("Invalid JSON response", text.slice(0, 600));
    throw err;
  }
}

/* ---------- Start Scoring & Polling ---------- */

async function startScoringByEvent(eventId, eventName, roomNumber) {
  try {
    const params = await safeFetchJson(
      `/api/parameters/${encodeURIComponent(eventName)}`
    );
    let students = [];
    if (roomNumber) {
      students = await safeFetchJson(
        `/api/students-by-room-event/${encodeURIComponent(
          roomNumber
        )}/${encodeURIComponent(eventName)}`
      );
    } else {
      students = await safeFetchJson(
        `/api/students/${encodeURIComponent(eventName)}`
      );
    }

    const normalized = (students || []).map((s, idx) => ({
      unique_id: genStudentId(s, idx),
      name: s.name || s.NAME || s.student_name || "Unknown",
      scored: !!(s.scored || false),
      scores: {}, // Always start with empty scores; they will be fetched on demand
      comments: s.comments || "",
    }));

    currentEvent = {
      id: eventId,
      title: eventName,
      roomNumber: roomNumber || null,
      parameters: (params || []).map((p) => ({
        parameter_id: p.parameter_id,
        parameter_name: p.parameter_name,
        max_score: Number(p.max_score || 10),
      })),
      students: normalized,
    };

    scoringEventTitle.textContent = currentEvent.title;
    scoringEventSubtitle.textContent = `Students: ${currentEvent.students.length}`;
    dashboardView.classList.add("hidden");
    scoringView.classList.remove("hidden");

    populateStudentList();

    const firstUnscored = currentEvent.students.find((s) => !s.scored);

    if (firstUnscored) {
      renderScoringPanel(firstUnscored.unique_id);
    } else if (currentEvent.students.length > 0) {
      scoringPanel.innerHTML = `<div class="text-center p-12 text-gray-500"><p class="font-semibold text-lg text-green-600">All students in this event have been scored!</p></div>`;
    } else {
      scoringPanel.innerHTML = `<div class="text-center p-12 text-gray-500"><p>No students assigned to this room/event yet.</p></div>`;
    }

    if (livePollingInterval) clearInterval(livePollingInterval);
    livePollingInterval = setInterval(pollStudentsAndParameters, 3000);
  } catch (err) {
    console.error("startScoringByEvent failed:", err);
    alert("Failed to load event data — check console.");
  }
}

async function pollStudentsAndParameters() {
  if (!currentEvent) return;
  try {
    let studentsRaw = [];
    if (currentEvent.roomNumber) {
      studentsRaw = await safeFetchJson(
        `/api/students-by-room-event/${encodeURIComponent(
          currentEvent.roomNumber
        )}/${encodeURIComponent(currentEvent.title)}`
      );
    } else {
      studentsRaw = await safeFetchJson(
        `/api/students/${encodeURIComponent(currentEvent.title)}`
      );
    }

    const normalized = (studentsRaw || []).map((s, idx) => {
      const uid = genStudentId(s, idx);
      const existing = (currentEvent.students || []).find(
        (x) => x.unique_id === uid
      );
      return {
        unique_id: uid,
        name: s.name || s.NAME || s.student_name || existing?.name || "Unknown",
        scored: !!(s.scored || false),
        scores: existing?.scores || {},
        comments: existing?.comments || "",
      };
    });

    currentEvent.students = normalized;
    populateStudentList();

    const paramsRaw = await safeFetchJson(
      `/api/parameters/${encodeURIComponent(currentEvent.title)}`
    );
    const normalizedParams = (paramsRaw || []).map((p) => ({
      parameter_id: p.parameter_id,
      parameter_name: p.parameter_name,
      max_score: Number(p.max_score || 10),
    }));

    if (
      JSON.stringify(normalizedParams) !==
      JSON.stringify(currentEvent.parameters || [])
    ) {
      currentEvent.parameters = normalizedParams;
    }

    if (currentStudent && currentStudent.unique_id) {
      const stillExists = currentEvent.students.find(
        (s) => s.unique_id === currentStudent.unique_id
      );
      if (!stillExists) {
        const first = currentEvent.students[0];
        if (first) renderScoringPanel(first.unique_id);
        else
          scoringPanel.innerHTML = `<div class="text-center p-12 text-gray-500"><p>No students assigned.</p></div>`;
      }
    }
  } catch (err) {
    console.warn("pollStudentsAndParameters failed:", err?.message || err);
  }
}

/* ---------- Render Sidebar ---------- */

function populateStudentList() {
  studentListUl.innerHTML = "";
  if (!currentEvent) return;
  const students = currentEvent.students || [];
  studentListHeader.textContent = `Students (${students.length})`;

  students.forEach((s) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.className =
      "w-full text-left flex items-center justify-between p-3 rounded-lg hover:bg-gray-100 transition-colors";
    btn.dataset.studentId = s.unique_id;

    const left = document.createElement("span");
    left.className = "flex items-center gap-3";
    left.innerHTML = `<i data-feather="user" class="w-5 h-5 text-gray-500"></i><span class="font-medium">${s.name}</span>`;

    const right = document.createElement("span");
    right.innerHTML = s.scored
      ? '<i data-feather="check-circle" class="w-5 h-5 text-green-500"></i>'
      : "";

    btn.appendChild(left);
    btn.appendChild(right);

    btn.addEventListener("click", () => {
      renderScoringPanel(btn.dataset.studentId);
    });

    li.appendChild(btn);
    studentListUl.appendChild(li);
  });

  updateStudentProgress();
  safeFeatherReplace();
}

/* ---------- Render Scoring Panel ---------- */

async function renderScoringPanel(studentUniqueId) {
  if (!currentEvent) return;
  const student = currentEvent.students.find(
    (s) => s.unique_id === studentUniqueId
  );
  if (!student) {
    console.error(
      "renderScoringPanel: Could not find student with ID:",
      studentUniqueId
    );
    return;
  }

  // =======================================================================
  // THE FIX IS HERE: Fetch scores if the student is scored but we don't have them yet
  // =======================================================================
  if (student.scored && Object.keys(student.scores).length === 0) {
    try {
      scoringPanel.innerHTML = `<div class="text-center p-12 text-gray-500"><p>Loading scores...</p></div>`;
      const fetchedScores = await safeFetchJson(
        `/api/student-scores/${encodeURIComponent(
          student.unique_id
        )}/${encodeURIComponent(currentEvent.title)}`
      );
      student.scores = fetchedScores; // Update the student object with the fetched scores
    } catch (error) {
      console.error(
        "Failed to fetch previous scores for student:",
        student.unique_id,
        error
      );
      alert("Could not load previous scores. Displaying defaults.");
    }
  }
  // =======================================================================
  // END OF FIX
  // =======================================================================

  // Pre-populate any missing scores with 0 as a fallback
  currentEvent.parameters.forEach((p) => {
    if (student.scores[p.parameter_id] === undefined) {
      student.scores[p.parameter_id] = 0;
    }
  });

  currentStudent = student;
  scoringPanel.innerHTML = "";

  const header = document.createElement("div");
  header.className = "flex justify-between items-start mb-6";
  const left = document.createElement("div");
  left.innerHTML = `<h3 class="text-xl font-bold">Scoring: ${student.name}</h3>`;
  header.appendChild(left);

  const right = document.createElement("div");
  right.className = "text-right";
  const totalScoreEl = document.createElement("p");
  totalScoreEl.id = "total-score";
  totalScoreEl.className = "text-3xl font-bold";
  const initialTotal = currentEvent.parameters.reduce(
    (acc, p) => acc + Number(student.scores?.[p.parameter_id] || 0),
    0
  );
  totalScoreEl.textContent = String(initialTotal);
  right.appendChild(totalScoreEl);
  const totalLabel = document.createElement("p");
  totalLabel.className = "text-gray-500";
  totalLabel.textContent = "Total Score";
  right.appendChild(totalLabel);
  header.appendChild(right);
  scoringPanel.appendChild(header);

  const paramsContainer = document.createElement("div");
  paramsContainer.className = "space-y-6";
  currentEvent.parameters.forEach((p) => {
    const paramRow = document.createElement("div");
    const labelRow = document.createElement("div");
    labelRow.className = "flex justify-between items-center mb-2";
    const label = document.createElement("label");
    label.className = "font-semibold";
    label.textContent = p.parameter_name;
    const valueSpan = document.createElement("span");
    valueSpan.className = "font-bold";
    const valueNum = document.createElement("span");
    const displayId = `param-${student.unique_id}-${p.parameter_id}-value`;
    valueNum.id = displayId;
    const existing = Number(student.scores?.[p.parameter_id] || 0);
    valueNum.textContent = String(existing);
    valueSpan.appendChild(valueNum);
    valueSpan.insertAdjacentHTML("beforeend", ` / ${p.max_score}`);
    labelRow.appendChild(label);
    labelRow.appendChild(valueSpan);
    const input = document.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = String(p.max_score);
    input.value = String(existing);
    input.step = "1";
    input.className =
      "w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer param-range";
    input.dataset.parameterId = String(p.parameter_id);
    input.dataset.studentId = student.unique_id;
    input.addEventListener("input", (e) => {
      const pid = e.target.dataset.parameterId;
      const sid = e.target.dataset.studentId;
      const val = Number(e.target.value);
      const st = currentEvent.students.find((x) => x.unique_id === sid);
      if (!st) return;
      if (!st.scores) st.scores = {};
      st.scores[pid] = val;
      const disp = document.getElementById(`param-${sid}-${pid}-value`);
      if (disp) disp.textContent = String(val);
      const total = currentEvent.parameters.reduce(
        (acc, pr) => acc + Number(st.scores?.[pr.parameter_id] || 0),
        0
      );
      const totalEl = document.getElementById("total-score");
      if (totalEl) totalEl.textContent = String(total);
    });
    paramRow.appendChild(labelRow);
    paramRow.appendChild(input);
    paramsContainer.appendChild(paramRow);
  });
  scoringPanel.appendChild(paramsContainer);

  const commentsDiv = document.createElement("div");
  commentsDiv.className = "mt-8";
  const commentsLabel = document.createElement("label");
  commentsLabel.className = "font-semibold";
  commentsLabel.htmlFor = `comments-${student.unique_id}`;
  commentsLabel.textContent = "Additional Comments (Optional)";
  const commentsTextarea = document.createElement("textarea");
  commentsTextarea.id = `comments-${student.unique_id}`;
  commentsTextarea.rows = 4;
  commentsTextarea.className =
    "w-full p-3 bg-gray-50 border border-gray-200 rounded-lg";
  commentsTextarea.value = student.comments || "";
  commentsTextarea.addEventListener("input", (e) => {
    const st = currentEvent.students.find(
      (x) => x.unique_id === student.unique_id
    );
    if (!st) return;
    st.comments = e.target.value;
  });
  commentsDiv.appendChild(commentsLabel);
  commentsDiv.appendChild(document.createElement("br"));
  commentsDiv.appendChild(commentsTextarea);
  scoringPanel.appendChild(commentsDiv);

  const footer = document.createElement("div");
  footer.className =
    "mt-8 pt-6 border-t border-gray-200 flex items-center justify-end gap-4";
  const skipBtn = document.createElement("button");
  skipBtn.id = "skip-button";
  skipBtn.className =
    "font-semibold text-gray-600 hover:text-gray-900 transition-colors";
  skipBtn.textContent = "Skip";
  skipBtn.addEventListener("click", () => {
    const idx = currentEvent.students.findIndex(
      (x) => x.unique_id === student.unique_id
    );
    const next = currentEvent.students[idx + 1];
    if (next) renderScoringPanel(next.unique_id);
    else showDashboard();
  });

  const submitBtn = document.createElement("button");
  submitBtn.id = "submit-button";
  submitBtn.className =
    "bg-gray-800 text-white font-semibold py-3 px-6 rounded-lg hover:bg-gray-900 transition-colors flex items-center gap-2";
  submitBtn.innerHTML = `<i data-feather="check" class="w-5 h-5"></i><span>Submit Score</span>`;

  submitBtn.addEventListener("click", async () => {
    const st = currentEvent.students.find(
      (x) => x.unique_id === student.unique_id
    );
    if (!st) return;

    const thisSubmitBtn = submitBtn;
    thisSubmitBtn.disabled = true;
    thisSubmitBtn.innerHTML = `<span>Submitting...</span>`;

    const payload = {
      studentId: st.unique_id,
      eventName: currentEvent.title,
      scores: st.scores || {},
      comments: st.comments || "",
    };

    try {
      const response = await fetch("/api/submit-score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `Server responded with ${response.status}: ${errorText}`
        );
      }

      st.scored = true;
      populateStudentList();

      const currentIndex = currentEvent.students.findIndex(
        (x) => x.unique_id === student.unique_id
      );
      const nextStudent =
        currentEvent.students.find((s, i) => !s.scored && i > currentIndex) ||
        currentEvent.students.find((s) => !s.scored);

      if (nextStudent) {
        renderScoringPanel(nextStudent.unique_id);
      } else {
        scoringPanel.innerHTML = `<div class="text-center p-12 text-gray-500"><p class="font-semibold text-lg text-green-600">All students have been scored!</p></div>`;
        setTimeout(showDashboard, 2500);
      }
    } catch (error) {
      console.error("Fetch request failed:", error);
      alert("Error submitting score. Check console (F12) for details.");

      if (document.body.contains(thisSubmitBtn)) {
        thisSubmitBtn.disabled = false;
        thisSubmitBtn.innerHTML = `<i data-feather="check" class="w-5 h-5"></i><span>Submit Score</span>`;
        safeFeatherReplace();
      }
    }
  });

  footer.appendChild(skipBtn);
  footer.appendChild(submitBtn);
  scoringPanel.appendChild(footer);

  updateStudentListActiveState();
  safeFeatherReplace();
}

/* ---------- Utility UI helpers ---------- */

function updateStudentListActiveState() {
  studentListUl.querySelectorAll("button").forEach((btn) => {
    btn.classList.remove("bg-gray-200");
    if (currentStudent && btn.dataset.studentId === currentStudent.unique_id) {
      btn.classList.add("bg-gray-200");
    }
  });
}

function updateStudentProgress() {
  if (!currentEvent) return;
  const total = currentEvent.students.length;
  const scored = currentEvent.students.filter((s) => s.scored).length;
  const pct = total > 0 ? Math.round((scored / total) * 100) : 0;
  studentProgressBar.style.width = `${pct}%`;
  studentProgressText.textContent = `${pct}% complete`;
  studentListHeader.textContent = `Students (${total})`;
}

function showDashboard() {
  // Reset UI states
  dashboardView.classList.remove("hidden");
  scoringView.classList.add("hidden");

  // Clear scoring panel UI
  if (scoringPanel) scoringPanel.innerHTML = "";

  // Reset headers
  scoringEventTitle.textContent = "";
  scoringEventSubtitle.textContent = "";
  studentListUl.innerHTML = "";
  studentListHeader.textContent = "Students (0)";
  studentProgressBar.style.width = "0%";
  studentProgressText.textContent = "0% complete";

  // Reset global state
  currentEvent = null;
  currentStudent = null;
}

/* ---------- Wire up dashboard buttons + stats poll ---------- */

document.addEventListener("DOMContentLoaded", () => {
  safeFeatherReplace();

  document
    .querySelectorAll("#dashboard-view [data-event-id]")
    .forEach((btn) => {
      btn.addEventListener("click", () => {
        const eventId = btn.dataset.eventId;
        const eventName = btn.dataset.eventName;
        const roomNumber = btn.dataset.roomNumber || btn.dataset.room || null;
        startScoringByEvent(eventId, eventName, roomNumber);
      });
    });

  setInterval(async () => {
    try {
      const res = await fetch("/judge/stats");
      if (!res.ok) return;
      const stats = await res.json();
      document.getElementById("total-students").textContent =
        stats.totalStudents ?? 0;
      document.getElementById("students-scored").textContent =
        stats.studentsScored ?? 0;
      document.getElementById("completed").textContent =
        stats.completedEvents ?? 0;
    } catch (err) {
      // silent fail
    }
  }, 3000);
});
