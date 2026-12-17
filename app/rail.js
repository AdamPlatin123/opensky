// Pinning only changes presentation. A queued draft requires a separate
// user action and goes through the same command form and approval flow.
rail = (() => {
  const root = $("rail"),
    add = $("queue-add");
  const queue = [];
  const limit = 12;
  let pinned = false,
    page = "queue",
    selected,
    playing,
    last;
  const pane = () =>
    icon(
      '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M14 5v14"/>',
    );
  add.append(icon('<path d="M4 5h16M4 11h10M4 17h6M18 13v8M14 17h8"/>'));
  const canUse = () =>
    prefs &&
    !prefs.wayland &&
    mode === "idle" &&
    !voice &&
    !busy &&
    starting === undefined &&
    $("settings").hidden &&
    ($("sheet").hidden || ["tasks", "reply"].includes($("sheet").dataset.kind));
  function stopReplay() {
    clearInterval(playing);
    playing = undefined;
  }
  function setPin(next) {
    if (next && !canUse()) return;
    if ($("sheet").dataset.kind === "tasks") closeSheet();
    stopReplay();
    pinned = next;
    panel.classList.toggle("pinned", next);
    root.replaceChildren();
    selected = last = undefined;
    refresh();
    input.focus();
  }
  function choose(tab, task) {
    page = tab;
    selected = task;
    drawRail();
    root.scrollTop = 0;
  }
  function enqueue() {
    if (!canUse() || !input.value.trim()) return;
    if (queue.length >= limit) {
      announce(tr("The queue is full."));
      return;
    }
    queue.push(input.value);
    input.value = "";
    if (!pinned) setPin(true);
    choose("queue");
    refresh();
    input.focus();
    announce(tr("Added to queue"));
  }
  add.onclick = enqueue;
  function fill(text) {
    if (!canUse() || input.value) return;
    input.value = text;
    refresh();
    input.focus();
    input.select();
  }
  function pending(text, i) {
    function take(send) {
      if (!canUse() || input.value || text !== queue[i]) return;
      queue.splice(i, 1);
      drawRail();
      fill(text);
      if (send) $("command").requestSubmit();
    }
    const remove = () => {
      queue.splice(i, 1);
      drawRail();
    };
    const raise = () => {
      [queue[i], queue[i - 1]] = [queue[i - 1], queue[i]];
      drawRail();
    };
    return h(
      ".r-card",
      null,
      h(
        ".r-line",
        null,
        h("b.r-index", null, String(i + 1).padStart(2, "0")),
        h(".r-title", { dir: "auto" }, text),
      ),
      h(
        ".r-actions",
        null,
        h("button.r-primary.r-load", { onclick: () => take(true) }, tr("Send")),
        h("button.r-load", { onclick: () => take(false) }, tr("Edit prompt")),
        i > 0 && h("button.r-up", { onclick: raise }, tr("Move up")),
        h("button.r-remove", { onclick: remove }, tr("Remove draft")),
      ),
    );
  }
  const time = (ms) =>
    Math.floor(ms / 60000) +
    ":" +
    String(Math.floor(ms / 1000) % 60).padStart(2, "0");
  // This player has no action callback, media device or IPC handle. It
  // moves a text highlight along a sequence of elapsed timestamps.
  function playback(task) {
    const total = Math.max(1, task.ms);
    const frames = [
      { text: tr("Sent"), ms: 0 },
      ...task.steps,
      { text: task.stopped ? tr("Stopped") : tr("Finished"), ms: total },
    ];
    let at = total;
    const track = h("input", {
      type: "range",
      min: 0,
      max: total,
      value: total,
      "aria-label": tr("Replay position"),
    });
    const stamp = h("span.r-time");
    const result = h(".r-result", { dir: "auto" }, task.result);
    const play = h("button.r-play", {
      onclick: () => {
        if (playing) {
          stopReplay();
          paint(at);
          return;
        }
        const start = performance.now() - (at >= total ? 0 : at);
        playing = setInterval(() => paint(performance.now() - start), 50);
        paint(performance.now() - start);
      },
    });
    const lines = frames.map((f) =>
      h(
        "button.r-step",
        { onclick: () => seek(f.ms) },
        h("span.r-time", null, time(f.ms)),
        h("span", { dir: "auto" }, f.text),
      ),
    );
    function paint(ms) {
      at = Math.max(0, Math.min(total, Math.round(ms)));
      if (at >= total) stopReplay();
      play.textContent = tr(playing ? "Pause playback" : "Play");
      track.value = at;
      stamp.textContent = time(at) + " / " + time(total);
      const active = frames.findLastIndex((f) => f.ms <= at);
      lines.forEach((line, i) =>
        line.setAttribute("aria-current", i === active ? "step" : "false"),
      );
      result.hidden = at < total;
    }
    function seek(ms) {
      stopReplay();
      paint(ms);
    }
    track.oninput = () => seek(Number(track.value));
    paint(at);
    return h(
      ".r-card",
      null,
      h("b.r-title", { dir: "auto" }, task.prompt),
      h(".r-clock", null, track),
      h(".r-controls", null, play, stamp),
      ...lines,
      result,
      h(
        ".r-actions",
        null,
        h(
          "button.r-load",
          { onclick: () => fill(task.prompt) },
          tr("Edit prompt"),
        ),
      ),
    );
  }
  function viewHistory() {
    const list = tasks.list;
    if (!tasks.keeping || !list.length)
      return h(
        ".r-empty",
        null,
        h("b", null, tr("No tasks yet")),
        h(
          "span.r-caption",
          null,
          tr(
            "Enable history before sending a typed task. Only the last 12 are kept in memory.",
          ),
        ),
      );
    if (!list.includes(selected)) selected = list[0];
    return h(
      ".r-list",
      null,
      playback(selected),
      ...list
        .filter((t) => t !== selected)
        .map((t) =>
          h(
            "button.r-card.r-line",
            { onclick: () => choose("history", t) },
            h(".r-title", { dir: "auto" }, t.prompt),
            h("span.r-time", null, t.duration),
            draw("go"),
          ),
        ),
    );
  }
  function viewQueue() {
    if (!queue.length)
      return h(
        ".r-empty",
        null,
        h("b", null, tr("Ready for a task")),
        h(
          "span.r-caption",
          null,
          tr("Type a prompt and use the plus button to queue it here."),
        ),
        ...[
          tr("Summarize the current page in three points."),
          tr("List the tasks, owners and due dates visible on screen."),
        ].map((t) => h("button.r-load", { onclick: () => fill(t) }, t)),
      );
    return h(".r-list", null, ...queue.map(pending));
  }
  function lockDraft() {
    for (const b of root.querySelectorAll(".r-load"))
      b.disabled = !!input.value;
    const tip = root.querySelector(".r-note");
    if (tip) {
      tip.textContent = tr(
        queue.length === limit
          ? "The queue is full."
          : "Finish your draft before starting another.",
      );
      tip.hidden = queue.length !== limit && !input.value;
    }
  }
  function drawRail() {
    stopReplay();
    if (!pinned || !canUse()) return;
    const tab = (id, title, count) =>
      h(
        "button.r-" + id,
        { "aria-pressed": String(page === id), onclick: () => choose(id) },
        title,
        h("span", null, String(count)),
      );
    root.replaceChildren(
      h(
        ".r-head",
        null,
        h(".r-badge", null, pane()),
        h(
          ".r-heading",
          null,
          h("b", null, tr("Tasks")),
          h(".r-model", null, aiLine()),
        ),
        h("button.r-unpin", { onclick: () => setPin(false) }, tr("Unpin")),
      ),
      h(
        ".r-tabs",
        null,
        tab("queue", tr("Queue"), queue.length),
        tab("history", tr("Replay"), tasks.list.length),
      ),
      h(
        "span.r-caption",
        null,
        tr(
          page === "queue"
            ? "Send one at a time. Ctrl + Enter adds a draft."
            : "Playback shows text only. No actions run.",
        ),
      ),
      h(".r-note", { role: "status", hidden: true }),
      page === "queue" ? viewQueue() : viewHistory(),
      h(
        "button.r-remember",
        {
          role: "switch",
          "aria-checked": String(tasks.keeping),
          onclick: () => {
            tasks.clearOrEnable();
            selected = undefined;
            drawRail();
            root.querySelector(".r-remember").focus();
          },
        },
        tr(
          tasks.keeping
            ? "Turn off to clear the list."
            : "Keep tasks until quit",
        ),
        h("b", null, tr(tasks.keeping ? "On" : "Off")),
      ),
    );
    lockDraft();
  }
  return {
    get pinned() {
      return pinned;
    },
    pinButton: () =>
      h(
        "button.rail-pin",
        { onclick: () => setPin(true) },
        pane(),
        tr("Pin sidebar"),
      ),
    shortcut(e) {
      if (e.key === "Enter" && e.ctrlKey && e.target === input && canUse()) {
        e.preventDefault();
        if (!e.repeat) enqueue();
        return true;
      }
      if (!pinned) return false;
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        e.key.toLowerCase() === "j" &&
        canUse()
      ) {
        e.preventDefault();
        if (!e.repeat) setPin(false);
        return true;
      }
      if (e.key === "Escape" && canUse() && $("sheet").hidden) {
        setPin(false);
        return true;
      }
      return false;
    },
    refresh() {
      add.hidden = !pinned || !canUse() || !input.value.trim();
      add.title = tr("Add to queue") + " (Ctrl + Enter)";
      add.setAttribute("aria-label", tr("Add to queue"));
      add.disabled = queue.length >= limit;
      root.hidden = !pinned || !$("settings").hidden;
      if (!pinned) return;
      if (!canUse()) {
        stopReplay();
        selected = last = undefined;
        root.replaceChildren();
        root.hidden = true;
        return;
      }
      const key = [
        aiLine(),
        tasks.keeping,
        tasks.list.length,
        tasks.list[0]?.start,
        queue.length,
      ].join("/");
      if (key !== last) {
        last = key;
        drawRail();
      }
      lockDraft();
    },
  };
})();
