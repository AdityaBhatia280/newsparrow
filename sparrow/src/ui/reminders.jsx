// Reminders & calendar: email switches, and a private calendar link that keeps Google or Apple Calendar in sync
// with every deadline, step and letter in the student's list.
import { useEffect, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { copyText } from "../lib/capture.js";
import { useApi } from "../lib/hooks.js";
import { confirmAction, refreshSession, session, toast } from "../lib/store.js";
import { Button, Glass, Notice, Skeleton, Switch } from "./kit.jsx";

const setting = (key) => session.value?.profile?.settings?.[key] !== false;

export function RemindersCard() {
  const [emails, setEmails] = useState(setting("emailReminders"));
  const [weekly, setWeekly] = useState(setting("weeklyDigest"));
  const link = useApi("/api/calendar-link");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (location.hash === "#reminders") setTimeout(() => document.getElementById("reminders")?.scrollIntoView({ block: "start" }), 80);
  }, []);
  const save = async (key, on, set) => {
    set(on);
    try {
      await api.patch("/api/profile", { settings: { [key]: on } });
      await refreshSession();
    } catch (e) {
      set(!on);
      toast(e.message, "bad");
    }
  };
  const make = async (rotate) => {
    if (rotate && !(await confirmAction({ title: "Make a new link?", body: "The old link stops working, so calendars using it stop updating. Add the new one wherever you used the old.", confirmLabel: "Make a new link" }))) return;
    setBusy(true);
    try {
      link.setData(await api.post("/api/calendar-link", {}));
      if (rotate) toast("New link ready. The old one no longer works.", "ok");
    } catch (e) {
      toast(e.message, "bad");
    } finally {
      setBusy(false);
    }
  };
  const off = async () => {
    if (!(await confirmAction({ title: "Turn off the calendar link?", body: "Calendars using it stop updating. Events already there stay until you remove the calendar.", confirmLabel: "Turn off", tone: "danger" }))) return;
    try {
      link.setData(await api.del("/api/calendar-link"));
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  const copy = async () => ((await copyText(link.data.url)) ? toast("Copied. Keep it private: anyone with it can see your deadlines.", "ok") : toast(link.data.url, "info", 8000));
  const url = link.data?.url;
  return (
    <Glass pad="lg" class="stack" id="reminders">
      <h2 class="h-sub">Reminders & calendar</h2>
      <Switch
        checked={emails}
        onChange={(on) => save("emailReminders", on, setEmails)}
        label="Deadline reminders by email"
        description={`Two weeks, a week, 3 days and the day before each deadline, plus letters and steps that are due. Sent to ${session.value?.user?.email || "your email"}.`}
      />
      <Switch checked={weekly} onChange={(on) => save("weeklyDigest", on, setWeekly)} label="Weekly summary on Sundays" description="What's due in the next two weeks, what's left to finish, and a few new picks from Find more." />
      <hr class="divider" />
      <div class="stack stack--sm">
        <strong>Sync with your calendar</strong>
        <p class="small muted">One private link that keeps every deadline, step and recommendation letter in your calendar, with a reminder the evening before. It updates on its own as you save and change things.</p>
      </div>
      {link.loading ? (
        <Skeleton height={44} />
      ) : link.error ? (
        <Notice tone="bad">{link.error.message}</Notice>
      ) : url ? (
        <div class="stack stack--sm">
          <div class="row">
            <Button href={link.data.google} icon="calendar-sync">
              Add to Google Calendar
            </Button>
            <Button variant="secondary" href={link.data.webcal} data-native>
              Apple or Outlook
            </Button>
            <Button variant="quiet" icon="copy" onClick={copy}>
              Copy link
            </Button>
          </div>
          <p class="tiny muted">Google can take a few hours to pick up changes. Keep the link private; make a new one if it's shared by mistake.</p>
          <div class="row">
            <button type="button" class="link-btn small" onClick={() => make(true)}>
              Make a new link
            </button>
            <button type="button" class="link-btn small" onClick={off}>
              Turn off
            </button>
          </div>
        </div>
      ) : (
        <Button icon="calendar-sync" loading={busy} onClick={() => make(false)}>
          Get my calendar link
        </Button>
      )}
    </Glass>
  );
}
