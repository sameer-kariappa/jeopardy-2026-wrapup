// Password page for the online copy. The questions and every picture and song are stored encrypted.
// The right password unlocks them in the browser, then the game starts.
(function () {
  "use strict";
  const MARK = "/*JEOPARDY-OK*/", STORE = "wrapup2026-key", L = window.LOCKED;
  const form = document.getElementById("lock-form"), input = document.getElementById("lock-pw"), err = document.getElementById("lock-err");
  const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const TYPES = { jpg: "image/jpeg", png: "image/png", mp3: "audio/mpeg", mp4: "video/mp4" };

  // Capitals don't matter, and a space, _ or - all count as the same, to make typing on a phone easier.
  async function keyFrom(pw) {
    const text = new TextEncoder().encode(pw.trim().toLowerCase().replace(/[\s_-]+/g, "-"));
    const base = await crypto.subtle.importKey("raw", text, "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes(L.salt), iterations: L.iter }, base, 256));
  }
  // The first 16 bytes of each locked file are its own random starting value.
  const unlock = (key, data) => crypto.subtle.decrypt({ name: "AES-CBC", iv: data.slice(0, 16) }, key, data.slice(16));

  async function open(raw) {
    const key = await crypto.subtle.importKey("raw", raw, "AES-CBC", false, ["decrypt"]);
    const code = new TextDecoder().decode(await unlock(key, bytes(L.data)));
    if (!code.startsWith(MARK)) throw new Error("wrong password");
    return { key, code };
  }

  function start({ key, code }) {
    const run = (s) => { const e = document.createElement("script"); Object.assign(e, s); document.body.appendChild(e); };
    run({ textContent: code });
    const files = window.MEDIA_FILES, cache = {};
    window.openMedia = (src) => cache[src] || (cache[src] = fetch(files[src])
      .then((x) => { if (!x.ok) throw new Error(x.status); return x.arrayBuffer(); })
      .then((x) => unlock(key, x))
      .then((x) => URL.createObjectURL(new Blob([x], { type: TYPES[src.split(".").pop()] })))
      .catch((e) => { delete cache[src]; throw e; })); // so a dropped connection can be retried
    document.body.classList.remove("locked");
    document.getElementById("lock").remove();
    run({ src: "game.js?v=" + L.version });
    // Fetch the rest quietly, one by one, so slides open at once.
    const G = window.GAME_DATA, list = [];
    G.board.forEach((c) => c.help && c.help.clip && list.push(c.help.clip));
    G.board.forEach((c) => c.picks.forEach((id) => { const q = G.questions[id]; [q.media, q.hintMedia, q.answerMedia].forEach((m) => (m || []).forEach((x) => x.src && list.push(x.src))); }));
    const H = G.highlights || {};
    (H.slides || []).concat((H.bonus || []).map((id) => G.questions[id])).forEach((s) => [s.media, s.answerMedia].forEach((m) => (m || []).forEach((x) => x.src && list.push(x.src))));
    list.reduce((p, src) => p.then(() => window.openMedia(src)).catch(() => {}), Promise.resolve());
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "Unlocking…";
    try {
      const raw = await keyFrom(input.value), game = await open(raw);
      try { localStorage.setItem(STORE, btoa(String.fromCharCode(...raw))); } catch (x) {}
      start(game);
    } catch (x) { err.textContent = "Wrong password. Try again."; input.select(); }
  });

  // This device already unlocked the game before.
  let saved = null;
  try { saved = localStorage.getItem(STORE); } catch (e) {}
  if (saved) open(bytes(saved)).then(start).catch(() => { try { localStorage.removeItem(STORE); } catch (e) {} });
})();
