/**
 * The frame of every Settings tab: heading, 4 tabs, sections, folded History/Advanced, and status bar.
 */
import type { ComponentChildren } from "preact";
import type { RecordForm } from "../../forms/record";
import type { CollName } from "../../records";
import { SaveBar } from "../../forms/kit/SaveBar";
import { Section } from "../../forms/kit/parts";
import { History, StatusPill } from "../../ui";
import { WhyButton } from "../../ui/Why";
import { SettingsTabs, type SettingsSection } from "./SettingsTabs";
import "../../forms/forms.css";

export function SettingsPage<F, C extends CollName>(p: { on: SettingsSection; f?: RecordForm<F, C>; yaml?: string; head?: ComponentChildren; children: ComponentChildren; form?: string }) {
  const f = p.f;
  return (
    <section class="screen rf kpage" data-screen="settings" data-form={p.form}>
      <SaveBar at="top" />
      <div class="rf-head"><h1>Settings</h1>{f?.rec && <StatusPill status={f.status} />}{p.head}</div>
      <SettingsTabs on={p.on} />
      {f?.prompt}
      {p.children}
      {f?.rec && <RecordSection f={f} yaml={p.yaml} />}
      {f?.dialog}
      <SaveBar />
    </section>
  );
}

/** The live version and history of the item a tab edits, folded when clean. */
export function RecordSection<F, C extends CollName>({ f, yaml, title = "History", id = "set-record" }: { f: RecordForm<F, C>; yaml?: string; title?: string; id?: string }) {
  const changed = f.status === "Changed" || f.status === "Leaving";
  return (
    <Section id={id} title={title} why="Saved changes show on the site after you publish.">
      <details class="set-fold" open={changed || undefined}>
        <summary>{changed ? "Changes, history and Advanced" : "History and Advanced"}</summary>
        <div class="set-fold-body">
          <div class="row">
            {changed && <button type="button" class="btn btn-quiet" onClick={() => void f.discard()} disabled={f.busy || f.dirty}>Discard changes</button>}
            {yaml && <a class="back" href={yaml}>Edit in Advanced</a>}
          </div>
          <WhyButton id={f.rec?.id} />
          <History coll={f.coll} rec={f.rec} onRestore={f.restore} busy={f.busy} />
        </div>
      </details>
    </Section>
  );
}

/** A loading or error line inside the frame. */
export function SettingsWait({ on, error }: { on: SettingsSection; error?: string }) {
  return (
    <section class="screen rf kpage" data-screen="settings">
      <div class="rf-head"><h1>Settings</h1></div>
      <SettingsTabs on={on} />
      {error ? <p class="error" role="alert">{error}</p> : <p class="muted">Loading…</p>}
    </section>
  );
}
