import { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { Button, Field, ToggleRow, TextInput } from "./ui.jsx";
import { SelectRow, StopsRow } from "./SettingRows.jsx";
import { OPENAI_VOICES, getVoices, isSpeaking, loadVoices, sourceOfVoice, speak, speechChoices, speechOptions, speechProblem, stopSpeech } from "../lib/tts.js";
import { DEFAULT_VOICE_SETTINGS } from "../lib/data.js";

const RATES = [["0.5x", .5], ["Slow", .8], ["Normal", 1], ["Fast", 1.2], ["1.5x", 1.5], ["2x", 2]].map(([label, value]) => ({ label, value }));
const PITCHES = [["Lowest", .5], ["Low", .8], ["Normal", 1], ["High", 1.2], ["Higher", 1.5], ["Highest", 2]].map(([label, value]) => ({ label, value }));

/* Rows for a Block: where the voice comes from, which one, and how it reads */
export function VoiceSection({ voiceSettings, providers = [], onChange }) {
  const vs = { ...DEFAULT_VOICE_SETTINGS, ...(voiceSettings || {}) };
  const source = sourceOfVoice(vs);
  const choices = speechChoices(providers);
  const saved = source.startsWith("saved:");
  const [voices, setVoices] = useState(() => getVoices());
  const [testing, setTesting] = useState(false);

  const [problem, setProblem] = useState("");
  const noEngine = source === "system" && typeof window !== "undefined" && (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance === "undefined");

  useEffect(() => {
    let alive = true;
    const updateVoices = () => { if (alive) setVoices(getVoices()); };
    updateVoices();
    /* the list arrives late on Linux and Android; ask until it is there */
    loadVoices().then(updateVoices);
    const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
    synth?.addEventListener?.("voiceschanged", updateVoices);
    return () => {
      alive = false;
      synth?.removeEventListener?.("voiceschanged", updateVoices);
    };
  }, []);

  /* espeak-ng lists thousands of "Language+Variant" voices; keep the plain ones */
  const shownVoices = voices.length > 200 ? voices.filter((v) => !String(v.name).includes("+") || v.name === vs.voice) : voices;

  const handleTest = () => {
    if (testing || isSpeaking()) {
      stopSpeech();
      setTesting(false);
      return;
    }

    setProblem("");
    setTesting(true);
    const testSample = vs.dialogueOnly
      ? '"Greetings! I am ready to bring your adventures to life," said the narrator.'
      : '*Takes a deep breath and smiles warmly.* Greetings! I am ready to bring your adventures to life.';

    speak(testSample, {
      ...speechOptions(vs, providers),
      onStart: () => setTesting(true),
      onEnd: () => setTesting(false),
      onError: (err) => { setTesting(false); setProblem(speechProblem(err)); },
    });
  };

  const field = (label, key, props) => <Field label={label}><TextInput value={vs[key] || ""} onChange={(e) => onChange({ ...vs, [key]: e.target.value })} {...props} /></Field>;
  return (
    <>
      <SelectRow label="Voice from" value={choices.some((c) => c.id === source) ? source : ""} onChange={(id) => onChange({ ...vs, source: id, voice: "", model: "" })}
        options={[...(choices.some((c) => c.id === source) ? [] : [{ value: "", label: "Removed provider" }]), ...choices.map((c) => ({ value: c.id, label: c.label }))]} />
      {source === "custom" && (
        <div className="nv-set-pad">
          {field("Speech address", "endpoint", { placeholder: "https://…/v1/audio/speech" })}
          {field("API key", "apiKey", { type: "password" })}
          {field("Model", "model", { placeholder: "tts-1" })}
          {field("Voice", "voice", { placeholder: "alloy" })}
        </div>
      )}
      {saved && <SelectRow label="Voice" value={vs.voice || "alloy"} onChange={(voice) => onChange({ ...vs, voice })} options={OPENAI_VOICES.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} />}
      {source === "system" && <SelectRow label="Voice" value={vs.voice || ""} onChange={(voice) => onChange({ ...vs, voice })}
        options={[{ value: "", label: "Default system voice" }, ...shownVoices.map((v) => ({ value: v.name, label: `${v.name}${v.lang ? ` (${v.lang})` : ""}` }))]} />}
      <StopsRow label="Speech rate" stops={RATES} value={vs.rate ?? 1} onChange={(rate) => onChange({ ...vs, rate })} />
      {source === "system" && <StopsRow label="Speech pitch" stops={PITCHES} value={vs.pitch ?? 1} onChange={(pitch) => onChange({ ...vs, pitch })} />}
      <ToggleRow
        title="Dialogue only"
        sub="Skip narration"
        on={Boolean(vs.dialogueOnly)}
        onClick={() => onChange({ ...vs, dialogueOnly: !vs.dialogueOnly })}
      />
      <div className="nv-set-pad">
        <div className="nv-set-actions">
          <Button onClick={handleTest} icon={testing ? VolumeX : Volume2}>{testing ? "Stop preview" : "Test voice"}</Button>
        </div>
        {(problem || noEngine) && <p role="alert" className="nv-form-error">{problem || speechProblem()}</p>}
      </div>
    </>
  );
}
