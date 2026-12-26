"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Button, Notice, Panel, Status } from "../../components/ui";
import { errorText } from "../_catalog/use-load";

/** Edits one section of a form on its own: knows when it differs from what was last saved. */
export function useSection<T extends object>(
  source: T,
  save: (value: T) => Promise<void>,
) {
  const [value, setValue] = useState(source);
  const baseline = useRef(JSON.stringify(source));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setValue(source);
    baseline.current = JSON.stringify(source);
    // The source only changes when the page reloads from the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(source)]);

  const dirty = JSON.stringify(value) !== baseline.current;

  const set = useCallback((patch: Partial<T>) => {
    setSaved(false);
    setValue((v) => ({ ...v, ...patch }));
  }, []);

  const discard = () => {
    setValue(JSON.parse(baseline.current) as T);
    setError("");
  };

  const submit = async () => {
    setSaving(true);
    setError("");
    try {
      await save(value);
      baseline.current = JSON.stringify(value);
      setSaved(true);
    } catch (err) {
      setError(errorText(err, "This did not save. Try again."));
    } finally {
      setSaving(false);
    }
  };

  return { value, set, dirty, saving, error, saved, submit, discard };
}

interface SectionState {
  dirty: boolean;
  saving: boolean;
  error: string;
  saved: boolean;
  submit: () => void;
  discard: () => void;
}

interface SectionPanelProps {
  id: string;
  title: string;
  description: ReactNode;
  state: SectionState;
  canEdit: boolean;
  /** Blocks saving while something in the section is not valid yet. */
  invalid?: boolean;
  children: ReactNode;
}

/** A short, separately saved part of settings. Unsaved changes are named at the top and next to Save. */
export function SectionPanel({
  id,
  title,
  description,
  state,
  canEdit,
  invalid,
  children,
}: SectionPanelProps) {
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!invalid) state.submit();
  };
  return (
    <div id={id} className="scroll-mt-20">
      <Panel
        title={title}
        description={description}
        actions={
          state.dirty ? (
            <Status value="unsaved" label="Unsaved changes" tone="attention" />
          ) : state.saved ? (
            <Status value="saved" label="Saved" tone="positive" />
          ) : undefined
        }
      >
        <form onSubmit={onSubmit} className="space-y-4">
          <fieldset
            disabled={!canEdit || state.saving}
            className="min-w-0 space-y-4"
          >
            {children}
          </fieldset>
          {state.error && <Notice tone="critical">{state.error}</Notice>}
          {canEdit ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
              <Button
                type="submit"
                loading={state.saving}
                disabled={!state.dirty || invalid}
              >
                Save {title.toLowerCase()}
              </Button>
              {state.dirty && !state.saving && (
                <Button variant="quiet" onClick={state.discard}>
                  Undo changes
                </Button>
              )}
            </div>
          ) : (
            <p className="border-t border-border pt-4 text-sm text-muted">
              Only the owner can change this.
            </p>
          )}
        </form>
      </Panel>
    </div>
  );
}
