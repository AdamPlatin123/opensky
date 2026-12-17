// The list belongs to this renderer. It never receives frames or voice
// transcripts, and cannot submit a command. Only the existing form can.
tasks = (() => {
  const button = $("tasks");
  const elapsed = $("elapsed");
  const sheet = $("sheet");
  const recent = [];
  let keep = false,
    current,
    timer;
  const open = () => sheet.dataset.kind === "tasks";
  const available = () =>
    prefs &&
    !prefs.wayland &&
    mode === "idle" &&
    !busy &&
    !voice &&
    starting === undefined &&
    $("settings").hidden &&
    (sheet.hidden || open() || sheet.dataset.kind === "reply");
  const duration = (since) => {
    const seconds = Math.floor((performance.now() - since) / 1000);
    return (
      Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")
    );
  };
  const glyph = (name) =>
    icon(
      {
        tasks: "<path d='M3 5v5h5M3.5 9a9 9 0 1 1 .3 7M12 7v5l3.5 2'/>",
        summary:
          "<rect x='4' y='3' width='16' height='18' rx='3'/><path d='M8 8h8M8 12h8M8 16h4'/>",
        list: "<path d='m3 6 2 2 3-4m-5 9 2 2 3-4m-5 9 2 2 3-4M12 6h9m-9 7h9m-9 7h9'/>",
        translate:
          "<path d='M2 5h12M8 2v3M5 8c1 3 3 5 6 7M12 5c-1 6-5 10-9 12m9 4 5-12 5 12m-8-4h6'/>",
        edit: "<path d='m16 4 4 4m-17 13 5-1L21 7a3 3 0 0 0-4-4L4 16z'/>",
        copy: "<rect x='8' y='8' width='13' height='13' rx='2'/><path d='M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2'/>",
      }[name],
    );

  function dismiss() {
    if (!open()) return;
    closeSheet();
    refresh();
  }
  function draft(text) {
    if (!open() || !available() || input.value) return;
    input.value = text;
    dismiss();
    input.focus();
    input.select();
  }
  function copyControl(text) {
    const feedback = h(".tip", { role: "status", hidden: true });
    const copy = h(
      "button",
      {
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(text);
            feedback.hidden = true;
            copy.lastChild.textContent = tr("Copied");
          } catch {
            feedback.textContent = tr("Select the result to copy it manually.");
            feedback.hidden = false;
          }
        },
      },
      glyph("copy"),
      tr("Copy"),
    );

    return [copy, feedback];
  }
  function reader(text, wide = false) {
    const [copy, feedback] = copyControl(text);
    const expand = h(
      "button.expand",
      {
        "aria-expanded": String(wide),
        onclick: () => {
          const next = !footer.classList.contains("expanded");
          footer.classList.toggle("expanded", next);
          expand.setAttribute("aria-expanded", String(next));
          expand.textContent = tr(next ? "Collapse" : "Expand");
          fit();
        },
      },
      tr(wide ? "Collapse" : "Expand"),
    );
    const footer = h(
      ".desk.reader" + (wide ? ".expanded" : ""),
      { hidden: mode !== "idle" },
      h(".tools", null, expand, copy),
      feedback,
    );
    return footer;
  }
  function item(task, index) {
    const steps = h(
      "ol.steps",
      { hidden: true },
      task.steps.map((step) =>
        h("li", { dir: "auto" }, h("time", null, step.at), step.text),
      ),
    );
    const toggle = h(
      "button",
      {
        "aria-expanded": "false",
        hidden: !task.steps.length,
        onclick: () => {
          steps.hidden = !steps.hidden;
          toggle.setAttribute("aria-expanded", String(!steps.hidden));
        },
      },
      tr("Progress"),
    );
    const [copy, feedback] = copyControl(task.result);
    const edit = h(
      "button.edit",
      { onclick: () => draft(task.prompt) },
      glyph("edit"),
      tr("Edit prompt"),
    );
    const title = h(
      "b.subject",
      { dir: "auto", title: task.prompt },
      task.prompt,
    );
    const full = h(".question", { dir: "auto", hidden: true }, task.prompt);
    const detail = h(
      "details",
      { open: index === 0 },
      h(
        "summary",
        null,
        h("i.state", { "aria-hidden": "true" }),
        title,
        h("span.meta", null, task.duration),
        draw("go"),
      ),
      h(
        ".answer",
        null,
        full,
        h(".result", { dir: "auto" }, task.result),
        steps,
        h(".tools", null, toggle, copy, edit),
        feedback,
      ),
    );
    const showFull = () => {
      if (detail.open) full.hidden = title.scrollWidth <= title.clientWidth;
    };
    detail.ontoggle = showFull;
    return detail;
  }
  function render() {
    // Escape restores the same reply even when the list is disabled.
    const previous =
      sheet.dataset.kind === "reply"
        ? h(".previous", { hidden: true }, ...sheet.children)
        : sheet.querySelector(".previous");
    const banner = h(
      ".vista",
      null,
      $("landscape").content.cloneNode(true),
      h("h2", null, tr("Tasks")),
      h("span.model", { title: aiLine() }, aiLine()),
    );
    const tile = (name, label, prompt) =>
      h(
        "button.tile",
        { title: prompt, onclick: () => draft(prompt) },
        glyph(name),
        label,
      );
    const save = h(
      "button.save",
      {
        role: "switch",
        "aria-checked": String(keep),
        onclick: () => {
          keep = !keep;
          recent.length = 0;
          render();
          sheet.querySelector(".save").focus();
        },
      },
      draw("lock"),
      h(
        "span",
        null,
        h("b", null, tr("Keep tasks until quit")),
        h(
          "span.sub",
          null,
          keep
            ? tr("Turn off to clear the list.")
            : tr(
                "Keep the last 12 typed prompts and results in memory. Off by default.",
              ),
        ),
      ),
      h("i.track"),
    );
    openSheet(
      "tasks",
      previous,
      h(
        ".desk",
        null,
        banner,
        h(
          "h3",
          null,
          tr("Start a draft"),
          rail?.pinButton(),
          h("kbd", null, prefs.platform === "darwin" ? "⌘ J" : "Ctrl + J"),
        ),
        h(
          ".tiles",
          null,
          tile(
            "summary",
            tr("Summarize"),
            tr("Summarize the current page in three points."),
          ),
          tile(
            "list",
            tr("List to-dos"),
            tr("List the tasks, owners and due dates visible on screen."),
          ),
          tile(
            "translate",
            tr("Translate"),
            tr("Translate the selected text into English."),
          ),
        ),
        h(
          "p.tip.draft-tip",
          { hidden: true },
          tr("Finish your draft before starting another."),
        ),
        recent.length > 0 && h("h3", null, tr("Recent tasks")),
        ...recent.map(item),
        save,
      ),
    );
  }
  function toggle() {
    if (open()) {
      const previous = sheet.querySelector(".previous");
      if (previous) openSheet("reply", ...previous.children);
      else dismiss();
      input.focus();
    } else if (available()) {
      render();
      (
        sheet.querySelector(".tile:not(:disabled)") ||
        sheet.querySelector(".save")
      ).focus({ preventScroll: true });
    }
  }
  button.append(glyph("tasks"));
  button.onclick = toggle;
  button.onfocus = $("gear").onfocus;
  button.onblur = $("gear").onblur;

  function finish(result) {
    if (
      current?.prompt &&
      result &&
      ["done", "reply", "stopped"].includes(result.kind) &&
      typeof result.text === "string"
    ) {
      recent.unshift({
        ...current,
        result: result.text,
        stopped: result.kind === "stopped",
        ms: Math.round(performance.now() - current.start),
        duration: duration(current.start),
      });
      if (recent.length > 12) recent.pop();
    }
    current = undefined;
    clearInterval(timer);
    timer = undefined;
    elapsed.hidden = true;
  }
  return {
    dismiss,
    get list() {
      return recent;
    },
    get keeping() {
      return keep;
    },
    clearOrEnable() {
      keep = !keep;
      recent.length = 0;
    },
    reader,
    expanded: () => !!sheet.querySelector(":scope > .reader.expanded"),
    updateReader(text) {
      const footer = sheet.querySelector(":scope > .reader");
      if (!footer) return;
      if (mode === "idle")
        footer.replaceWith(reader(text, footer.classList.contains("expanded")));
      else footer.hidden = true;
    },
    shortcut(e) {
      if (e.key === "Escape" && open()) {
        toggle();
        return true;
      }
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.shiftKey ||
        e.altKey ||
        e.key.toLowerCase() !== "j" ||
        !available()
      )
        return false;
      e.preventDefault();
      if (!e.repeat) toggle();
      return true;
    },
    refresh() {
      button.hidden = !available();
      button.title =
        tr("Tasks") + (prefs?.platform === "darwin" ? " (⌘ J)" : " (Ctrl + J)");
      button.setAttribute("aria-label", tr("Tasks"));
      button.setAttribute("aria-expanded", String(open()));
      if (open()) {
        for (const b of sheet.querySelectorAll(".tile,.edit"))
          b.disabled = !!input.value;
        sheet.querySelector(".draft-tip").hidden = !input.value;
      }
      elapsed.hidden = !timer || mode !== "working";
    },
    begin(text) {
      finish();
      current = {
        prompt: keep ? text : "",
        start: performance.now(),
        steps: [],
      };
    },
    event(name, data) {
      if (
        (name === "busy" && data) ||
        name === "answering" ||
        name === "status" ||
        name === "reset" ||
        name === "media" ||
        (name === "review" && data)
      )
        dismiss();
      if (name === "end") return finish(data);
      if (name === "reset" && current?.prompt && busy)
        return finish({ kind: "stopped", text: tr("Stopped") });
      if (
        name === "reset" ||
        name === "draft" ||
        name === "listen" ||
        (name === "busy" && !data)
      )
        return finish();
      if (name !== "status" && name !== "answering") return;
      if (!current) current = { start: performance.now() };
      if (!timer) {
        const tick = () => {
          elapsed.textContent = duration(current.start);
        };
        tick();
        timer = setInterval(tick, 1000);
      }
      if (current.prompt) {
        const step = name === "answering" ? tr("Answering") : data;
        if (
          typeof step === "string" &&
          step &&
          step !== current.steps.at(-1)?.text &&
          current.steps.length < 20
        )
          current.steps.push({
            text: step,
            at: duration(current.start),
            ms: Math.round(performance.now() - current.start),
          });
      }
    },
  };
})();

refresh();
