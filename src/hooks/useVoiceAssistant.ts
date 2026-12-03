import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionResultEvent {
  results: {
    [index: number]: {
      [index: number]: { transcript: string };
      isFinal: boolean;
    };
    length: number;
  };
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((ev: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export function useVoiceAssistant() {
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(
    null
  );
  const [loadingSpeechId, setLoadingSpeechId] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speechLang, setSpeechLang] = useState<"hi-IN" | "en-IN">("hi-IN");
  const [voiceName, setVoiceName] = useState<"Kore" | "Zephyr">("Kore");

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    setSpeakingMessageId(null);
    setLoadingSpeechId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopSpeaking();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [stopSpeaking]);

  const speakMessage = useCallback(
    async (text: string, messageId: string) => {
      if (speakingMessageId === messageId || loadingSpeechId === messageId) {
        stopSpeaking();
        return;
      }
      stopSpeaking();
      setVoiceError(null);
      setLoadingSpeechId(messageId);

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, voiceName }),
        });
        const data = await res.json();
        if (!res.ok || !data.audioBase64) {
          throw new Error(data.error || "Gemini TTS unavailable");
        }

        const audio = new Audio(
          `data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`
        );
        audioRef.current = audio;
        setLoadingSpeechId(null);
        setSpeakingMessageId(messageId);

        audio.onended = () => {
          setSpeakingMessageId(null);
          audioRef.current = null;
        };
        audio.onerror = () => {
          setSpeakingMessageId(null);
          audioRef.current = null;
        };

        await audio.play();
      } catch (err) {
        setLoadingSpeechId(null);
        setSpeakingMessageId(null);
        setVoiceError(
          err instanceof Error
            ? err.message
            : "Gemini voice output is currently unavailable."
        );
      }
    },
    [loadingSpeechId, speakingMessageId, stopSpeaking, voiceName]
  );

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }
    setIsListening(false);
  }, []);

  const startListening = useCallback(
    async (onTranscript: (text: string, autoSend?: boolean) => void) => {
      if (isListening) {
        stopListening();
        return;
      }
      setVoiceError(null);

      // Prefer Web Speech API when available for low-latency Hindi/English dictation
      const win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionInstance;
        webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.lang = speechLang;
          rec.interimResults = true;
          rec.continuous = false;

          let latestFinal = "";
          rec.onresult = (event) => {
            let combined = "";
            for (let i = 0; i < event.results.length; i++) {
              combined += event.results[i][0].transcript;
              if (event.results[i].isFinal) {
                latestFinal = combined.trim();
              }
            }
            onTranscript(combined.trim(), false);
          };

          rec.onerror = (ev) => {
            if (ev.error === "not-allowed") {
              setVoiceError(
                "Microphone permission denied. Please allow mic access in your browser."
              );
            } else if (ev.error !== "aborted") {
              setVoiceError(`Voice input error: ${ev.error}`);
            }
            setIsListening(false);
          };

          rec.onend = () => {
            setIsListening(false);
            if (latestFinal) {
              onTranscript(latestFinal, true);
            }
          };

          recognitionRef.current = rec;
          rec.start();
          setIsListening(true);
          return;
        } catch {
          // Fall through to MediaRecorder + Gemini Transcribe
        }
      }

      // Reliable fallback using MediaRecorder + /api/transcribe (gemini-3.5-transcribe)
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        const recorder = new MediaRecorder(stream);
        recordedChunksRef.current = [];
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(recordedChunksRef.current, {
            type: recorder.mimeType || "audio/webm",
          });
          if (blob.size < 200) return;

          setIsTranscribing(true);
          try {
            const reader = new FileReader();
            const base64: string = await new Promise((resolve, reject) => {
              reader.onloadend = () => {
                const res = String(reader.result || "");
                resolve(res.split(",")[1] || "");
              };
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });

            const res = await fetch("/api/transcribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                audioBase64: base64,
                mimeType: blob.type || "audio/webm",
              }),
            });
            const data = await res.json();
            if (!res.ok) {
              throw new Error(data.error || "Transcription failed");
            }
            if (data.text) {
              onTranscript(data.text, true);
            }
          } catch (err) {
            setVoiceError(
              err instanceof Error ? err.message : "Could not transcribe audio."
            );
          } finally {
            setIsTranscribing(false);
          }
        };

        recorder.start();
        setIsListening(true);
      } catch {
        setVoiceError(
          "Microphone access is required for voice input. Please allow permission."
        );
      }
    },
    [isListening, speechLang, stopListening]
  );

  return {
    isListening,
    isTranscribing,
    speakingMessageId,
    loadingSpeechId,
    voiceError,
    speechLang,
    setSpeechLang,
    voiceName,
    setVoiceName,
    speakMessage,
    stopSpeaking,
    startListening,
    stopListening,
  };
}
