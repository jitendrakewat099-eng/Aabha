export function sanitizeSvgMarkup(raw: string): string {
  if (!raw || typeof raw !== "string") return "";
  // Extract <svg ...>...</svg> block if wrapped in prose
  const match = raw.match(/<svg[\s\S]*<\/svg>/i);
  const svg = match ? match[0] : raw;
  // Strip script tags, foreignObject, and inline event handlers
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, "")
    .replace(/javascript:/gi, "");
}

export function downloadSvgFile(svgMarkup: string, filename: string) {
  const clean = sanitizeSvgMarkup(svgMarkup);
  if (!clean) return;
  const blob = new Blob([clean], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename.replace(/[^a-z0-9_-]+/gi, "_") || "aabha_art"}.svg`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadSvgAsPng(svgMarkup: string, filename: string) {
  const clean = sanitizeSvgMarkup(svgMarkup);
  if (!clean) return;
  const svgBlob = new Blob([clean], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const width = img.naturalWidth || 1200;
    const height = img.naturalHeight || 900;
    const canvas = document.createElement("canvas");
    canvas.width = width * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = pngUrl;
      a.download = `${filename.replace(/[^a-z0-9_-]+/gi, "_") || "aabha_art"}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    downloadSvgFile(clean, filename);
  };
  img.src = url;
}
