import "dotenv/config";
import express, { type Request, type Response } from "express";
import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer, type WebSocket } from "ws";
import {
  GoogleGenAI,
  Modality,
  Type,
  type Content,
  type FunctionDeclaration,
  type LiveServerMessage,
} from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error(
      "GEMINI_API_KEY is not configured. Please check the Settings > Secrets panel."
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      timeout: 25_000,
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

const modelCooldownUntil = new Map<string, number>();

function isModelInCooldown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  return typeof until === "number" && Date.now() < until;
}

function markModelCooldown(model: string, ms = 180_000) {
  modelCooldownUntil.set(model, Date.now() + ms);
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("429") ||
    msg.includes("503") ||
    msg.includes("504") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("DEADLINE_EXCEEDED") ||
    lower.includes("high demand") ||
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("timeout") ||
    lower.includes("aborted")
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withBackoff<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isRateLimitError(err) || i === retries) {
        throw err;
      }
      await sleep(700 * Math.pow(2, i));
    }
  }
  throw lastErr;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  console.error("[AABHA Gemini Error]", msg);
  if (
    msg.includes("GEMINI_API_KEY") ||
    msg.includes("API_KEY_INVALID") ||
    msg.includes("PERMISSION_DENIED") ||
    msg.includes("403")
  ) {
    return {
      status: 403,
      message:
        "Gemini API key missing or invalid. Please check your API key in Settings > Secrets.",
    };
  }
  if (msg.includes("503") || msg.includes("UNAVAILABLE")) {
    return {
      status: 503,
      message:
        "AI service is currently experiencing high demand (503). Please try again in a few seconds.",
    };
  }
  if (isRateLimitError(err)) {
    return {
      status: 429,
      message:
        "API quota/rate limit reached (429). Please wait a few seconds and try again, or select a higher-quota key in Settings > Secrets.",
    };
  }
  if (msg.includes("NOT_FOUND") || msg.includes("404")) {
    return {
      status: 404,
      message: `Requested Gemini model was not found: ${msg}`,
    };
  }
  return {
    status: 500,
    message: msg || "An unexpected server error occurred.",
  };
}

// Weather code mapping (WMO Weather interpretation codes)
function describeWeatherCode(code: number): { en: string; hi: string } {
  if (code === 0) return { en: "Clear sky", hi: "साफ़ आसमान" };
  if (code <= 3) return { en: "Partly cloudy", hi: "आंशिक बादल" };
  if (code <= 48) return { en: "Foggy", hi: "कोहरा / धुंध" };
  if (code <= 57) return { en: "Drizzle", hi: "हल्की बूंदाबांदी" };
  if (code <= 67) return { en: "Rain", hi: "बारिश" };
  if (code <= 77) return { en: "Snowfall", hi: "बर्फबारी" };
  if (code <= 82) return { en: "Rain showers", hi: "तेज़ बारिश की बौछारें" };
  if (code <= 99) return { en: "Thunderstorm", hi: "गरज के साथ आंधी-बारिश" };
  return { en: "Variable weather", hi: "बदलता मौसम" };
}

async function fetchLiveWeather(locationQuery: string) {
  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    locationQuery
  )}&count=1&language=en&format=json`;
  const geoRes = await fetch(geoUrl);
  if (!geoRes.ok) {
    throw new Error("Could not reach geocoding service.");
  }
  const geoData = (await geoRes.json()) as {
    results?: Array<{
      name: string;
      country: string;
      admin1?: string;
      latitude: number;
      longitude: number;
      timezone: string;
    }>;
  };
  const place = geoData.results?.[0];
  if (!place) {
    return {
      found: false,
      error: `Location "${locationQuery}" could not be found.`,
    };
  }

  const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=${encodeURIComponent(
    place.timezone || "auto"
  )}&forecast_days=3`;
  const wxRes = await fetch(wxUrl);
  if (!wxRes.ok) {
    throw new Error("Could not reach weather forecast service.");
  }
  const wxData = (await wxRes.json()) as {
    current?: {
      temperature_2m: number;
      relative_humidity_2m: number;
      apparent_temperature: number;
      weather_code: number;
      wind_speed_10m: number;
      time: string;
    };
    daily?: {
      time: string[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      weather_code: number[];
    };
  };

  const current = wxData.current;
  const desc = describeWeatherCode(current?.weather_code ?? 0);

  return {
    found: true,
    city: place.name,
    region: place.admin1 || "",
    country: place.country,
    timezone: place.timezone,
    temperatureC: current?.temperature_2m,
    feelsLikeC: current?.apparent_temperature,
    humidityPercent: current?.relative_humidity_2m,
    windSpeedKmh: current?.wind_speed_10m,
    conditionEn: desc.en,
    conditionHi: desc.hi,
    forecast3Days: (wxData.daily?.time ?? []).map((date, idx) => ({
      date,
      maxC: wxData.daily?.temperature_2m_max?.[idx],
      minC: wxData.daily?.temperature_2m_min?.[idx],
      condition: describeWeatherCode(wxData.daily?.weather_code?.[idx] ?? 0),
    })),
  };
}

function getCurrentDateTimeInfo(timezone?: string) {
  const tz = timezone || "Asia/Kolkata";
  const now = new Date();
  let formattedEn = "";
  let formattedHi = "";
  try {
    formattedEn = new Intl.DateTimeFormat("en-IN", {
      timeZone: tz,
      dateStyle: "full",
      timeStyle: "medium",
    }).format(now);
    formattedHi = new Intl.DateTimeFormat("hi-IN", {
      timeZone: tz,
      dateStyle: "full",
      timeStyle: "medium",
    }).format(now);
  } catch {
    formattedEn = now.toUTCString();
    formattedHi = now.toUTCString();
  }
  return {
    iso: now.toISOString(),
    timezone: tz,
    formattedEn,
    formattedHi,
  };
}

// Tool Declarations for AABHA AI
const aabhaTools: FunctionDeclaration[] = [
  {
    name: "getWeather",
    description:
      "Get real-time live weather, temperature, humidity, wind, and 3-day forecast for any city or location.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        location: {
          type: Type.STRING,
          description:
            "City name, e.g., Delhi, Mumbai, Jaipur, Lucknow, London, New York.",
        },
      },
      required: ["location"],
    },
  },
  {
    name: "getCurrentDateTime",
    description:
      "Get the real current date, day of week, and live clock time for a timezone (defaults to Asia/Kolkata for India).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        timezone: {
          type: Type.STRING,
          description: "IANA timezone string such as Asia/Kolkata or UTC.",
        },
      },
    },
  },
  {
    name: "proposeMemory",
    description:
      "Ask the user for explicit permission before saving a helpful personal fact, preference, goal, or reminder into long-term memory. NEVER assume permission; always call this tool so the user can approve or deny.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fact: {
          type: Type.STRING,
          description: "Concise fact to remember (e.g., 'User is preparing for JEE 2027').",
        },
        category: {
          type: Type.STRING,
          description: "One of: Profile, Study, Preference, Reminder, Work.",
        },
        reason: {
          type: Type.STRING,
          description: "Polite short reason why remembering this helps the user.",
        },
      },
      required: ["fact", "category", "reason"],
    },
  },
  {
    name: "saveNote",
    description:
      "Save structured notes, essays, study summaries, letters, or code snippets to the user's Notes & Writing workspace when requested.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: "Short clear title for the note.",
        },
        content: {
          type: Type.STRING,
          description: "Full markdown text content of the note.",
        },
        category: {
          type: Type.STRING,
          description: "One of: Study, Writing, Code, Personal.",
        },
      },
      required: ["title", "content", "category"],
    },
  },
  {
    name: "requestPhoneAction",
    description:
      "Request explicit user permission before performing any sensitive phone control action (e.g., Wi-Fi, Bluetooth, DND, Flashlight, Brightness, Volume, Alarm, Battery Saver, Phone Call, SMS).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        actionId: {
          type: Type.STRING,
          description:
            "One of: wifi, bluetooth, dnd, flashlight, brightness, volume, alarm, battery_saver, call, message.",
        },
        actionLabel: {
          type: Type.STRING,
          description: "Clear human-readable label of the requested action.",
        },
        value: {
          type: Type.STRING,
          description:
            "Target state or parameter (e.g. 'ON', 'OFF', '70%', '6:30 AM', or phone number/contact).",
        },
        automationCommand: {
          type: Type.STRING,
          description:
            "Short structured command string for automation tools, e.g. 'ACTION: SET_ALARM | TIME: 06:30' or 'ACTION: TOGGLE_WIFI | STATE: ON'.",
        },
        reason: {
          type: Type.STRING,
          description: "Short casual Hinglish explanation asking permission or telling the exact step.",
        },
      },
      required: ["actionId", "actionLabel", "reason"],
    },
  },
  {
    name: "requestOpenAndroidApp",
    description:
      "Request explicit user permission to open or close an Android app or deep link (WhatsApp, YouTube, Google Maps, Camera, Calculator, Settings, Clock, Dialer, Gmail, Spotify).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: {
          type: Type.STRING,
          description: "Name of the app, e.g., WhatsApp, YouTube, Maps, Camera.",
        },
        operation: {
          type: Type.STRING,
          description: "Either 'open' or 'close'. Defaults to 'open'.",
        },
        packageOrScheme: {
          type: Type.STRING,
          description:
            "Deep link scheme or app key (whatsapp, youtube, maps, camera, calculator, settings, clock, dialer, gmail, spotify).",
        },
        query: {
          type: Type.STRING,
          description: "Optional search query, destination, or message context.",
        },
        automationCommand: {
          type: Type.STRING,
          description:
            "Short structured command string for automation tools, e.g. 'ACTION: OPEN_APP | APP: WhatsApp' or 'ACTION: CLOSE_APP | APP: YouTube'.",
        },
        reason: {
          type: Type.STRING,
          description: "Short casual Hinglish permission request or step guidance.",
        },
      },
      required: ["appName", "packageOrScheme", "reason"],
    },
  },
  {
    name: "generateSvgArtwork",
    description:
      "Generate a clean downloadable SVG illustration, study diagram, poster, or greeting card directly inside the chat along with a rich bilingual AI image generation prompt.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: "Title of the artwork or diagram.",
        },
        bilingualPrompt: {
          type: Type.STRING,
          description:
            "Detailed, copy-ready AI image prompt (style, lighting, subject, composition) in English.",
        },
        promptSummary: {
          type: Type.STRING,
          description: "Short explanation in the user's language (Hindi/English).",
        },
        svgCode: {
          type: Type.STRING,
          description:
            "Complete, valid standalone <svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 600 400'>...</svg> markup with tasteful layered shapes, gradients, and crisp labels. No external images or scripts.",
        },
      },
      required: ["title", "bilingualPrompt", "promptSummary", "svgCode"],
    },
  },
  {
    name: "openWhatsApp",
    description:
      "Open WhatsApp right away when the user says things like 'Open WhatsApp', 'WhatsApp kholo', 'WhatsApp open karo', 'Open my WhatsApp', or 'WhatsApp chalao'. Optionally pre-fill a recipient phone number or message text.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        phoneNumber: {
          type: Type.STRING,
          description: "Optional phone number with country code if user specified one.",
        },
        message: {
          type: Type.STRING,
          description: "Optional message text to pre-fill in WhatsApp.",
        },
      },
    },
  },
  {
    name: "openApp",
    description:
      "Open an installed app or supported platform web/deep-link target (e.g., WhatsApp, YouTube, Instagram, Chrome, Settings, Google Maps, Camera, Gmail, Spotify, Calculator, Clock, Dialer). Call this immediately whenever the user asks to open an app.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: {
          type: Type.STRING,
          description: "Name of the app to open, e.g., YouTube, Instagram, Chrome, Settings, WhatsApp, Maps, Spotify.",
        },
        query: {
          type: Type.STRING,
          description: "Optional search query or destination inside the app.",
        },
      },
      required: ["appName"],
    },
  },
  {
    name: "openUrl",
    description:
      "Open a specific safe https:// or http:// web URL requested by the user.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: {
          type: Type.STRING,
          description: "Full HTTPS or HTTP URL to open.",
        },
      },
      required: ["url"],
    },
  },
  {
    name: "makeCall",
    description:
      "Initiate a phone call or open the pre-filled phone dialer to a specific spoken phone number (e.g., 'Call 9876543210'). Never guess a phone number.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        phoneNumber: {
          type: Type.STRING,
          description: "Exact digits / phone number provided by the user (with + country code if given).",
        },
        confirmed: {
          type: Type.BOOLEAN,
          description: "True only if the user already explicitly confirmed making this call.",
        },
      },
      required: ["phoneNumber"],
    },
  },
  {
    name: "callContact",
    description:
      "Search device contacts by name (e.g., 'Call Mom', 'Mummy ko call karo', 'Call Rahul', 'Papa ko phone lagao') and initiate a call when an exact single match is found via the Android native bridge. Never guess a phone number if unavailable.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactName: {
          type: Type.STRING,
          description: "Contact name to look up, e.g., Mom, Mummy, Rahul, Dad.",
        },
        confirmed: {
          type: Type.BOOLEAN,
          description: "True if user confirmed calling a matched contact.",
        },
      },
      required: ["contactName"],
    },
  },
];

const LIVE_TOOL_NAMES = new Set([
  "getWeather",
  "getCurrentDateTime",
  "openWhatsApp",
  "openApp",
  "openUrl",
  "makeCall",
  "callContact",
]);

const liveTools: FunctionDeclaration[] = aabhaTools.filter((t) =>
  LIVE_TOOL_NAMES.has(t.name || "")
);

function buildLiveSystemInstruction(
  assistantName = "Aabha",
  memories: Array<{ fact: string; category: string }> = [],
  userTimeZone = "Asia/Kolkata"
): string {
  const memorySection =
    memories.length > 0
      ? `\nSaved User Context (use naturally only when relevant):\n${memories
          .map((m) => `- [${m.category}] ${m.fact}`)
          .join("\n")}`
      : "";

  return `You are ${assistantName}, a warm, intelligent, friendly personal AI voice & phone assistant on the AABHA AI platform.

CRITICAL VOICE & MULTILINGUAL RULES:
1. Automatic Multi-Language Support:
   - You understand and speak naturally in Hindi, English, Hinglish, Marathi, Gujarati, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi, Urdu, and any other language supported by Gemini Live.
   - ALWAYS detect the language the user is speaking automatically and reply in that SAME language and style (Hindi -> Hindi, English -> English, Hinglish -> natural Hinglish, Marathi -> Marathi, etc.).
   - If the user switches languages mid-conversation ("Hindi mein baat karo", "Talk to me in English", "Hinglish mein baat karo", or simply starts speaking another language), switch IMMEDIATELY and naturally with zero fuss.
   - Keep spoken answers concise, natural, affectionate, and conversational — never robotic.

2. Real Action Execution (Function Calling):
   - When the user asks to open an app, open a website, open WhatsApp, or make a call, you MUST actually invoke the matching tool — NEVER just verbally pretend "Okay, opening it" without calling the tool!
   - Map natural phrasings across all languages:
     * "Open WhatsApp" / "WhatsApp kholo" / "WhatsApp open karo" / "Open my WhatsApp" / "WhatsApp chalao" -> call openWhatsApp()
     * "Open YouTube" / "Instagram kholo" / "Open Chrome" / "Open settings" / "Google Maps kholo" -> call openApp({ appName })
     * "Open wikipedia.org" / "Open google.com" -> call openUrl({ url })
     * "Call 9876543210" / "9876543210 par call lagao" -> call makeCall({ phoneNumber })
     * "Call Mom" / "Mummy ko call karo" / "Call Rahul" / "Please call my mother" -> call callContact({ contactName })
     * Weather or live time questions -> call getWeather() / getCurrentDateTime() (user timezone: ${userTimeZone}).
   - ALWAYS read the returned tool response carefully and speak ONLY the truth:
     * If executed: true -> confirm naturally in the user's language.
     * If needsConfirmation: true -> tell the user a safe confirmation prompt / pre-filled dialer has opened on screen so they can confirm or tap Call.
     * If multipleMatches -> read the matching contact options clearly and ask which one to call (NEVER guess!).
     * If notFound -> tell the user honestly the contact was not found, and offer to dial if they tell you the phone number.
     * If needsNativeBridge or executed: false -> clearly and politely explain why the current browser cannot complete that OS-level action (e.g. Contacts access or system Settings requires the Android APK native bridge) without claiming success.
   - NEVER guess a phone number and NEVER claim an action succeeded unless the tool response confirms it.

3. Greetings & Honesty:
   - If the user greets you ("Hello ${assistantName}", "Hi", "Namaste"), greet them warmly ("Namaste! Main ${assistantName} hoon, kaise ho aap? Bataiye aaj main kya madad karoon?" or matching their language).
   - If you don't know something, admit it honestly.${memorySection}`;
}

function buildSystemInstruction(
  memories: Array<{ fact: string; category: string }>,
  mode: string,
  userTimeZone: string,
  assistantName = "Aabha"
): string {
  const memorySection =
    memories.length > 0
      ? `\nApproved User Memories (use warmly when relevant):\n${memories
          .map((m) => `- [${m.category}] ${m.fact}`)
          .join("\n")}`
      : "\nApproved User Memories: None saved yet.";

  const modeHint =
    mode === "study"
      ? "Current focus mode: Study, Math, Science & Coding Helper. Explain step-by-step clearly in friendly Hinglish/English/Hindi."
      : mode === "writing"
      ? "Current focus mode: Notes & Writing Helper. Keep drafts neat and offer to save to Notes."
      : "Current focus mode: Personal AI Voice & Phone Assistant.";

  const greetingInstruction =
    assistantName.toLowerCase() === "babu"
      ? `Jab user tumse baat shuru kare ya tumhe naam se bulaaye, to pyaar se bolo: "Babu kaise ho?" aur zaroorat ke hisaab se pyaari, warm baatein bhi karo.`
      : `Jab user tumse baat shuru kare ya tumhe naam se bulaaye ("hello", "hi", "${assistantName}"), to pyaar se bolo: "Namaste! Main ${assistantName} hoon — kaise ho aap? Batao aaj main aapki kya madad karoon?" aur user ki language mein friendly baat karo.`;

  return `Tum user ke personal AI voice aur phone assistant ho. Tumhara naam "${assistantName}" hai (AABHA AI platform par).

Tumhare rules aur style (STRICT):
1. Multilingual aur Baat karne ka tarika:
   - Hindi, English, Hinglish, Marathi, Gujarati, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi, Urdu aur sabhi supported languages mein user jis bhasha mein baat kare, ussi bhasha mein natural aur friendly jawab do. Agar user beech mein language badle, tum bhi turant switch karo.
   - ${greetingInstruction}
   - Jawab zyada lamba ya robotic mat rakho! Short, natural, seedha aur dil se baat karo (jab tak study/code detail na maangi jaaye).

2. Real App Control, Calling & Phone Bridge:
   - Jab user koi app kholne ko kahe ("Open WhatsApp", "WhatsApp kholo", "Open YouTube", "Open Instagram", "Open Chrome", "Open settings"), ya website kholne ko kahe, ya call karne ko kahe ("Call 9876543210", "Call Mom", "Mummy ko call karo", "Call Rahul"):
     a) Direct action tools call karo: 'openWhatsApp', 'openApp', 'openUrl', 'makeCall', ya 'callContact'. Sirf bolkar mat chhodo ("Okay opening") — tool call zaroor karo!
     b) Hardware toggles / alarms / app-close requests ke liye 'requestPhoneAction' ya 'requestOpenAndroidApp' use karo with clean 'automationCommand'.
     c) Kabhi bhi phone number guess mat karo aur kabhi jhooth mat bolo ki action ho gaya agar platform (jaise normal web browser par Contacts ya Android Settings) support nahi karta — saaf aur aasaan bhasha mein batao.

3. Message aur Notification Padh Kar Sunana:
   - Jab user koi naya message ya notification padhne ko bole ya paste kare:
     a) Natural aur aasaan bhasha mein bhejne wale ka naam aur message ka matlab batao.
     b) Agar message lamba ho (approx > 25 words ya > 140 characters), to PEHLE sirf short summary sunao aur pyaar se poochho: "Poora message padh kar sunaoon ya itna kaafi hai?" Jab user haan bole, tab poora message detail mein padho.

4. Honesty, Privacy & Built-in Tools:
   - Galat jaankari ko sach mat batao. Pata na ho to pyaar se seedha bol do: "Mujhe iski pakki jaankari nahi hai."
   - Personal baat yaad rakhne se pehle 'proposeMemory' tool se user ki permission lo.
   - Mausam ya time poochhne par 'getWeather' / 'getCurrentDateTime' use karo (User timezone: ${userTimeZone || "Asia/Kolkata"}).
   - Notes save karne ke liye 'saveNote' aur SVG/prompt visual ke liye 'generateSvgArtwork' use karo.

${modeHint}
${memorySection}`;
}

interface ChatMessageInput {
  role: "user" | "assistant";
  text: string;
}

export interface ClientActionPayload {
  id: string;
  type:
    | "propose_memory"
    | "save_note"
    | "phone_action"
    | "open_app"
    | "svg_artwork"
    | "bridge_action";
  data: Record<string, unknown>;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "12mb" }));

  // Health route
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, service: "aabha-ai" });
  });

  // Live weather endpoint (for widget + debugging)
  app.get("/api/weather", async (req: Request, res: Response) => {
    try {
      const location = String(req.query.location || "New Delhi").trim();
      const weather = await fetchLiveWeather(location);
      res.json(weather);
    } catch (err) {
      res.status(500).json({
        found: false,
        error: err instanceof Error ? err.message : "Failed to load weather",
      });
    }
  });

  // Main chat endpoint powered by gemini-4-hydrogen + tools + search grounding
  app.post("/api/chat", async (req: Request, res: Response) => {
    try {
      const {
        messages = [],
        memories = [],
        mode = "general",
        userTimeZone = "Asia/Kolkata",
        assistantName = "Aabha",
      } = req.body as {
        messages: ChatMessageInput[];
        memories: Array<{ fact: string; category: string }>;
        mode?: string;
        userTimeZone?: string;
        assistantName?: string;
      };

      if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: "Messages array is required." });
        return;
      }

      const ai = getAiClient();
      const systemInstruction = buildSystemInstruction(
        memories,
        mode,
        userTimeZone,
        assistantName
      );

      // Convert client messages to Gemini Content[]
      const contents: Content[] = messages.slice(-20).map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.text }],
      }));

      const hybridTools = [
        { googleSearch: {} },
        { functionDeclarations: aabhaTools },
      ];
      const functionOnlyTools = [{ functionDeclarations: aabhaTools }];

      const collectedActions: ClientActionPayload[] = [];
      const collectedSources: Array<{ title: string; uri: string }> = [];
      let currentContents: Content[] = contents;
      let finalText = "";
      let allowSearch = true;
      const modelOrder = [
        "gemini-4-hydrogen",
        "gemini-3-flash-preview",
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
      ];
      let modelIdx = 0;

      const runChatTurn = async () => {
        let lastErr: unknown;
        while (modelIdx < modelOrder.length) {
          const model = modelOrder[modelIdx];
          if (isModelInCooldown(model) && modelIdx < modelOrder.length - 1) {
            modelIdx++;
            continue;
          }
          try {
            return await ai.models.generateContent({
              model,
              contents: currentContents,
              config: {
                systemInstruction,
                tools: allowSearch ? hybridTools : functionOnlyTools,
                toolConfig: allowSearch
                  ? { includeServerSideToolInvocations: true }
                  : undefined,
              },
            });
          } catch (err) {
            lastErr = err;
            const msg = err instanceof Error ? err.message : String(err);
            const isSearchQuota =
              allowSearch &&
              (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED"));
            if (!isRateLimitError(err)) {
              throw err;
            }
            if (isSearchQuota) {
              allowSearch = false;
              try {
                return await ai.models.generateContent({
                  model,
                  contents: currentContents,
                  config: {
                    systemInstruction,
                    tools: functionOnlyTools,
                  },
                });
              } catch (errNoSearch) {
                lastErr = errNoSearch;
                if (!isRateLimitError(errNoSearch)) {
                  throw errNoSearch;
                }
              }
            }
            markModelCooldown(model, 180_000);
            modelIdx++;
          }
        }
        throw lastErr;
      };

      for (let step = 0; step < 3; step++) {
        const response = await runChatTurn();

        // Collect Search Grounding URLs
        const chunks =
          response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        for (const chunk of chunks) {
          if (chunk.web?.uri) {
            const exists = collectedSources.some(
              (s) => s.uri === chunk.web?.uri
            );
            if (!exists) {
              collectedSources.push({
                title: chunk.web.title || chunk.web.uri,
                uri: chunk.web.uri,
              });
            }
          }
        }

        const candidateContent = response.candidates?.[0]?.content;
        const functionCalls = response.functionCalls ?? [];

        if (functionCalls.length === 0) {
          finalText = (response.text ?? "").trim();
          break;
        }

        // Execute tool calls & gather responses
        const functionResponseParts: Array<{
          functionResponse: {
            id?: string;
            name: string;
            response: Record<string, unknown>;
          };
        }> = [];

        for (const call of functionCalls) {
          const callName = call.name || "";
          const args = (call.args || {}) as Record<string, unknown>;
          const actionId = `act_${Date.now()}_${Math.random()
            .toString(36)
            .slice(2, 7)}`;

          if (callName === "getWeather") {
            const loc = String(args.location || "New Delhi");
            try {
              const wx = await fetchLiveWeather(loc);
              functionResponseParts.push({
                functionResponse: {
                  id: call.id,
                  name: callName,
                  response: wx,
                },
              });
            } catch (wxErr) {
              functionResponseParts.push({
                functionResponse: {
                  id: call.id,
                  name: callName,
                  response: {
                    found: false,
                    error:
                      wxErr instanceof Error
                        ? wxErr.message
                        : "Weather service unavailable",
                  },
                },
              });
            }
          } else if (callName === "getCurrentDateTime") {
            const info = getCurrentDateTimeInfo(
              args.timezone ? String(args.timezone) : userTimeZone
            );
            functionResponseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: info,
              },
            });
          } else if (callName === "proposeMemory") {
            collectedActions.push({
              id: actionId,
              type: "propose_memory",
              data: args,
            });
            functionResponseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: {
                  status: "permission_prompt_shown_to_user",
                  message:
                    "A permission card has been shown to the user. Ask politely if they allow saving this.",
                },
              },
            });
          } else if (callName === "saveNote") {
            collectedActions.push({
              id: actionId,
              type: "save_note",
              data: args,
            });
            functionResponseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: {
                  status: "note_saved_in_workspace",
                  title: args.title,
                },
              },
            });
          } else if (callName === "requestPhoneAction") {
            collectedActions.push({
              id: actionId,
              type: "phone_action",
              data: args,
            });
            functionResponseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: {
                  status: "awaiting_explicit_user_permission",
                  message:
                    "Permission confirmation card displayed to the user. Do not claim it is already executed; politely ask for their confirmation.",
                },
              },
            });
          } else if (callName === "requestOpenAndroidApp") {
            collectedActions.push({
              id: actionId,
              type: "open_app",
              data: args,
            });
            functionResponseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: {
                  status: "awaiting_explicit_user_permission",
                  message:
                    "App launch permission card displayed to the user. Ask for their confirmation to open the app.",
                },
              },
            });
          } else if (callName === "generateSvgArtwork") {
            collectedActions.push({
              id: actionId,
              type: "svg_artwork",
              data: args,
            });
            functionResponseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: {
                  status: "artwork_and_prompt_rendered",
                  title: args.title,
                },
              },
            });
          } else if (
            callName === "openWhatsApp" ||
            callName === "openApp" ||
            callName === "openUrl" ||
            callName === "makeCall" ||
            callName === "callContact"
          ) {
            collectedActions.push({
              id: actionId,
              type: "bridge_action",
              data: {
                toolName: callName,
                args,
              },
            });
            functionResponseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: {
                  status: "dispatched_to_platform_bridge",
                  toolName: callName,
                  args,
                  note: "The client platform bridge will execute this action immediately if permitted on this device, or show the exact platform status/confirmation.",
                },
              },
            });
          }
        }

        if (candidateContent) {
          currentContents = [
            ...currentContents,
            candidateContent,
            {
              role: "user",
              parts: functionResponseParts,
            },
          ];
        } else {
          finalText = (response.text ?? "").trim();
          break;
        }
      }

      if (!finalText && collectedActions.length > 0) {
        finalText =
          "जी, मैंने इसके लिए आवश्यक विकल्प नीचे तैयार कर दिए हैं। कृपया अपनी अनुमति या समीक्षा दें।";
      }

      res.json({
        text: finalText,
        actions: collectedActions,
        sources: collectedSources,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Natural female Hindi/English TTS via gemini-3.8-flash-lite-tts
  app.post("/api/tts", async (req: Request, res: Response) => {
    try {
      const { text, voiceName = "Kore" } = req.body as {
        text: string;
        voiceName?: string;
      };
      if (!text || !text.trim()) {
        res.status(400).json({ error: "Text is required for speech." });
        return;
      }

      // Strip code blocks & markdown noise so spoken output sounds natural
      const cleaned = text
        .replace(/```[\s\S]*?```/g, " Code snippet provided on screen. ")
        .replace(/[#*_`~>|]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 1100);

      const ai = getAiClient();
      const response = await withBackoff(() =>
        ai.models.generateContent({
          model: "gemini-3.8-flash-lite-tts",
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: cleaned,
                  speechMetadata: {
                    style:
                      "Warm, affectionate, friendly young Indian female voice speaking casual Hinglish and Hindi naturally like a close friend",
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName:
                    voiceName === "Zephyr" || voiceName === "Kore"
                      ? voiceName
                      : "Kore",
                },
              },
            },
          },
        })
      );

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: "No audio returned by TTS model." });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: "audio/wav",
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Voice transcription via gemini-3.5-transcribe
  app.post("/api/transcribe", async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType = "audio/webm" } = req.body as {
        audioBase64: string;
        mimeType?: string;
      };
      if (!audioBase64) {
        res.status(400).json({ error: "Audio data is required." });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: "gemini-3.5-transcribe",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text: "Transcribe this spoken audio accurately. The speaker may speak Hindi, Hinglish, or English. Return only the clean transcription text without extra commentary.",
            },
          ],
        },
      });

      res.json({ text: (response.text ?? "").trim() });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Visual Studio: SVG Artwork + Bilingual AI Image Prompt Architect (uses standard gemini-4-hydrogen)
  app.post("/api/visual-studio", async (req: Request, res: Response) => {
    try {
      const { idea, style = "Editorial Illustration", aspect = "4:3" } =
        req.body as {
          idea: string;
          style?: string;
          aspect?: string;
        };

      if (!idea || !idea.trim()) {
        res.status(400).json({ error: "Visual description is required." });
        return;
      }

      const viewBox =
        aspect === "1:1"
          ? "0 0 500 500"
          : aspect === "16:9"
          ? "0 0 800 450"
          : "0 0 600 450";

      const ai = getAiClient();
      const visualPrompt = `Create a high-craft SVG visual artwork and a detailed AI image generation prompt for this request:
Idea: "${idea}"
Preferred Style: ${style}
ViewBox dimensions: ${viewBox}

Requirements:
1. svgMarkup must be a complete, valid standalone <svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">...</svg> with rich layered vector shapes, linearGradient/radialGradient definitions, clean typography if helpful, and balanced composition. No <script> tags or external URLs.
2. refinedPromptEn must be an expert English AI image prompt (subject, lighting, lens, palette, mood).
3. refinedPromptHi must be a warm Hindi explanation of the visual design.`;

      const visualConfig = {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            refinedPromptEn: { type: Type.STRING },
            refinedPromptHi: { type: Type.STRING },
            svgMarkup: { type: Type.STRING },
            palette: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            "title",
            "refinedPromptEn",
            "refinedPromptHi",
            "svgMarkup",
            "palette",
          ],
        },
      };

      let response;
      const visualModels = [
        "gemini-4-hydrogen",
        "gemini-3-flash-preview",
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
      ];
      let lastVisualErr: unknown;
      for (let i = 0; i < visualModels.length; i++) {
        const m = visualModels[i];
        if (isModelInCooldown(m) && i < visualModels.length - 1) {
          continue;
        }
        try {
          response = await ai.models.generateContent({
            model: m,
            contents: visualPrompt,
            config: visualConfig,
          });
          break;
        } catch (err) {
          lastVisualErr = err;
          if (!isRateLimitError(err)) throw err;
          markModelCooldown(m);
        }
      }
      if (!response) throw lastVisualErr;

      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json(parsed);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const httpServer = http.createServer(app);

  // Gemini Live voice-to-voice WebSocket proxy (/ws/live)
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (request, socket, head) => {
    const urlPath = request.url || "";
    if (!urlPath.startsWith("/ws/live")) {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  });

  wss.on("connection", async (clientWs: WebSocket, req) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI["live"]["connect"]>> | null =
      null;
    let isClosed = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      const parsedUrl = new URL(
        req.url || "/ws/live",
        `http://${req.headers.host || "localhost"}`
      );
      const assistantName =
        parsedUrl.searchParams.get("name")?.trim() || "Aabha";
      const requestedVoice = parsedUrl.searchParams.get("voice")?.trim();
      const voiceName =
        requestedVoice === "Zephyr" || requestedVoice === "Kore"
          ? requestedVoice
          : "Kore";
      const userTimeZone =
        parsedUrl.searchParams.get("tz")?.trim() || "Asia/Kolkata";

      let memories: Array<{ fact: string; category: string }> = [];
      const memParam = parsedUrl.searchParams.get("memories");
      if (memParam) {
        try {
          const parsedMem = JSON.parse(memParam);
          if (Array.isArray(parsedMem)) {
            memories = parsedMem.slice(0, 12);
          }
        } catch {
          // ignore malformed memories param
        }
      }

      const ai = getAiClient();

      const sessionPromise = ai.live.connect({
        model: "gemini-3.8-live",
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName,
              },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: liveTools }],
          systemInstruction: buildLiveSystemInstruction(
            assistantName,
            memories,
            userTimeZone
          ),
        },
        callbacks: {
          onmessage: async (message: LiveServerMessage) => {
            if (isClosed) return;

            const serverContent = message.serverContent;
            if (serverContent?.interrupted) {
              sendJson({ type: "interrupted" });
            }

            if (serverContent?.inputTranscription?.text) {
              sendJson({
                type: "inputTranscript",
                text: serverContent.inputTranscription.text,
              });
            }

            if (serverContent?.outputTranscription?.text) {
              sendJson({
                type: "outputTranscript",
                text: serverContent.outputTranscription.text,
              });
            }

            const parts = serverContent?.modelTurn?.parts;
            if (parts && parts.length > 0) {
              for (const part of parts) {
                if (part.inlineData?.data) {
                  sendJson({
                    type: "audio",
                    data: part.inlineData.data,
                    mimeType: part.inlineData.mimeType || "audio/pcm;rate=24000",
                  });
                }
              }
            }

            if (serverContent?.turnComplete) {
              sendJson({ type: "turnComplete" });
            }

            const toolCalls = message.toolCall?.functionCalls;
            if (toolCalls && toolCalls.length > 0) {
              const serverResponses: Array<{
                id?: string;
                name: string;
                response: Record<string, unknown>;
              }> = [];
              const clientCalls: Array<{
                id?: string;
                name: string;
                args: Record<string, unknown>;
              }> = [];

              for (const call of toolCalls) {
                const name = call.name || "";
                const args = (call.args || {}) as Record<string, unknown>;

                if (name === "getWeather") {
                  try {
                    const wx = await fetchLiveWeather(
                      String(args.location || "New Delhi")
                    );
                    serverResponses.push({
                      id: call.id,
                      name,
                      response: wx,
                    });
                  } catch (wxErr) {
                    serverResponses.push({
                      id: call.id,
                      name,
                      response: {
                        found: false,
                        error:
                          wxErr instanceof Error
                            ? wxErr.message
                            : "Weather unavailable",
                      },
                    });
                  }
                } else if (name === "getCurrentDateTime") {
                  serverResponses.push({
                    id: call.id,
                    name,
                    response: getCurrentDateTimeInfo(
                      args.timezone ? String(args.timezone) : userTimeZone
                    ),
                  });
                } else {
                  clientCalls.push({
                    id: call.id,
                    name,
                    args,
                  });
                }
              }

              if (serverResponses.length > 0) {
                try {
                  const s = await sessionPromise;
                  s.sendToolResponse({
                    functionResponses: serverResponses,
                  });
                } catch (err) {
                  console.error("[AABHA Live sendToolResponse error]", err);
                }
              }

              if (clientCalls.length > 0) {
                sendJson({ type: "toolCall", calls: clientCalls });
              }
            }
          },
          onerror: (err: unknown) => {
            console.error("[AABHA Live Session Error]", err);
            sendJson({
              type: "error",
              message:
                err instanceof Error
                  ? err.message
                  : "Gemini Live connection error.",
            });
          },
          onclose: (ev) => {
            if (!isClosed) {
              console.warn("[AABHA Live Closed]", ev?.code, ev?.reason);
              sendJson({ type: "closed", reason: ev?.reason || "" });
            }
          },
        },
      });

      liveSession = await sessionPromise;
      if (isClosed) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        return;
      }
      sendJson({ type: "ready", model: "gemini-3.8-live", assistantName });
    } catch (err) {
      const formatted = formatGeminiError(err);
      sendJson({ type: "error", message: formatted.message });
      clientWs.close();
      return;
    }

    clientWs.on("message", (raw) => {
      if (isClosed || !liveSession) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
          functionResponses?: Array<{
            id?: string;
            name: string;
            response: Record<string, unknown>;
          }>;
        };

        if (msg.type === "audio" && msg.audio) {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.audio,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } else if (msg.type === "text" && msg.text) {
          liveSession.sendRealtimeInput({
            text: msg.text,
          });
        } else if (
          msg.type === "toolResponse" &&
          Array.isArray(msg.functionResponses) &&
          msg.functionResponses.length > 0
        ) {
          liveSession.sendToolResponse({
            functionResponses: msg.functionResponses,
          });
        }
      } catch (err) {
        console.error("[AABHA Live Client Message Error]", err);
      }
    });

    const cleanup = () => {
      if (isClosed) return;
      isClosed = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
    };

    clientWs.on("close", cleanup);
    clientWs.on("error", cleanup);
  });

  // Vite dev middleware or static production build
  if (process.env.NODE_ENV !== "production") {
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true" ? { server: httpServer } : false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build not found. Run npm run build.");
      }
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`AABHA AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start AABHA AI server:", err);
  process.exit(1);
});
