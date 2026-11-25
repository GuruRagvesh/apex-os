"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, RotateCcw, Square, Trash2 } from "lucide-react";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmFollowupsApi } from "@apex/sales-crm-shared/api";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

export const VOICE_MAX_SECONDS = 300;
export const VOICE_MAX_BYTES = 5 * 1024 * 1024;

export type VoiceRecording = { blob: Blob; durationSeconds: number };

const EXTENSIONS: Record<string, string> = { "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/webm": "webm" };

/** The browser value is only a hint: the server decides the real type from the bytes. */
export function voiceNoteFile(recording: VoiceRecording): File {
  const type = recording.blob.type.split(";")[0] || "audio/webm";
  return new File([recording.blob], `voice-note.${EXTENSIONS[type] ?? "webm"}`, { type });
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function preferredMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  return ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported?.(type)) ?? "";
}

export function VoiceNoteRecorder({ disabled, onChange }: { disabled?: boolean; onChange: (recording: VoiceRecording | null) => void }) {
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const mounted = useRef(true);
  const previewUrl = useRef("");
  const stopButton = useRef<HTMLButtonElement | null>(null);
  const audioElement = useRef<HTMLAudioElement | null>(null);
  const recordButton = useRef<HTMLButtonElement | null>(null);
  const focusTarget = useRef<"stop" | "audio" | "record" | null>(null);
  const errorBox = useRef<HTMLDivElement | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");

  const release = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };
  const dropPreview = () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = "";
    setPreview("");
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const active = recorder.current;
      if (active) { active.ondataavailable = null; active.onstop = null; active.onerror = null; if (active.state === "recording") active.stop(); }
      release();
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    };
  }, []);

  // A new error takes focus so keyboard and screen-reader users land on it.
  useEffect(() => { if (error) errorBox.current?.focus(); }, [error]);

  // Move focus to the control that replaces the one the person just used.
  useEffect(() => {
    const target = focusTarget.current;
    if (!target) return;
    focusTarget.current = null;
    (target === "stop" ? stopButton : target === "audio" ? audioElement : recordButton).current?.focus();
  }, [recording, preview]);

  const stop = () => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  };

  const start = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice recording is not supported in this browser.");
      return;
    }
    let liveStream: MediaStream | null = null;
    try {
      liveStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { liveStream.getTracks().forEach((track) => track.stop()); return; }
      const mimeType = preferredMimeType();
      const mediaRecorder = mimeType ? new MediaRecorder(liveStream, { mimeType }) : new MediaRecorder(liveStream);
      stream.current = liveStream;
      recorder.current = mediaRecorder;
      chunks.current = [];
      startedAt.current = Date.now();
      setElapsed(0);
      mediaRecorder.ondataavailable = (event) => { if (event.data.size) chunks.current.push(event.data); };
      mediaRecorder.onerror = () => { release(); setRecording(false); setError("The voice recording stopped unexpectedly. Please try again."); };
      mediaRecorder.onstop = () => {
        if (!mounted.current) return;
        const durationSeconds = Math.max(1, Math.min(VOICE_MAX_SECONDS, Math.ceil((Date.now() - startedAt.current) / 1000)));
        const blob = new Blob(chunks.current, { type: mediaRecorder.mimeType || "audio/webm" });
        release();
        setRecording(false);
        if (!blob.size) { setError("No audio was captured. Please try again."); setAnnouncement(""); focusTarget.current = "record"; return; }
        if (blob.size > VOICE_MAX_BYTES) { setError("The voice note is larger than 5 MB. Record a shorter note."); onChange(null); focusTarget.current = "record"; return; }
        dropPreview();
        const url = URL.createObjectURL(blob);
        previewUrl.current = url;
        focusTarget.current = "audio";
        setPreview(url);
        setAnnouncement(`Recording ready, ${clock(durationSeconds)}. Preview it, then save the follow-up.`);
        onChange({ blob, durationSeconds });
      };
      mediaRecorder.start(500);
      focusTarget.current = "stop";
      setRecording(true);
      setAnnouncement("Recording started. Maximum 5 minutes.");
      timer.current = setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt.current) / 1000);
        setElapsed(Math.min(seconds, VOICE_MAX_SECONDS));
        if (seconds >= VOICE_MAX_SECONDS) { setAnnouncement("The 5-minute limit was reached and the recording stopped."); stop(); }
      }, 250);
    } catch (cause: any) {
      liveStream?.getTracks().forEach((track) => track.stop());
      release();
      if (!mounted.current) return;
      setError(cause?.name === "NotAllowedError" || cause?.name === "SecurityError" ? "Microphone permission was not granted. Allow microphone access in the browser and try again." : cause?.name === "NotFoundError" ? "No microphone was found on this device." : "The microphone could not be started.");
    }
  };

  const discard = (thenRecord = false) => {
    dropPreview();
    setElapsed(0); setError(""); setAnnouncement(thenRecord ? "" : "Recording discarded.");
    onChange(null);
    focusTarget.current = "record";
    if (thenRecord) void start();
  };

  return (
    <div className={styles["lead-voice-recorder"]} role="group" aria-labelledby="voice-note-heading" aria-describedby="voice-note-hint">
      <div className={styles["lead-voice-heading"]}><span id="voice-note-heading">Voice note</span><small id="voice-note-hint">Optional · maximum 5 minutes / 5 MB. Your browser will ask for microphone permission.</small></div>
      <div className={styles["lead-voice-controls"]}>
        {!recording && !preview && <button ref={recordButton} type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => void start()} disabled={disabled}><Mic size={16} aria-hidden="true" /> Record voice note</button>}
        {recording && <><button ref={stopButton} type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={stop} disabled={disabled}><Square size={15} aria-hidden="true" /> Stop recording</button><span aria-hidden="true" data-testid="voice-timer">{clock(elapsed)} / {clock(VOICE_MAX_SECONDS)}</span></>}
        {preview && <>
          <audio ref={audioElement} controls preload="metadata" src={preview} aria-label="Voice note preview" tabIndex={-1} />
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => discard(true)} disabled={disabled}><RotateCcw size={15} aria-hidden="true" /> Re-record</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => discard(false)} disabled={disabled}><Trash2 size={15} aria-hidden="true" /> Discard recording</button>
        </>}
      </div>
      <div role="status" aria-live="polite" className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{announcement}</div>
      {error && <div ref={errorBox} tabIndex={-1} role="alert" id="voice-note-error" className={styles["lead-field-error-text"]}>{error}</div>}
    </div>
  );
}

export function VoiceNotePlayer({ leadId, followupId, durationSeconds, canRemove, onRemoved, onReplaced, hasNote = true }: { leadId: string; followupId: string; durationSeconds: number | null; canRemove: boolean; onRemoved: () => void; onReplaced?: () => void; hasNote?: boolean }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [replacement, setReplacement] = useState<VoiceRecording | null>(null);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const load = async () => {
    setBusy(true); setError("");
    try { setUrl(URL.createObjectURL(await salesCrmFollowupsApi.downloadVoiceNote(leadId, followupId))); }
    catch (cause) { setError(classifyCrmError(cause).message); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setError("");
    try { await salesCrmFollowupsApi.removeVoiceNote(leadId, followupId); setConfirming(false); onRemoved(); }
    catch (cause) { setError(classifyCrmError(cause).message); }
    finally { setBusy(false); }
  };
  const replace = async () => {
    if (!replacement) return;
    setBusy(true); setError("");
    try {
      await salesCrmFollowupsApi.uploadVoiceNote(leadId, followupId, voiceNoteFile(replacement), replacement.durationSeconds);
      setUrl(""); setReplacing(false); setReplacement(null);
      onReplaced?.();
    } catch (cause) { setError(`${hasNote ? "The voice note was not replaced; the previous recording is unchanged." : "The voice note was not saved."} ${classifyCrmError(cause).message}`); }
    finally { setBusy(false); }
  };
  const small = `${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`;

  return (
    <div className={styles["lead-voice-player"]}>
      {hasNote && <div className={styles["lead-voice-heading"]}><span>Voice note</span>{durationSeconds ? <small>{clock(durationSeconds)}</small> : null}</div>}
      <div className={styles["lead-voice-controls"]}>
        {!hasNote ? null : url ? <audio controls autoPlay preload="metadata" src={url} aria-label="Follow-up voice note" /> : <button type="button" className={small} onClick={() => void load()} disabled={busy}>{busy && !replacing && !confirming ? "Loading…" : "Play voice note"}</button>}
        {canRemove && !confirming && !replacing && <>
          <button type="button" className={small} onClick={() => setReplacing(true)} disabled={busy}>{hasNote ? "Replace" : "Add voice note"}</button>
          {hasNote && <button type="button" className={small} onClick={() => setConfirming(true)} disabled={busy}>Remove</button>}
        </>}
        {confirming && <><span role="alert">Remove this recording?</span><button type="button" className={small} onClick={() => setConfirming(false)} disabled={busy}>Cancel</button><button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-danger"]} ${ui["ui-btn-sm"]}`} onClick={() => void remove()} disabled={busy}>{busy ? "Removing…" : "Confirm remove"}</button></>}
      </div>
      {replacing && <>
        <VoiceNoteRecorder disabled={busy} onChange={setReplacement} />
        <div className={styles["lead-voice-controls"]}>
          <button type="button" className={small} onClick={() => { setReplacing(false); setReplacement(null); setError(""); }} disabled={busy}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${ui["ui-btn-sm"]}`} onClick={() => void replace()} disabled={busy || !replacement}>{busy ? "Uploading…" : hasNote ? "Save replacement" : "Save voice note"}</button>
        </div>
      </>}
      {error && <div role="alert" className={styles["lead-field-error-text"]}>{error}</div>}
    </div>
  );
}
