(() => {
  "use strict";

  const sessionKey = "giji-hiroi-session-v1";
  const savedKey = "giji-hiroi-saved-v1";
  const seenKey = "giji-hiroi-seen-v1";
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
  const isQa =
    new URLSearchParams(location.search).get("qa") === "1" || location.hostname === "localhost";

  const readJson = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
    } catch {
      return fallback;
    }
  };
  const oldSession = localStorage.getItem(sessionKey) ?? "";
  const session = uuidPattern.test(oldSession) ? oldSession : crypto.randomUUID();
  localStorage.setItem(sessionKey, session);
  const headers = () => ({
    "Content-Type": "application/json",
    "X-Giji-QA": isQa ? "1" : "0",
    "X-Giji-Session": session,
  });
  const emit = (name) => {
    fetch("/api/telemetry", {
      body: JSON.stringify({ name }),
      headers: headers(),
      keepalive: true,
      method: "POST",
    }).catch(() => undefined);
  };
  const previousVisit = Number(localStorage.getItem(seenKey) ?? 0);
  emit("visited");
  if (previousVisit && Date.now() - previousVisit > 8 * 60 * 60 * 1000) emit("returned");
  localStorage.setItem(seenKey, String(Date.now()));

  const button = (label, className, action) => {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    if (className) element.className = className;
    element.addEventListener("click", action);
    return element;
  };

  const copy = async (value, target) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    const old = target.textContent;
    target.textContent = "コピーしました";
    target.classList.add("is-done");
    setTimeout(() => {
      target.textContent = old;
      target.classList.remove("is-done");
    }, 1400);
    emit("citation_copied");
  };

  const validSaved = () => {
    const items = readJson(savedKey, []);
    if (!Array.isArray(items)) return [];
    return items
      .filter(
        (item) =>
          item &&
          typeof item === "object" &&
          typeof item.speechID === "string" &&
          typeof item.speechURL === "string" &&
          item.speechURL.startsWith("https://kokkai.ndl.go.jp/"),
      )
      .slice(0, 60);
  };
  let saved = validSaved();
  const persistSaved = () => localStorage.setItem(savedKey, JSON.stringify(saved.slice(0, 60)));
  const savedStack = document.querySelector("#saved-stack");
  const savedCount = document.querySelector("#saved-count");
  const clearSaved = document.querySelector("#clear-saved");

  const citation = (item) =>
    `${item.date} ${item.nameOfHouse} ${item.nameOfMeeting} ${item.issue} ${item.speaker}発言 ${item.speechURL}`;

  const renderSaved = () => {
    if (!savedStack || !savedCount || !clearSaved) return;
    savedStack.replaceChildren();
    savedCount.textContent = String(saved.length);
    clearSaved.hidden = saved.length === 0;
    if (!saved.length) {
      const empty = document.createElement("p");
      empty.className = "empty-saved";
      empty.textContent = "残した発言は、この端末だけの小箱に入ります。";
      savedStack.append(empty);
      return;
    }
    saved.forEach((item, index) => {
      const card = document.createElement("article");
      card.className = "saved-note";
      const meta = document.createElement("p");
      meta.textContent = `${item.date}　${item.nameOfHouse}`;
      const speaker = document.createElement("a");
      speaker.href = item.speechURL;
      speaker.rel = "noopener noreferrer";
      speaker.target = "_blank";
      speaker.textContent = item.speaker;
      speaker.addEventListener("click", () => emit("official_opened"));
      const excerpt = document.createElement("blockquote");
      excerpt.textContent = item.excerpt;
      const remove = button("外す", "remove-saved", () => {
        saved.splice(index, 1);
        persistSaved();
        renderSaved();
        updateSaveButtons();
      });
      card.append(meta, speaker, excerpt, remove);
      savedStack.append(card);
    });
  };

  const updateSaveButtons = () => {
    document.querySelectorAll("[data-save-speech]").forEach((itemButton) => {
      const active = saved.some((item) => item.speechID === itemButton.dataset.saveSpeech);
      itemButton.textContent = active ? "ふせん済み" : "発言ふせんへ";
      itemButton.classList.toggle("is-saved", active);
      itemButton.setAttribute("aria-pressed", String(active));
    });
  };

  const saveSpeech = (item) => {
    const existing = saved.findIndex((savedItem) => savedItem.speechID === item.speechID);
    if (existing >= 0) saved.splice(existing, 1);
    else {
      saved.unshift(item);
      saved = saved.slice(0, 60);
      emit("saved");
    }
    persistSaved();
    renderSaved();
    updateSaveButtons();
  };

  clearSaved?.addEventListener("click", () => {
    saved = [];
    persistSaved();
    renderSaved();
    updateSaveButtons();
  });
  renderSaved();

  const form = document.querySelector("#search-form");
  const query = document.querySelector("#query");
  const speaker = document.querySelector("#speaker");
  const house = document.querySelector("#house");
  const from = document.querySelector("#from");
  const until = document.querySelector("#until");
  const results = document.querySelector("#results");
  const status = document.querySelector("#search-status");
  const count = document.querySelector("#result-count");

  const resultCard = (item) => {
    const card = document.createElement("article");
    card.className = "speech-card";
    const seat = document.createElement("span");
    seat.className = "speech-seat";
    seat.textContent =
      item.nameOfHouse === "衆議院" ? "衆" : item.nameOfHouse === "参議院" ? "参" : "議";
    const top = document.createElement("div");
    top.className = "speech-meta";
    const date = document.createElement("time");
    date.dateTime = item.date;
    date.textContent = item.date.replaceAll("-", ".");
    const meeting = document.createElement("span");
    meeting.textContent = `${item.nameOfMeeting} ${item.issue}`;
    top.append(date, meeting);
    const name = document.createElement("h3");
    name.textContent = item.speaker;
    const role = document.createElement("p");
    role.className = "speaker-role";
    role.textContent =
      [item.speakerGroup, item.speakerPosition || item.speakerRole].filter(Boolean).join("・") ||
      "発言者";
    const excerpt = document.createElement("blockquote");
    excerpt.textContent = item.excerpt;
    const actions = document.createElement("div");
    actions.className = "speech-actions";
    const official = document.createElement("a");
    official.href = item.speechURL;
    official.rel = "noopener noreferrer";
    official.target = "_blank";
    official.textContent = "公式で前後を読む";
    official.addEventListener("click", () => emit("official_opened"));
    const copyButton = button("引用情報をコピー", "", (event) =>
      copy(citation(item), event.currentTarget),
    );
    const saveButton = button("発言ふせんへ", "", () => saveSpeech(item));
    saveButton.dataset.saveSpeech = item.speechID;
    actions.append(official, copyButton, saveButton);
    card.append(seat, top, name, role, excerpt, actions);
    return card;
  };

  const renderResults = (payload) => {
    results.replaceChildren();
    if (!payload.results.length) {
      const empty = document.createElement("div");
      empty.className = "no-result";
      const mark = document.createElement("span");
      mark.textContent = "議";
      const title = document.createElement("h3");
      title.textContent = "該当する発言を拾えませんでした";
      const note = document.createElement("p");
      note.textContent = "短い語を避ける、期間を広げる、発言者を外す方法も試せます。";
      empty.append(mark, title, note);
      results.append(empty);
      count.textContent = "0件";
      return;
    }
    payload.results.forEach((item) => results.append(resultCard(item)));
    count.textContent = `${payload.total.toLocaleString("ja-JP")}件中、最近の${payload.results.length}件`;
    updateSaveButtons();
  };

  const search = async () => {
    if (query.value.trim().length < 2 && speaker.value.trim().length < 2) {
      status.textContent = "ことばか発言者を2文字以上入れてください";
      query.focus();
      return;
    }
    status.textContent = "公式会議録から発言を拾っています…";
    form.classList.add("is-loading");
    form.querySelector('button[type="submit"]').disabled = true;
    try {
      const response = await fetch("/api/search", {
        body: JSON.stringify({
          from: from.value,
          house: house.value,
          q: query.value,
          speaker: speaker.value,
          until: until.value,
        }),
        headers: headers(),
        method: "POST",
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        if (error.error === "invalid_date_range") {
          status.textContent = "期間の前後を確認してください";
          return;
        }
        if (error.error === "query_too_short") {
          status.textContent = "ことばか発言者を2文字以上入れてください";
          return;
        }
        throw new Error("search_failed");
      }
      const payload = await response.json();
      renderResults(payload);
      status.textContent = payload.results.length
        ? `${payload.results.length}件の発言札を表示しました`
        : "一致する発言はありませんでした";
      results.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch {
      status.textContent = "公式会議録へ接続できませんでした。少し待って、もう一度お試しください";
    } finally {
      form.classList.remove("is-loading");
      form.querySelector('button[type="submit"]').disabled = false;
    }
  };

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    void search();
  });
  document.querySelectorAll("[data-example]").forEach((example) => {
    example.addEventListener("click", () => {
      query.value = example.dataset.example ?? "";
      void search();
    });
  });
})();
