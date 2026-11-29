// Getting started: three short steps. About you, letting Sparrow read pages with AI, and the extension.
import { useEffect, useState } from "preact/hooks";
import { INTERESTS, STATES } from "../../../shared/taxonomy.mjs";
import { api } from "../lib/api.js";
import { useTitle } from "../lib/hooks.js";
import { refreshSession, session } from "../lib/store.js";
import { useWallet } from "../ui/ai.jsx";
import { Icon, Mark } from "../ui/icons.jsx";
import { Button, ChipGroup, Field, SelectField, Switch, TextField } from "../ui/kit.jsx";
import { Splash } from "./entry.jsx";
import { ConnectExtension, InstallSteps, useExtension } from "./extension.jsx";

const STEPS = ["you", "ai", "extension"];

export function Onboarding() {
  useTitle("Get started");
  const [profile, setProfile] = useState(null);
  const [draft, setDraft] = useState({});
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get("/api/profile").then((p) => {
      setProfile(p);
      setDraft({ ...p, firstName: p.firstName || session.value?.user?.name || "" , aiCapture: p.settings?.aiCapture ?? true });
      setStep(Math.min(p.onboardingStep || 0, STEPS.length - 1));
    });
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector(".wizard h1")?.focus({ preventScroll: true });
  }, [step]);

  if (!profile) return <Splash />;
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));

  const save = async (patch) => {
    setBusy(true);
    setError("");
    try {
      const p = await api.patch("/api/profile", patch);
      setProfile(p);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const next = async () => {
    if (STEPS[step] === "you") {
      if (!draft.firstName?.trim()) return setError("Add the name you'd like Sparrow to use.");
      if (!(await save({ firstName: draft.firstName, grade: draft.grade ?? null, region: draft.region ?? null, interests: draft.interests || [], onboardingStep: 1 }))) return;
    }
    if (STEPS[step] === "ai" && !(await save({ settings: { aiCapture: !!draft.aiCapture }, onboardingStep: 2 }))) return;
    if (step === STEPS.length - 1) {
      if (!(await save({ onboarded: true }))) return;
      await refreshSession();
      return;
    }
    setStep(step + 1);
  };

  // Straight to the dashboard; everything here can be filled in later from Settings.
  const skipSetup = async () => {
    const patch = { onboarded: true, ...(draft.firstName?.trim() ? { firstName: draft.firstName } : {}) };
    if (await save(patch)) await refreshSession();
  };

  return (
    <div class="wizard">
      <header class="wizard__bar">
        <span class="brand">
          <Mark />
          <span>Sparrow</span>
        </span>
        <div class="wizard__progress" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <span key={s} data-on={String(i <= step)} />
          ))}
          <button type="button" class="link-btn wizard__skip" onClick={skipSetup} disabled={busy}>
            Skip setup
          </button>
        </div>
      </header>
      <main id="main" class="wizard__main" tabIndex={-1}>
        <div class="wizard__body reveal" key={step}>
          {STEPS[step] === "you" && <AboutYou draft={draft} set={set} />}
          {STEPS[step] === "ai" && <AiStep draft={draft} set={set} />}
          {STEPS[step] === "extension" && <ExtensionStep />}
          {error && (
            <p class="error-text" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer class="wizard__foot">
          {step > 0 ? (
            <Button variant="quiet" icon="arrow-left" onClick={() => (setError(""), setStep(step - 1))}>
              Back
            </Button>
          ) : (
            <span />
          )}
          <Button size="lg" iconRight="arrow-right" loading={busy} onClick={next}>
            {step === STEPS.length - 1 ? "Start using Sparrow" : "Continue"}
          </Button>
        </footer>
      </main>
    </div>
  );
}

function AboutYou({ draft, set }) {
  return (
    <div class="stack stack--lg">
      <div class="stack">
        <p class="kicker">Step 1 · About you</p>
        <h1 tabIndex={-1}>Hi! What should Sparrow call you?</h1>
        <p class="lead">A few basics, so drafts and college suggestions fit you. Everything here can be changed later.</p>
      </div>
      <div class="glass glass--lg stack stack--lg">
        <TextField label="First name" value={draft.firstName} onInput={(v) => set({ firstName: v })} autoComplete="given-name" max={50} required />
        <Field label="Grade">
          <ChipGroup multiple={false} label="Grade" value={draft.grade} onChange={(g) => set({ grade: g })} options={[9, 10, 11, 12].map((g) => ({ id: g, label: `Grade ${g}` }))} />
        </Field>
        <SelectField
          label="State"
          value={draft.region}
          onChange={(v) => set({ region: v })}
          placeholder="Choose your state"
          options={[...STATES.map(([id, name]) => ({ id, label: name })), { id: "INTL", label: "Outside the U.S." }]}
        />
        <Field label="What are you into? (optional)">
          <ChipGroup label="Interests" size="sm" options={INTERESTS} value={draft.interests || []} onChange={(v) => set({ interests: v })} />
        </Field>
      </div>
    </div>
  );
}

function AiStep({ draft, set }) {
  const wallet = useWallet();
  const providers = wallet?.providers?.length ? wallet.providers.join(", ") : "publik's AI providers";
  return (
    <div class="stack stack--lg">
      <div class="stack">
        <p class="kicker">Step 2 · Reading pages</p>
        <h1 tabIndex={-1}>Let Sparrow read what you save?</h1>
        <p class="lead">When you capture a page, AI can pull out the deadline, the steps to apply and every essay question, so you don't have to copy them by hand.</p>
      </div>
      <div class="glass glass--lg stack stack--lg">
        <Switch
          checked={draft.aiCapture}
          onChange={(v) => set({ aiCapture: v })}
          label="Read captured pages with AI"
          description={`Only pages you capture, only when you capture them. The page's text goes to AI through your publik account (${providers}) and uses a little of your allowance.`}
        />
        <ul class="list-reset ai-points">
          <li>
            <Icon name="shield" /> Your name and email are never sent to AI. Contact details on the page are removed first.
          </li>
          <li>
            <Icon name="check" /> Dates count only if they're quoted from the page. Sparrow never guesses one.
          </li>
          <li>
            <Icon name="sliders" /> Off means pages are still saved, with their form questions. You can switch it any time in Settings.
          </li>
        </ul>
      </div>
    </div>
  );
}

function ExtensionStep() {
  const version = useExtension();
  return (
    <div class="stack stack--lg">
      <div class="stack">
        <p class="kicker">Step 3 · The extension</p>
        <h1 tabIndex={-1}>Double-tap Ctrl to capture</h1>
        <p class="lead">Add Sparrow to your browser. Then, on any opportunity page, double-tap Ctrl and it's saved. You can also skip this and paste links instead.</p>
      </div>
      <div class="glass glass--lg stack stack--lg">
        {!version && <InstallSteps />}
        <ConnectExtension compact />
      </div>
      <p class="muted small">
        Next stop: your <b>answer bank</b>. Answer a few common questions once, and Sparrow drafts every application's answers from them.
      </p>
    </div>
  );
}
