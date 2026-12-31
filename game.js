/* 2026 Wrap Up! Jeopardy. Content lives in questions.js. */
(function () {
  "use strict";
  const DATA = window.GAME_DATA;
  // Turn the board's question codes into the clue lists the game uses.
  const lookup = (id) => { const q = DATA.questions[id]; if (!q) throw new Error('questions.js: there is no question called "' + id + '"'); return q; };
  DATA.categories = DATA.board.map((c) => ({
    name: c.name, noPass: !!c.noPass, help: c.help,
    clues: c.picks.map((id, i) => Object.assign({ id, value: DATA.values[i] }, lookup(id)))
  }));
  const TRIAL = Object.assign({ id: DATA.trial }, lookup(DATA.trial));
  // Slides after the final scores: an invitation, the highlights, then each spare question.
  const HL = DATA.highlights || { slides: [] };
  const used = DATA.board.reduce((a, c) => a.concat(c.picks), [DATA.trial]);
  // A question's code starts with the same letter as the rest of its category.
  const BONUS = (HL.bonus || []).filter((id) => !used.includes(id)).map((id) => ({
    q: Object.assign({ id }, lookup(id)), name: (DATA.board.find((c) => c.picks[0][0] === id[0]) || { name: "Bonus" }).name
  }));
  const SECS = DATA.timerSeconds || 75;
  const DJ_USES = DATA.doubleJeopardyPerTeam || 0;
  const HINT_PENALTY = DATA.hintPenalty != null ? DATA.hintPenalty : 200;
  const CUSTOM = DATA.customPoints || 50;
  const STORE = "wrapup2026-jeopardy-v3";
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  // ---------- phones ----------
  // A small screen gets the game laid out at a desktop-like size on #stage, shrunk to fit.
  // Sideways the stage is 600 high; upright it is 900 wide. Bigger screens are left alone.
  const typing = () => document.activeElement && document.activeElement.tagName === "INPUT";
  function layout() {
    if (typing()) return; // the keyboard is up: keep the size it had
    const w = window.innerWidth, h = window.innerHeight, small = w < 900 || h < 560, up = small && h > w;
    const css = document.documentElement.style, body = document.body.classList;
    body.toggle("phone", small);
    body.toggle("portrait", up);
    if (small) {
      const scale = up ? w / 900 : Math.min(h / 600, w / 1040);
      const W = w / scale, H = h / scale;
      css.setProperty("--scale", scale);
      css.setProperty("--sw", W + "px");
      css.setProperty("--sh", H + "px");
      css.setProperty("--vw", W / 100 + "px");
      css.setProperty("--vh", (up ? 9 : H / 100) + "px");
    } else ["--scale", "--sw", "--sh", "--vw", "--vh"].forEach((p) => css.removeProperty(p));
    $("#btn-log").textContent = small ? "Log" : "Points log";
    $("#btn-full").textContent = small ? "Full screen" : "Fullscreen";
    fit();
  }
  window.addEventListener("resize", layout);
  window.addEventListener("orientationchange", () => setTimeout(layout, 300)); // iPhones report the new size late
  document.addEventListener("focusout", () => setTimeout(layout, 300));

  // Phones only play a sound that a tap has started once, so start each one silently on the first tap.
  document.addEventListener("click", () => $$("audio[id^=sfx]").forEach((a) => {
    a.muted = true;
    a.play().then(() => { a.pause(); a.currentTime = 0; }).catch(() => {}).then(() => { a.muted = false; });
  }), { once: true });

  // Keep the screen on while playing. Browsers allow this only on https pages.
  const keepAwake = () => { if (navigator.wakeLock && S && !document.hidden) navigator.wakeLock.request("screen").catch(() => {}); };
  document.addEventListener("visibilitychange", keepAwake);

  // ---------- state ----------
  let S = null;          // persisted game: {teams:[{name,score,dj}], turn, played:{key:{label}}, log:[{team,pts,what,how}]}
  let history = [];      // undo snapshots of S
  let C = null;          // current clue session (not persisted)
  let slide = 0;         // which slide shows under the final scores (not persisted)
  let revealed = null;   // the bonus question whose answer is showing
  let armed = false;     // "Use x2" was pressed, so the next tile counts double (not persisted)

  const fresh = (n1, n2) => ({
    teams: [{ name: n1, score: 0, dj: DJ_USES }, { name: n2, score: 0, dj: DJ_USES }],
    turn: 0,
    djMax: DJ_USES,
    played: {},
    log: []
  });
  // A game saved under a different doubleJeopardyPerTeam setting gets the difference added.
  function syncUses() {
    const d = DJ_USES - (S.djMax || 0);
    if (d) S.teams.forEach((t) => (t.dj = Math.max(0, t.dj + d)));
    S.djMax = DJ_USES;
  }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ S, history })); } catch (e) {} };
  const load = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch (e) { return null; } };
  const snapshot = () => { history.push(JSON.stringify(S)); if (history.length > 100) history.shift(); };
  const money = (n) => (n < 0 ? "−$" : "$") + Math.abs(Math.round(n)).toLocaleString();

  // ---------- screens ----------
  function show(id) {
    $$(".screen").forEach((s) => s.classList.add("hidden"));
    $("#screen-" + id).classList.remove("hidden");
    const sb = id !== "setup" && !(id === "end" && slide > 0); // the pictures need the room
    $("#scoreboard").classList.toggle("hidden", !sb);
    document.body.classList.toggle("no-sb", !sb);
  }

  // ---------- setup ----------
  $$(".js-secs").forEach((e) => (e.textContent = SECS));
  $$(".js-dj").forEach((e) => (e.textContent = DJ_USES));
  const saved = load();
  if (saved && saved.S && Object.keys(saved.S.played).length) $("#resume-note").classList.remove("hidden");

  function teamNames() {
    return [$("#team1").value.trim() || "Team 1", $("#team2").value.trim() || "Team 2"];
  }
  $("#btn-start").onclick = () => {
    if (saved && saved.S && Object.keys(saved.S.played).length && !S &&
        !confirm("Start a new game? The saved game will be replaced.")) return;
    if (!S) { S = fresh(...teamNames()); history = []; }
    else { S.teams[0].name = teamNames()[0]; S.teams[1].name = teamNames()[1]; }
    save(); renderBoard(); show("board"); keepAwake();
  };
  $("#btn-resume").onclick = () => {
    S = saved.S; S.log = S.log || []; history = saved.history || []; syncUses(); armed = false;
    renderBoard(); show("board"); if (isOver()) renderEnd(); keepAwake();
  };
  $("#btn-trial").onclick = () => {
    if (!S) { S = fresh(...teamNames()); history = []; save(); }
    renderScores();
    openClue(null, null, true);
  };

  // ---------- board ----------
  function renderBoard() {
    const b = $("#board");
    b.innerHTML = "";
    DATA.categories.forEach((c) => {
      const d = document.createElement("div");
      d.className = "cat"; d.textContent = c.name; b.appendChild(d);
      if (c.help) {
        d.textContent = c.name.replace("♫", "").trim();
        const n = document.createElement("button");
        n.className = "cat-note"; n.textContent = "♫"; n.title = "How this category works";
        n.setAttribute("aria-label", "How " + d.textContent + " works");
        n.onclick = () => openHelp(c.help);
        d.appendChild(n);
      }
    });
    const rows = Math.max(...DATA.categories.map((c) => c.clues.length));
    for (let r = 0; r < rows; r++) {
      DATA.categories.forEach((c, ci) => {
        const q = c.clues[r];
        const t = document.createElement("button");
        t.className = "tile";
        if (!q) { t.disabled = true; t.classList.add("played"); b.appendChild(t); return; }
        const key = q.id;
        t.textContent = "$" + q.value;
        const p = S.played[key];
        if (p) { t.classList.add("played"); t.dataset.by = p.label || ""; t.disabled = true; }
        else t.onclick = () => openClue(ci, r, false);
        b.appendChild(t);
      });
    }
    const up = S.teams[S.turn];
    if (up.dj <= 0) armed = false;
    $("#turn-banner").innerHTML = "Up now: <b>" + esc(up.name) + "</b> — " + (armed ? "pick a question for <b>double points</b>" : "pick a category") + " <button id=\"btn-swap\" class=\"linkbtn\">Switch team</button>";
    $("#btn-swap").onclick = () => { S.turn = 1 - S.turn; armed = false; save(); renderBoard(); };
    const x2 = $("#btn-x2");
    x2.classList.toggle("hidden", !DJ_USES);
    x2.classList.toggle("on", armed);
    x2.disabled = up.dj <= 0;
    x2.setAttribute("aria-pressed", armed);
    x2.innerHTML = armed ? "x2 is on <small>press to cancel</small>" : "Use x2 <small>" + up.dj + " left</small>";
    b.classList.toggle("armed", armed);
    renderScores();
  }

  $("#btn-x2").onclick = () => { armed = !armed; renderBoard(); };

  // ---------- category help ----------
  // Opens over the board, so scores, turn and x2 stay as they are.
  let helpSong = null;
  function openHelp(h) {
    $("#cat-help-title").textContent = h.title;
    $("#cat-help-lines").innerHTML = h.lines.map((l) => "<li>" + esc(l) + "</li>").join("");
    const b = $("#cat-help-play");
    b.classList.toggle("hidden", !h.clip);
    if (h.clip) {
      const a = helpSong = new Audio(), label = () => { b.textContent = a.paused ? "▶ Play again" : "■ Stop"; };
      setSrc(a, h.clip);
      // The song starts by itself. Autoplay covers a clip that is still loading; phones need play() in the tap.
      a.autoplay = true;
      a.play().catch(() => {});
      a.onplay = a.onpause = a.onended = label; label();
      b.onclick = () => { if (a.paused) { a.currentTime = 0; a.play().catch(() => {}); } else a.pause(); };
    }
    $("#cat-help").classList.remove("hidden");
    $("#btn-cat-help-close").focus({ preventScroll: true });
  }
  function closeHelp() {
    if (helpSong) { helpSong.autoplay = false; helpSong.pause(); helpSong = null; }
    $("#cat-help").classList.add("hidden");
  }
  $("#btn-cat-help-close").onclick = closeHelp;
  $("#cat-help").onclick = (e) => { if (e.target.id === "cat-help") closeHelp(); };

  // ---------- how to play ----------
  // Two slides over the start screen or the board. The board picture is drawn from questions.js, so it always
  // shows this year's categories. Without Double Jeopardy there is only the first slide.
  const HOWTO = $$(".howto-slide").slice(0, DJ_USES ? 2 : 1);
  let howtoAt = 0;
  $("#howto-board").innerHTML = DATA.categories.map((c) => '<div class="mini-cat">' + esc(c.name.replace("♫", "").trim()) + "</div>").join("") +
    DATA.values.map((v) => DATA.categories.map(() => '<div class="mini-tile">$' + v + "</div>").join("")).join("");
  const howtoOpen = () => !$("#howto").classList.contains("hidden");
  function howto(n) {
    howtoAt = Math.max(0, Math.min(HOWTO.length - 1, n));
    const last = howtoAt === HOWTO.length - 1, home = !$("#screen-setup").classList.contains("hidden") ? "Back to start" : "Back to board";
    HOWTO.forEach((s, i) => s.classList.toggle("hidden", i !== howtoAt));
    $("#howto-close").textContent = howtoAt ? "Previous" : home;
    $("#howto-next").textContent = last ? home : "Next";
    $("#howto-close").classList.toggle("hidden", last && !howtoAt);
    $("#howto-dots").innerHTML = HOWTO.length > 1 ? HOWTO.map((s, i) => '<span class="hl-dot' + (i === howtoAt ? " on" : "") + '"></span>').join("") : "";
    $("#howto").classList.remove("hidden");
    $("#howto-next").focus({ preventScroll: true });
  }
  const closeHowto = () => $("#howto").classList.add("hidden");
  $("#btn-howto").onclick = $("#btn-howto2").onclick = () => howto(0);
  $("#howto-close").onclick = () => (howtoAt ? howto(howtoAt - 1) : closeHowto());
  $("#howto-next").onclick = () => (howtoAt < HOWTO.length - 1 ? howto(howtoAt + 1) : closeHowto());

  function renderScores() {
    $$(".scoreboard .team").forEach((el) => {
      const i = +el.dataset.team, t = S.teams[i];
      el.querySelector(".team-name").textContent = t.name;
      const sc = el.querySelector(".team-score");
      sc.textContent = money(t.score);
      sc.classList.toggle("neg", t.score < 0);
      el.querySelector(".team-dj").textContent = "x2 left: " + t.dj;
      el.querySelector(".team-dj").classList.toggle("hidden", !DJ_USES);
      const active = C ? C.answering === i : S.turn === i;
      el.classList.toggle("active", active);
    });
    $("#btn-undo").disabled = history.length === 0;
  }
  function bump(i) {
    const el = $$(".scoreboard .team-score")[i];
    el.classList.remove("score-bump"); void el.offsetWidth; el.classList.add("score-bump");
  }

  // ---------- clue flow ----------
  function openClue(ci, r, trial) {
    const cat = trial ? { name: "Trial Round" } : DATA.categories[ci];
    const q = trial ? TRIAL : cat.clues[r];
    C = { ci, r, trial, cat, q, key: trial ? null : q.id, picker: S.turn, answering: S.turn,
          dj: !trial && armed, phase: "ask", noPass: !!cat.noPass, hintUsed: false };
    $("#clue-cat").textContent = cat.name;
    $("#clue-val").textContent = trial ? "Practice — no points" : "$" + q.value;
    $("#clue-dj").classList.toggle("hidden", !C.dj);
    updateValueLabel();
    $("#clue-body").classList.add("hidden");
    $("#answer-body").classList.add("hidden");
    $("#after").classList.add("hidden");
    $("#reread").classList.add("hidden");
    $("#judge").classList.add("hidden");
    $("#timer").classList.add("hidden");
    $("#timesup").classList.add("hidden");
    show("clue");
    startAsk();
  }

  // Going back leaves the tile unplayed, and x2 stays on for the tile the team meant to pick.
  $("#btn-close").onclick = () => { stopTimer(); stopAllMedia(); C = null; renderBoard(); show("board"); };

  function setWho() {
    const t = S.teams[C.answering].name;
    let s;
    if (C.trial) s = "Trial round";
    else if (C.phase === "steal") s = "<b>" + esc(t) + "</b> can steal for $" + curValue() / 2;
    else if (C.phase === "answer") s = "";
    else s = "<b>" + esc(t) + "</b> is answering";
    $("#clue-who").innerHTML = s;
  }

  // Fills the question's parts: #clue-prompt and so on, or #hl-q-prompt for a bonus question.
  function fillQuestion(p, q) {
    $(p + "-toptag").textContent = q.topTag || "";
    $(p + "-tag").textContent = q.tag || "";
    $(p + "-prompt").textContent = q.prompt || "";
    $(p + "-prompt").classList.toggle("left", q.align === "left");
    fillReview($(p + "-review"), q.review);
    fillBullets($(p + "-bullets"), q.bullets || []);
    $(p + "-credit").textContent = q.credit || "";
    fillMedia($(p + "-media"), q.media || [], q.mediaRows);
  }

  function startAsk() {
    C.phase = "ask";
    const q = C.q;
    fillQuestion("#clue", q);
    $("#clue-body").classList.toggle("side", q.layout === "side");
    preload(q.answerMedia);
    const hasHint = (q.hintMedia && q.hintMedia.length) || q.hintText || q.hintReview;
    $("#clue-hint").classList.add("hidden");
    $("#clue-hint").innerHTML = "";
    $("#btn-hint").classList.toggle("hidden", !hasHint);
    $("#btn-hint").textContent = C.trial ? "Show hint" : "Show hint (−$" + HINT_PENALTY + ")";
    $("#clue-body").classList.remove("hidden");
    $("#judge").classList.remove("hidden");
    fit();
    updateJudge();
    setWho(); renderScores();
    startTimer();
    // auto-play a song clip
    const a = $("#clue-media audio"); if (a) a.play().catch(() => {});
  }

  function updateJudge() {
    const trial = C.trial;
    $("#btn-correct").classList.toggle("hidden", trial);
    $("#btn-wrong").classList.toggle("hidden", trial);
    // No Pass on an x2 question (no answer = wrong), in AI or Real, or during a steal (a steal pass = wrong).
    // Opened the wrong tile? Leave it unplayed. Not once a team has answered.
    $("#btn-close").classList.toggle("hidden", trial || C.phase !== "ask");
    const canPass = !trial && !C.dj && !C.noPass && C.phase === "ask";
    $("#btn-pass").classList.toggle("hidden", !canPass);
    // AI or Real and x2 must be judged Correct/Wrong: no skipping straight to the answer.
    $("#btn-reveal").classList.toggle("hidden", !trial && C.phase === "ask" && (C.dj || C.noPass));
    $("#btn-correct").textContent = C.phase === "steal" ? "Steal correct" : "Correct";
    $("#btn-wrong").textContent = C.phase === "steal" ? "Steal wrong / no answer" : "Wrong";
  }

  $("#btn-hint").onclick = () => {
    const q = C.q, h = $("#clue-hint");
    h.innerHTML = "";
    if (q.hintText) { const s = document.createElement("span"); s.textContent = "Hint: " + q.hintText; h.appendChild(s); }
    h.classList.toggle("has-review", !!q.hintReview);
    if (q.hintReview) { const d = document.createElement("div"); d.className = "review"; fillReview(d, q.hintReview); h.appendChild(d); }
    // On a wide screen, a hint picture joins the question's own pictures, so the text can stay large.
    const row = $("#clue-media .media-row:last-child img") && !document.body.classList.contains("portrait") && $("#clue-media .media-row:last-child");
    if (row && q.hintMedia) q.hintMedia.forEach((m) => row.appendChild(mediaItem(m)));
    else (q.hintMedia || []).forEach((m) => { const img = document.createElement("img"); img.onload = fit; setSrc(img, m.src); img.alt = "Hint"; img.onclick = () => zoom(m.src); h.appendChild(img); });
    h.classList.toggle("hidden", !h.childNodes.length);
    fit();
    $("#btn-hint").classList.add("hidden");
    if (!C.trial) { C.hintUsed = true; updateValueLabel(); setWho(); }
  };

  $("#btn-correct").onclick = () => judge("correct");
  $("#btn-wrong").onclick = () => judge("wrong");
  $("#btn-pass").onclick = () => judge("pass");
  $("#btn-reveal").onclick = () => { if (C.phase === "ask" || C.phase === "steal") finish(C.phase === "steal" ? "No one stole it" : "No points awarded"); };

  // Using the hint takes HINT_PENALTY off the question's value (steals and x2 use the reduced value).
  const curValue = () => Math.max(0, C.q.value - (C.hintUsed ? HINT_PENALTY : 0));
  function updateValueLabel() {
    if (C.trial) return;
    const v = curValue();
    let t = "$" + C.q.value;
    if (C.hintUsed) t = "<s>$" + C.q.value + "</s> $" + v + " (hint used)";
    if (C.dj) t += " → $" + v * 2;
    $("#clue-val").innerHTML = t;
  }

  // Every change to a score goes through here, so the points log always adds up to the score.
  function award(i, pts, what, how) {
    S.teams[i].score += pts;
    S.log.push({ team: i, pts, what, how });
    bump(i);
  }
  const clueName = () => C.cat.name + " $" + C.q.value;
  const withHint = (how) => how + (C.hintUsed ? ", hint used" : "");

  // A use counts once the answer is judged, so Undo gives it back together with the points.
  function spendX2() { if (C.dj) { S.teams[C.answering].dj -= 1; armed = false; } }

  // A wrong x2 answer and the steal after it are undone together, in one step.
  function snapshotOnce() { if (C.undoAt !== history.length) snapshot(); }

  function judge(kind) {
    if (!C || (C.phase !== "ask" && C.phase !== "steal")) return;
    const v = curValue(), tA = C.answering, team = S.teams[tA];
    if (C.phase === "ask") {
      if (kind === "correct") {
        snapshot(); spendX2();
        const pts = C.dj ? v * 2 : v;
        award(tA, pts, clueName(), withHint(C.dj ? "Correct, x2" : "Correct"));
        return finish(team.name + " +" + money(pts), true);
      }
      if (C.dj) {
        snapshot(); spendX2();
        const pts = v / 2;
        award(tA, -pts, clueName(), withHint("Wrong, x2"));
        // From here it is a normal steal. Nothing is saved until the question ends, so a
        // refresh in the middle can't leave the penalty behind on an unplayed tile.
        C.dj = false;
        C.x2Wrong = team.name + " −" + money(pts) + " (x2). ";
        C.undoAt = history.length;
        $("#clue-dj").classList.add("hidden");
        updateValueLabel();
      }
      if (C.noPass) return finish(team.name + " got it wrong. No steal on " + C.cat.name + ".");
      // wrong or pass → steal
      C.phase = "steal";
      C.answering = 1 - tA;
      $("#timesup").classList.add("hidden");
      updateJudge(); setWho(); renderScores();
      startTimer();
      return;
    }
    // steal phase
    if (kind === "correct") {
      snapshotOnce();
      const pts = v / 2;
      award(tA, pts, clueName(), withHint("Steal"));
      return finish(team.name + " stole it! +" + money(pts), true);
    }
    finish("No one stole it");
  }

  function finish(resultText, snapped) {
    stopTimer();
    if (!C.q.answerSong) $$("#clue-media audio, #clue-media video").forEach((m) => m.pause());
    C.phase = "answer";
    resultText = (C.x2Wrong || "") + resultText;
    if (!C.trial) {
      if (!snapped) snapshotOnce(); // so marking the tile played can be undone too
      S.played[C.key] = { label: resultText };
      S.turn = 1 - C.picker;
      save();
    }
    $("#clue-body").classList.add("hidden");
    $("#judge").classList.add("hidden");
    $("#timer").classList.add("hidden");
    $("#timesup").classList.add("hidden");
    $("#btn-close").classList.add("hidden");
    $("#answer-text").textContent = C.q.answer || "";
    $("#answer-note").textContent = C.q.answerNote || "";
    $("#answer-credit").textContent = C.q.answerCredit || "";
    fillMedia($("#answer-media"), C.q.answerMedia || []);
    fillExtra(C.q, "#answer-extra", "#clue-media audio");
    $("#answer-result").textContent = C.trial ? "Practice round: no points" : resultText;
    $("#answer-body").classList.toggle("side", C.q.answerLayout === "side");
    $("#answer-body").classList.remove("hidden");
    $("#after").classList.remove("hidden");
    $("#btn-board").textContent = C.trial ? "Go to the board" : (isOver() ? "See final scores" : "Back to board");
    setWho(); renderScores();
    fit();
    // The reveal sound would talk over a song, or a video that starts by itself.
    if (!C.q.answerSong && !(C.q.answerMedia || []).some((m) => m.autoplay)) play("#sfx-reveal");
  }

  // The question's song keeps playing on the answer slide, over and over, with a button to
  // pause it. The link opens YouTube in a new tab.
  function fillExtra(q, boxId, songId) {
    const box = $(boxId), a = $(songId);
    box.innerHTML = "";
    if (q.answerSong && a) {
      const b = document.createElement("button");
      b.className = "btn gold";
      const label = () => { b.textContent = a.paused ? "▶ Play song" : "❚❚ Pause song"; };
      a.onplay = a.onpause = label;
      b.onclick = () => { if (a.paused) a.play().catch(() => {}); else a.pause(); };
      a.loop = true;
      if (a.paused) a.play().catch(() => {});
      label();
      box.appendChild(b);
    }
    if (q.answerLink) {
      const l = document.createElement("a");
      l.className = "btn ghost"; l.href = q.answerLink.url; l.target = "_blank"; l.rel = "noopener";
      l.textContent = q.answerLink.text + " ↗";
      l.onclick = () => { if (a) a.pause(); }; // so the two don't play over each other
      box.appendChild(l);
    }
  }

  // Read the question again after the answer. The result, scores and timer are already settled,
  // so this only switches between the two slides. A World Cup song plays on through both.
  function reread(on) {
    if (!C || C.phase !== "answer") return;
    C.rereading = on;
    const media = C.q.answerMedia || [];
    // YouTube can't be paused like a normal video, so take it out and put it back.
    if (media.some((m) => m.type === "youtube")) fillMedia($("#answer-media"), on ? [] : media);
    $("#clue-body").classList.toggle("hidden", !on);
    $("#reread").classList.toggle("hidden", !on);
    $("#answer-body").classList.toggle("hidden", on);
    $("#after").classList.toggle("hidden", on);
    fit();
  }
  $("#btn-reread").onclick = () => reread(true);
  $("#btn-reanswer").onclick = () => reread(false);

  $("#btn-board").onclick = backToBoard;
  // Emptying the boxes also stops YouTube, which can't be paused like a normal video.
  function stopAllMedia() { $$("#screen-clue audio, #screen-clue video").forEach((m) => m.pause()); $("#clue-media").innerHTML = ""; $("#answer-media").innerHTML = ""; }
  function backToBoard() {
    stopAllMedia();
    C = null;
    if (isOver()) return renderEnd();
    renderBoard(); show("board");
  }

  // S.ended: the host pressed "End game" before every tile was played.
  const isOver = () => S && (S.ended || DATA.categories.every((c) => c.clues.every((q) => S.played[q.id])));
  function renderEnd() {
    const [a, b] = S.teams;
    $("#end-scores").innerHTML = S.teams.map((t) => "<div>" + esc(t.name) + "<b>" + money(t.score) + "</b></div>").join("");
    $("#end-winner").textContent = a.score === b.score ? "It's a tie!" : (a.score > b.score ? a.name : b.name) + " wins!";
    $("#btn-unend").classList.toggle("hidden", !S.ended);
    HL.slides.forEach((s) => preload(s.media));
    BONUS.forEach((b) => { preload(b.q.media); preload(b.q.answerMedia); });
    goTo(0);
    renderScores();
  }
  $("#btn-end").onclick = () => { if (confirm("End the game now and show the final scores?")) { S.ended = true; armed = false; save(); renderEnd(); } };
  $("#btn-unend").onclick = () => { stopHl(); delete S.ended; save(); renderBoard(); show("board"); };

  // ---------- highlights ----------
  // Slide 0 is the invitation: a montage of the slides, with the scores in full. After it the scores shrink to one line.
  const LAST = HL.slides.length + BONUS.length;
  function goTo(n) {
    slide = Math.max(0, Math.min(LAST, n));
    const s = HL.slides[slide - 1], b = BONUS[slide - 1 - HL.slides.length];
    stopHl();
    $("#screen-end").classList.toggle("showing", slide > 0);
    $("#hl").classList.toggle("hidden", !LAST);
    $("#hl-cat").textContent = b ? b.name + " · Bonus question" : "";
    fillMedia($("#hl-media"), s ? s.media : []);
    fillMontage(slide === 0);
    $("#hl-text").textContent = s ? s.text : b ? "" : HL.intro || "";
    $("#hl-date").textContent = s ? s.date || "" : "";
    $("#hl-note").textContent = "";
    $("#hl-credit").textContent = s ? s.credit || "" : "";
    $("#hl-body").classList.remove("side");
    fillQuestion("#hl-q", b ? b.q : {});
    $("#hl-q").classList.toggle("side", !!b && b.q.layout === "side");
    showBonus(b, false);
    $("#hl-prev").disabled = slide === 0;
    $("#hl-next").disabled = slide === LAST;
    $("#hl-dots").innerHTML = "";
    for (let i = 0; LAST && i <= LAST; i++) {
      const d = document.createElement("button");
      d.className = "hl-dot" + (i === slide ? " on" : "");
      d.setAttribute("aria-label", "Slide " + (i + 1) + " of " + (LAST + 1));
      d.onclick = () => goTo(i);
      $("#hl-dots").appendChild(d);
    }
    show("end");
    fit();
    const a = $("#hl-q-media audio"); if (a) a.play().catch(() => {});
  }
  function fillMontage(on) {
    const box = $("#hl-montage");
    box.innerHTML = "";
    box.classList.toggle("hidden", !on);
    if (on) HL.slides.forEach((s, i) => {
      const pic = s.montage !== false && s.media.find((m) => m.type === "image");
      if (!pic) return;
      const b = document.createElement("button"), img = document.createElement("img");
      b.setAttribute("aria-label", s.text);
      b.onclick = () => goTo(i + 1);
      img.alt = "";
      if (s.focus) img.style.objectPosition = s.focus;
      setSrc(img, pic.src);
      b.appendChild(img);
      box.appendChild(b);
    });
  }
  // Songs keep playing after their slide is gone, so stop them first. Emptying the boxes stops YouTube.
  function stopHl() { $$("#hl audio, #hl video").forEach((m) => m.pause()); $("#hl-media").innerHTML = $("#hl-q-media").innerHTML = $("#hl-extra").innerHTML = ""; revealed = null; }
  // A bonus slide switches between its question and its answer.
  function showBonus(b, answer) {
    $("#hl-q").classList.toggle("hidden", !b || answer);
    $("#hl-body").classList.toggle("hidden", !!b && !answer);
    $("#hl-reveal").classList.toggle("hidden", !b);
    $("#hl-reveal").classList.toggle("primary", !answer);
    $("#hl-reveal").classList.toggle("ghost", answer);
    $("#hl-reveal").textContent = answer ? "Back to question" : "Reveal answer";
    if (!b) return;
    const q = b.q;
    revealed = answer ? q : null;
    fillMedia($("#hl-media"), answer ? q.answerMedia || [] : []);
    if (answer) {
      if (!q.answerSong) $$("#hl-q audio, #hl-q video").forEach((m) => m.pause());
      $("#hl-text").textContent = q.answer || "";
      $("#hl-note").textContent = q.answerNote || "";
      $("#hl-credit").textContent = q.answerCredit || "";
      $("#hl-body").classList.toggle("side", q.answerLayout === "side");
      fillExtra(q, "#hl-extra", "#hl-q-media audio");
      if (!q.answerSong && !(q.answerMedia || []).some((m) => m.autoplay)) play("#sfx-reveal");
    }
    fit();
  }
  $("#hl-reveal").onclick = () => showBonus(BONUS[slide - 1 - HL.slides.length], !revealed);
  $("#hl-prev").onclick = () => goTo(slide - 1);
  $("#hl-next").onclick = () => goTo(slide + 1);
  // Scrolling moves one slide at a time. A trackpad keeps sending events after the fingers
  // lift, so the next slide waits until they pause.
  let wheelAt = 0;
  $("#screen-end").addEventListener("wheel", (e) => {
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY, quiet = Date.now() - wheelAt > 180;
    if (Math.abs(d) < 4) return;
    wheelAt = Date.now();
    if (quiet) goTo(slide + (d > 0 ? 1 : -1));
  }, { passive: true });
  let touch = null;
  $("#screen-end").addEventListener("touchstart", (e) => { touch = e.touches.length === 1 && !e.target.closest("audio") ? e.touches[0] : null; }, { passive: true });
  $("#screen-end").addEventListener("touchend", (e) => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.clientX, dy = e.changedTouches[0].clientY - touch.clientY;
    touch = null;
    const d = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    if (Math.abs(d) > 40) goTo(slide + (d < 0 ? 1 : -1));
  });
  $("#btn-newgame").onclick = () => { if (confirm("Start a new game with the same teams?")) { stopHl(); S = fresh(S.teams[0].name, S.teams[1].name); history = []; armed = false; save(); renderBoard(); show("board"); } };

  // Sets a picture's or clip's file. Online, lock.js provides openMedia(), which unlocks the file first.
  function setSrc(el, src) {
    if (!window.openMedia) { el.src = src; return; }
    window.openMedia(src).then((url) => { el.src = url; }).catch(() => {});
  }

  // ---------- slide content ----------
  function fillReview(box, rv) {
    box.innerHTML = "";
    box.classList.toggle("hidden", !rv);
    if (!rv) return;
    const stars = "★".repeat(Math.floor(rv.stars)) + (rv.stars % 1 ? "½" : "");
    box.innerHTML = '<div class="rv-head"><span class="rv-stars" aria-label="' + rv.stars + ' stars">' + stars + "</span><span>" + (rv.date ? "Watched " + esc(rv.date) : "") + '</span></div><div class="rv-text">' + esc(rv.text) + "</div>";
  }
  function fillBullets(box, list) {
    box.innerHTML = list.map((b) => "<li>" + esc(b) + "</li>").join("");
    box.classList.toggle("two", list.length >= 4);
  }
  function preload(list) { (list || []).forEach((m) => { if (m.type === "image") setSrc(new Image(), m.src); }); }

  // Shrink a slide's text until everything fits above the buttons.
  function fit() {
    $$("#clue-body, #answer-body, #hl-q, #hl-body").forEach((b) => {
      if (b.classList.contains("hidden")) return;
      let k = 1;
      const box = b.getBoundingClientRect();
      const over = () => Array.from(b.children).some((c) => {
        const r = c.getBoundingClientRect();
        return r.height && (r.top < box.top - 1 || r.bottom > box.bottom + 1 || c.scrollWidth > b.clientWidth + 1);
      });
      b.style.setProperty("--k", k);
      while (over() && k > 0.4) { k -= 0.04; b.style.setProperty("--k", k); }
    });
  }

  // ---------- media ----------
  function fillMedia(box, list, rows) {
    box.innerHTML = "";
    box.className = "media" + (list.length ? "" : " hidden") + (list.some((m) => m.type === "audio") ? " has-audio" : "");
    const per = Math.ceil(list.length / (rows || 1));
    for (let i = 0; i < list.length; i += per) {
      const row = document.createElement("div");
      row.className = "media-row";
      list.slice(i, i + per).forEach((m) => row.appendChild(mediaItem(m)));
      box.appendChild(row);
    }
  }
  function mediaItem(m) {
    if (m.type === "audio") return audioItem(m);
    const wrap = document.createElement("div");
    wrap.className = "media-item";
    // Items in a row share its width by shape, so they line up at the same height.
    // Small pictures are enlarged at most 2.6 times.
    const size = (w, h, max) => { wrap.style.setProperty("--ar", w / h); wrap.style.setProperty("--max", max ? max + "px" : "9999px"); };
    if (m.type === "youtube") {
      size(m.portrait ? 9 : 16, m.portrait ? 16 : 9);
      youtube(wrap, m);
    } else if (m.type === "video" || m.type === "loop") {
      const v = document.createElement("video");
      v.playsInline = true; v.preload = "auto";
      if (m.type === "loop") { v.loop = v.muted = v.autoplay = true; } else v.controls = true;
      v.onloadedmetadata = () => size(v.videoWidth, v.videoHeight, v.videoWidth * 2.6);
      setSrc(v, m.src);
      wrap.appendChild(v);
    } else {
      const img = document.createElement("img");
      img.alt = "";
      if (m.round) img.className = "round";
      if (m.cutout) img.className = "cutout"; // a picture with a see-through background
      img.onload = () => size(img.naturalWidth, img.naturalHeight, img.naturalWidth * 2.6);
      img.onclick = () => zoom(m.src);
      setSrc(img, m.src);
      wrap.appendChild(img);
    }
    if (m.label) { const lb = document.createElement("span"); lb.className = "media-label"; lb.textContent = m.label; wrap.appendChild(lb); }
    return wrap;
  }
  // Load song clips up front, so replaying and scrubbing are instant.
  const clips = {};
  if (location.protocol !== "file:") {
    DATA.categories.forEach((c) => c.clues.forEach((q) => (q.media || []).forEach((m) => {
      if (m.type === "audio") (window.openMedia ? window.openMedia(m.src) : fetch(m.src).then((x) => x.blob()).then((x) => URL.createObjectURL(x))).then((url) => { clips[m.src] = url; }).catch(() => {});
    })));
  }
  function audioItem(m) {
    const wrap = document.createElement("div");
    wrap.className = "audio-box";
    const a = document.createElement("audio");
    if (clips[m.src]) a.src = clips[m.src];
    else {
      setSrc(a, m.src);
      if (window.openMedia) a.addEventListener("loadedmetadata", () => { if (C ? C.phase === "ask" || C.q.answerSong : a.isConnected && (!revealed || revealed.answerSong)) a.play().catch(() => {}); }, { once: true });
    }
    a.controls = true; a.preload = "auto";
    const b = document.createElement("button");
    b.className = "btn gold replay"; b.textContent = "▶ Play again";
    b.onclick = () => { a.currentTime = 0; a.play().catch(() => {}); };
    wrap.append(b, a);
    return wrap;
  }

  // ---------- YouTube ----------
  // YouTube refuses to play inside a page opened straight from a folder (file://), so the
  // game needs "Start Game.command" or a website. When a video can't play, show a link instead.
  const watchUrl = (m) => "https://www.youtube.com/watch?v=" + m.id + (m.start ? "&t=" + m.start + "s" : "");
  function youtube(wrap, m) {
    const url = watchUrl(m);
    const fallback = () => {
      if (wrap.querySelector(".yt-fallback")) return;
      wrap.innerHTML = '<a class="yt-fallback" target="_blank" rel="noopener" href="' + url + '"><span>▶</span>Watch on YouTube</a>';
    };
    if (location.protocol === "file:" || !navigator.onLine) return fallback();
    const f = document.createElement("iframe");
    const p = new URLSearchParams({ rel: 0, playsinline: 1, enablejsapi: 1, origin: location.origin });
    if (m.start) p.set("start", m.start);
    if (m.autoplay) p.set("autoplay", 1);
    f.src = "https://www.youtube.com/embed/" + m.id + "?" + p;
    f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    f.referrerPolicy = "strict-origin-when-cross-origin";
    f.title = "Video";
    // Listen for the player's own error message (video removed, embedding turned off).
    let heard = false;
    const onMsg = (e) => {
      if (!f.isConnected) return window.removeEventListener("message", onMsg);
      if (e.source !== f.contentWindow || e.origin !== "https://www.youtube.com") return;
      heard = true;
      let d; try { d = JSON.parse(e.data); } catch (x) { return; }
      if (d.event === "onError") { window.removeEventListener("message", onMsg); fallback(); }
    };
    window.addEventListener("message", onMsg);
    // The player ignores this until it's ready, so keep asking until it answers.
    const ping = setInterval(() => {
      if (heard || !f.isConnected) return clearInterval(ping);
      f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1 }), "*");
    }, 500);
    setTimeout(() => { if (!heard && f.isConnected) fallback(); }, 15000);
    wrap.appendChild(f);
  }
  function zoom(src) { const lb = $("#lightbox"); setSrc(lb.querySelector("img"), src); lb.classList.remove("hidden"); }
  $("#lightbox").onclick = () => $("#lightbox").classList.add("hidden");

  function play(sel) { const a = $(sel); if (!a) return; try { a.currentTime = 0; a.play().catch(() => {}); } catch (e) {} }

  // ---------- timer ----------
  let T = { end: 0, left: SECS, running: false, id: null, warned: false };
  function startTimer() {
    stopTimer();
    T = { end: Date.now() + SECS * 1000, left: SECS, running: true, id: null, warned: false };
    $("#timer").classList.remove("hidden", "warn", "paused");
    $("#btn-pause").textContent = "Pause";
    T.id = setInterval(tick, 200);
    tick();
  }
  function stopTimer() { if (T.id) clearInterval(T.id); T.id = null; T.running = false; }
  function tick() {
    if (T.running) T.left = Math.max(0, (T.end - Date.now()) / 1000);
    const s = Math.ceil(T.left);
    $("#timer-num").textContent = s;
    $(".timer-ring").style.setProperty("--p", T.left / SECS);
    $("#timer").classList.toggle("warn", s <= 10 && s > 0);
    if (T.running && s <= 10 && !T.warned) { T.warned = true; play("#sfx-beep"); }
    if (T.running && T.left <= 0) {
      stopTimer();
      play("#sfx-timesup");
      $$("#clue-media audio, #clue-media video").forEach((m) => m.pause());
      const ts = $("#timesup"); ts.classList.remove("hidden");
      setTimeout(() => ts.classList.add("hidden"), 2200);
    }
  }
  function togglePause() {
    if (!C || (C.phase !== "ask" && C.phase !== "steal") || T.left <= 0) return;
    if (T.running) { stopTimer(); T.running = false; $("#timer").classList.add("paused"); $("#btn-pause").textContent = "Resume"; }
    else { T.end = Date.now() + T.left * 1000; T.running = true; T.id = setInterval(tick, 200); $("#timer").classList.remove("paused"); $("#btn-pause").textContent = "Pause"; }
  }
  $("#btn-pause").onclick = togglePause;
  $("#btn-restart").onclick = () => { $("#timesup").classList.add("hidden"); startTimer(); };

  // ---------- scoreboard controls ----------
  $$(".adjust button").forEach((b) => (b.textContent = (b.dataset.adj > 0 ? "+" : "−") + CUSTOM));
  $$(".adjust button").forEach((b) => b.onclick = (e) => {
    const i = +b.closest(".team").dataset.team;
    const pts = +b.dataset.adj * CUSTOM;
    snapshot();
    award(i, pts, "Custom points", "");
    // Several clicks in a row show as one line.
    const [prev, cur] = S.log.slice(-2);
    if (cur && prev.team === i && prev.what === "Custom points") { S.log.pop(); prev.pts += pts; if (!prev.pts) S.log.pop(); }
    save(); renderScores();
  });
  function openLog() {
    $("#log-cols").innerHTML = S.teams.map((t, i) => {
      const rows = S.log.filter((x) => x.team === i).map((x) =>
        "<tr><td>" + esc(x.what) + (x.how ? "<small>" + esc(x.how) + "</small>" : "") + '</td><td class="' + (x.pts < 0 ? "neg" : "") + '">' + (x.pts < 0 ? "" : "+") + money(x.pts) + "</td></tr>").join("");
      return "<section><h3>" + esc(t.name) + '</h3><div class="log-scroll"><table>' + (rows || '<tr><td class="muted">No points yet</td></tr>') + '</table></div><div class="log-total"><span>Total</span><span>' + money(t.score) + "</span></div></section>";
    }).join("");
    $$(".log-scroll").forEach((e) => (e.scrollTop = e.scrollHeight));
    $("#log").classList.remove("hidden");
    $("#btn-log-close").focus();
  }
  const closeLog = () => $("#log").classList.add("hidden");
  $("#btn-log").onclick = openLog;
  $("#btn-log-close").onclick = closeLog;
  $("#log").onclick = (e) => { if (e.target.id === "log") closeLog(); };

  $("#btn-undo").onclick = () => {
    if (!history.length) return;
    if (C && C.phase !== "answer" &&
        !confirm("Undo the last scoring action? This closes the current question.")) return;
    S = JSON.parse(history.pop()); syncUses(); armed = false; save();
    stopTimer(); stopAllMedia(); stopHl(); C = null;
    if (isOver()) renderEnd(); else { renderBoard(); show("board"); }
    renderScores();
  };
  $("#btn-reset").onclick = () => {
    if (!confirm("Reset the whole game? Scores and played tiles will be cleared.")) return;
    stopHl(); stopTimer(); C = null;
    try { localStorage.removeItem(STORE); } catch (e) {}
    S = null; history = []; armed = false;
    $("#resume-note").classList.add("hidden");
    show("setup");
  };
  const root = document.documentElement;
  const askFull = root.requestFullscreen || root.webkitRequestFullscreen;
  const fullHelp = (on) => $("#full-help").classList.toggle("hidden", !on);
  // Opened from a Home Screen icon: already full screen, so the button isn't needed.
  if (navigator.standalone || matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches) document.body.classList.add("can-not-full");
  function toggleFull() {
    if (document.fullscreenElement || document.webkitFullscreenElement) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    if (!askFull) return fullHelp(true); // iPhones
    Promise.resolve(askFull.call(root)).then(() => {
      // Android can also turn the game sideways by itself.
      if (document.body.classList.contains("phone") && screen.orientation && screen.orientation.lock) screen.orientation.lock("landscape").catch(() => {});
    }).catch(() => { if (document.body.classList.contains("phone")) fullHelp(true); });
  }
  $("#btn-full").onclick = $("#btn-full2").onclick = toggleFull;
  $("#btn-help-close").onclick = () => fullHelp(false);

  // ---------- keyboard ----------
  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT") return;
    const k = e.key.toLowerCase();
    // How to play: arrows change the slide, Escape closes it. Enter and Space press the selected button.
    if (howtoOpen()) {
      const step = { arrowright: 1, pagedown: 1, arrowleft: -1, pageup: -1 }[k];
      if (step) { e.preventDefault(); howto(howtoAt + step); }
      else if (k === "escape") { e.preventDefault(); closeHowto(); }
      else if (k === "f") toggleFull();
      return;
    }
    // The help panel closes with Escape. Enter and Space press whichever of its buttons is selected.
    if (!$("#cat-help").classList.contains("hidden")) { if (k === "escape") { e.preventDefault(); closeHelp(); } return; }
    // While the log is open, only Escape, Enter and L do anything, and they close it.
    if (!$("#log").classList.contains("hidden")) { if (k === "escape" || k === "enter" || k === "l") { e.preventDefault(); closeLog(); } return; }
    if (k === "l" && S && $("#screen-setup").classList.contains("hidden")) return openLog();
    if (k === "escape") {
      if (!$("#lightbox").classList.contains("hidden")) { $("#lightbox").classList.add("hidden"); return; }
      if (C && C.rereading) reread(false);
      else if (C && C.phase === "answer") backToBoard();
      return;
    }
    if (k === "f") return toggleFull();
    if (!C && !$("#screen-end").classList.contains("hidden")) {
      const step = { arrowright: 1, arrowdown: 1, pagedown: 1, arrowleft: -1, arrowup: -1, pageup: -1 }[k];
      if (step) { e.preventDefault(); $("#lightbox").classList.add("hidden"); goTo(slide + step); }
      else if ((k === "r" && !revealed) || (k === "q" && revealed)) { if (!$("#hl-reveal").classList.contains("hidden")) $("#hl-reveal").click(); }
      return;
    }
    if (!C) return;
    if (C.rereading) { if (k === "r" || k === "enter") { e.preventDefault(); reread(false); } return; }
    if (k === "q" && C.phase === "answer") return reread(true);
    if (k === " ") { e.preventDefault(); togglePause(); }
    else if (k === "r" && !$("#btn-reveal").classList.contains("hidden") && !$("#judge").classList.contains("hidden")) $("#btn-reveal").click();
    else if (k === "c" && !$("#btn-correct").classList.contains("hidden") && !$("#judge").classList.contains("hidden")) $("#btn-correct").click();
    else if (k === "w" && !$("#btn-wrong").classList.contains("hidden") && !$("#judge").classList.contains("hidden")) $("#btn-wrong").click();
    else if (k === "p" && !$("#btn-pass").classList.contains("hidden") && !$("#judge").classList.contains("hidden")) $("#btn-pass").click();
    else if (k === "enter" && C.phase === "answer" && document.activeElement !== $("#btn-reread")) backToBoard();
  });

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  if (location.protocol === "file:") $("#file-note").classList.remove("hidden");

  layout();

  // prefill names from a saved game
  if (saved && saved.S) { $("#team1").value = saved.S.teams[0].name; $("#team2").value = saved.S.teams[1].name; }
})();
