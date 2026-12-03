export interface AndroidAppTarget {
  id: string;
  name: string;
  hindiName: string;
  category: string;
  androidScheme: string;
  webFallbackUrl: string;
  description: string;
}

export const ANDROID_APPS: AndroidAppTarget[] = [
  {
    id: "whatsapp",
    name: "WhatsApp",
    hindiName: "व्हाट्सऐप",
    category: "Messaging",
    androidScheme: "whatsapp://send",
    webFallbackUrl: "https://web.whatsapp.com/",
    description: "Open WhatsApp messaging (deep link on Android / Web WhatsApp on desktop).",
  },
  {
    id: "youtube",
    name: "YouTube",
    hindiName: "यूट्यूब",
    category: "Media & Study",
    androidScheme: "vnd.youtube://",
    webFallbackUrl: "https://www.youtube.com/",
    description: "Launch YouTube videos or educational lectures.",
  },
  {
    id: "maps",
    name: "Google Maps",
    hindiName: "गूगल मैप्स",
    category: "Navigation",
    androidScheme: "geo:0,0?q=",
    webFallbackUrl: "https://maps.google.com/",
    description: "Open directions and nearby places in Maps.",
  },
  {
    id: "gmail",
    name: "Gmail",
    hindiName: "जीमेल",
    category: "Email",
    androidScheme: "mailto:",
    webFallbackUrl: "https://mail.google.com/",
    description: "Compose or check emails via default mail handler / Gmail.",
  },
  {
    id: "dialer",
    name: "Phone Dialer",
    hindiName: "फ़ोन डायलर",
    category: "Communication",
    androidScheme: "tel:",
    webFallbackUrl: "tel:",
    description: "Open device dialer (requires OS calling capability).",
  },
  {
    id: "spotify",
    name: "Spotify",
    hindiName: "स्पॉटीफ़ाई",
    category: "Audio",
    androidScheme: "spotify:",
    webFallbackUrl: "https://open.spotify.com/",
    description: "Open Spotify music and podcasts.",
  },
  {
    id: "camera",
    name: "Camera",
    hindiName: "कैमरा",
    category: "Device Utility",
    androidScheme: "intent:#Intent;action=android.media.action.IMAGE_CAPTURE;end",
    webFallbackUrl: "",
    description: "Requests Android Camera intent where supported by device.",
  },
  {
    id: "settings",
    name: "Device Settings",
    hindiName: "फ़ोन सेटिंग्स",
    category: "System",
    androidScheme: "intent:#Intent;action=android.settings.SETTINGS;end",
    webFallbackUrl: "",
    description: "Requests Android System Settings intent on compatible devices.",
  },
];

export function isAndroidBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /android/i.test(navigator.userAgent);
}

export function resolveAppLaunchTarget(
  packageOrScheme: string,
  query?: string
): { app: AndroidAppTarget; targetUrl: string | null; isNativeOnly: boolean } {
  const key = packageOrScheme.toLowerCase().trim();
  const matched =
    ANDROID_APPS.find(
      (a) =>
        a.id === key ||
        a.name.toLowerCase().includes(key) ||
        key.includes(a.id)
    ) ?? {
      id: key,
      name: packageOrScheme,
      hindiName: packageOrScheme,
      category: "App",
      androidScheme: `${key}://`,
      webFallbackUrl: `https://www.google.com/search?q=${encodeURIComponent(
        packageOrScheme + (query ? ` ${query}` : "")
      )}`,
      description: "Launch requested application link.",
    };

  const android = isAndroidBrowser();

  if (matched.id === "maps") {
    const q = encodeURIComponent(query || "India");
    return {
      app: matched,
      targetUrl: android ? `geo:0,0?q=${q}` : `https://maps.google.com/?q=${q}`,
      isNativeOnly: false,
    };
  }

  if (matched.id === "youtube") {
    const q = query ? `results?search_query=${encodeURIComponent(query)}` : "";
    return {
      app: matched,
      targetUrl: android && !query ? matched.androidScheme : `https://www.youtube.com/${q}`,
      isNativeOnly: false,
    };
  }

  if (matched.id === "whatsapp") {
    const q = query ? `?text=${encodeURIComponent(query)}` : "";
    return {
      app: matched,
      targetUrl: android ? `whatsapp://send${q}` : `https://wa.me/${q}`,
      isNativeOnly: false,
    };
  }

  if (matched.id === "dialer") {
    const num = (query || "").replace(/[^\d+]/g, "");
    return {
      app: matched,
      targetUrl: `tel:${num}`,
      isNativeOnly: false,
    };
  }

  if (matched.id === "camera" || matched.id === "settings") {
    return {
      app: matched,
      targetUrl: android ? matched.androidScheme : null,
      isNativeOnly: !android,
    };
  }

  return {
    app: matched,
    targetUrl: android
      ? matched.androidScheme
      : matched.webFallbackUrl || null,
    isNativeOnly: !android && !matched.webFallbackUrl,
  };
}

export function launchTargetSafely(url: string): { launched: boolean; note: string } {
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    if (url.startsWith("http")) {
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
    }
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return {
      launched: true,
      note: "Launch signal sent with your permission.",
    };
  } catch {
    return {
      launched: false,
      note: "Browser blocked automatic launch; please open manually on your device.",
    };
  }
}
