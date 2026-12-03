import { isAndroidBrowser, launchTargetSafely } from "./androidLauncher";

export interface ContactMatch {
  name: string;
  phoneNumber: string;
}

export interface AabhaNativeBridge {
  openApp?: (
    appName: string,
    query?: string
  ) => boolean | string | Promise<boolean | string>;
  makeCall?: (
    phoneNumber: string
  ) => boolean | string | Promise<boolean | string>;
  callContact?: (
    contactName: string
  ) =>
    | string
    | Record<string, unknown>
    | Promise<string | Record<string, unknown>>;
  searchContacts?: (
    contactName: string
  ) => string | ContactMatch[] | Promise<string | ContactMatch[]>;
  openWhatsApp?: (
    phoneNumber?: string,
    message?: string
  ) => boolean | string | Promise<boolean | string>;
  openUrl?: (url: string) => boolean | string | Promise<boolean | string>;
}

export interface BridgeActionResult {
  executed: boolean;
  platform: "android_native" | "android_web" | "web";
  method: string;
  detail: string;
  url?: string;
  phoneNumber?: string;
  contactName?: string;
  dialerOpened?: boolean;
  needsNativeBridge?: boolean;
  needsConfirmation?: boolean;
  notFound?: boolean;
  multipleMatches?: boolean;
  matches?: ContactMatch[];
}

export type SupportedBridgeToolName =
  | "openWhatsApp"
  | "openApp"
  | "openUrl"
  | "makeCall"
  | "callContact";

export function detectNativeBridge(): AabhaNativeBridge | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AabhaAndroidBridge?: AabhaNativeBridge;
    AndroidBridge?: AabhaNativeBridge;
    Android?: AabhaNativeBridge;
    Capacitor?: {
      Plugins?: {
        AabhaBridge?: AabhaNativeBridge;
      };
    };
  };

  return (
    win.AabhaAndroidBridge ||
    win.AndroidBridge ||
    win.Android ||
    win.Capacitor?.Plugins?.AabhaBridge ||
    null
  );
}

function parseBridgeOutcome(raw: unknown): {
  ok: boolean;
  data?: Record<string, unknown>;
} {
  if (typeof raw === "boolean") {
    return { ok: raw };
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        ok: parsed.executed !== false && parsed.ok !== false,
        data: parsed,
      };
    } catch {
      const lower = raw.toLowerCase();
      return {
        ok: !lower.includes("false") && !lower.includes("error") && !lower.includes("fail"),
      };
    }
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    return {
      ok: obj.executed !== false && obj.ok !== false,
      data: obj,
    };
  }
  return { ok: false };
}

export async function executeOpenWhatsApp(args: {
  phoneNumber?: string;
  message?: string;
}): Promise<BridgeActionResult> {
  const nativeBridge = detectNativeBridge();
  const cleanPhone = args.phoneNumber
    ? args.phoneNumber.replace(/[^\d]/g, "")
    : "";
  const message = args.message ? String(args.message) : "";

  if (nativeBridge?.openWhatsApp) {
    try {
      const raw = await nativeBridge.openWhatsApp(cleanPhone || undefined, message || undefined);
      const outcome = parseBridgeOutcome(raw);
      return {
        executed: outcome.ok,
        platform: "android_native",
        method: "native_openWhatsApp",
        detail: outcome.ok
          ? "WhatsApp opened via native Android bridge."
          : "Native Android bridge reported WhatsApp is not installed or could not open.",
      };
    } catch (err) {
      return {
        executed: false,
        platform: "android_native",
        method: "native_openWhatsApp",
        detail:
          err instanceof Error
            ? `Could not open WhatsApp: ${err.message}`
            : "Could not open WhatsApp via Android bridge.",
      };
    }
  }

  const android = isAndroidBrowser();
  const queryParams = new URLSearchParams();
  if (cleanPhone) queryParams.set("phone", cleanPhone);
  if (message) queryParams.set("text", message);
  const qs = queryParams.toString();

  const targetUrl = android
    ? `whatsapp://send${qs ? `?${qs}` : ""}`
    : cleanPhone
    ? `https://wa.me/${cleanPhone}${message ? `?text=${encodeURIComponent(message)}` : ""}`
    : `https://wa.me/${message ? `?text=${encodeURIComponent(message)}` : ""}`;

  const launched = launchTargetSafely(targetUrl);
  return {
    executed: launched.launched,
    platform: android ? "android_web" : "web",
    method: android ? "whatsapp_deep_link" : "wa_me_web_link",
    url: targetUrl,
    detail: launched.launched
      ? android
        ? "Triggered WhatsApp deep link. If WhatsApp is not installed, Android will not open it."
        : "Opened WhatsApp link in a new tab."
      : launched.note,
  };
}

export async function executeOpenUrl(args: {
  url: string;
}): Promise<BridgeActionResult> {
  let candidate = String(args.url || "").trim();
  if (candidate && !/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      executed: false,
      platform: "web",
      method: "openUrl",
      detail: `Invalid URL provided: "${args.url}".`,
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      executed: false,
      platform: "web",
      method: "openUrl",
      detail: `Blocked unsafe protocol "${parsed.protocol}". Only http and https links are allowed.`,
    };
  }

  const nativeBridge = detectNativeBridge();
  if (nativeBridge?.openUrl) {
    try {
      const outcome = parseBridgeOutcome(
        await nativeBridge.openUrl(parsed.toString())
      );
      return {
        executed: outcome.ok,
        platform: "android_native",
        method: "native_openUrl",
        url: parsed.toString(),
        detail: outcome.ok
          ? `Opened ${parsed.hostname} via native Android bridge.`
          : `Could not open ${parsed.toString()} on device.`,
      };
    } catch {
      // fall through to browser link
    }
  }

  const launched = launchTargetSafely(parsed.toString());
  return {
    executed: launched.launched,
    platform: isAndroidBrowser() ? "android_web" : "web",
    method: "https_link",
    url: parsed.toString(),
    detail: launched.launched
      ? `Opened ${parsed.toString()}.`
      : launched.note,
  };
}

export async function executeOpenApp(args: {
  appName: string;
  query?: string;
}): Promise<BridgeActionResult> {
  const rawName = String(args.appName || "").trim();
  const key = rawName.toLowerCase();
  const query = args.query ? String(args.query).trim() : "";

  if (!rawName) {
    return {
      executed: false,
      platform: "web",
      method: "openApp",
      detail: "No app name was specified.",
    };
  }

  if (key.includes("whatsapp")) {
    return executeOpenWhatsApp({ message: query || undefined });
  }

  const nativeBridge = detectNativeBridge();
  if (nativeBridge?.openApp) {
    try {
      const outcome = parseBridgeOutcome(
        await nativeBridge.openApp(rawName, query || undefined)
      );
      return {
        executed: outcome.ok,
        platform: "android_native",
        method: "native_openApp",
        detail: outcome.ok
          ? `Opened ${rawName} via native Android bridge.`
          : `${rawName} is not installed or could not be opened on this device.`,
      };
    } catch (err) {
      return {
        executed: false,
        platform: "android_native",
        method: "native_openApp",
        detail:
          err instanceof Error
            ? `Failed to open ${rawName}: ${err.message}`
            : `Failed to open ${rawName}.`,
      };
    }
  }

  const android = isAndroidBrowser();

  if (key.includes("youtube")) {
    const url = query
      ? `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
      : android
      ? "vnd.youtube://"
      : "https://www.youtube.com/";
    const res = launchTargetSafely(url);
    return {
      executed: res.launched,
      platform: android ? "android_web" : "web",
      method: android && !query ? "youtube_deep_link" : "https_link",
      url,
      detail: res.launched ? "Opened YouTube." : res.note,
    };
  }

  if (key.includes("instagram") || key === "insta") {
    const url = android
      ? "intent://instagram.com/#Intent;package=com.instagram.android;scheme=https;end"
      : "https://www.instagram.com/";
    const res = launchTargetSafely(url);
    return {
      executed: res.launched,
      platform: android ? "android_web" : "web",
      method: android ? "android_intent" : "https_link",
      url,
      detail: res.launched ? "Opened Instagram." : res.note,
    };
  }

  if (key.includes("maps") || key.includes("navigation")) {
    const q = encodeURIComponent(query || "India");
    const url = android ? `geo:0,0?q=${q}` : `https://maps.google.com/?q=${q}`;
    const res = launchTargetSafely(url);
    return {
      executed: res.launched,
      platform: android ? "android_web" : "web",
      method: android ? "geo_intent" : "https_link",
      url,
      detail: res.launched ? "Opened Google Maps." : res.note,
    };
  }

  if (key.includes("gmail") || key.includes("mail")) {
    const url = "https://mail.google.com/";
    const res = launchTargetSafely(url);
    return {
      executed: res.launched,
      platform: android ? "android_web" : "web",
      method: "https_link",
      url,
      detail: res.launched ? "Opened Gmail." : res.note,
    };
  }

  if (key.includes("spotify")) {
    const url = android ? "spotify:" : "https://open.spotify.com/";
    const res = launchTargetSafely(url);
    return {
      executed: res.launched,
      platform: android ? "android_web" : "web",
      method: android ? "spotify_deep_link" : "https_link",
      url,
      detail: res.launched ? "Opened Spotify." : res.note,
    };
  }

  if (key.includes("chrome")) {
    if (android) {
      const url =
        "intent://www.google.com#Intent;scheme=https;package=com.android.chrome;end";
      const res = launchTargetSafely(url);
      return {
        executed: res.launched,
        platform: "android_web",
        method: "android_chrome_intent",
        url,
        detail: res.launched
          ? "Triggered Chrome launch intent on Android."
          : res.note,
      };
    }
    return {
      executed: false,
      platform: "web",
      method: "unsupported_in_desktop_browser",
      needsNativeBridge: true,
      detail:
        "A normal desktop browser tab cannot launch Chrome externally as a native app. On Android or via the Android APK bridge, Chrome can be launched directly.",
    };
  }

  if (key.includes("dialer") || key === "phone") {
    const res = launchTargetSafely("tel:");
    return {
      executed: res.launched,
      platform: android ? "android_web" : "web",
      method: "tel_dialer",
      dialerOpened: res.launched,
      detail: res.launched ? "Opened phone dialer." : res.note,
    };
  }

  // System apps like Settings, Camera, Calculator, Clock cannot be reliably launched from a normal browser
  return {
    executed: false,
    platform: android ? "android_web" : "web",
    method: "requires_native_bridge",
    needsNativeBridge: true,
    detail: `Opening "${rawName}" directly requires the Android APK native bridge (AabhaAndroidBridge / Capacitor) because normal web browsers cannot control installed system apps.`,
  };
}

export async function executeMakeCall(args: {
  phoneNumber: string;
  confirmed?: boolean;
}): Promise<BridgeActionResult> {
  const cleaned = String(args.phoneNumber || "").replace(/[^\d+]/g, "");
  const digitCount = cleaned.replace(/\D/g, "").length;

  if (!cleaned || digitCount < 3) {
    return {
      executed: false,
      platform: isAndroidBrowser() ? "android_web" : "web",
      method: "makeCall",
      detail: "No valid phone number was provided. I will never guess a phone number.",
    };
  }

  const nativeBridge = detectNativeBridge();
  if (nativeBridge?.makeCall) {
    if (!args.confirmed) {
      return {
        executed: false,
        platform: "android_native",
        method: "call_confirmation_required",
        needsConfirmation: true,
        phoneNumber: cleaned,
        detail: `Ready to call ${cleaned}. Please confirm on screen before placing the call.`,
      };
    }

    try {
      const outcome = parseBridgeOutcome(await nativeBridge.makeCall(cleaned));
      return {
        executed: outcome.ok,
        platform: "android_native",
        method: "native_makeCall",
        phoneNumber: cleaned,
        detail: outcome.ok
          ? `Call initiated to ${cleaned} via Android bridge.`
          : `Could not initiate direct call to ${cleaned}; opening dialer instead.`,
      };
    } catch {
      // fallback to pre-filled dialer
    }
  }

  // Browser fallback: opens OS pre-filled dialer without falsely claiming connected call
  const telUrl = `tel:${cleaned}`;
  const launched = launchTargetSafely(telUrl);
  return {
    executed: launched.launched,
    platform: isAndroidBrowser() ? "android_web" : "web",
    method: "tel_dialer_prefill",
    url: telUrl,
    phoneNumber: cleaned,
    dialerOpened: launched.launched,
    detail: launched.launched
      ? `Opened the phone dialer pre-filled with ${cleaned} (browser cannot auto-dial directly without OS confirmation).`
      : launched.note,
  };
}

export async function executeCallContact(args: {
  contactName: string;
  confirmed?: boolean;
}): Promise<BridgeActionResult> {
  const contactName = String(args.contactName || "").trim();
  if (!contactName) {
    return {
      executed: false,
      platform: isAndroidBrowser() ? "android_web" : "web",
      method: "callContact",
      detail: "No contact name was provided.",
    };
  }

  const nativeBridge = detectNativeBridge();
  if (!nativeBridge || (!nativeBridge.searchContacts && !nativeBridge.callContact)) {
    return {
      executed: false,
      platform: isAndroidBrowser() ? "android_web" : "web",
      method: "contacts_bridge_unavailable",
      needsNativeBridge: true,
      contactName,
      detail: `Normal web browsers cannot access device Contacts for privacy/security. Calling "${contactName}" by name requires the Android APK native bridge with Contacts permission. Please tell me the phone number if you want me to open the dialer.`,
    };
  }

  if (nativeBridge.searchContacts) {
    try {
      const rawMatches = await nativeBridge.searchContacts(contactName);
      const matches: ContactMatch[] =
        typeof rawMatches === "string"
          ? (JSON.parse(rawMatches) as ContactMatch[])
          : Array.isArray(rawMatches)
          ? rawMatches
          : [];

      if (matches.length === 0) {
        return {
          executed: false,
          platform: "android_native",
          method: "native_searchContacts",
          notFound: true,
          contactName,
          detail: `No contact matching "${contactName}" was found in your phone contacts.`,
        };
      }

      if (matches.length > 1) {
        return {
          executed: false,
          platform: "android_native",
          method: "native_searchContacts",
          multipleMatches: true,
          matches,
          contactName,
          detail: `Found ${matches.length} contacts matching "${contactName}": ${matches
            .map((m) => `${m.name} (${m.phoneNumber})`)
            .join(", ")}. Ask the user which one they want to call.`,
        };
      }

      const match = matches[0];
      if (!args.confirmed) {
        return {
          executed: false,
          platform: "android_native",
          method: "call_confirmation_required",
          needsConfirmation: true,
          contactName: match.name,
          phoneNumber: match.phoneNumber,
          detail: `Found ${match.name} (${match.phoneNumber}). Confirmation prompt shown to user before placing the call.`,
        };
      }

      return executeMakeCall({
        phoneNumber: match.phoneNumber,
        confirmed: true,
      });
    } catch (err) {
      return {
        executed: false,
        platform: "android_native",
        method: "native_searchContacts",
        contactName,
        detail:
          err instanceof Error
            ? `Failed to search contacts: ${err.message}`
            : `Failed to search contacts for "${contactName}".`,
      };
    }
  }

  // Native bridge provides direct callContact
  if (!nativeBridge.callContact) {
    return {
      executed: false,
      platform: "android_native",
      method: "callContact",
      needsNativeBridge: true,
      contactName,
      detail: "Native Contacts helper not available.",
    };
  }

  try {
    const raw = await nativeBridge.callContact(contactName);
    const parsed = parseBridgeOutcome(raw);
    const data = parsed.data || {};
    if (Array.isArray(data.matches) && data.matches.length > 1) {
      return {
        executed: false,
        platform: "android_native",
        method: "native_callContact",
        multipleMatches: true,
        matches: data.matches as ContactMatch[],
        contactName,
        detail: `Found multiple contacts matching "${contactName}". Please clarify which contact to call.`,
      };
    }
    if (data.notFound) {
      return {
        executed: false,
        platform: "android_native",
        method: "native_callContact",
        notFound: true,
        contactName,
        detail: `Contact "${contactName}" was not found.`,
      };
    }
    return {
      executed: parsed.ok,
      platform: "android_native",
      method: "native_callContact",
      contactName,
      phoneNumber: data.phoneNumber ? String(data.phoneNumber) : undefined,
      detail: parsed.ok
        ? `Initiated call to ${contactName}.`
        : String(data.detail || `Could not call ${contactName}.`),
    };
  } catch (err) {
    return {
      executed: false,
      platform: "android_native",
      method: "native_callContact",
      contactName,
      detail:
        err instanceof Error
          ? `Contact call error: ${err.message}`
          : `Could not call ${contactName}.`,
    };
  }
}

export async function dispatchSafeBridgeTool(
  toolName: string,
  args: Record<string, unknown>
): Promise<BridgeActionResult> {
  switch (toolName as SupportedBridgeToolName) {
    case "openWhatsApp":
      return executeOpenWhatsApp({
        phoneNumber: args.phoneNumber ? String(args.phoneNumber) : undefined,
        message: args.message ? String(args.message) : undefined,
      });
    case "openApp":
      return executeOpenApp({
        appName: String(args.appName || ""),
        query: args.query ? String(args.query) : undefined,
      });
    case "openUrl":
      return executeOpenUrl({
        url: String(args.url || ""),
      });
    case "makeCall":
      return executeMakeCall({
        phoneNumber: String(args.phoneNumber || ""),
        confirmed: Boolean(args.confirmed),
      });
    case "callContact":
      return executeCallContact({
        contactName: String(args.contactName || ""),
        confirmed: Boolean(args.confirmed),
      });
    default:
      return {
        executed: false,
        platform: "web",
        method: "unknown_tool",
        detail: `Blocked unsupported tool "${toolName}". Only predefined safe bridge actions are permitted.`,
      };
  }
}
