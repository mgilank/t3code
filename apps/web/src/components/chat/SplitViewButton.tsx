import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, Columns2Icon, PlusIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import type { DraftId } from "../../composerDraftStore";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { MAX_SPLIT_PANES, splitPaneKey, useSplitViewStore } from "../../splitViewStore";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Toggle } from "../ui/toggle";

interface SplitViewButtonProps {
  readonly primaryThreadRef: ScopedThreadRef | null;
  readonly primaryDraftId?: DraftId | null;
  readonly onNewSplitThread?: (() => void) | undefined;
  readonly newSplitThreadShortcutLabel?: string | null | undefined;
}

export function SplitViewButton({
  primaryThreadRef,
  primaryDraftId = null,
  onNewSplitThread,
  newSplitThreadShortcutLabel = null,
}: SplitViewButtonProps) {
  const gt = useGT();
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const panes = useSplitViewStore((state) => state.panes);
  const toggleSplitPane = useSplitViewStore((state) => state.toggleSplitPane);
  const closeAllSplitPanes = useSplitViewStore((state) => state.closeAllSplitPanes);
  const resetRatios = useSplitViewStore((state) => state.resetRatios);

  const visibleShells = useVisibleThreadShells(open && !isMobile);
  const projects = useProjects();

  if (isMobile) return null;

  const primaryKey = primaryThreadRef
    ? scopedThreadKey(primaryThreadRef)
    : primaryDraftId
      ? `draft:${primaryDraftId}`
      : null;
  const openKeys = new Set(panes.map((pane) => splitPaneKey(pane)));
  const activeSplitCount = panes.filter((pane) => splitPaneKey(pane) !== primaryKey).length;

  const projectTitleByKey = new Map<string, string>();
  for (const project of projects) {
    projectTitleByKey.set(
      `${project.environmentId}:${project.id}`,
      project.isScratch ? gt`No project` : project.title,
    );
  }

  const normalizedQuery = query.trim().toLowerCase();
  const candidates = open
    ? visibleShells
        .filter((shell) => {
          if (shell.deletedAt != null || shell.archivedAt != null) return false;
          if (shell.lineage.sideChat === true) return false;
          const key = scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id));
          if (key === primaryKey) return false;
          if (!normalizedQuery) return true;
          const projectTitle =
            projectTitleByKey.get(`${shell.environmentId}:${shell.projectId}`) ?? "";
          return (
            shell.title.toLowerCase().includes(normalizedQuery) ||
            projectTitle.toLowerCase().includes(normalizedQuery)
          );
        })
        .toSorted((a, b) => {
          const aOpen = openKeys.has(scopedThreadKey(scopeThreadRef(a.environmentId, a.id)))
            ? 1
            : 0;
          const bOpen = openKeys.has(scopedThreadKey(scopeThreadRef(b.environmentId, b.id)))
            ? 1
            : 0;
          if (aOpen !== bOpen) return bOpen - aOpen;
          const aRunning = a.runtime?.status === "running" ? 1 : 0;
          const bRunning = b.runtime?.status === "running" ? 1 : 0;
          if (aRunning !== bRunning) return bRunning - aRunning;
          return (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
        })
        .slice(0, 40)
    : [];

  const triggerToggle = (
    <Toggle
      className="relative shrink-0 [-webkit-app-region:no-drag]"
      pressed={activeSplitCount > 0}
      aria-label={gt`Split view threads`}
      variant="ghost"
      size="sm"
    >
      <Columns2Icon className="size-4" />
    </Toggle>
  );

  const newSplitLabel = newSplitThreadShortcutLabel
    ? gt`New thread in split (${{ shortcut: newSplitThreadShortcutLabel }})`
    : gt`New thread in split`;

  return (
    <div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
      {onNewSplitThread ? (
        <SharedTooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="shrink-0 [-webkit-app-region:no-drag]"
              aria-label={gt`New thread in split`}
              onClick={onNewSplitThread}
            >
              <PlusIcon className="size-4" />
            </Button>
          }
          label={newSplitLabel}
          side="bottom"
        />
      ) : null}
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) setQuery("");
        }}
      >
        <SharedTooltipTrigger
          render={<span className="flex shrink-0" />}
          label={
            activeSplitCount > 0
              ? gt`Split view (${{ count: activeSplitCount + 1 }} panes)`
              : gt`Split view threads`
          }
          side="bottom"
        >
          <PopoverTrigger render={triggerToggle} />
        </SharedTooltipTrigger>
        <PopoverPopup align="end" width="md" padding="none">
          <div className="flex flex-col">
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <span className="text-xs font-medium text-foreground">
                <T>Split view</T>
              </span>
              <span className="text-2xs text-muted-foreground">
                {gt`${{ count: activeSplitCount + 1 }}/${{ max: MAX_SPLIT_PANES + 1 }} panes`}
              </span>
            </div>
            {onNewSplitThread ? (
              <div className="border-b border-border p-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onNewSplitThread();
                    setOpen(false);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-accent"
                >
                  <span className="flex items-center gap-2">
                    <PlusIcon className="size-3.5 text-muted-foreground" />
                    <T>New thread in split</T>
                  </span>
                  {newSplitThreadShortcutLabel ? (
                    <kbd className="rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                      {newSplitThreadShortcutLabel}
                    </kbd>
                  ) : null}
                </button>
              </div>
            ) : null}
            <div className="border-b border-border p-2">
              <Input
                size="sm"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={gt`Filter threads to split…`}
                aria-label={gt`Filter threads to split`}
                autoFocus
              />
            </div>
            <div className="max-h-72 overflow-y-auto p-1">
              {candidates.length === 0 ? (
                <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                  <T>No other threads available.</T>
                </p>
              ) : (
                candidates.map((shell) => {
                  const ref = scopeThreadRef(shell.environmentId, shell.id);
                  const key = scopedThreadKey(ref);
                  const isOpen = openKeys.has(key);
                  const isRunning = shell.runtime?.status === "running";
                  const projectTitle =
                    projectTitleByKey.get(`${shell.environmentId}:${shell.projectId}`) ?? null;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleSplitPane(ref, primaryThreadRef)}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent",
                        isOpen && "bg-accent/60",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          isRunning ? "bg-success" : "bg-muted-foreground/40",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-foreground">
                          {shell.title}
                        </span>
                        {projectTitle ? (
                          <span className="block truncate text-2xs text-muted-foreground">
                            {projectTitle}
                          </span>
                        ) : null}
                      </span>
                      {isOpen ? <CheckIcon className="size-3.5 shrink-0 text-primary" /> : null}
                    </button>
                  );
                })
              )}
            </div>
            {activeSplitCount > 0 ? (
              <div className="flex items-center justify-between gap-1 border-t border-border p-1.5">
                <Button variant="ghost" size="xs" onClick={resetRatios}>
                  <RotateCcwIcon className="size-3" />
                  <T>Equalize widths</T>
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    closeAllSplitPanes();
                    setOpen(false);
                  }}
                >
                  <XIcon className="size-3" />
                  <T>Close split view</T>
                </Button>
              </div>
            ) : (
              <div className="border-t border-border px-3 py-1.5 text-2xs text-muted-foreground">
                <T>Tip: Alt-click any thread in the sidebar to split.</T>
              </div>
            )}
          </div>
        </PopoverPopup>
      </Popover>
    </div>
  );
}
