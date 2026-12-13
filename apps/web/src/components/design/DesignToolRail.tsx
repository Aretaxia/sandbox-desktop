import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from "react";
import { T, useGT } from "gt-react";
import {
  BotIcon,
  ChevronUpIcon,
  CircleIcon,
  DownloadIcon,
  FrameIcon,
  HandIcon,
  ImagePlusIcon,
  Maximize2Icon,
  MinusIcon,
  MousePointer2Icon,
  PaintBucketIcon,
  RectangleHorizontalIcon,
  SquareIcon,
  Trash2Icon,
  TypeIcon,
} from "lucide-react";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export type DesignCanvasToolId = "select" | "hand" | "text" | "shape" | "image" | "background";
export type DesignShapeVariant = "shape-rect" | "shape-circle" | "shape-pill" | "shape-line";

interface DesignToolRailProps {
  readonly orientation?: "horizontal" | "vertical";
  readonly activeTool: DesignCanvasToolId;
  readonly onSelectTool: (tool: DesignCanvasToolId) => void;
  readonly onInsertText: () => void;
  readonly onInsertShape: (variant?: DesignShapeVariant) => void;
  readonly onInsertImage: (imageSrc: string) => void;
  readonly onSelectBackground: () => void;
  readonly hasSelection?: boolean;
  readonly onDeleteSelected?: () => void;
  readonly onExportPng: () => void;
  readonly onFitCanvas: () => void;
  readonly onNewArtboard?: () => void;
  readonly onAskAgent?: () => void;
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function DesignToolRail({
  orientation = "horizontal",
  activeTool,
  onSelectTool,
  onInsertText,
  onInsertShape,
  onInsertImage,
  onSelectBackground,
  hasSelection = false,
  onDeleteSelected,
  onExportPng,
  onFitCanvas,
  onNewArtboard,
  onAskAgent,
}: DesignToolRailProps) {
  const isVertical = orientation === "vertical";
  const tooltipSide = isVertical ? "right" : "top";
  const gt = useGT();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);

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
        setShapeMenuOpen(false);
        onSelectTool("select");
        break;
      case "h":
        event.preventDefault();
        setShapeMenuOpen(false);
        onSelectTool("hand");
        break;
      case "t":
        event.preventDefault();
        setShapeMenuOpen(false);
        onSelectTool("text");
        onInsertText();
        break;
      case "r":
        event.preventDefault();
        setShapeMenuOpen(false);
        onSelectTool("shape");
        onInsertShape("shape-rect");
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
    if (toolId !== "shape") {
      setShapeMenuOpen(false);
    }
    switch (toolId) {
      case "select":
        onSelectTool("select");
        break;
      case "hand":
        onSelectTool("hand");
        break;
      case "text":
        onSelectTool("text");
        onInsertText();
        break;
      case "shape":
        onSelectTool("shape");
        setShapeMenuOpen((prev) => !prev);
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

  const shapeVariants: ReadonlyArray<{
    readonly id: DesignShapeVariant;
    readonly label: string;
    readonly icon: typeof SquareIcon;
  }> = [
    { id: "shape-rect", label: gt`Rectangle`, icon: SquareIcon },
    { id: "shape-circle", label: gt`Circle`, icon: CircleIcon },
    { id: "shape-pill", label: gt`Pill`, icon: RectangleHorizontalIcon },
    { id: "shape-line", label: gt`Line`, icon: MinusIcon },
  ];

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
      id: "hand",
      keyLabel: gt`H / Space`,
      label: gt`Hand / Pan`,
      icon: HandIcon,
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
      className={cn(
        "pointer-events-auto relative z-30 flex items-center gap-0.5 rounded-xl border border-border/60 bg-popover/90 shadow-md backdrop-blur-md",
        isVertical ? "flex-col px-1 py-1.5" : "px-1 py-1",
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      {shapeMenuOpen ? (
        <div
          data-sandbox-shape-menu
          className={cn(
            "absolute z-50 flex items-center gap-0.5 rounded-xl border border-border/60 bg-popover/95 p-1 shadow-lg backdrop-blur-md",
            isVertical
              ? "left-full top-20 ml-2 flex-col items-stretch"
              : "bottom-full left-1/2 mb-2 -translate-x-1/2",
          )}
        >
          {shapeVariants.map((variant) => {
            const VariantIcon = variant.icon;
            return (
              <button
                key={variant.id}
                type="button"
                onClick={() => {
                  setShapeMenuOpen(false);
                  onSelectTool("select");
                  onInsertShape(variant.id);
                }}
                className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-2xs font-medium text-foreground transition-colors hover:bg-muted/70"
              >
                <VariantIcon className="size-3.5 text-muted-foreground" />
                <span>{variant.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className={cn("flex items-center gap-0.5", isVertical && "flex-col")}>
        {tools.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <SharedTooltipTrigger
              key={tool.id}
              side={tooltipSide}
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
                    "relative flex cursor-pointer items-center justify-center gap-0.5 rounded-lg transition-colors",
                    tool.id === "shape" && !isVertical ? "h-7 px-1.5" : "size-7",
                    active
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                  )}
                />
              }
            >
              <Icon className="size-3.5" />
              {tool.id === "shape" && !isVertical ? (
                <ChevronUpIcon className="size-2.5 opacity-65" />
              ) : null}
            </SharedTooltipTrigger>
          );
        })}
        {onDeleteSelected ? (
          <SharedTooltipTrigger
            side={tooltipSide}
            label={<T>Delete selected</T>}
            render={
              <button
                type="button"
                aria-label={gt`Delete selected`}
                disabled={!hasSelection}
                onClick={onDeleteSelected}
                className={cn(
                  "flex size-7 items-center justify-center rounded-lg transition-colors",
                  hasSelection
                    ? "cursor-pointer text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                    : "cursor-not-allowed text-muted-foreground/35",
                )}
              />
            }
          >
            <Trash2Icon className="size-3.5" />
          </SharedTooltipTrigger>
        ) : null}
      </div>

      <div
        className={cn(
          "flex items-center gap-0.5 border-border/50",
          isVertical ? "mt-0.5 flex-col border-t pt-1" : "ml-0.5 border-l pl-1",
        )}
      >
        {onNewArtboard ? (
          <SharedTooltipTrigger
            side={tooltipSide}
            label={<T>New Artboard</T>}
            render={
              <button
                type="button"
                aria-label={gt`New Artboard`}
                onClick={onNewArtboard}
                className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
              />
            }
          >
            <FrameIcon className="size-3.5" />
          </SharedTooltipTrigger>
        ) : null}
        {onAskAgent ? (
          <SharedTooltipTrigger
            side={tooltipSide}
            label={<T>Ask Agent</T>}
            render={
              <button
                type="button"
                aria-label={gt`Ask Agent`}
                onClick={onAskAgent}
                className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
              />
            }
          >
            <BotIcon className="size-3.5" />
          </SharedTooltipTrigger>
        ) : null}
        <SharedTooltipTrigger
          side={tooltipSide}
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
              className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
            />
          }
        >
          <DownloadIcon className="size-3.5" />
        </SharedTooltipTrigger>
        <SharedTooltipTrigger
          side={tooltipSide}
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
              className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
            />
          }
        >
          <Maximize2Icon className="size-3.5" />
        </SharedTooltipTrigger>
      </div>
    </aside>
  );
}
