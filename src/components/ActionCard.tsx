import { useState } from "react";
import {
  BookmarkCheck,
  Check,
  Copy,
  Download,
  ExternalLink,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import type { ClientAction } from "../types/aabha";
import type { BridgeActionResult } from "../utils/androidActionBridge";
import {
  downloadSvgAsPng,
  downloadSvgFile,
  sanitizeSvgMarkup,
} from "../utils/svgSafety";

interface ActionCardProps {
  action: ClientAction;
  onApproveMemory: (actionId: string, fact: string, category: string) => void;
  onDenyAction: (actionId: string) => void;
  onApprovePhoneAction: (
    actionId: string,
    payload: Record<string, unknown>
  ) => void;
  onApproveOpenApp: (
    actionId: string,
    payload: Record<string, unknown>
  ) => void;
  onConfirmBridgeCall?: (actionId: string, phoneNumber: string) => void;
  onOpenNotesTab: () => void;
}

export function ActionCard({
  action,
  onApproveMemory,
  onDenyAction,
  onApprovePhoneAction,
  onApproveOpenApp,
  onConfirmBridgeCall,
  onOpenNotesTab,
}: ActionCardProps) {
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  if (action.type === "propose_memory") {
    const fact = String(action.data.fact || "");
    const category = String(action.data.category || "Preference");
    const reason = String(action.data.reason || "");
    const status = action.status || "pending";

    return (
      <div className="mt-3 rounded-xl border border-amber-300/70 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/25 p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-amber-900 dark:text-amber-300">
              Memory Permission · {category}
            </p>
            <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
              “{fact}”
            </p>
            {reason && (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {reason}
              </p>
            )}
          </div>
          <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        </div>

        {status === "pending" ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onApproveMemory(action.id, fact, category)}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>हाँ, याद रखें (Allow)</span>
            </button>
            <button
              type="button"
              onClick={() => onDenyAction(action.id)}
              className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <X className="w-3.5 h-3.5" />
              <span>नहीं (Deny)</span>
            </button>
          </div>
        ) : (
          <p className="mt-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            {status === "approved"
              ? "✓ आपकी अनुमति से Memory में सेव किया गया।"
              : "✕ आपकी गोपनीयता के अनुसार इसे सेव नहीं किया गया।"}
          </p>
        )}
      </div>
    );
  }

  if (action.type === "save_note") {
    const title = String(action.data.title || "Untitled Note");
    const category = String(action.data.category || "Personal");
    return (
      <div className="mt-3 rounded-xl border border-emerald-300/70 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BookmarkCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs text-emerald-800 dark:text-emerald-300">
              Saved to Notes · {category}
            </p>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
              {title}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenNotesTab}
          className="min-h-[40px] px-3.5 py-2 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-900 dark:text-emerald-200 text-xs font-medium hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Open Notes
        </button>
      </div>
    );
  }

  if (action.type === "phone_action") {
    const actionLabel = String(action.data.actionLabel || "Phone Control");
    const value = action.data.value ? String(action.data.value) : "";
    const automationCommand = action.data.automationCommand
      ? String(action.data.automationCommand)
      : "";
    const reason = String(action.data.reason || "");
    const status = action.status || "pending";

    return (
      <div className="mt-3 rounded-xl border border-indigo-300/70 dark:border-indigo-700/70 bg-indigo-50/70 dark:bg-indigo-950/25 p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-indigo-800 dark:text-indigo-300">
              Phone Action · Permission Required
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {actionLabel}
              {value ? ` · ${value}` : ""}
            </p>
            {automationCommand && (
              <p className="mt-1 font-mono text-[11px] text-indigo-900/80 dark:text-indigo-200/80">
                {automationCommand}
              </p>
            )}
            {reason && (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {reason}
              </p>
            )}
          </div>
          <Smartphone className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0 mt-0.5" />
        </div>

        {status === "pending" ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onApprovePhoneAction(action.id, action.data)}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-indigo-700 text-white text-xs font-medium hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Haan, Kar Do (Allow)</span>
            </button>
            <button
              type="button"
              onClick={() => onDenyAction(action.id)}
              className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          </div>
        ) : (
          <p className="mt-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            {status === "approved"
              ? "✓ Done! Tumhari permission se phone control update kar diya gaya."
              : "✕ Cancelled — koi change nahi kiya gaya."}
          </p>
        )}
      </div>
    );
  }

  if (action.type === "open_app") {
    const appName = String(action.data.appName || "App");
    const operation =
      String(action.data.operation || "open").toLowerCase() === "close"
        ? "close"
        : "open";
    const query = action.data.query ? String(action.data.query) : "";
    const automationCommand = action.data.automationCommand
      ? String(action.data.automationCommand)
      : "";
    const reason = String(action.data.reason || "");
    const status = action.status || "pending";

    return (
      <div className="mt-3 rounded-xl border border-indigo-300/70 dark:border-indigo-700/70 bg-indigo-50/70 dark:bg-indigo-950/25 p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-indigo-800 dark:text-indigo-300">
              {operation === "close"
                ? "App Close · System Step"
                : "Android App Launch · Permission"}
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {operation === "close" ? `Close ${appName}` : `Open ${appName}`}
              {query ? ` · “${query}”` : ""}
            </p>
            {automationCommand && (
              <p className="mt-1 font-mono text-[11px] text-indigo-900/80 dark:text-indigo-200/80">
                {automationCommand}
              </p>
            )}
            {reason && (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {reason}
              </p>
            )}
          </div>
          <ExternalLink className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0 mt-0.5" />
        </div>

        {operation === "close" ? (
          <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-300">
            Web browser se doosra app seedha band nahi hota — Android par iske liye Accessibility / Automation permission chahiye ya Recent Apps se swipe karke band karo.
          </p>
        ) : status === "pending" ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onApproveOpenApp(action.id, action.data)}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-indigo-700 text-white text-xs font-medium hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Haan, Kholo (Allow & Open)</span>
            </button>
            <button
              type="button"
              onClick={() => onDenyAction(action.id)}
              className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <p className="mt-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            {status === "approved"
              ? `✓ ${appName} open karne ka command bhej diya gaya.`
              : `✕ ${appName} open karna cancel kiya gaya.`}
          </p>
        )}
      </div>
    );
  }

  if (action.type === "bridge_action") {
    const toolName = String(action.data.toolName || "action");
    const args = (action.data.args || {}) as Record<string, unknown>;
    const result = action.data.result as BridgeActionResult | undefined;
    const status = action.status || "pending";

    const label =
      toolName === "openWhatsApp"
        ? "Open WhatsApp"
        : toolName === "openApp"
        ? `Open ${String(args.appName || "App")}`
        : toolName === "openUrl"
        ? `Open ${String(args.url || "URL")}`
        : toolName === "makeCall"
        ? `Call ${String(args.phoneNumber || "")}`
        : toolName === "callContact"
        ? `Call ${String(args.contactName || "Contact")}`
        : toolName;

    return (
      <div
        className={`mt-3 rounded-xl border p-3.5 ${
          result?.executed
            ? "border-emerald-300/70 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/25"
            : "border-amber-300/70 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/25"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Action Bridge · {result?.platform || "web"}
            </p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {label}
            </p>
            {result?.detail && (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {result.detail}
              </p>
            )}
          </div>
          {toolName === "makeCall" || toolName === "callContact" ? (
            <Phone className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0 mt-0.5" />
          ) : (
            <ExternalLink className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0 mt-0.5" />
          )}
        </div>

        {result?.needsConfirmation &&
          result.phoneNumber &&
          status === "pending" &&
          onConfirmBridgeCall && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onConfirmBridgeCall(action.id, result.phoneNumber!)
                }
                className="min-h-[40px] px-4 py-2 rounded-lg bg-indigo-700 text-white text-xs font-medium hover:bg-indigo-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Confirm Call {result.phoneNumber}</span>
              </button>
              <button
                type="button"
                onClick={() => onDenyAction(action.id)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

        {result?.multipleMatches &&
          result.matches &&
          result.matches.length > 0 &&
          onConfirmBridgeCall && (
            <div className="mt-3 flex flex-wrap gap-2">
              {result.matches.map((m) => (
                <button
                  key={`${m.name}_${m.phoneNumber}`}
                  type="button"
                  onClick={() => onConfirmBridgeCall(action.id, m.phoneNumber)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-medium text-indigo-900 dark:text-indigo-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Phone className="w-3 h-3" />
                  <span>
                    {m.name} ({m.phoneNumber})
                  </span>
                </button>
              ))}
            </div>
          )}

        {result?.url && (
          <div className="mt-2.5">
            <a
              href={result.url}
              target={result.url.startsWith("http") ? "_blank" : undefined}
              rel={
                result.url.startsWith("http")
                  ? "noopener noreferrer"
                  : undefined
              }
              className="text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Open link manually if blocked</span>
            </a>
          </div>
        )}
      </div>
    );
  }

  if (action.type === "svg_artwork") {
    const title = String(action.data.title || "AABHA Visual");
    const promptSummary = String(action.data.promptSummary || "");
    const bilingualPrompt = String(action.data.bilingualPrompt || "");
    const safeSvg = sanitizeSvgMarkup(String(action.data.svgCode || ""));

    const handleCopyPrompt = () => {
      navigator.clipboard.writeText(bilingualPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    };

    return (
      <div className="mt-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
              {title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => downloadSvgFile(safeSvg, title)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              <span>SVG</span>
            </button>
            <button
              type="button"
              onClick={() => downloadSvgAsPng(safeSvg, title)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PNG</span>
            </button>
          </div>
        </div>

        {safeSvg && (
          <div
            className="p-4 bg-slate-50 dark:bg-slate-950 flex items-center justify-center [&>svg]:w-full [&>svg]:max-w-[460px] [&>svg]:h-auto [&>svg]:rounded-lg [&>svg]:shadow-sm"
            dangerouslySetInnerHTML={{ __html: safeSvg }}
          />
        )}

        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
          {promptSummary && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {promptSummary}
            </p>
          )}
          {bilingualPrompt && (
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-2.5">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Ready-to-use AI Image Prompt
                </span>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedPrompt ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy Prompt</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                {bilingualPrompt}
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return null;
}
