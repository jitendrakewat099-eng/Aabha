import { useState } from "react";
import {
  AlarmClock,
  BatteryCharging,
  Bell,
  BellOff,
  Bluetooth,
  Brain,
  Check,
  ExternalLink,
  Flashlight,
  MessageSquareText,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sun,
  Trash2,
  Volume2,
  Wifi,
  X,
} from "lucide-react";
import type {
  ActionAuditLog,
  IncomingNotification,
  MemoryItem,
  PhoneControlState,
} from "../types/aabha";
import {
  ANDROID_APPS,
  isAndroidBrowser,
  launchTargetSafely,
  resolveAppLaunchTarget,
  type AndroidAppTarget,
} from "../utils/androidLauncher";

interface DeviceMemoryHubProps {
  phoneState: PhoneControlState;
  onApplyPhoneState: (
    next: Partial<PhoneControlState>,
    auditLabel: string,
    auditDetail: string
  ) => void;
  memories: MemoryItem[];
  onAddMemory: (fact: string, category: string) => void;
  onToggleMemory: (id: string) => void;
  onDeleteMemory: (id: string) => void;
  onClearMemories: () => void;
  auditLogs: ActionAuditLog[];
  onLogAudit: (
    label: string,
    detail: string,
    decision: "approved" | "denied"
  ) => void;
  assistantName: string;
  notifications: IncomingNotification[];
  onAddNotification: (app: string, sender: string, text: string) => void;
  onReadNotification: (notif: IncomingNotification) => void;
  onDeleteNotification: (id: string) => void;
}

interface PendingConfirm {
  kind: "toggle" | "alarm" | "app";
  title: string;
  description: string;
  onConfirm: () => void;
  auditLabel: string;
  auditDetail: string;
}

export function DeviceMemoryHub({
  phoneState,
  onApplyPhoneState,
  memories,
  onAddMemory,
  onToggleMemory,
  onDeleteMemory,
  onClearMemories,
  auditLogs,
  onLogAudit,
  assistantName,
  notifications,
  onAddNotification,
  onReadNotification,
  onDeleteNotification,
}: DeviceMemoryHubProps) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [newMemoryText, setNewMemoryText] = useState("");
  const [newMemoryCat, setNewMemoryCat] = useState("Preference");
  const [notifApp, setNotifApp] = useState("WhatsApp");
  const [notifSender, setNotifSender] = useState("");
  const [notifText, setNotifText] = useState("");
  const [appNotice, setAppNotice] = useState<string | null>(null);
  const [alarmDraft, setAlarmDraft] = useState(phoneState.alarmTime);
  const onAndroid = isAndroidBrowser();

  const requestToggle = (
    key: keyof Pick<
      PhoneControlState,
      "wifi" | "bluetooth" | "dnd" | "flashlight" | "batterySaver"
    >,
    label: string
  ) => {
    const nextVal = !phoneState[key];
    setPending({
      kind: "toggle",
      title: `${label} ${nextVal ? "चालू (ON)" : "बंद (OFF)"} करें?`,
      description: `यह एक डिवाइस सेटिंग नियंत्रण है। ब्राउज़र सुरक्षा कारणों से यह केवल आपकी अनुमति से यहाँ नियंत्रण पैनल में अपडेट होगा।`,
      auditLabel: `${label} ${nextVal ? "ON" : "OFF"}`,
      auditDetail: "Phone Control Menu",
      onConfirm: () => {
        onApplyPhoneState(
          { [key]: nextVal },
          `${label} ${nextVal ? "ON" : "OFF"}`,
          "Applied in Phone Control Menu"
        );
      },
    });
  };

  const requestAppOpen = (app: AndroidAppTarget) => {
    const resolved = resolveAppLaunchTarget(app.id);
    setPending({
      kind: "app",
      title: `${app.name} (${app.hindiName}) खोलें?`,
      description: resolved.isNativeOnly
        ? `${app.name} एक Android-only सिस्टम ऐप है। इस वेब ब्राउज़र पर सीधा सिस्टम ऐप उपलब्ध नहीं है; Android फ़ोन के ब्राउज़र पर यह intent लिंक आज़माएगा।`
        : `${app.description} आपकी अनुमति के बाद ही ऐप/लिंक खोला जाएगा।`,
      auditLabel: `Open ${app.name}`,
      auditDetail: resolved.targetUrl ? resolved.targetUrl : "Native Android only",
      onConfirm: () => {
        if (resolved.targetUrl) {
          const outcome = launchTargetSafely(resolved.targetUrl);
          setAppNotice(`${app.name}: ${outcome.note}`);
        } else {
          setAppNotice(
            `${app.name} के लिए Android डिवाइस या सिस्टम ऐप अनुमति आवश्यक है — डेस्कटॉप ब्राउज़र में उपलब्ध नहीं।`
          );
        }
        onLogAudit(
          `Open ${app.name}`,
          resolved.targetUrl || "Unavailable in desktop browser",
          "approved"
        );
      },
    });
  };

  const handleConfirmPending = () => {
    if (!pending) return;
    pending.onConfirm();
    setPending(null);
  };

  const handleCancelPending = () => {
    if (!pending) return;
    onLogAudit(pending.auditLabel, pending.auditDetail, "denied");
    setPending(null);
  };

  const handleSaveManualMemory = () => {
    if (!newMemoryText.trim()) return;
    onAddMemory(newMemoryText.trim(), newMemoryCat);
    setNewMemoryText("");
  };

  return (
    <div className="h-full overflow-y-auto space-y-6 pr-1">
      {/* Permission Confirmation Banner / Modal */}
      {pending && (
        <div className="rounded-2xl border border-amber-400/80 dark:border-amber-600 bg-amber-50 dark:bg-amber-950/40 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-300">
                Permission Confirmation Required
              </p>
              <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                {pending.title}
              </h3>
              <p className="mt-1 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {pending.description}
              </p>
              <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleConfirmPending}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>अनुमति दें (Allow)</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancelPending}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span>रद्द करें (Cancel)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {appNotice && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 px-4 py-3 flex items-center justify-between gap-3 text-xs text-indigo-900 dark:text-indigo-200">
          <span>{appNotice}</span>
          <button
            type="button"
            onClick={() => setAppNotice(null)}
            className="p-1 hover:bg-indigo-100 dark:hover:bg-indigo-900 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top Grid: Phone Control Menu + Android Apps Launcher */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Phone Control Menu */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Phone Control Menu</span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                सुरक्षित एवं अनुमति-आधारित नियंत्रण · हर बदलाव से पहले अनुमति आवश्यक है
              </p>
            </div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {onAndroid ? "Android Web" : "Web Console"}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {[
              {
                key: "wifi" as const,
                label: "Wi-Fi",
                active: phoneState.wifi,
                icon: Wifi,
              },
              {
                key: "bluetooth" as const,
                label: "Bluetooth",
                active: phoneState.bluetooth,
                icon: Bluetooth,
              },
              {
                key: "dnd" as const,
                label: "Do Not Disturb",
                active: phoneState.dnd,
                icon: BellOff,
              },
              {
                key: "flashlight" as const,
                label: "Flashlight",
                active: phoneState.flashlight,
                icon: Flashlight,
              },
              {
                key: "batterySaver" as const,
                label: "Battery Saver",
                active: phoneState.batterySaver,
                icon: BatteryCharging,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => requestToggle(item.key, item.label)}
                  className={`min-h-[68px] p-3 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between ${
                    item.active
                      ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-100"
                      : "border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/60"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Icon className="w-4 h-4" />
                    <span className="text-[11px] font-semibold tabular-nums">
                      {item.active ? "ON" : "OFF"}
                    </span>
                  </div>
                  <span className="text-xs font-medium truncate">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Sliders & Alarm */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-3">
              <Sun className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 w-20 shrink-0">
                Brightness
              </span>
              <input
                type="range"
                min={10}
                max={100}
                value={phoneState.brightness}
                onChange={(e) =>
                  onApplyPhoneState(
                    { brightness: Number(e.target.value) },
                    "Brightness",
                    `${e.target.value}%`
                  )
                }
                className="flex-1 accent-indigo-600 cursor-pointer"
              />
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 w-10 text-right">
                {phoneState.brightness}%
              </span>
            </div>

            <div className="flex items-center gap-3">
              <Volume2 className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 w-20 shrink-0">
                Volume
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={phoneState.volume}
                onChange={(e) =>
                  onApplyPhoneState(
                    { volume: Number(e.target.value) },
                    "Volume",
                    `${e.target.value}%`
                  )
                }
                className="flex-1 accent-indigo-600 cursor-pointer"
              />
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 w-10 text-right">
                {phoneState.volume}%
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <AlarmClock className="w-4 h-4 text-slate-500" />
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Alarm
                </span>
                <input
                  type="time"
                  value={alarmDraft}
                  onChange={(e) => setAlarmDraft(e.target.value)}
                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-100"
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  setPending({
                    kind: "alarm",
                    title: `${alarmDraft} के लिए अलार्म ${
                      phoneState.alarmEnabled ? "बदलें / बंद करें" : "सेट करें"
                    }?`,
                    description:
                      "आपकी अनुमति के बाद ही अलार्म समय सुरक्षित किया जाएगा।",
                    auditLabel: "Alarm",
                    auditDetail: alarmDraft,
                    onConfirm: () =>
                      onApplyPhoneState(
                        {
                          alarmTime: alarmDraft,
                          alarmEnabled: true,
                        },
                        "Alarm Set",
                        alarmDraft
                      ),
                  })
                }
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {phoneState.alarmEnabled
                  ? `Active · ${phoneState.alarmTime}`
                  : "Set Alarm"}
              </button>
            </div>
          </div>
        </section>

        {/* Android Apps Launcher */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>Android Apps Launcher</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              जहाँ अनुमति और तकनीकी सुविधा उपलब्ध हो, वहाँ Android Intent या सुरक्षित वेब लिंक से ऐप खोलें
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {ANDROID_APPS.map((app) => (
              <button
                key={app.id}
                type="button"
                onClick={() => requestAppOpen(app)}
                className="min-h-[56px] px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {app.name}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {app.hindiName} · {app.category}
                  </p>
                </div>
                <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Message & Notification Reader */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>Message & Notification Reader</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Naye messages ko {assistantName} easy Hinglish mein padh kar sunayega — lambe message ki pehle short summary dekar poochhega.
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {notifications.filter((n) => n.status === "unread").length} unread
          </span>
        </div>

        {/* Add / Simulate Incoming Notification */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <select
            value={notifApp}
            onChange={(e) => setNotifApp(e.target.value)}
            className="sm:col-span-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="WhatsApp">WhatsApp</option>
            <option value="SMS">SMS</option>
            <option value="Gmail">Gmail</option>
            <option value="Notification">Alert</option>
          </select>
          <input
            type="text"
            value={notifSender}
            onChange={(e) => setNotifSender(e.target.value)}
            placeholder="Sender name (e.g. Priya)"
            className="sm:col-span-3 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
          <input
            type="text"
            value={notifText}
            onChange={(e) => setNotifText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && notifSender.trim() && notifText.trim()) {
                onAddNotification(notifApp, notifSender.trim(), notifText.trim());
                setNotifSender("");
                setNotifText("");
              }
            }}
            placeholder="Message ya notification paste karein..."
            className="sm:col-span-5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
          <button
            type="button"
            disabled={!notifSender.trim() || !notifText.trim()}
            onClick={() => {
              onAddNotification(notifApp, notifSender.trim(), notifText.trim());
              setNotifSender("");
              setNotifText("");
            }}
            className="sm:col-span-2 min-h-[42px] px-3 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-40 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add</span>
          </button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {notifications.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Abhi koi naya message nahi hai. Upar koi bhi message add karke {assistantName} se padhwa sakte ho.
            </div>
          ) : (
            notifications.map((notif) => (
              <div
                key={notif.id}
                className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {notif.sender}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{notif.app}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {new Date(notif.receivedAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {notif.text.length > 140 ? "Long message" : "Short"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-300 line-clamp-2">
                    {notif.text}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onReadNotification(notif)}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-medium hover:bg-indigo-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <MessageSquareText className="w-3.5 h-3.5" />
                    <span>Padh Kar Sunao</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteNotification(notif.id)}
                    aria-label="Delete notification"
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Permission-Based Memory Vault */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Brain className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Permission-Based Memory Vault</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              आभा केवल आपकी स्पष्ट अनुमति से ही यहाँ बातें याद रखती है। आप कभी भी इन्हें बंद या डिलीट कर सकते हैं।
            </p>
          </div>
          {memories.length > 0 && (
            <button
              type="button"
              onClick={onClearMemories}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
            >
              Clear All Memories
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={newMemoryCat}
            onChange={(e) => setNewMemoryCat(e.target.value)}
            className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 shrink-0"
          >
            <option value="Preference">Preference</option>
            <option value="Profile">Profile</option>
            <option value="Study">Study</option>
            <option value="Work">Work</option>
            <option value="Reminder">Reminder</option>
          </select>
          <input
            type="text"
            value={newMemoryText}
            onChange={(e) => setNewMemoryText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSaveManualMemory();
            }}
            placeholder="उदाहरण: मुझे सरल हिंदी में उदाहरण के साथ समझना पसंद है..."
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
          <button
            type="button"
            onClick={handleSaveManualMemory}
            disabled={!newMemoryText.trim()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-40 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Save Memory</span>
          </button>
        </div>

        {memories.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            अभी कोई मेमोरी सेव नहीं है। जब आप चैट में आभा को कुछ याद रखने की अनुमति देंगे, वह यहाँ दिखाई देगा।
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {memories.map((mem) => (
              <div
                key={mem.id}
                className="px-4 py-3 flex items-center justify-between gap-3 bg-white dark:bg-slate-900"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {mem.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {new Date(mem.savedAt).toLocaleDateString()}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{mem.enabled ? "Active" : "Paused"}</span>
                  </div>
                  <p
                    className={`mt-0.5 text-sm ${
                      mem.enabled
                        ? "text-slate-900 dark:text-slate-100"
                        : "text-slate-400 line-through"
                    }`}
                  >
                    {mem.fact}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleMemory(mem.id)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {mem.enabled ? "Pause" : "Enable"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteMemory(mem.id)}
                    title="Delete memory"
                    className="p-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Transparent Permission Log */}
      {auditLogs.length > 0 && (
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Recent Permission History</span>
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {auditLogs.slice(0, 6).map((log) => (
              <div
                key={log.id}
                className="py-2 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {log.label}
                  </span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-slate-500 dark:text-slate-400 truncate">
                    {log.detail}
                  </span>
                </div>
                <span
                  className={`font-medium whitespace-nowrap shrink-0 ${
                    log.decision === "approved"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {log.decision === "approved" ? "Allowed" : "Cancelled"}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
