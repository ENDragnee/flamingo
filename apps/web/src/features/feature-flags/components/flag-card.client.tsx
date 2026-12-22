"use client";

import type { FeatureFlag, FeatureFlagTarget } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Label } from "@waldo/ui/components/label";
import { useId, useState } from "react";
import { useFlagEditor } from "../hooks/use-feature-flags";
import {
  flagLabel,
  flagSummary,
  moduleOfFlag,
  subjectName,
  withTarget,
  withoutTarget,
  type SubjectNames,
} from "../view-models/feature-flags";

const SELECT_CLASSES =
  "h-10 rounded-md border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * One flag: whether its targets and window apply, its default, its window,
 * and the roles and people it answers differently for. Nothing is stored
 * until "Save".
 */
export function FlagCard({ flag, names }: { flag: FeatureFlag; names: SubjectNames }) {
  const editor = useFlagEditor(flag);
  const { form, update } = editor;
  const id = useId();
  const headingId = `${id}-heading`;
  const label = flagLabel(flag.key);
  const moduleName = moduleOfFlag(flag.key);

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-lg border bg-card p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={headingId} className="text-lg font-bold">
            {label}
          </h2>
          <p className="text-muted-foreground">{flag.description}</p>
          <p className="text-sm text-muted-foreground">
            Flag {flag.key}
            {moduleName &&
              ". Switched off, the module's screens are hidden and its permissions refused for everyone, admin included."}
          </p>
        </div>
        <Badge tone={flag.stored ? "brand" : "neutral"}>{flagSummary(flag)}</Badge>
      </header>

      <div className="grid gap-4 min-[860px]:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-default`}>Default</Label>
          <select
            id={`${id}-default`}
            className={SELECT_CLASSES}
            value={form.defaultValue ? "on" : "off"}
            onChange={(event) => update({ defaultValue: event.target.value === "on" })}
          >
            <option value="on">On</option>
            <option value="off">Off</option>
          </select>
        </div>
        <label className="flex min-h-11 items-center gap-2.5 self-end font-semibold">
          <input
            type="checkbox"
            className="size-5 accent-[var(--role-admin)]"
            checked={form.enabled}
            onChange={(event) => update({ enabled: event.target.checked })}
          />
          Targets and window apply
        </label>
      </div>
      {!form.enabled && (
        <p className="-mt-2 text-sm text-muted-foreground">
          Everyone gets the default; the targets and window below are kept but ignored.
        </p>
      )}

      <fieldset className="grid gap-4 min-[860px]:grid-cols-2">
        <legend className="mb-1.5 font-semibold">Window (optional)</legend>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-starts`}>From</Label>
          <Input
            id={`${id}-starts`}
            type="datetime-local"
            value={form.startsAt}
            onChange={(event) => update({ startsAt: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-ends`}>Until</Label>
          <Input
            id={`${id}-ends`}
            type="datetime-local"
            value={form.endsAt}
            onChange={(event) => update({ endsAt: event.target.value })}
          />
        </div>
      </fieldset>

      <Targets
        flagLabel={label}
        targets={form.targets}
        names={names}
        onChange={(targets) => update({ targets })}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={editor.saving}
          onClick={editor.submit}
          className="min-h-11 bg-role-admin text-on-tone hover:bg-role-admin hover:brightness-110"
        >
          {editor.saving ? "Saving…" : `Save ${label}`}
        </Button>
        <output className="text-sm font-semibold text-ready">
          {editor.saved ? "Saved" : null}
        </output>
        <p role="alert" className="text-sm font-medium text-destructive">
          {editor.error}
        </p>
      </div>
    </section>
  );
}

interface TargetsProps {
  flagLabel: string;
  targets: FeatureFlagTarget[];
  names: SubjectNames;
  onChange: (targets: FeatureFlagTarget[]) => void;
}

/** The roles and people the flag answers differently for, and a row to add one. */
function Targets({ flagLabel, targets, names, onChange }: TargetsProps) {
  const id = useId();
  const [type, setType] = useState<FeatureFlagTarget["targetType"]>("role");
  const [subjectId, setSubjectId] = useState("");
  const [value, setValue] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const subjects = type === "role" ? names.roles : names.users;

  const add = () => {
    if (!subjectId) return;
    const next = withTarget(targets, { targetType: type, subjectId, value });
    if (typeof next === "string") {
      setProblem(next);
      return;
    }
    setProblem(null);
    setSubjectId("");
    onChange(next);
  };

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1.5 font-semibold">Targets</legend>
      {targets.length === 0 ? (
        <p className="text-sm text-muted-foreground">No targets: everyone gets the default.</p>
      ) : (
        <ul aria-label={`Targets of ${flagLabel}`} className="flex flex-col gap-1.5">
          {targets.map((target) => {
            const name = subjectName(target, names);
            return (
              <li
                key={`${target.targetType}:${target.subjectId}`}
                className="flex items-center justify-between gap-3 rounded-md bg-secondary px-3 py-1.5"
              >
                <span>
                  <b>{name}</b>{" "}
                  <span className="text-sm text-muted-foreground">
                    ({target.targetType === "role" ? "role" : "person"})
                  </span>
                  : {target.value ? "on" : "off"}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${name}`}
                  onClick={() =>
                    onChange(withoutTarget(targets, target.targetType, target.subjectId))
                  }
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-end gap-2.5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-type`}>Target</Label>
          <select
            id={`${id}-type`}
            className={SELECT_CLASSES}
            value={type}
            onChange={(event) => {
              setType(event.target.value === "user" ? "user" : "role");
              setSubjectId("");
              setProblem(null);
            }}
          >
            <option value="role">Role</option>
            <option value="user">Person</option>
          </select>
        </div>
        <div className="flex min-w-48 flex-col gap-1.5">
          <Label htmlFor={`${id}-subject`}>{type === "role" ? "Role" : "Person"}</Label>
          <select
            id={`${id}-subject`}
            className={SELECT_CLASSES}
            value={subjectId}
            onChange={(event) => {
              setSubjectId(event.target.value);
              setProblem(null);
            }}
          >
            <option value="">Choose…</option>
            {subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-value`}>Gets</Label>
          <select
            id={`${id}-value`}
            className={SELECT_CLASSES}
            value={value ? "on" : "off"}
            onChange={(event) => setValue(event.target.value === "on")}
          >
            <option value="on">On</option>
            <option value="off">Off</option>
          </select>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={!subjectId}
          onClick={add}
          className="min-h-10"
        >
          Add target
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {problem}
        </p>
      )}
    </fieldset>
  );
}
