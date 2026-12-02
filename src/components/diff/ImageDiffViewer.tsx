import { Columns2, Layers, SplitSquareHorizontal } from "lucide-react";
import { useState } from "react";
import type { ImageDiffData } from "@/types/ipc";

interface ImageDiffViewerProps {
  imageDiff: ImageDiffData;
}

type ImageDiffMode = "side-by-side" | "swipe" | "onion";

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const CHECKERBOARD_STYLE = {
  backgroundImage:
    "linear-gradient(45deg, rgba(128,128,128,0.12) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.12) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.12) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.12) 75%)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
};

export function ImageDiffViewer({ imageDiff }: ImageDiffViewerProps) {
  const [mode, setMode] = useState<ImageDiffMode>("side-by-side");
  const [swipePercent, setSwipePercent] = useState(50);
  const [onionOpacity, setOnionOpacity] = useState(50);

  const deltaBytes = imageDiff.newBytes - imageDiff.oldBytes;
  const deltaLabel =
    deltaBytes === 0
      ? "0 B"
      : deltaBytes > 0
        ? `+${formatBytes(deltaBytes)}`
        : `-${formatBytes(Math.abs(deltaBytes))}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4">
      <div
        className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border px-3 py-2 text-xs"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <div className="flex items-center gap-3">
          <span className="font-mono-tabular font-medium" style={{ color: "var(--ink-primary)" }}>
            {imageDiff.mimeType}
          </span>
          <span className="font-mono-tabular text-[11px]" style={{ color: "var(--ink-secondary)" }}>
            Old: {formatBytes(imageDiff.oldBytes)} → New: {formatBytes(imageDiff.newBytes)} ({deltaLabel})
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMode("side-by-side")}
            className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px]"
            style={{
              backgroundColor: mode === "side-by-side" ? "var(--accent-subtle)" : "transparent",
              borderColor:
                mode === "side-by-side" ? "var(--accent-primary)" : "var(--border-hairline)",
              color: mode === "side-by-side" ? "var(--ink-primary)" : "var(--ink-secondary)",
            }}
          >
            <Columns2 className="h-3 w-3" />
            <span>Side-by-Side</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("swipe")}
            className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px]"
            style={{
              backgroundColor: mode === "swipe" ? "var(--accent-subtle)" : "transparent",
              borderColor: mode === "swipe" ? "var(--accent-primary)" : "var(--border-hairline)",
              color: mode === "swipe" ? "var(--ink-primary)" : "var(--ink-secondary)",
            }}
          >
            <SplitSquareHorizontal className="h-3 w-3" />
            <span>Swipe</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("onion")}
            className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px]"
            style={{
              backgroundColor: mode === "onion" ? "var(--accent-subtle)" : "transparent",
              borderColor: mode === "onion" ? "var(--accent-primary)" : "var(--border-hairline)",
              color: mode === "onion" ? "var(--ink-primary)" : "var(--ink-secondary)",
            }}
          >
            <Layers className="h-3 w-3" />
            <span>Onion Skin</span>
          </button>
        </div>
      </div>

      {mode === "side-by-side" && (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-auto md:grid-cols-2">
          <div
            className="flex flex-col rounded-[4px] border"
            style={{ borderColor: "var(--sem-removed)", backgroundColor: "var(--bg-surface)" }}
          >
            <div
              className="border-b px-3 py-1.5 text-[11px] font-medium"
              style={{ borderColor: "var(--border-hairline)", color: "var(--sem-removed)" }}
            >
              Before ({formatBytes(imageDiff.oldBytes)})
            </div>
            <div
              className="flex min-h-[200px] flex-1 items-center justify-center p-4"
              style={CHECKERBOARD_STYLE}
            >
              {imageDiff.oldDataUri ? (
                <img
                  src={imageDiff.oldDataUri}
                  alt={`Before ${imageDiff.path}`}
                  className="max-h-96 max-w-full object-contain"
                />
              ) : (
                <span className="text-xs" style={{ color: "var(--ink-muted)" }}>
                  File added (no previous version)
                </span>
              )}
            </div>
          </div>

          <div
            className="flex flex-col rounded-[4px] border"
            style={{ borderColor: "var(--sem-added)", backgroundColor: "var(--bg-surface)" }}
          >
            <div
              className="border-b px-3 py-1.5 text-[11px] font-medium"
              style={{ borderColor: "var(--border-hairline)", color: "var(--sem-added)" }}
            >
              After ({formatBytes(imageDiff.newBytes)})
            </div>
            <div
              className="flex min-h-[200px] flex-1 items-center justify-center p-4"
              style={CHECKERBOARD_STYLE}
            >
              {imageDiff.newDataUri ? (
                <img
                  src={imageDiff.newDataUri}
                  alt={`After ${imageDiff.path}`}
                  className="max-h-96 max-w-full object-contain"
                />
              ) : (
                <span className="text-xs" style={{ color: "var(--ink-muted)" }}>
                  File deleted
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {mode === "swipe" && (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex items-center gap-3 text-xs">
            <span style={{ color: "var(--ink-secondary)" }}>Swipe split: {swipePercent}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={swipePercent}
              onChange={(e) => setSwipePercent(Number(e.target.value))}
              aria-label="Swipe split percentage"
              className="w-60"
            />
          </div>
          <div
            className="relative flex min-h-[240px] flex-1 items-center justify-center overflow-hidden rounded-[4px] border p-4"
            style={{ ...CHECKERBOARD_STYLE, borderColor: "var(--border-hairline)" }}
          >
            {imageDiff.newDataUri && (
              <img
                src={imageDiff.newDataUri}
                alt={`After ${imageDiff.path}`}
                className="max-h-96 max-w-full object-contain"
              />
            )}
            {imageDiff.oldDataUri && (
              <div
                className="pointer-events-none absolute inset-0 flex items-center justify-center p-4"
                style={{ clipPath: `inset(0 ${100 - swipePercent}% 0 0)` }}
              >
                <img
                  src={imageDiff.oldDataUri}
                  alt={`Before ${imageDiff.path}`}
                  className="max-h-96 max-w-full object-contain"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {mode === "onion" && (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex items-center gap-3 text-xs">
            <span style={{ color: "var(--ink-secondary)" }}>
              New image opacity: {onionOpacity}%
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={onionOpacity}
              onChange={(e) => setOnionOpacity(Number(e.target.value))}
              aria-label="Onion skin opacity"
              className="w-60"
            />
          </div>
          <div
            className="relative flex min-h-[240px] flex-1 items-center justify-center overflow-hidden rounded-[4px] border p-4"
            style={{ ...CHECKERBOARD_STYLE, borderColor: "var(--border-hairline)" }}
          >
            {imageDiff.oldDataUri && (
              <img
                src={imageDiff.oldDataUri}
                alt={`Before ${imageDiff.path}`}
                className="max-h-96 max-w-full object-contain"
              />
            )}
            {imageDiff.newDataUri && (
              <img
                src={imageDiff.newDataUri}
                alt={`After ${imageDiff.path}`}
                className="absolute max-h-96 max-w-full object-contain"
                style={{ opacity: onionOpacity / 100 }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
