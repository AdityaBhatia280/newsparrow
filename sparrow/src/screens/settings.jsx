import { useEffect, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { useTitle } from "../lib/hooks.js";
import { navigate } from "../lib/router.js";
import { confirmAction, refreshSession, session, toast } from "../lib/store.js";
import { useWallet } from "../ui/ai.jsx";
import { Icon } from "../ui/icons.jsx";
import { INTERESTS, STATES } from "../../../shared/taxonomy.mjs";
import { Button, ChipGroup, Field, Glass, InterestsPicker, Notice, PageHead, Ring, Segmented, SelectField, Switch, TextField } from "../ui/kit.jsx";
import { setTheme, theme } from "../lib/theme.js";
import { RemindersCard } from "../ui/reminders.jsx";

export function Settings() {
  useTitle("Settings");
  const user = session.value?.user || {};
  const walletNow = useWallet();
  const [wallet, setWallet] = useState(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [keyError, setKeyError] = useState("");
  const [aiCapture, setAiCapture] = useState(session.value?.profile?.settings?.aiCapture === true);
  const [rateLookups, setRateLookups] = useState(session.value?.profile?.settings?.rateLookups === true);
  useEffect(() => setWallet(walletNow), [walletNow]);
  useEffect(() => {
    if (location.hash === "#ai") document.getElementById("ai")?.scrollIntoView({ block: "start" });
  }, []);

  const saveKey = async (e) => {
    e.preventDefault();
    setBusy(true);
    setKeyError("");
    try {
      const r = await api.post("/api/publik/own-key", { key: key.trim() });
      setKey("");
      setWallet({ ...wallet, usingOwnKey: true, ownKeyHint: r.ownKeyHint });
      toast("Your own publik key is saved and encrypted.", "ok");
    } catch (err) {
      setKeyError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const removeKey = async () => {
    try {
      await api.del("/api/publik/own-key");
      setWallet({ ...wallet, usingOwnKey: false, ownKeyHint: null });
      toast("Removed. Sparrow will use your publik account again.");
    } catch (err) {
      toast(err.message, "bad");
    }
  };
  const setUsage = async (enabled) => {
    setWallet({ ...wallet, usageEnabled: enabled });
    try {
      await api.post("/api/publik/usage", { enabled });
    } catch (err) {
      setWallet({ ...wallet, usageEnabled: !enabled });
      toast(err.message, "bad");
    }
  };
  const saveAiCapture = async (on) => {
    setAiCapture(on);
    try {
      await api.patch("/api/profile", { settings: { aiCapture: on } });
      await refreshSession();
      toast(on ? "Sparrow will read pages you capture." : "Pages will be saved without AI.", "ok");
    } catch (err) {
      setAiCapture(!on);
      toast(err.message, "bad");
    }
  };
  const saveRateLookups = async (on) => {
    setRateLookups(on);
    try {
      await api.patch("/api/profile", { settings: { rateLookups: on } });
      await refreshSession();
      toast(on ? "Sparrow will look up acceptance rates for programs you save." : "Acceptance rates won't be looked up.", "ok");
    } catch (err) {
      setRateLookups(!on);
      toast(err.message, "bad");
    }
  };
  const signOut = async () => {
    await api.post("/api/auth", { action: "sign_out" }).catch(() => {});
    await refreshSession();
    navigate("/app", { replace: true });
  };
  const signOutAll = async () => {
    if (!(await confirmAction({ title: "Sign out everywhere?", body: "You'll be signed out on every device, including this one.", confirmLabel: "Sign out everywhere" }))) return;
    await api.post("/api/account/sign-out-everywhere").catch((e) => toast(e.message, "bad"));
    await refreshSession();
  };
  const deleteAccount = async () => {
    const ok = await confirmAction({
      title: "Delete your Sparrow account?",
      body: "This permanently deletes your profile, saved opportunities, checklists, drafts and answer bank. Your publik account is separate and isn't affected.",
      confirmLabel: "Delete everything",
      tone: "danger",
      requireText: "DELETE",
    });
    if (!ok) return;
    try {
      const r = await api.del("/api/account", { confirm: "DELETE" });
      toast("Your account is deleted.", "ok");
      setTimeout(() => location.assign("/"), 900);
    } catch (err) {
      toast(err.message, "bad");
    }
  };
  const left = wallet?.remainingPercent ?? wallet?.prepaidRemainingPercent;
  return (
    <div class="settings">
      <PageHead kicker="Settings" pre="Your" accent="account" lead="Sign-in, AI, the extension and your data." />
      <div class="settings__grid">
        <Glass pad="lg" class="stack">
          <h2 class="h-sub">Account</h2>
          <dl class="facts facts--compact">
            <div>
              <dt>Name</dt>
              <dd>{user.name || "Not set"}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{user.email}</dd>
            </div>
          </dl>
          <div class="row">
            <Button variant="quiet" icon="log-out" onClick={signOut}>
              Sign out
            </Button>
            <Button variant="ghost" onClick={signOutAll}>
              Sign out everywhere
            </Button>
          </div>
        </Glass>

        <RemindersCard />

        <Glass pad="lg" class="stack" id="ai">
          <h2 class="h-sub">AI & publik</h2>
          <Switch
            checked={aiCapture}
            onChange={saveAiCapture}
            label="Read captured pages with AI"
            description={`Fills in the deadline, steps and questions when you capture a page. Only pages you capture; contact details are removed first. Providers: ${wallet?.providers?.join(", ") || "publik's AI providers"}.`}
          />
          <Switch
            checked={rateLookups}
            onChange={saveRateLookups}
            label="Look up acceptance rates"
            description="For each program you save, Sparrow searches the web for an acceptance rate the program publishes and shows it with the sentence it came from. One publik search and a short read per program; rates another student already found on a program's own site are free."
          />
          {wallet?.reachable ? (
            <div class="row" style={{ gap: "14px" }}>
              <Ring value={left ?? 0} size={52} />
              <div>
                <strong>{Number.isFinite(left) ? `${left}% of your AI allowance left` : "Connected to publik"}</strong>
                <p class="small muted">
                  {wallet.usingOwnKey ? `Using your own key ending in ${wallet.ownKeyHint}.` : wallet.planLabel || "Your publik account."} AI providers:{" "}
                  {wallet.providers?.join(", ") || "see publik"}.
                </p>
              </div>
            </div>
          ) : (
            <Notice tone="warn">publik isn't reachable right now. AI features will be back when it is.</Notice>
          )}
          {!wallet?.hasPlan && !wallet?.usingOwnKey && wallet?.topUpUrl && (
            <Button href={wallet.topUpUrl} iconRight="arrow-up-right" size="sm">
              Get a plan
            </Button>
          )}
          {wallet?.usingOwnKey ? (
            <Button variant="ghost" size="sm" icon="trash" onClick={removeKey}>
              Stop using my own key
            </Button>
          ) : (
            <form class="stack stack--sm" onSubmit={saveKey}>
              <TextField
                label="Use my own publik API key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="pk_…"
                value={key}
                onInput={setKey}
                error={keyError}
                hint="Sent once to Sparrow's server, encrypted, and never shown again or stored in your browser."
              />
              <div>
                <Button type="submit" variant="quiet" icon="key" loading={busy} disabled={!key.trim()}>
                  Save key
                </Button>
              </div>
            </form>
          )}
          <Switch
            checked={wallet?.usageEnabled !== false}
            onChange={setUsage}
            label="Count my visits for publik"
            description="Sends “opened” and “still here” pings with no content, so publik can count Sparrow's users. You can turn it off any time."
          />
        </Glass>

        <Glass pad="lg" class="stack" id="appearance">
          <h2 class="h-sub">Appearance</h2>
          <p class="muted small">Dark blue is Sparrow's sky. Light mode is white with blue accents. This browser remembers your choice.</p>
          <Segmented
            label="Color theme"
            value={theme.value}
            onChange={setTheme}
            options={[
              { id: "sky", label: "Dark blue" },
              { id: "light", label: "Light" },
            ]}
          />
        </Glass>

        <Glass pad="lg" class="stack">
          <h2 class="h-sub">Browser extension</h2>
          <p class="muted small">Install it, connect this browser, or disconnect browsers you no longer use.</p>
          <div>
            <Button variant="secondary" href="/app/extension" iconRight="arrow-right">
              Manage the extension
            </Button>
          </div>
        </Glass>

        <AboutYou />

        <Glass pad="lg" class="stack">
          <h2 class="h-sub">Your data</h2>
          <p class="muted small">Download everything Sparrow stores about you as a JSON file, or delete your account.</p>
          <div class="row">
            <a class="btn btn--quiet" href="/api/export" download="sparrow-data.json" data-native>
              <Icon name="download" /> Export my data
            </a>
            <Button variant="danger" icon="trash" onClick={deleteAccount}>
              Delete account
            </Button>
          </div>
          <p class="small muted">
            <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms</a> · <a href="/support">Support</a>
          </p>
        </Glass>
      </div>
    </div>
  );
}

function AboutYou() {
  const [p, setP] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get("/api/profile").then(setP).catch(() => {});
  }, []);
  if (!p) return null;
  const set = (patch) => setP((x) => ({ ...x, ...patch }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      setP(await api.patch("/api/profile", { firstName: p.firstName, grade: p.grade, region: p.region, interests: p.interests, customInterest: p.customInterest?.trim() || null }));
      await refreshSession();
      toast("Saved.", "ok");
    } catch (err) {
      toast(err.message, "bad");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Glass pad="lg" class="stack" as="form" onSubmit={save}>
      <h2 class="h-sub">About you</h2>
      <p class="muted small">Gives answer drafts a little context. Never your name or email.</p>
      <TextField label="First name" value={p.firstName} onInput={(v) => set({ firstName: v })} max={50} />
      <Field label="Grade">
        <ChipGroup multiple={false} size="sm" label="Grade" value={p.grade} onChange={(g) => set({ grade: g })} options={[9, 10, 11, 12].map((g) => ({ id: g, label: `Grade ${g}` }))} />
      </Field>
      <SelectField label="State" value={p.region} onChange={(v) => set({ region: v })} placeholder="Choose your state" options={[...STATES.map(([id, name]) => ({ id, label: name })), { id: "INTL", label: "Outside the U.S." }]} />
      <Field label="Interests">
        <InterestsPicker options={INTERESTS} value={p.interests || []} custom={p.customInterest} onChange={(v) => set({ interests: v })} onCustom={(v) => set({ customInterest: v })} />
      </Field>
      <div>
        <Button type="submit" loading={busy}>
          Save
        </Button>
      </div>
    </Glass>
  );
}
