import { useCallback, useEffect, useRef, useState } from "react";
import {
  dispatchSafeBridgeTool,
  executeMakeCall,
  type BridgeActionResult,
} from "../utils/androidActionBridge";

export type LiveSessionStatus = "idle" | "connecting" | "live" | "error";

export interface PendingCallConfirmation {
  callId?: string;
  toolName: string;
  contactName?: string;
  phoneNumber: string;
  detail: string;
}

export interface LiveToolEvent {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  result: BridgeActionResult;
  timestamp: string;
}

interface UseGeminiLiveOptions {
  assistantName: string;
  voiceName: "Kore" | "Zephyr";
  memories: Array<{ fact: string; category: string }>;
  onTurnCompleted?: (userText: string, assistantText: string) => void;
  onToolExecuted?: (event: LiveToolEvent) => void;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return arrayBufferToBase64(int16.buffer);
}

function base64PcmToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(new ArrayBuffer(int16.length * 4));
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export function useGeminiLive({
  assistantName,
  voiceName,
  memories,
  onTurnCompleted,
  onToolExecuted,
}: UseGeminiLiveOptions) {
  const [status, setStatus] = useState<LiveSessionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [isAabhaSpeaking, setIsAabhaSpeaking] = useState(false);
  const [liveInputTranscript, setLiveInputTranscript] = useState("");
  const [liveOutputTranscript, setLiveOutputTranscript] = useState("");
  const [lastToolEvent, setLastToolEvent] = useState<LiveToolEvent | null>(
    null
  );
  const [pendingCallConfirm, setPendingCallConfirm] =
    useState<PendingCallConfirmation | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);

  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextStartTimeRef = useRef<number>(0);

  const userTurnBufferRef = useRef("");
  const assistantTurnBufferRef = useRef("");
  const onTurnCompletedRef = useRef(onTurnCompleted);
  const onToolExecutedRef = useRef(onToolExecuted);

  useEffect(() => {
    onTurnCompletedRef.current = onTurnCompleted;
  }, [onTurnCompleted]);

  useEffect(() => {
    onToolExecutedRef.current = onToolExecuted;
  }, [onToolExecuted]);

  const flushAudioPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already-stopped sources
      }
    }
    activeSourcesRef.current = [];
    nextStartTimeRef.current = 0;
    setIsAabhaSpeaking(false);
  }, []);

  const schedulePcm24kChunk = useCallback((base64Pcm: string) => {
    let ctx = outputAudioCtxRef.current;
    if (!ctx || ctx.state === "closed") {
      ctx = new AudioContext({ sampleRate: 24000 });
      outputAudioCtxRef.current = ctx;
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {
        // ignore
      });
    }

    const float32 = base64PcmToFloat32(base64Pcm);
    if (float32.length === 0) return;

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.push(source);
    setIsAabhaSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter(
        (s) => s !== source
      );
      if (activeSourcesRef.current.length === 0) {
        setIsAabhaSpeaking(false);
      }
    };
  }, []);

  const teardownMedia = useCallback(() => {
    flushAudioPlaybackQueue();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      sourceNodeRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (inputAudioCtxRef.current && inputAudioCtxRef.current.state !== "closed") {
      inputAudioCtxRef.current.close().catch(() => {
        // ignore
      });
      inputAudioCtxRef.current = null;
    }

    if (
      outputAudioCtxRef.current &&
      outputAudioCtxRef.current.state !== "closed"
    ) {
      outputAudioCtxRef.current.close().catch(() => {
        // ignore
      });
      outputAudioCtxRef.current = null;
    }
  }, [flushAudioPlaybackQueue]);

  const stopLive = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    teardownMedia();
    userTurnBufferRef.current = "";
    assistantTurnBufferRef.current = "";
    setLiveInputTranscript("");
    setLiveOutputTranscript("");
    setPendingCallConfirm(null);
    setStatus("idle");
  }, [teardownMedia]);

  useEffect(() => {
    return () => {
      stopLive();
    };
  }, [stopLive]);

  const sendToolResponses = useCallback(
    (
      functionResponses: Array<{
        id?: string;
        name: string;
        response: Record<string, unknown>;
      }>
    ) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: "toolResponse",
            functionResponses,
          })
        );
      }
    },
    []
  );

  const startLive = useCallback(async () => {
    if (status === "live" || status === "connecting") {
      stopLive();
      return;
    }

    setError(null);
    setStatus("connecting");
    userTurnBufferRef.current = "";
    assistantTurnBufferRef.current = "";
    setLiveInputTranscript("");
    setLiveOutputTranscript("");

    try {
      // Pre-create output AudioContext on user gesture so autoplay never blocks audio
      if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === "closed") {
        outputAudioCtxRef.current = new AudioContext({ sampleRate: 24000 });
      }
      await outputAudioCtxRef.current.resume().catch(() => {
        // ignore
      });

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      inputAudioCtxRef.current = inputCtx;
      const source = inputCtx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const params = new URLSearchParams({
        name: assistantName,
        voice: voiceName,
        tz,
        memories: JSON.stringify(memories.slice(0, 12)),
      });
      const wsUrl = `${protocol}//${window.location.host}/ws/live?${params.toString()}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        // Wait for Gemini Live session 'ready' event
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            calls?: Array<{
              id?: string;
              name: string;
              args: Record<string, unknown>;
            }>;
          };

          if (msg.type === "ready") {
            setStatus("live");
            source.connect(processor);
            processor.connect(inputCtx.destination);
            processor.onaudioprocess = (ev) => {
              if (ws.readyState !== WebSocket.OPEN) return;
              const pcm16Base64 = float32ToPcm16Base64(
                ev.inputBuffer.getChannelData(0)
              );
              ws.send(JSON.stringify({ type: "audio", audio: pcm16Base64 }));
            };
          } else if (msg.type === "audio" && msg.data) {
            schedulePcm24kChunk(msg.data);
          } else if (msg.type === "interrupted") {
            flushAudioPlaybackQueue();
          } else if (msg.type === "inputTranscript" && msg.text) {
            // If user starts speaking while Aabha is outputting stale audio chunks, stop playback
            userTurnBufferRef.current = `${userTurnBufferRef.current}${msg.text}`;
            setLiveInputTranscript(userTurnBufferRef.current.trim());
          } else if (msg.type === "outputTranscript" && msg.text) {
            assistantTurnBufferRef.current = `${assistantTurnBufferRef.current}${msg.text}`;
            setLiveOutputTranscript(assistantTurnBufferRef.current.trim());
          } else if (msg.type === "turnComplete") {
            const u = userTurnBufferRef.current.trim();
            const a = assistantTurnBufferRef.current.trim();
            if (u || a) {
              onTurnCompletedRef.current?.(u, a);
            }
            userTurnBufferRef.current = "";
            assistantTurnBufferRef.current = "";
            setLiveInputTranscript("");
            setLiveOutputTranscript("");
          } else if (msg.type === "toolCall" && Array.isArray(msg.calls)) {
            const responses: Array<{
              id?: string;
              name: string;
              response: Record<string, unknown>;
            }> = [];

            for (const call of msg.calls) {
              const result = await dispatchSafeBridgeTool(
                call.name,
                call.args || {}
              );

              const toolEvt: LiveToolEvent = {
                id: `live_tool_${Date.now()}_${Math.random()
                  .toString(36)
                  .slice(2, 6)}`,
                toolName: call.name,
                args: call.args || {},
                result,
                timestamp: new Date().toISOString(),
              };
              setLastToolEvent(toolEvt);
              onToolExecutedRef.current?.(toolEvt);

              if (result.needsConfirmation && result.phoneNumber) {
                setPendingCallConfirm({
                  callId: call.id,
                  toolName: call.name,
                  contactName: result.contactName,
                  phoneNumber: result.phoneNumber,
                  detail: result.detail,
                });
              }

              responses.push({
                id: call.id,
                name: call.name,
                response: result as unknown as Record<string, unknown>,
              });
            }

            if (responses.length > 0) {
              sendToolResponses(responses);
            }
          } else if (msg.type === "error") {
            setError(msg.message || "Gemini Live session error.");
            setStatus("error");
            teardownMedia();
          } else if (msg.type === "closed") {
            teardownMedia();
            setStatus("idle");
          }
        } catch {
          // ignore parse glitches
        }
      };

      ws.onerror = () => {
        setError("Live voice WebSocket connection failed.");
        setStatus("error");
        teardownMedia();
      };

      ws.onclose = () => {
        teardownMedia();
        setStatus((prev) => (prev === "error" ? prev : "idle"));
      };
    } catch (err) {
      teardownMedia();
      setError(
        err instanceof Error
          ? err.message
          : "Microphone access is required for Live Voice."
      );
      setStatus("error");
    }
  }, [
    assistantName,
    flushAudioPlaybackQueue,
    memories,
    schedulePcm24kChunk,
    sendToolResponses,
    status,
    stopLive,
    teardownMedia,
    voiceName,
  ]);

  const confirmPendingCall = useCallback(async () => {
    if (!pendingCallConfirm) return;
    const { phoneNumber, contactName, toolName } = pendingCallConfirm;
    setPendingCallConfirm(null);
    const result = await executeMakeCall({
      phoneNumber,
      confirmed: true,
    });
    const evt: LiveToolEvent = {
      id: `live_confirm_${Date.now()}`,
      toolName,
      args: { phoneNumber, contactName, confirmed: true },
      result,
      timestamp: new Date().toISOString(),
    };
    setLastToolEvent(evt);
    onToolExecutedRef.current?.(evt);
  }, [pendingCallConfirm]);

  const cancelPendingCall = useCallback(() => {
    setPendingCallConfirm(null);
  }, []);

  const interruptSpeech = useCallback(() => {
    flushAudioPlaybackQueue();
  }, [flushAudioPlaybackQueue]);

  return {
    status,
    error,
    isAabhaSpeaking,
    liveInputTranscript,
    liveOutputTranscript,
    lastToolEvent,
    pendingCallConfirm,
    startLive,
    stopLive,
    interruptSpeech,
    confirmPendingCall,
    cancelPendingCall,
  };
}
