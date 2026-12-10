import { useEffect, useEffectEvent, useRef, type ChangeEvent } from "react";
import { T, useGT } from "gt-react";
import {
  DownloadIcon,
  ImagePlusIcon,
  Maximize2Icon,
  MousePointer2Icon,
  PaintBucketIcon,
  SquareIcon,
  TypeIcon,
} from "lucide-react";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export type DesignCanvasToolId = "select" | "text" | "shape" | "image" | "background";

interface DesignToolRailProps {
  readonly activeTool: DesignCanvasToolId;
  readonly onSelectTool: (tool: DesignCanvasToolId) => void;
  readonly onInsertText: () => void;
  readonly onInsertShape: () => void;
  readonly onInsertImage: (imageSrc: string) => void;
  readonly onSelectBackground: () => void;
  readonly onExportPng: () => void;
  readonly onFitCanvas: () => void;
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function DesignToolRail({
  activeTool,
  onSelectTool,
  onInsertText,
  onInsertShape,
  onInsertImage,
  onSelectBackground,
  onExportPng,
  onFitCanvas,
}: DesignToolRailProps) {
  const gt = useGT();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleShortcutKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    ) {
      return;
    }
    if (isEditableKeyboardTarget(event.target)) return;
    switch (event.key.toLowerCase()) {
      case "v":
        event.preventDefault();
        onSelectTool("select");
        break;
      case "t":
        event.preventDefault();
        onSelectTool("text");
        onInsertText();
        break;
      case "r":
        event.preventDefault();
        onSelectTool("shape");
        onInsertShape();
        break;
      case "i":
        event.preventDefault();
        fileInputRef.current?.click();
        break;
      case "b":
        event.preventDefault();
        onSelectTool("background");
        onSelectBackground();
        break;
      case "e":
        event.preventDefault();
        onExportPng();
        break;
      case "z":
        event.preventDefault();
        onFitCanvas();
        break;
      default:
        break;
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds Artboard studio keyboard shortcuts (V/T/R/I/B/E/Z)
  useEffect(() => {
    window.addEventListener("keydown", handleShortcutKeyDown);
    return () => window.removeEventListener("keydown", handleShortcutKeyDown);
  }, []);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onSelectTool("image");
        onInsertImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleToolClick = (toolId: DesignCanvasToolId) => {
    switch (toolId) {
      case "select":
        onSelectTool("select");
        break;
      case "text":
        onSelectTool("text");
        onInsertText();
        break;
      case "shape":
        onSelectTool("shape");
        onInsertShape();
        break;
      case "image":
        fileInputRef.current?.click();
        break;
      case "background":
        onSelectTool("background");
        onSelectBackground();
        break;
    }
  };

  const tools: ReadonlyArray<{
    readonly id: DesignCanvasToolId;
    readonly keyLabel: string;
    readonly label: string;
    readonly icon: typeof MousePointer2Icon;
  }> = [
    {
      id: "select",
      keyLabel: "V",
      label: gt`Select & Move`,
      icon: MousePointer2Icon,
    },
    {
      id: "text",
      keyLabel: "T",
      label: gt`Add Text`,
      icon: TypeIcon,
    },
    {
      id: "shape",
      keyLabel: "R",
      label: gt`Add Shape`,
      icon: SquareIcon,
    },
    {
      id: "image",
      keyLabel: "I",
      label: gt`Insert Image`,
      icon: ImagePlusIcon,
    },
    {
      id: "background",
      keyLabel: "B",
      label: gt`Canvas Background`,
      icon: PaintBucketIcon,
    },
  ];

  return (
    <aside
      data-sandbox-tool-rail
      aria-label={gt`Canvas tools`}
      className="flex w-10 shrink-0 flex-col items-center justify-between gap-2 self-center rounded-xl border border-border/75 bg-card/90 p-1 shadow-xs"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="flex flex-col items-center gap-1">
        {tools.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <SharedTooltipTrigger
              key={tool.id}
              side="right"
              label={
                <span>
                  {tool.label} <span className="ml-1 font-mono opacity-70">{tool.keyLabel}</span>
                </span>
              }
              render={
                <button
                  type="button"
                  aria-label={tool.label}
                  aria-pressed={active}
                  onClick={() => handleToolClick(tool.id)}
                  className={cn(
                    "relative flex size-8 cursor-pointer items-center justify-center rounded-lg transition-colors",
                    active
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                />
              }
            >
              <Icon className="size-4" />
            </SharedTooltipTrigger>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-1 border-t border-border/60 pt-1">
        <SharedTooltipTrigger
          side="right"
          label={
            <span>
              <T>Export PNG</T> <span className="ml-1 font-mono opacity-70">E</span>
            </span>
          }
          render={
            <button
              type="button"
              aria-label={gt`Export PNG`}
              onClick={onExportPng}
              className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            />
          }
        >
          <DownloadIcon className="size-4" />
        </SharedTooltipTrigger>
        <SharedTooltipTrigger
          side="right"
          label={
            <span>
              <T>Fit Canvas</T> <span className="ml-1 font-mono opacity-70">Z</span>
            </span>
          }
          render={
            <button
              type="button"
              aria-label={gt`Fit Canvas`}
              onClick={onFitCanvas}
              className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            />
          }
        >
          <Maximize2Icon className="size-4" />
        </SharedTooltipTrigger>
      </div>
    </aside>
  );
}
