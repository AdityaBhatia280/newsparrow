// Activities: a Common App-style activities list and honors list, with the same character limits, so the student
// keeps everything they've done in one place. Accepted programs can be added from their opportunity page.
import { useEffect, useState } from "preact/hooks";
import { ACTIVITY_CATEGORIES, HONOR_LEVELS, LIMITS } from "../../../shared/taxonomy.mjs";
import { api } from "../lib/api.js";
import { copyText } from "../lib/capture.js";
import { plural } from "../lib/format.js";
import { useApi, useTitle } from "../lib/hooks.js";
import { confirmAction, toast } from "../lib/store.js";
import { Icon } from "../ui/icons.jsx";
import { Button, Chip, Empty, IconButton, Notice, PageHead, SelectField, Sheet, Skeleton, Tag, TextField } from "../ui/kit.jsx";

const TIMING = [
  { id: "school", label: "During the school year" },
  { id: "break", label: "During school break" },
  { id: "all_year", label: "All year" },
];
const COUNTS = { activity: LIMITS.activities, honor: LIMITS.honors };
const levelLabel = (id) => HONOR_LEVELS.find((l) => l.id === id)?.label || id;
const gradeText = (grades) => (grades?.length ? grades.map((g) => `${g}`).join(", ") : "");

function asText(activities, honors) {
  const lines = [];
  if (activities.length) {
    lines.push("ACTIVITIES", "");
    activities.forEach((a, i) => {
      lines.push(`${i + 1}. ${[a.category, a.title].filter(Boolean).join(": ")}`);
      if (a.organization) lines.push(`   ${a.organization}`);
      if (a.description) lines.push(`   ${a.description}`);
      const when = [a.grades?.length && `Grades ${gradeText(a.grades)}`, a.hoursPerWeek != null && `${a.hoursPerWeek} hr/wk`, a.weeksPerYear != null && `${a.weeksPerYear} wk/yr`, TIMING.find((t) => t.id === a.timing)?.label]
        .filter(Boolean)
        .join(" · ");
      if (when) lines.push(`   ${when}`);
      lines.push("");
    });
  }
  if (honors.length) {
    lines.push("HONORS", "");
    honors.forEach((h, i) => {
      lines.push(`${i + 1}. ${h.title}`);
      const when = [h.grades?.length && `Grades ${gradeText(h.grades)}`, h.levels?.length && h.levels.map(levelLabel).join(", ")].filter(Boolean).join(" · ");
      if (when) lines.push(`   ${when}`);
    });
  }
  return lines.join("\n").trim();
}

export function Activities() {
  useTitle("Activities");
  const { data, error, loading, setData } = useApi("/api/activities");
  const [editing, setEditing] = useState(null); // { kind, item? }
  if (loading) return <Skeleton height={110} count={4} />;
  const activities = data?.activities || [];
  const honors = data?.honors || [];
  const max = data?.max || { activity: 25, honor: 10 };
  const listKey = (kind) => (kind === "activity" ? "activities" : "honors");
  const upsert = (item) =>
    setData((d) => {
      const key = listKey(item.kind);
      const list = d[key];
      return { ...d, [key]: list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item] };
    });
  const remove = async (item) => {
    if (!(await confirmAction({ title: `Delete “${item.title || item.organization || "this"}”?`, body: "It's removed from your list.", confirmLabel: "Delete", tone: "danger" }))) return;
    try {
      await api.del(`/api/activities/${item.id}`);
      setData((d) => ({ ...d, [listKey(item.kind)]: d[listKey(item.kind)].filter((x) => x.id !== item.id) }));
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  const move = async (item, dir) => {
    const key = listKey(item.kind);
    const list = [...data[key]];
    const i = list.findIndex((x) => x.id === item.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setData((d) => ({ ...d, [key]: list }));
    try {
      await api.post("/api/activities/order", { kind: item.kind, ids: list.map((x) => x.id) });
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  const copyAll = async () => ((await copyText(asText(activities, honors))) ? toast("Copied your list as text.", "ok") : toast("Couldn't copy. Try again.", "bad"));

  return (
    <div class="stack stack--xl">
      <PageHead
        kicker="Activities"
        pre="Everything you've"
        accent="done"
        lead="Your activities and honors, in the Common App's format and limits. Add programs you get into from their page, or add anything yourself."
        actions={
          (activities.length > 0 || honors.length > 0) && (
            <Button variant="ghost" icon="copy" onClick={copyAll}>
              Copy as text
            </Button>
          )
        }
      />
      {error && <Notice tone="bad">{error.message}</Notice>}
      <ActivityList
        kind="activity"
        title="Activities"
        items={activities}
        max={max.activity}
        onAdd={() => setEditing({ kind: "activity" })}
        onEdit={(item) => setEditing({ kind: "activity", item })}
        onRemove={remove}
        onMove={move}
      />
      <ActivityList
        kind="honor"
        title="Honors"
        items={honors}
        max={max.honor}
        onAdd={() => setEditing({ kind: "honor" })}
        onEdit={(item) => setEditing({ kind: "honor", item })}
        onRemove={remove}
        onMove={move}
      />
      <ActivitySheet editing={editing} onClose={() => setEditing(null)} onSaved={(item) => (upsert(item), setEditing(null))} />
    </div>
  );
}

function ActivityList({ kind, title, items, max, onAdd, onEdit, onRemove, onMove }) {
  const counts = COUNTS[kind];
  return (
    <section class="stack stack--lg" aria-labelledby={`${kind}-title`}>
      <div class="section-head">
        <div class="stack stack--sm">
          <h2 id={`${kind}-title`}>{title}</h2>
          <p class="muted small">
            {items.length ? `${items.length} of ${max}. ` : ""}The Common App takes your first {counts}; order them by what matters most.
          </p>
        </div>
        <Button size="sm" icon="plus" disabled={items.length >= max} onClick={onAdd}>
          Add {kind === "activity" ? "an activity" : "an honor"}
        </Button>
      </div>
      {items.length === 0 ? (
        <div class="empty empty--small">
          <p>
            {kind === "activity"
              ? "Clubs, sports, jobs, caring for family, programs you've done: anything you spend time on counts."
              : "Awards and recognitions, from school honor roll to national prizes."}
          </p>
        </div>
      ) : (
        <ol class="list-reset stack">
          {items.map((a, i) => (
            <li key={a.id}>
              {i === counts && (
                <p class="activity-cut tiny muted" role="separator">
                  Below this line: kept here, but past the Common App's {counts}
                </p>
              )}
              <article class="activity glass" data-past={String(i >= counts)}>
                <span class="activity__n">{i + 1}</span>
                <div class="activity__main">
                  {kind === "activity" ? (
                    <>
                      <p class="small muted">{a.category || "No category yet"}</p>
                      <h3>{a.title || <span class="muted">Add your position or role</span>}</h3>
                      {a.organization && <p class="small">{a.organization}</p>}
                      {a.description && <p class="small muted">{a.description}</p>}
                      <ul class="list-reset row activity__meta">
                        {a.grades?.length > 0 && <li><Tag>{a.grades.length > 1 ? "Grades" : "Grade"} {gradeText(a.grades)}</Tag></li>}
                        {a.hoursPerWeek != null && <li><Tag icon="clock">{a.hoursPerWeek} hr/wk</Tag></li>}
                        {a.weeksPerYear != null && <li><Tag icon="calendar">{a.weeksPerYear} wk/yr</Tag></li>}
                        {a.timing && <li><Tag>{TIMING.find((t) => t.id === a.timing)?.label}</Tag></li>}
                      </ul>
                    </>
                  ) : (
                    <>
                      <h3>{a.title}</h3>
                      <ul class="list-reset row activity__meta">
                        {a.grades?.length > 0 && <li><Tag>{a.grades.length > 1 ? "Grades" : "Grade"} {gradeText(a.grades)}</Tag></li>}
                        {a.levels?.map((l) => (
                          <li key={l}>
                            <Tag icon="medal">{levelLabel(l)}</Tag>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {a.captureId && (
                    <a class="small" href={`/app/o/${a.captureId}`}>
                      From your saved opportunity
                    </a>
                  )}
                </div>
                <div class="activity__tools">
                  <IconButton icon="arrow-up" label="Move up" class="icon-btn--plain" disabled={i === 0} onClick={() => onMove(a, -1)} />
                  <IconButton icon="arrow-down" label="Move down" class="icon-btn--plain" disabled={i === items.length - 1} onClick={() => onMove(a, 1)} />
                  <IconButton icon="pencil" label="Edit" class="icon-btn--plain" onClick={() => onEdit(a)} />
                  <IconButton icon="trash" label="Delete" class="icon-btn--plain" onClick={() => onRemove(a)} />
                </div>
              </article>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const blank = { category: null, title: "", organization: "", description: "", grades: [], timing: null, hoursPerWeek: null, weeksPerYear: null, levels: [] };

function ActivitySheet({ editing, onClose, onSaved }) {
  const open = !!editing;
  const kind = editing?.kind;
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!editing) return;
    setForm({ ...blank, ...(editing.item || {}) });
    setError(null);
  }, [editing]);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const num = (v, hi) => (v === "" || v == null ? null : Math.max(0, Math.min(hi, Math.round(Number(v)) || 0)));
  const toggle = (k, v) => setForm((f) => ({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v].sort() }));
  const titleMax = kind === "activity" ? LIMITS.position : LIMITS.honor;
  const over = form.title.length > titleMax || form.organization.length > LIMITS.organization || form.description.length > LIMITS.description;
  const save = async () => {
    setBusy(true);
    setError(null);
    const body =
      kind === "activity"
        ? { category: form.category, title: form.title, organization: form.organization, description: form.description, grades: form.grades, timing: form.timing, hoursPerWeek: form.hoursPerWeek, weeksPerYear: form.weeksPerYear }
        : { title: form.title, grades: form.grades, levels: form.levels };
    try {
      const item = editing.item ? await api.patch(`/api/activities/${editing.item.id}`, body) : await api.post("/api/activities", { kind, ...body });
      onSaved(item);
      toast("Saved.", "ok");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing?.item ? "Edit" : kind === "activity" ? "Add an activity" : "Add an honor"}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={over || !(form.title.trim() || form.organization.trim())} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      {error && <Notice tone="bad">{error}</Notice>}
      {kind === "activity" && (
        <SelectField label="Activity type" value={form.category} onChange={set("category")} placeholder="Choose one" options={ACTIVITY_CATEGORIES.map((c) => ({ id: c, label: c }))} />
      )}
      <TextField
        label={kind === "activity" ? "Position or leadership" : "Honor"}
        hint={kind === "activity" ? "For example: Captain, Founder, Volunteer tutor" : "For example: AP Scholar with Distinction"}
        value={form.title}
        onInput={set("title")}
        max={titleMax}
        counter
      />
      {kind === "activity" && (
        <>
          <TextField label="Organization" value={form.organization} onInput={set("organization")} max={LIMITS.organization} counter />
          <TextField label="What you did and accomplished" value={form.description} onInput={set("description")} max={LIMITS.description} counter multiline rows={3} />
        </>
      )}
      <div class="field">
        <span class="field__label">Grades</span>
        <div class="chips" role="group" aria-label="Grades">
          {[9, 10, 11, 12].map((g) => (
            <Chip key={g} size="sm" selected={form.grades.includes(g)} onClick={() => toggle("grades", g)}>
              {g}
            </Chip>
          ))}
        </div>
      </div>
      {kind === "activity" ? (
        <>
          <SelectField label="When" value={form.timing} onChange={set("timing")} placeholder="Choose one" options={TIMING} />
          <div class="row">
            <TextField label="Hours per week" type="number" min={0} max={168} value={form.hoursPerWeek ?? ""} onInput={(v) => set("hoursPerWeek")(num(v, 168))} />
            <TextField label="Weeks per year" type="number" min={0} max={52} value={form.weeksPerYear ?? ""} onInput={(v) => set("weeksPerYear")(num(v, 52))} />
          </div>
        </>
      ) : (
        <div class="field">
          <span class="field__label">Level of recognition</span>
          <div class="chips" role="group" aria-label="Level of recognition">
            {HONOR_LEVELS.map((l) => (
              <Chip key={l.id} size="sm" selected={form.levels.includes(l.id)} onClick={() => toggle("levels", l.id)}>
                {l.label}
              </Chip>
            ))}
          </div>
        </div>
      )}
      <p class="tiny muted">
        <Icon name="info" /> Write it in your own words. Sparrow never writes your activities for you.
      </p>
      {over && <p class="error-text">Something's over the limit. Trim it to fit.</p>}
      {editing && !editing.item && <p class="tiny muted">{plural(COUNTS[kind], kind === "activity" ? "activity" : "honor", kind === "activity" ? "activities" : "honors")} fit on the Common App.</p>}
    </Sheet>
  );
}
