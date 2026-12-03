export type AssistantMode = "general" | "study" | "writing";

export type AppTab = "chat" | "notes" | "visuals" | "device";

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ClientAction {
  id: string;
  type:
    | "propose_memory"
    | "save_note"
    | "phone_action"
    | "open_app"
    | "svg_artwork"
    | "bridge_action";
  data: Record<string, unknown>;
  status?: "pending" | "approved" | "denied";
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  actions?: ClientAction[];
  sources?: GroundingSource[];
  isError?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  mode: AssistantMode;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface MemoryItem {
  id: string;
  fact: string;
  category: string;
  enabled: boolean;
  savedAt: string;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  category: string;
  updatedAt: string;
}

export interface VisualCreation {
  id: string;
  title: string;
  idea: string;
  style: string;
  aspect: string;
  refinedPromptEn: string;
  refinedPromptHi: string;
  svgMarkup: string;
  palette: string[];
  createdAt: string;
}

export interface PhoneControlState {
  wifi: boolean;
  bluetooth: boolean;
  dnd: boolean;
  flashlight: boolean;
  batterySaver: boolean;
  brightness: number;
  volume: number;
  alarmTime: string;
  alarmEnabled: boolean;
}

export interface ActionAuditLog {
  id: string;
  label: string;
  detail: string;
  decision: "approved" | "denied";
  timestamp: string;
}

export interface IncomingNotification {
  id: string;
  app: string;
  sender: string;
  text: string;
  receivedAt: string;
  status: "unread" | "read";
}

export const DEFAULT_NOTIFICATIONS: IncomingNotification[] = [
  {
    id: "notif_1",
    app: "WhatsApp",
    sender: "Rohan",
    text: "Hey! Shaam ko 6 baje chai pe milte hain kya? Project ke baare mein baat karni thi.",
    receivedAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    status: "unread",
  },
  {
    id: "notif_2",
    app: "Gmail",
    sender: "HR Team — TechNova",
    text: "Dear Candidate, thank you for completing the technical assignment. We are pleased to invite you for the final interview round scheduled for Thursday at 11:00 AM IST via Google Meet. Please confirm your availability by replying to this email before 5 PM today, and keep a copy of your portfolio and government ID ready for quick verification.",
    receivedAt: new Date(Date.now() - 35 * 60 * 1000).toISOString(),
    status: "unread",
  },
  {
    id: "notif_3",
    app: "Messages (SMS)",
    sender: "BlueDart Delivery",
    text: "Your parcel #BD88412 is out for delivery today between 2 PM and 5 PM. Delivery PIN: 4920.",
    receivedAt: new Date(Date.now() - 75 * 60 * 1000).toISOString(),
    status: "unread",
  },
];

export const INITIAL_AABHA_GREETING =
  "Namaste! Main Aabha hoon — aapki Personal AI Voice Assistant. Batao aaj main aapki kya madad karoon? 😊";
