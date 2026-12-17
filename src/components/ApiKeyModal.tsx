"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import type { GeminiModelId, GeminiModelOption } from "@/types/transcript";

interface ApiKeyModalProps {
  open: boolean;
  hasEnvKey: boolean;
  geminiApiKey: string;
  model: GeminiModelId;
  models: GeminiModelOption[];
  onModelChange: (model: GeminiModelId) => void;
  onClose: () => void;
  onSaveKey: (key: string) => void;
}

export function ApiKeyModal({
  open, hasEnvKey, geminiApiKey, model, models, onModelChange, onClose, onSaveKey,
}: ApiKeyModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(geminiApiKey);
  const [draftModel, setDraftModel] = useState(model);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setDraft(geminiApiKey);
    setDraftModel(model);
  }, [open, geminiApiKey, model]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="gemini-settings-title"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-md rounded-2xl bg-surface p-0 text-ink shadow-xl backdrop:bg-[#161a31]/50"
    >
      <div className="p-5 sm:p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 id="gemini-settings-title" className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight">Gemini settings</h2>
          <button type="button" className="button-plain" aria-label="Close settings" onClick={onClose}><X size={20} aria-hidden="true" /></button>
        </div>

        <form className="space-y-5" onSubmit={(event) => {
          event.preventDefault();
          onModelChange(draftModel);
          if (draft.trim() !== geminiApiKey) onSaveKey(draft.trim());
          onClose();
        }}>
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <label htmlFor="gemini-api-key" className="text-sm font-bold">API key</label>
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm font-bold text-accent underline-offset-2 hover:underline">
                Get a key <ExternalLink size={13} aria-hidden="true" />
              </a>
            </div>
            <input id="gemini-api-key" type="password" autoComplete="off" value={draft} onChange={(event) => setDraft(event.target.value)}
              placeholder={hasEnvKey ? "Use the server key" : "Paste your Google AI Studio key"}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2.5 text-base placeholder:text-muted" />
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {hasEnvKey ? "A server key is available. You can use your own instead." : "Required to transcribe YouTube videos and ask AI."}
              {" "}Your key is saved in this browser and sent to TubeScript to make requests to Gemini on your behalf.
              {" "}<a href="/privacy" className="font-bold text-accent underline underline-offset-2">Privacy details</a>.
            </p>
          </div>

          <label className="grid gap-2 text-sm font-bold">
            Model
            <select value={draftModel} onChange={(event) => setDraftModel(event.target.value)}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2.5 text-base font-medium">
              {!models.some(({ id }) => id === draftModel) && <option value={draftModel}>{draftModel}</option>}
              {models.map(({ id, label }) => <option value={id} key={id}>{label}</option>)}
            </select>
          </label>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
            {geminiApiKey && (
              <button type="button" className="button-plain mr-auto text-rose-800" onClick={() => { onSaveKey(""); onClose(); }}>Remove key</button>
            )}
            <button type="button" className="button-plain" onClick={onClose}>Cancel</button>
            <button type="submit" className="button-primary">Save settings</button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
