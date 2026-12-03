import { useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  BookOpen,
  Check,
  CloudSun,
  Code2,
  Compass,
  Copy,
  FilePlus2,
  History,
  Image as ImageIcon,
  Loader2,
  Menu,
  MessageSquare,
  Mic,
  Moon,
  PenLine,
  Phone,
  Plus,
  Send,
  Shield,
  Smartphone,
  Square,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  DEFAULT_NOTIFICATIONS,
  INITIAL_AABHA_GREETING,
  type ActionAuditLog,
  type AppTab,
  type AssistantMode,
  type ChatMessage,
  type ClientAction,
  type Conversation,
  type IncomingNotification,
  type MemoryItem,
  type NoteItem,
  type PhoneControlState,
  type VisualCreation,
} from "./types/aabha";
import { MarkdownMessage } from "./components/MarkdownMessage";
import { ActionCard } from "./components/ActionCard";
import { NotesWorkspace } from "./components/NotesWorkspace";
import { VisualStudio } from "./components/VisualStudio";
import { DeviceMemoryHub } from "./components/DeviceMemoryHub";
import { useVoiceAssistant } from "./hooks/useVoiceAssistant";
import { useGeminiLive } from "./hooks/useGeminiLive";
import {
  dispatchSafeBridgeTool,
  executeMakeCall,
} from "./utils/androidActionBridge";
import {
  launchTargetSafely,
  resolveAppLaunchTarget,
} from "./utils/androidLauncher";

const AVATAR_SRC = "/src/assets/images/aabha_avatar_1796225395302.jpg";

function createInitialConversation(): Conversation {
  const now = new Date().toISOString();
  return {
    id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: "नई बातचीत (New Chat)",
    mode: "general",
    createdAt: now,
    updatedAt: now,
    messages: [
      {
        id: `msg_greeting_${Date.now()}`,
        role: "assistant",
        text: INITIAL_AABHA_GREETING,
        timestamp: now,
      },
    ],
  };
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const STARTER_PROMPTS = [
  {
    label: "Pyaar Se Baat (Hinglish Chat)",
    prompt: "Aabha, kaise ho? Aaj mera din thoda busy hai, kuch accha batao!",
    icon: MessageSquare,
  },
  {
    label: "Naya Message Padh Kar Sunao",
    prompt:
      "Mera yeh naya Gmail message padh kar sunao (Sender: HR Team — TechNova): 'Dear Candidate, thank you for completing the technical assignment. We are pleased to invite you for the final interview round scheduled for Thursday at 11:00 AM IST via Google Meet. Please confirm your availability before 5 PM today and keep your portfolio ready.'",
    icon: Volume2,
  },
  {
    label: "Phone Control & Apps",
    prompt: "WhatsApp kholo aur subah 6:30 AM ka alarm set karne ke liye poocho.",
    icon: Smartphone,
  },
  {
    label: "Live Mausam & Time",
    prompt: "Aabha aaj Delhi ka mausam kaisa hai aur abhi kya time hua hai?",
    icon: CloudSun,
  },
  {
    label: "Study & Math Help",
    prompt: "Quadratic Equations ko easy Hinglish mein ek example ke saath samjhao.",
    icon: BookOpen,
  },
  {
    label: "Coding & Notes",
    prompt: "Python mein palindrome check karne ka chhota code likho aur notes mein save kar do.",
    icon: Code2,
  },
];

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    loadJson<boolean>("aabha_dark_mode", false)
  );
  const [activeTab, setActiveTab] = useState<AppTab>("chat");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>(() => {
    const saved = loadJson<Conversation[]>("aabha_conversations", []);
    return saved.length > 0 ? saved : [createInitialConversation()];
  });
  const [activeConvId, setActiveConvId] = useState<string>(() => {
    const saved = loadJson<Conversation[]>("aabha_conversations", []);
    return saved[0]?.id ?? "";
  });

  const [memories, setMemories] = useState<MemoryItem[]>(() =>
    loadJson<MemoryItem[]>("aabha_memories", [])
  );
  const [notes, setNotes] = useState<NoteItem[]>(() =>
    loadJson<NoteItem[]>("aabha_notes", [])
  );
  const [visuals, setVisuals] = useState<VisualCreation[]>(() =>
    loadJson<VisualCreation[]>("aabha_visuals", [])
  );
  const [phoneState, setPhoneState] = useState<PhoneControlState>(() =>
    loadJson<PhoneControlState>("aabha_phone_state", {
      wifi: true,
      bluetooth: false,
      dnd: false,
      flashlight: false,
      batterySaver: false,
      brightness: 75,
      volume: 65,
      alarmTime: "06:30",
      alarmEnabled: false,
    })
  );
  const [assistantName, setAssistantName] = useState<string>(() =>
    loadJson<string>("aabha_assistant_name_v2", "Aabha")
  );
  const [notifications, setNotifications] = useState<IncomingNotification[]>(() =>
    loadJson<IncomingNotification[]>("aabha_notifications", DEFAULT_NOTIFICATIONS)
  );
  const [auditLogs, setAuditLogs] = useState<ActionAuditLog[]>(() =>
    loadJson<ActionAuditLog[]>("aabha_audit_logs", [])
  );

  const [inputText, setInputText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState<boolean>(() =>
    loadJson<boolean>("aabha_auto_speak", false)
  );
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [historyQuery, setHistoryQuery] = useState("");

  // Sidebar live clock & weather snapshot
  const [clockLabel, setClockLabel] = useState("");
  const [weatherCity, setWeatherCity] = useState(() =>
    loadJson<string>("aabha_weather_city", "New Delhi")
  );
  const [weatherSnapshot, setWeatherSnapshot] = useState<{
    temp?: number;
    condition?: string;
    city?: string;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const voice = useVoiceAssistant();

  const activeConversation = useMemo(
    () =>
      conversations.find((c) => c.id === activeConvId) ?? conversations[0],
    [conversations, activeConvId]
  );

  const live = useGeminiLive({
    assistantName,
    voiceName: voice.voiceName,
    memories: useMemo(
      () =>
        memories
          .filter((m) => m.enabled)
          .map((m) => ({ fact: m.fact, category: m.category })),
      [memories]
    ),
    onTurnCompleted: (userText, assistantText) => {
      if (!activeConversation) return;
      const convId = activeConversation.id;
      const now = new Date().toISOString();
      const appended: ChatMessage[] = [];
      if (userText) {
        appended.push({
          id: `msg_live_u_${Date.now()}`,
          role: "user",
          text: userText,
          timestamp: now,
        });
      }
      if (assistantText) {
        appended.push({
          id: `msg_live_a_${Date.now() + 1}`,
          role: "assistant",
          text: assistantText,
          timestamp: now,
        });
      }
      if (appended.length === 0) return;

      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== convId) return c;
          const hadUser = c.messages.some((m) => m.role === "user");
          const title =
            !hadUser && userText
              ? userText.slice(0, 38) + (userText.length > 38 ? "…" : "")
              : c.title;
          return {
            ...c,
            title,
            updatedAt: now,
            messages: [...c.messages, ...appended],
          };
        })
      );
    },
    onToolExecuted: (evt) => {
      setAuditLogs((prev) => [
        {
          id: evt.id,
          label: `Live · ${evt.toolName}`,
          detail: evt.result.detail,
          decision: evt.result.executed ? "approved" : "denied",
          timestamp: evt.timestamp,
        },
        ...prev.slice(0, 29),
      ]);
    },
  });

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add("dark");
    else root.classList.remove("dark");
    localStorage.setItem("aabha_dark_mode", JSON.stringify(darkMode));
  }, [darkMode]);

  // Persist workspace state
  useEffect(() => {
    localStorage.setItem("aabha_conversations", JSON.stringify(conversations));
  }, [conversations]);

  useEffect(() => {
    localStorage.setItem("aabha_memories", JSON.stringify(memories));
  }, [memories]);

  useEffect(() => {
    localStorage.setItem("aabha_notes", JSON.stringify(notes));
  }, [notes]);

  useEffect(() => {
    localStorage.setItem("aabha_visuals", JSON.stringify(visuals));
  }, [visuals]);

  useEffect(() => {
    localStorage.setItem("aabha_phone_state", JSON.stringify(phoneState));
  }, [phoneState]);

  useEffect(() => {
    localStorage.setItem("aabha_audit_logs", JSON.stringify(auditLogs));
  }, [auditLogs]);

  useEffect(() => {
    localStorage.setItem("aabha_auto_speak", JSON.stringify(autoSpeak));
  }, [autoSpeak]);

  useEffect(() => {
    localStorage.setItem(
      "aabha_assistant_name_v2",
      JSON.stringify(assistantName)
    );
  }, [assistantName]);

  useEffect(() => {
    localStorage.setItem("aabha_notifications", JSON.stringify(notifications));
  }, [notifications]);

  useEffect(() => {
    localStorage.setItem("aabha_weather_city", JSON.stringify(weatherCity));
  }, [weatherCity]);

  // Live IST / local clock
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockLabel(
        new Intl.DateTimeFormat("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        }).format(now)
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 30000);
    return () => clearInterval(timer);
  }, []);

  // Fetch live weather snapshot for sidebar
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/weather?location=${encodeURIComponent(weatherCity)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && d.found) {
          setWeatherSnapshot({
            temp: d.temperatureC,
            condition: d.conditionHi || d.conditionEn,
            city: d.city,
          });
        }
      })
      .catch(() => {
        // silent optional widget
      });
    return () => {
      cancelled = true;
    };
  }, [weatherCity]);

  // Auto scroll chat
  useEffect(() => {
    if (activeTab === "chat") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeConversation?.messages.length, isSending, activeTab]);

  const addAuditLog = (
    label: string,
    detail: string,
    decision: "approved" | "denied"
  ) => {
    setAuditLogs((prev) => [
      {
        id: `log_${Date.now()}`,
        label,
        detail,
        decision,
        timestamp: new Date().toISOString(),
      },
      ...prev.slice(0, 29),
    ]);
  };

  const handleNewChat = () => {
    const next = createInitialConversation();
    setConversations((prev) => [next, ...prev]);
    setActiveConvId(next.id);
    setActiveTab("chat");
    setSidebarOpen(false);
  };

  const handleDeleteConversation = (id: string) => {
    setConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== id);
      if (remaining.length === 0) {
        const fresh = createInitialConversation();
        setActiveConvId(fresh.id);
        return [fresh];
      }
      if (activeConvId === id) {
        setActiveConvId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleModeChange = (mode: AssistantMode) => {
    if (!activeConversation) return;
    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id ? { ...c, mode } : c
      )
    );
  };

  const updateActionStatus = (
    convId: string,
    msgId: string,
    actionId: string,
    status: "approved" | "denied"
  ) => {
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== convId) return c;
        return {
          ...c,
          messages: c.messages.map((m) => {
            if (m.id !== msgId || !m.actions) return m;
            return {
              ...m,
              actions: m.actions.map((a) =>
                a.id === actionId ? { ...a, status } : a
              ),
            };
          }),
        };
      })
    );
  };

  const handleSendMessage = async (
    overrideText?: string,
    options?: { forceSpeak?: boolean }
  ) => {
    const text = (overrideText ?? inputText).trim();
    if (!text || isSending || !activeConversation) return;

    const convId = activeConversation.id;
    const now = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: `msg_u_${Date.now()}`,
      role: "user",
      text,
      timestamp: now,
    };

    const isFirstUserTurn =
      activeConversation.messages.filter((m) => m.role === "user").length === 0;
    const updatedTitle = isFirstUserTurn
      ? text.slice(0, 38) + (text.length > 38 ? "…" : "")
      : activeConversation.title;

    const nextMessages = [...activeConversation.messages, userMsg];

    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              title: updatedTitle,
              updatedAt: now,
              messages: nextMessages,
            }
          : c
      )
    );

    if (!overrideText) setInputText("");
    setActiveTab("chat");
    setIsSending(true);

    try {
      const userTimeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({
            role: m.role,
            text: m.text,
          })),
          memories: memories
            .filter((m) => m.enabled)
            .map((m) => ({ fact: m.fact, category: m.category })),
          mode: activeConversation.mode,
          userTimeZone,
          assistantName,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to get a response.");
      }

      const rawActions: ClientAction[] = Array.isArray(data.actions)
        ? data.actions.map((a: ClientAction) => ({
            ...a,
            status: a.type === "save_note" ? "approved" : "pending",
          }))
        : [];

      const actions: ClientAction[] = await Promise.all(
        rawActions.map(async (act) => {
          if (act.type === "bridge_action") {
            const toolName = String(act.data.toolName || "");
            const args = (act.data.args || {}) as Record<string, unknown>;
            const result = await dispatchSafeBridgeTool(toolName, args);
            addAuditLog(
              toolName,
              result.detail,
              result.executed ? "approved" : "denied"
            );
            return {
              ...act,
              status: result.executed
                ? "approved"
                : result.needsConfirmation
                ? "pending"
                : "denied",
              data: {
                ...act.data,
                result,
              },
            };
          }
          return act;
        })
      );

      // Automatically save note items created via saveNote tool
      for (const act of actions) {
        if (act.type === "save_note") {
          const noteTitle = String(act.data.title || "AABHA Note");
          const noteContent = String(act.data.content || "");
          const noteCat = String(act.data.category || "Personal");
          setNotes((prev) => [
            {
              id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              title: noteTitle,
              content: noteContent,
              category: noteCat,
              updatedAt: new Date().toISOString(),
            },
            ...prev,
          ]);
        }
      }

      const assistantMsg: ChatMessage = {
        id: `msg_a_${Date.now()}`,
        role: "assistant",
        text: data.text || "",
        timestamp: new Date().toISOString(),
        actions,
        sources: Array.isArray(data.sources) ? data.sources : [],
      };

      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                updatedAt: new Date().toISOString(),
                messages: [...c.messages, assistantMsg],
              }
            : c
        )
      );

      if ((autoSpeak || options?.forceSpeak) && assistantMsg.text) {
        voice.speakMessage(assistantMsg.text, assistantMsg.id);
      }
    } catch (err) {
      const errorMsg: ChatMessage = {
        id: `msg_err_${Date.now()}`,
        role: "assistant",
        text:
          err instanceof Error
            ? `माफ़ कीजिए, एक तकनीकी समस्या आई: ${err.message}`
            : "माफ़ कीजिए, अभी सर्वर से संपर्क नहीं हो पा रहा है। कृपया पुनः प्रयास करें।",
        timestamp: new Date().toISOString(),
        isError: true,
      };

      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? { ...c, messages: [...c.messages, errorMsg] }
            : c
        )
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleSaveMessageAsNote = (msg: ChatMessage) => {
    const firstLine = msg.text.split("\n")[0].replace(/[#*]/g, "").trim();
    const id = `note_${Date.now()}`;
    setNotes((prev) => [
      {
        id,
        title: firstLine.slice(0, 50) || "AABHA Saved Note",
        content: msg.text,
        category: activeConversation?.mode === "study" ? "Study" : "Writing",
        updatedAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    setActiveTab("notes");
  };

  const handleApproveMemory = (
    convId: string,
    msgId: string,
    actionId: string,
    fact: string,
    category: string
  ) => {
    setMemories((prev) => [
      {
        id: `mem_${Date.now()}`,
        fact,
        category,
        enabled: true,
        savedAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    updateActionStatus(convId, msgId, actionId, "approved");
    addAuditLog("Save Memory", fact, "approved");
  };

  const handleApprovePhoneAction = (
    convId: string,
    msgId: string,
    actionId: string,
    payload: Record<string, unknown>
  ) => {
    const id = String(payload.actionId || "").toLowerCase();
    const val = String(payload.value || "").toLowerCase();
    const turnOn = !val.includes("off") && !val.includes("बंद");

    setPhoneState((prev) => {
      const next = { ...prev };
      if (id === "wifi") next.wifi = turnOn;
      else if (id === "bluetooth") next.bluetooth = turnOn;
      else if (id === "dnd") next.dnd = turnOn;
      else if (id === "flashlight") next.flashlight = turnOn;
      else if (id === "battery_saver") next.batterySaver = turnOn;
      else if (id === "brightness") {
        const num = parseInt(val, 10);
        if (!Number.isNaN(num)) next.brightness = Math.min(100, Math.max(10, num));
      } else if (id === "volume") {
        const num = parseInt(val, 10);
        if (!Number.isNaN(num)) next.volume = Math.min(100, Math.max(0, num));
      } else if (id === "alarm" && payload.value) {
        next.alarmTime = String(payload.value);
        next.alarmEnabled = true;
      }
      return next;
    });

    updateActionStatus(convId, msgId, actionId, "approved");
    addAuditLog(
      String(payload.actionLabel || "Phone Control"),
      String(payload.value || "Applied"),
      "approved"
    );
  };

  const handleApproveOpenApp = (
    convId: string,
    msgId: string,
    actionId: string,
    payload: Record<string, unknown>
  ) => {
    const scheme = String(
      payload.packageOrScheme || payload.appName || "google"
    );
    const query = payload.query ? String(payload.query) : undefined;
    const resolved = resolveAppLaunchTarget(scheme, query);
    if (resolved.targetUrl) {
      launchTargetSafely(resolved.targetUrl);
    }
    updateActionStatus(convId, msgId, actionId, "approved");
    addAuditLog(
      `Open ${String(payload.appName || scheme)}`,
      resolved.targetUrl || "Native device intent",
      "approved"
    );
  };

  const handleConfirmBridgeCall = async (
    convId: string,
    msgId: string,
    actionId: string,
    phoneNumber: string
  ) => {
    const result = await executeMakeCall({ phoneNumber, confirmed: true });
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== convId) return c;
        return {
          ...c,
          messages: c.messages.map((m) => {
            if (m.id !== msgId || !m.actions) return m;
            return {
              ...m,
              actions: m.actions.map((a) =>
                a.id === actionId
                  ? {
                      ...a,
                      status: result.executed ? "approved" : "denied",
                      data: { ...a.data, result },
                    }
                  : a
              ),
            };
          }),
        };
      })
    );
    addAuditLog(
      `Call ${phoneNumber}`,
      result.detail,
      result.executed ? "approved" : "denied"
    );
  };

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  }, [conversations, historyQuery]);

  const navItems: Array<{ id: AppTab; label: string; icon: typeof MessageSquare }> =
    [
      { id: "chat", label: "Chat", icon: MessageSquare },
      { id: "notes", label: "Notes & Study", icon: BookOpen },
      { id: "visuals", label: "Visual Studio", icon: ImageIcon },
      { id: "device", label: "Device & Memory", icon: Smartphone },
    ];

  return (
    <div className="h-screen w-full flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-8 shrink-0 z-30">
        {/* Zone 1: Single-line brand wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Toggle history sidebar"
            className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab("chat");
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            AABHA AI
          </a>
        </div>

        {/* Zone 2: 4 clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  active
                    ? "border-indigo-600 text-slate-900 dark:text-white"
                    : "border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleNewChat}
            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
        </div>
      </header>

      {/* Main Workspace Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Mobile Sidebar Backdrop */}
        {sidebarOpen && (
          <div
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 bg-black/40 backdrop-blur-xs z-30 lg:hidden"
          />
        )}

        {/* Left Sidebar: Aabha Profile, Weather/Clock, Modes, Conversation History & Settings */}
        <aside
          className={`fixed lg:static inset-y-0 left-0 z-40 w-[272px] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-200 ease-out lg:translate-x-0 ${
            sidebarOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {/* Aabha Identity Card */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {!avatarBroken ? (
                <img
                  src={AVATAR_SRC}
                  alt="AABHA AI (आभा)"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarBroken(true)}
                  className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-indigo-900 text-amber-200 font-display font-semibold flex items-center justify-center shrink-0">
                  आ
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {assistantName} · Voice Assistant
                </p>
                <div className="mt-1 flex items-center gap-1">
                  {(["Aabha", "Babu", "Jarvis"] as const).map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setAssistantName(name)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                        assistantName === name
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                      }`}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Live Time & Weather Widget */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Live Time
              </span>
              <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                {clockLabel}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  const nextCity =
                    weatherCity === "New Delhi"
                      ? "Mumbai"
                      : weatherCity === "Mumbai"
                      ? "Jaipur"
                      : weatherCity === "Jaipur"
                      ? "Bengaluru"
                      : "New Delhi";
                  setWeatherCity(nextCity);
                }}
                title="Click to switch city"
                className="text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 truncate text-left cursor-pointer"
              >
                {weatherSnapshot?.city || weatherCity}
              </button>
              <span className="tabular-nums font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0">
                {weatherSnapshot?.temp !== undefined
                  ? `${weatherSnapshot.temp}°C · ${weatherSnapshot.condition}`
                  : "Loading..."}
              </span>
            </div>
          </div>

          {/* Conversation History */}
          <div className="flex-1 flex flex-col min-h-0">
            <div className="px-4 pt-3 pb-2 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  <span>Conversation History</span>
                </span>
                <span className="tabular-nums">{conversations.length}</span>
              </div>
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="चैट खोजें..."
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>

            <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
              {filteredHistory.map((conv) => {
                const isSelected = conv.id === activeConversation?.id;
                return (
                  <div
                    key={conv.id}
                    className={`group flex items-center justify-between gap-1 px-2.5 py-2 rounded-lg transition-colors ${
                      isSelected
                        ? "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-100"
                        : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveConvId(conv.id);
                        setActiveTab("chat");
                        setSidebarOpen(false);
                      }}
                      className="flex-1 min-w-0 text-left text-xs font-medium truncate cursor-pointer py-0.5"
                    >
                      {conv.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteConversation(conv.id)}
                      aria-label="Delete conversation"
                      className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-400 hover:text-rose-600 transition-opacity cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sidebar Bottom Controls: Auto-Speak, Voice, Memory Link, Theme */}
          <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">
                Auto-Speak Replies
              </span>
              <button
                type="button"
                onClick={() => setAutoSpeak((v) => !v)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  autoSpeak
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {autoSpeak ? "ON" : "OFF"}
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">
                Voice Tone
              </span>
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-md">
                {(["Kore", "Zephyr"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => voice.setVoiceName(v)}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                      voice.voiceName === v
                        ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {v === "Kore" ? "Warm" : "Soft"}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("device");
                  setSidebarOpen(false);
                }}
                className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                <span className="tabular-nums">
                  {memories.filter((m) => m.enabled).length} Memories
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label="Toggle theme"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {darkMode ? (
                  <Sun className="w-3.5 h-3.5" />
                ) : (
                  <Moon className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 pb-14 md:pb-0">
          {activeTab === "chat" && activeConversation && (
            <div className="flex-1 flex flex-col min-h-0 max-w-4xl w-full mx-auto px-3 sm:px-6 pt-3 pb-3">
              {/* Sub-toolbar: Assistant Mode Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  {[
                    { id: "general" as const, label: "General", icon: Compass },
                    { id: "study" as const, label: "Study & STEM", icon: BookOpen },
                    { id: "writing" as const, label: "Writing", icon: PenLine },
                  ].map((m) => {
                    const Icon = m.icon;
                    const active = activeConversation.mode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleModeChange(m.id)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() => setAutoSpeak((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                      autoSpeak
                        ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200 font-medium"
                        : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    {autoSpeak ? (
                      <Volume2 className="w-3.5 h-3.5" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5" />
                    )}
                    <span>Voice: {autoSpeak ? "ON" : "OFF"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      voice.setSpeechLang(
                        voice.speechLang === "hi-IN" ? "en-IN" : "hi-IN"
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Mic: {voice.speechLang === "hi-IN" ? "Hinglish (hi-IN)" : "English (en-IN)"}
                  </button>
                </div>
              </div>

              {/* Scrollable Messages Stream */}
              <div className="flex-1 overflow-y-auto py-4 space-y-5 pr-1">
                {activeConversation.messages.map((msg) => {
                  const isUser = msg.role === "user";
                  const isSpeaking = voice.speakingMessageId === msg.id;
                  const isLoadingAudio = voice.loadingSpeechId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-3 ${
                        isUser ? "justify-end" : "justify-start"
                      }`}
                    >
                      {!isUser && (
                        <div className="shrink-0 mt-0.5">
                          {!avatarBroken ? (
                            <img
                              src={AVATAR_SRC}
                              alt="AABHA AI"
                              referrerPolicy="no-referrer"
                              onError={() => setAvatarBroken(true)}
                              className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-indigo-900 text-amber-200 text-xs font-bold flex items-center justify-center">
                              आ
                            </div>
                          )}
                        </div>
                      )}

                      <div
                        className={`max-w-[88%] sm:max-w-[82%] rounded-2xl px-4 py-3 ${
                          isUser
                            ? "bg-slate-900 dark:bg-indigo-600 text-white"
                            : msg.isError
                            ? "bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200"
                            : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                        }`}
                      >
                        {isUser ? (
                          <p className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap">
                            {msg.text}
                          </p>
                        ) : (
                          <>
                            <MarkdownMessage content={msg.text} />

                            {/* Action Cards (Permissions, Notes, Apps, SVG Artwork) */}
                            {msg.actions?.map((act) => (
                              <ActionCard
                                key={act.id}
                                action={act}
                                onApproveMemory={(id, fact, cat) =>
                                  handleApproveMemory(
                                    activeConversation.id,
                                    msg.id,
                                    id,
                                    fact,
                                    cat
                                  )
                                }
                                onDenyAction={(id) => {
                                  updateActionStatus(
                                    activeConversation.id,
                                    msg.id,
                                    id,
                                    "denied"
                                  );
                                  addAuditLog(
                                    act.type,
                                    "User declined permission",
                                    "denied"
                                  );
                                }}
                                onApprovePhoneAction={(id, payload) =>
                                  handleApprovePhoneAction(
                                    activeConversation.id,
                                    msg.id,
                                    id,
                                    payload
                                  )
                                }
                                onApproveOpenApp={(id, payload) =>
                                  handleApproveOpenApp(
                                    activeConversation.id,
                                    msg.id,
                                    id,
                                    payload
                                  )
                                }
                                onConfirmBridgeCall={(id, phoneNumber) =>
                                  handleConfirmBridgeCall(
                                    activeConversation.id,
                                    msg.id,
                                    id,
                                    phoneNumber
                                  )
                                }
                                onOpenNotesTab={() => setActiveTab("notes")}
                              />
                            ))}

                            {/* Grounding Web Sources */}
                            {msg.sources && msg.sources.length > 0 && (
                              <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="font-medium">Sources:</span>
                                {msg.sources.slice(0, 4).map((src, idx) => (
                                  <a
                                    key={`${src.uri}_${idx}`}
                                    href={src.uri}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-indigo-700 dark:text-indigo-300 hover:underline truncate max-w-[200px]"
                                  >
                                    {src.title}
                                  </a>
                                ))}
                              </div>
                            )}

                            {/* Assistant Message Toolbar */}
                            <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    voice.speakMessage(msg.text, msg.id)
                                  }
                                  className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                    isSpeaking
                                      ? "bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200 font-medium"
                                      : "hover:bg-slate-100 dark:hover:bg-slate-800"
                                  }`}
                                >
                                  {isLoadingAudio ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span>Loading voice...</span>
                                    </>
                                  ) : isSpeaking ? (
                                    <>
                                      <VolumeX className="w-3.5 h-3.5" />
                                      <span>Stop</span>
                                    </>
                                  ) : (
                                    <>
                                      <Volume2 className="w-3.5 h-3.5" />
                                      <span>सुनें (Listen)</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleSaveMessageAsNote(msg)}
                                  className="px-2.5 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  <FilePlus2 className="w-3.5 h-3.5" />
                                  <span>Save Note</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(msg.text);
                                    setCopiedMsgId(msg.id);
                                    setTimeout(() => setCopiedMsgId(null), 1600);
                                  }}
                                  className="px-2.5 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  {copiedMsgId === msg.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>
                              </div>

                              <span className="text-[11px] font-mono tabular-nums">
                                {new Date(msg.timestamp).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Quick Capabilities Grid shown when fresh conversation starts */}
                {activeConversation.messages.length === 1 && !isSending && (
                  <div className="pt-2">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
                      शुरू करने के लिए चुनें या नीचे बोलकर / लिखकर पूछें:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {STARTER_PROMPTS.map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.label}
                            type="button"
                            onClick={() => handleSendMessage(item.prompt)}
                            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-400 dark:hover:border-indigo-700 text-left transition-colors cursor-pointer flex flex-col gap-1.5"
                          >
                            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                              <Icon className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <span className="truncate">{item.label}</span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                              {item.prompt}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Pending Assistant Bubble */}
                {isSending && (
                  <div className="flex gap-3 justify-start">
                    <div className="w-8 h-8 rounded-full bg-indigo-900 text-amber-200 text-xs font-bold flex items-center justify-center shrink-0">
                      आ
                    </div>
                    <div className="rounded-2xl px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 inline-flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                      <span>आभा सोच रही है...</span>
                    </div>
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>

              {/* Gemini Live Voice Session Bar (shown only while Live Voice is active or connecting/confirming) */}
              {(live.status !== "idle" ||
                live.error ||
                live.pendingCallConfirm) && (
                <div className="mb-2 rounded-xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/80 dark:bg-indigo-950/35 px-3.5 py-2.5 text-xs space-y-2 shrink-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <AudioLines className="w-4 h-4 text-indigo-700 dark:text-indigo-300 shrink-0" />
                      <span className="font-semibold text-indigo-950 dark:text-indigo-100 truncate">
                        {live.status === "connecting"
                          ? `Connecting ${assistantName} Live Voice...`
                          : live.status === "live"
                          ? live.isAabhaSpeaking
                            ? `${assistantName} Live · Speaking (speak anytime to interrupt)`
                            : `${assistantName} Live · Listening (Auto Hindi / English / Hinglish & more)`
                          : live.error || "Live Voice Error"}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {live.isAabhaSpeaking && (
                        <button
                          type="button"
                          onClick={live.interruptSpeech}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-medium hover:bg-amber-700 transition-colors cursor-pointer"
                        >
                          Interrupt
                        </button>
                      )}
                      {live.status !== "idle" && (
                        <button
                          type="button"
                          onClick={live.stopLive}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-medium hover:bg-rose-700 transition-colors cursor-pointer"
                        >
                          End Live
                        </button>
                      )}
                    </div>
                  </div>

                  {(live.liveInputTranscript || live.liveOutputTranscript) && (
                    <div className="space-y-1 text-slate-700 dark:text-slate-200 border-t border-indigo-200/70 dark:border-indigo-800/60 pt-1.5">
                      {live.liveInputTranscript && (
                        <p className="truncate">
                          <span className="font-semibold">You:</span>{" "}
                          {live.liveInputTranscript}
                        </p>
                      )}
                      {live.liveOutputTranscript && (
                        <p className="line-clamp-2">
                          <span className="font-semibold">{assistantName}:</span>{" "}
                          {live.liveOutputTranscript}
                        </p>
                      )}
                    </div>
                  )}

                  {live.lastToolEvent && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 border-t border-indigo-200/60 dark:border-indigo-800/50 pt-1.5">
                      <span className="font-semibold">
                        Action ({live.lastToolEvent.toolName}):
                      </span>{" "}
                      {live.lastToolEvent.result.detail}
                    </p>
                  )}

                  {live.pendingCallConfirm && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-indigo-200 dark:border-indigo-800 pt-2">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        Confirm call to{" "}
                        {live.pendingCallConfirm.contactName
                          ? `${live.pendingCallConfirm.contactName} (${live.pendingCallConfirm.phoneNumber})`
                          : live.pendingCallConfirm.phoneNumber}
                        ?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={live.confirmPendingCall}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>Confirm Call</span>
                        </button>
                        <button
                          type="button"
                          onClick={live.cancelPendingCall}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Voice Error Notice */}
              {voice.voiceError && (
                <div className="mb-2 px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                  <span>{voice.voiceError}</span>
                </div>
              )}

              {/* Bottom Chat Composer */}
              <div className="pt-2 shrink-0">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 flex items-end gap-2 shadow-xs focus-within:ring-2 focus-within:ring-indigo-500/30">
                  <button
                    type="button"
                    onClick={() => {
                      voice.stopSpeaking();
                      live.startLive();
                    }}
                    aria-label={
                      live.status === "live"
                        ? "Stop Gemini Live voice"
                        : "Start Gemini Live voice"
                    }
                    title="Gemini Live Voice-to-Voice (Auto Multilingual + App Actions)"
                    className={`min-h-[44px] px-3 rounded-xl flex items-center justify-center gap-1.5 text-xs font-medium transition-colors shrink-0 cursor-pointer ${
                      live.status === "live"
                        ? "bg-indigo-600 text-white"
                        : live.status === "connecting"
                        ? "bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200"
                        : "bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60"
                    }`}
                  >
                    {live.status === "connecting" ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <AudioLines className="w-4 h-4" />
                    )}
                    <span className="hidden sm:inline">
                      {live.status === "live" ? "End Live" : "Live"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      voice.startListening((transcript, autoSend) => {
                        setInputText(transcript);
                        if (autoSend && transcript.trim()) {
                          handleSendMessage(transcript.trim());
                        }
                      })
                    }
                    aria-label={
                      voice.isListening ? "Stop voice input" : "Start voice input"
                    }
                    title="बोलकर पूछें (Voice Input)"
                    className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                      voice.isListening
                        ? "bg-rose-600 text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    {voice.isTranscribing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : voice.isListening ? (
                      <Square className="w-4 h-4" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>

                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage();
                      }
                    }}
                    placeholder={
                      voice.isListening
                        ? `${assistantName} sun rahi hai... bolo...`
                        : `${assistantName} se pyaar se baat karo, message padhwao, ya phone ka kaam bolo...`
                    }
                    className="flex-1 max-h-36 resize-none bg-transparent py-2.5 px-1 text-sm sm:text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                  />

                  <button
                    type="button"
                    onClick={() => handleSendMessage()}
                    disabled={!inputText.trim() || isSending}
                    aria-label="Send message"
                    className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-sm font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-40 transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === "notes" && (
            <div className="flex-1 min-h-0 p-3 sm:p-6 max-w-6xl w-full mx-auto">
              <NotesWorkspace
                notes={notes}
                onCreateNote={(note) => {
                  const id = `note_${Date.now()}`;
                  setNotes((prev) => [
                    { ...note, id, updatedAt: new Date().toISOString() },
                    ...prev,
                  ]);
                  return id;
                }}
                onUpdateNote={(id, updates) =>
                  setNotes((prev) =>
                    prev.map((n) =>
                      n.id === id
                        ? { ...n, ...updates, updatedAt: new Date().toISOString() }
                        : n
                    )
                  )
                }
                onDeleteNote={(id) =>
                  setNotes((prev) => prev.filter((n) => n.id !== id))
                }
                onAskAabhaAboutNote={(prompt) => handleSendMessage(prompt)}
              />
            </div>
          )}

          {activeTab === "visuals" && (
            <div className="flex-1 min-h-0 p-3 sm:p-6 max-w-6xl w-full mx-auto">
              <VisualStudio
                creations={visuals}
                onAddCreation={(c) => setVisuals((prev) => [c, ...prev])}
                onDeleteCreation={(id) =>
                  setVisuals((prev) => prev.filter((c) => c.id !== id))
                }
              />
            </div>
          )}

          {activeTab === "device" && (
            <div className="flex-1 min-h-0 p-3 sm:p-6 max-w-6xl w-full mx-auto">
              <DeviceMemoryHub
                phoneState={phoneState}
                onApplyPhoneState={(next, label, detail) => {
                  setPhoneState((prev) => ({ ...prev, ...next }));
                  addAuditLog(label, detail, "approved");
                }}
                memories={memories}
                onAddMemory={(fact, category) => {
                  setMemories((prev) => [
                    {
                      id: `mem_${Date.now()}`,
                      fact,
                      category,
                      enabled: true,
                      savedAt: new Date().toISOString(),
                    },
                    ...prev,
                  ]);
                  addAuditLog("Manual Memory Saved", fact, "approved");
                }}
                onToggleMemory={(id) =>
                  setMemories((prev) =>
                    prev.map((m) =>
                      m.id === id ? { ...m, enabled: !m.enabled } : m
                    )
                  )
                }
                onDeleteMemory={(id) =>
                  setMemories((prev) => prev.filter((m) => m.id !== id))
                }
                onClearMemories={() => setMemories([])}
                auditLogs={auditLogs}
                onLogAudit={addAuditLog}
                assistantName={assistantName}
                notifications={notifications}
                onAddNotification={(app, sender, text) =>
                  setNotifications((prev) => [
                    {
                      id: `notif_${Date.now()}`,
                      app,
                      sender,
                      text,
                      receivedAt: new Date().toISOString(),
                      status: "unread",
                    },
                    ...prev,
                  ])
                }
                onReadNotification={(notif) => {
                  setNotifications((prev) =>
                    prev.map((n) =>
                      n.id === notif.id ? { ...n, status: "read" } : n
                    )
                  );
                  handleSendMessage(
                    `${assistantName}, mera yeh naya ${notif.app} message padh kar sunao (Sender: ${notif.sender}): "${notif.text}"`,
                    { forceSpeak: true }
                  );
                }}
                onDeleteNotification={(id) =>
                  setNotifications((prev) => prev.filter((n) => n.id !== id))
                }
              />
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (56px height, well within 15% mobile sticky cap) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 h-14 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 items-center">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                active
                  ? "text-indigo-700 dark:text-indigo-400 font-semibold"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] tracking-tight truncate max-w-[76px]">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
