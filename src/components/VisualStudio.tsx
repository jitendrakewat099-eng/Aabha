import { useState } from "react";
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { VisualCreation } from "../types/aabha";
import {
  downloadSvgAsPng,
  downloadSvgFile,
  sanitizeSvgMarkup,
} from "../utils/svgSafety";

interface VisualStudioProps {
  creations: VisualCreation[];
  onAddCreation: (creation: VisualCreation) => void;
  onDeleteCreation: (id: string) => void;
}

const STYLES = [
  "Editorial Illustration",
  "Science Diagram",
  "Minimalist Poster",
  "Festival Greeting Card",
  "Geometric Wall Art",
];

const ASPECTS = ["4:3", "1:1", "16:9"];

const SAMPLE_IDEAS = [
  "हिमालय की शांत झील पर उगता हुआ सूरज (Sunrise over Himalayan lake)",
  "प्रकाश संश्लेषण (Photosynthesis) का सरल विज्ञान आरेख",
  "शुभ दीपावली का आधुनिक मिनिमलिस्ट पोस्टर (Minimalist Diwali lamp)",
  "Solar System planetary orbit diagram with clean labels",
];

export function VisualStudio({
  creations,
  onAddCreation,
  onDeleteCreation,
}: VisualStudioProps) {
  const [idea, setIdea] = useState("");
  const [style, setStyle] = useState(STYLES[0]);
  const [aspect, setAspect] = useState("4:3");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    creations[0]?.id ?? null
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const active =
    creations.find((c) => c.id === selectedId) ?? creations[0] ?? null;

  const handleGenerate = async (customIdea?: string) => {
    const promptIdea = (customIdea ?? idea).trim();
    if (!promptIdea || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/visual-studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea: promptIdea, style, aspect }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not generate visual.");
      }
      const created: VisualCreation = {
        id: `vis_${Date.now()}`,
        title: data.title || promptIdea.slice(0, 40),
        idea: promptIdea,
        style,
        aspect,
        refinedPromptEn: data.refinedPromptEn || "",
        refinedPromptHi: data.refinedPromptHi || "",
        svgMarkup: sanitizeSvgMarkup(data.svgMarkup || ""),
        palette: Array.isArray(data.palette) ? data.palette : [],
        createdAt: new Date().toISOString(),
      };
      onAddCreation(created);
      setSelectedId(created.id);
      if (!customIdea) setIdea("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to generate visual."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyPrompt = (item: VisualCreation) => {
    navigator.clipboard.writeText(item.refinedPromptEn);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="h-full flex flex-col lg:flex-row gap-4 overflow-y-auto lg:overflow-hidden">
      {/* Left Studio Controls */}
      <div className="w-full lg:w-96 shrink-0 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col gap-4 lg:overflow-y-auto">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Visual Studio & Prompt Helper
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            हिंदी या अंग्रेज़ी में अपना विचार लिखें — आभा तुरंत downloadable Vector SVG चित्र और AI Image Prompt तैयार करेगी।
          </p>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              आप क्या बनाना चाहते हैं? (Visual Idea)
            </label>
            <textarea
              rows={3}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="उदाहरण: विज्ञान कक्षा के लिए जल चक्र (Water Cycle) का साफ़ आरेख..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Style
            </label>
            <select
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
            >
              {STYLES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Aspect Ratio
            </label>
            <div className="grid grid-cols-3 gap-2">
              {ASPECTS.map((ar) => (
                <button
                  key={ar}
                  type="button"
                  onClick={() => setAspect(ar)}
                  className={`py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    aspect === ar
                      ? "bg-slate-900 dark:bg-indigo-600 text-white border-transparent"
                      : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  }`}
                >
                  {ar}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={() => handleGenerate()}
            disabled={!idea.trim() || loading}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-sm font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>तैयार हो रहा है...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Generate Artwork & Prompt</span>
              </>
            )}
          </button>
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
            Quick Ideas
          </p>
          <div className="space-y-1.5">
            {SAMPLE_IDEAS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setIdea(sample);
                  handleGenerate(sample);
                }}
                disabled={loading}
                className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right Preview & Gallery */}
      <div className="flex-1 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden min-w-0">
        {active ? (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {active.title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {active.style} · {active.aspect}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => downloadSvgFile(active.svgMarkup, active.title)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>SVG</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadSvgAsPng(active.svgMarkup, active.title)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteCreation(active.id)}
                  title="Remove"
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-6 flex items-center justify-center [&>svg]:w-full [&>svg]:max-w-[540px] [&>svg]:h-auto [&>svg]:rounded-lg [&>svg]:shadow-sm"
              dangerouslySetInnerHTML={{
                __html: sanitizeSvgMarkup(active.svgMarkup),
              }}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Optimized English AI Prompt
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyPrompt(active)}
                    className="text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedId === active.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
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
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {active.refinedPromptEn}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  हिंदी विवरण एवं रंग पैलेट
                </span>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {active.refinedPromptHi}
                </p>
                {active.palette.length > 0 && (
                  <div className="pt-1 flex items-center gap-2 flex-wrap">
                    {active.palette.map((hex, i) => (
                      <span
                        key={`${hex}_${i}`}
                        className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-400"
                      >
                        <span
                          className="w-3.5 h-3.5 rounded border border-slate-300 dark:border-slate-700 inline-block"
                          style={{ backgroundColor: hex }}
                        />
                        {hex}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {creations.length > 1 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Recent Creations
                </p>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {creations.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className={`px-3 py-2 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        c.id === active.id
                          ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200"
                          : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      }`}
                    >
                      {c.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <ImageIcon className="w-10 h-10 text-slate-300 dark:text-slate-600 mb-3" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              AI Visual & Prompt Studio
            </h3>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-md">
              Describe any poster, science diagram, greeting card, or illustration on the left to generate downloadable SVG artwork and refined AI prompts.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
