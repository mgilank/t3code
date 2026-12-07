import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { create } from "zustand";

import type { DraftId } from "./composerDraftStore";

export const SPLIT_VIEW_STORAGE_KEY = "t3code:split-view:v1";
export const MAX_SPLIT_PANES = 3;
export const MIN_SPLIT_PANE_RATIO = 0.15;

export type SplitPaneTarget =
  | {
      readonly kind: "server";
      readonly threadRef: ScopedThreadRef;
      /** In-memory React key carried across draft -> server promotion so ChatView stays mounted. */
      readonly handoffKey?: string;
    }
  | {
      readonly kind: "draft";
      readonly draftId: DraftId;
    };

export function splitPaneKey(pane: SplitPaneTarget): string {
  return pane.kind === "server" ? scopedThreadKey(pane.threadRef) : `draft:${pane.draftId}`;
}

export function splitPaneRenderKey(pane: SplitPaneTarget): string {
  return pane.kind === "server" && pane.handoffKey ? pane.handoffKey : splitPaneKey(pane);
}

export function splitPaneMatchesThreadRef(pane: SplitPaneTarget, ref: ScopedThreadRef): boolean {
  return pane.kind === "server" && scopedThreadKey(pane.threadRef) === scopedThreadKey(ref);
}

function splitPaneMatchesDraftId(pane: SplitPaneTarget, draftId: DraftId): boolean {
  return pane.kind === "draft" && pane.draftId === draftId;
}

type PersistedSplitPaneEntry =
  | {
      readonly kind?: "server";
      readonly environmentId: string;
      readonly threadId: string;
    }
  | {
      readonly kind: "draft";
      readonly draftId: string;
    };

interface PersistedSplitViewState {
  readonly panes?: ReadonlyArray<PersistedSplitPaneEntry>;
  readonly ratios?: ReadonlyArray<number>;
}

export interface SplitViewState {
  readonly panes: ReadonlyArray<SplitPaneTarget>;
  /** `null` means the primary (routed) pane owns focus; otherwise `splitPaneKey(pane)`. */
  readonly focusedPaneKey: string | null;
  /** Proportional flex weights for `[primary, ...panes]`, summing to 1. */
  readonly ratios: ReadonlyArray<number>;
}

export interface SplitViewActions {
  openSplitPane: (ref: ScopedThreadRef, primaryRef?: ScopedThreadRef | null) => void;
  openDraftSplitPane: (draftId: DraftId, primaryDraftId?: DraftId | null) => void;
  replaceDraftPaneWithServer: (draftId: DraftId, ref: ScopedThreadRef) => void;
  toggleSplitPane: (ref: ScopedThreadRef, primaryRef?: ScopedThreadRef | null) => void;
  closeSplitPane: (ref: ScopedThreadRef) => void;
  closeSplitPaneByKey: (paneKey: string) => void;
  closeAllSplitPanes: () => void;
  focusPane: (paneKey: string | null) => void;
  setRatios: (ratios: ReadonlyArray<number>) => void;
  resetRatios: () => void;
  promoteSplitPane: (
    target: SplitPaneTarget | ScopedThreadRef,
    previousPrimary?: SplitPaneTarget | ScopedThreadRef | null,
  ) => void;
}

export type SplitViewStore = SplitViewState & SplitViewActions;

function toSplitPaneTarget(
  value: SplitPaneTarget | ScopedThreadRef | null | undefined,
): SplitPaneTarget | null {
  if (!value) return null;
  if ("kind" in value) return value;
  return { kind: "server", threadRef: value };
}

export function equalPaneRatios(totalPanes: number): ReadonlyArray<number> {
  if (totalPanes <= 1) return [];
  const weight = 1 / totalPanes;
  return Array.from({ length: totalPanes }, () => weight);
}

export function normalizePaneRatios(
  ratios: ReadonlyArray<number>,
  totalPanes: number,
): ReadonlyArray<number> {
  if (totalPanes <= 1) return [];
  if (ratios.length !== totalPanes) return equalPaneRatios(totalPanes);
  const minRatio = Math.min(MIN_SPLIT_PANE_RATIO, 1 / totalPanes);
  const clamped = ratios.map((value) =>
    Number.isFinite(value) && value > 0 ? Math.max(minRatio, value) : 1 / totalPanes,
  );
  const sum = clamped.reduce((acc, value) => acc + value, 0);
  if (!Number.isFinite(sum) || sum <= 0) return equalPaneRatios(totalPanes);
  return clamped.map((value) => value / sum);
}

export function resizeAdjacentPaneRatios(
  currentRatios: ReadonlyArray<number>,
  leftIndex: number,
  deltaRatio: number,
): ReadonlyArray<number> {
  const totalPanes = currentRatios.length;
  if (totalPanes < 2 || leftIndex < 0 || leftIndex >= totalPanes - 1) {
    return currentRatios;
  }
  const normalized = normalizePaneRatios(currentRatios, totalPanes);
  const left = normalized[leftIndex]!;
  const right = normalized[leftIndex + 1]!;
  const pairTotal = left + right;
  const minRatio = Math.min(MIN_SPLIT_PANE_RATIO, pairTotal / 2);
  const nextLeft = Math.max(minRatio, Math.min(pairTotal - minRatio, left + deltaRatio));
  const nextRight = pairTotal - nextLeft;
  return normalized.map((value, index) => {
    if (index === leftIndex) return nextLeft;
    if (index === leftIndex + 1) return nextRight;
    return value;
  });
}

function sanitizePersistedPanes(raw: unknown): ReadonlyArray<SplitPaneTarget> {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: SplitPaneTarget[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as {
      kind?: unknown;
      environmentId?: unknown;
      threadId?: unknown;
      draftId?: unknown;
    };
    let target: SplitPaneTarget | null = null;
    if (record.kind === "draft") {
      if (typeof record.draftId === "string" && record.draftId.length > 0) {
        target = { kind: "draft", draftId: record.draftId as DraftId };
      }
    } else if (
      typeof record.environmentId === "string" &&
      record.environmentId.length > 0 &&
      typeof record.threadId === "string" &&
      record.threadId.length > 0
    ) {
      target = {
        kind: "server",
        threadRef: scopeThreadRef(
          record.environmentId as EnvironmentId,
          record.threadId as ThreadId,
        ),
      };
    }
    if (!target) continue;
    const key = splitPaneKey(target);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(target);
    if (result.length >= MAX_SPLIT_PANES) break;
  }
  return result;
}

function readPersistedSplitViewState(): SplitViewState {
  if (typeof window === "undefined") {
    return { panes: [], focusedPaneKey: null, ratios: [] };
  }
  try {
    const raw = window.localStorage.getItem(SPLIT_VIEW_STORAGE_KEY);
    if (!raw) return { panes: [], focusedPaneKey: null, ratios: [] };
    const parsed = JSON.parse(raw) as PersistedSplitViewState;
    const panes = sanitizePersistedPanes(parsed.panes);
    const totalPanes = panes.length + 1;
    const ratios = Array.isArray(parsed.ratios)
      ? normalizePaneRatios(parsed.ratios, totalPanes)
      : equalPaneRatios(totalPanes);
    return { panes, focusedPaneKey: null, ratios };
  } catch {
    return { panes: [], focusedPaneKey: null, ratios: [] };
  }
}

function writePersistedSplitViewState(state: Pick<SplitViewState, "panes" | "ratios">): void {
  if (typeof window === "undefined") return;
  try {
    if (state.panes.length === 0) {
      window.localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY);
      return;
    }
    const payload: PersistedSplitViewState = {
      panes: state.panes.map((pane) =>
        pane.kind === "draft"
          ? { kind: "draft", draftId: pane.draftId }
          : {
              kind: "server",
              environmentId: pane.threadRef.environmentId,
              threadId: pane.threadRef.threadId,
            },
      ),
      ratios: state.ratios,
    };
    window.localStorage.setItem(SPLIT_VIEW_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

const initial = readPersistedSplitViewState();

export const useSplitViewStore = create<SplitViewStore>((set, get) => {
  const openTarget = (target: SplitPaneTarget, primaryKey: string | null) => {
    const targetKey = splitPaneKey(target);
    if (primaryKey !== null && targetKey === primaryKey) {
      set({ focusedPaneKey: null });
      return;
    }
    const current = get().panes;
    if (current.some((pane) => splitPaneKey(pane) === targetKey)) {
      set({ focusedPaneKey: targetKey });
      return;
    }
    const nextPanes =
      current.length >= MAX_SPLIT_PANES
        ? [...current.slice(0, MAX_SPLIT_PANES - 1), target]
        : [...current, target];
    const nextRatios = equalPaneRatios(nextPanes.length + 1);
    writePersistedSplitViewState({ panes: nextPanes, ratios: nextRatios });
    set({ panes: nextPanes, ratios: nextRatios, focusedPaneKey: targetKey });
  };

  return {
    panes: initial.panes,
    focusedPaneKey: initial.focusedPaneKey,
    ratios: initial.ratios,

    openSplitPane: (ref, primaryRef = null) => {
      openTarget(
        { kind: "server", threadRef: ref },
        primaryRef ? scopedThreadKey(primaryRef) : null,
      );
    },

    openDraftSplitPane: (draftId, primaryDraftId = null) => {
      openTarget({ kind: "draft", draftId }, primaryDraftId ? `draft:${primaryDraftId}` : null);
    },

    replaceDraftPaneWithServer: (draftId, ref) => {
      const draftKey = `draft:${draftId}`;
      const serverKey = scopedThreadKey(ref);
      const current = get().panes;
      const draftIndex = current.findIndex((pane) => splitPaneMatchesDraftId(pane, draftId));
      if (draftIndex === -1) return;
      const existingServerIndex = current.findIndex((pane) => splitPaneMatchesThreadRef(pane, ref));
      let nextPanes: SplitPaneTarget[];
      let nextRatios: ReadonlyArray<number>;
      if (existingServerIndex !== -1) {
        nextPanes = current.filter((_, index) => index !== draftIndex);
        nextRatios = equalPaneRatios(nextPanes.length + 1);
      } else {
        nextPanes = current.map((pane, index) =>
          index === draftIndex
            ? { kind: "server" as const, threadRef: ref, handoffKey: draftKey }
            : pane,
        );
        nextRatios = normalizePaneRatios(get().ratios, nextPanes.length + 1);
      }
      const nextFocused = get().focusedPaneKey === draftKey ? serverKey : get().focusedPaneKey;
      writePersistedSplitViewState({ panes: nextPanes, ratios: nextRatios });
      set({ panes: nextPanes, ratios: nextRatios, focusedPaneKey: nextFocused });
    },

    toggleSplitPane: (ref, primaryRef = null) => {
      const exists = get().panes.some((pane) => splitPaneMatchesThreadRef(pane, ref));
      if (exists) {
        get().closeSplitPane(ref);
      } else {
        get().openSplitPane(ref, primaryRef);
      }
    },

    closeSplitPane: (ref) => {
      get().closeSplitPaneByKey(scopedThreadKey(ref));
    },

    closeSplitPaneByKey: (paneKey) => {
      const current = get().panes;
      const nextPanes = current.filter((pane) => splitPaneKey(pane) !== paneKey);
      if (nextPanes.length === current.length) return;
      const nextRatios = equalPaneRatios(nextPanes.length + 1);
      const nextFocused = get().focusedPaneKey === paneKey ? null : get().focusedPaneKey;
      writePersistedSplitViewState({ panes: nextPanes, ratios: nextRatios });
      set({ panes: nextPanes, ratios: nextRatios, focusedPaneKey: nextFocused });
    },

    closeAllSplitPanes: () => {
      if (get().panes.length === 0 && get().focusedPaneKey === null) return;
      writePersistedSplitViewState({ panes: [], ratios: [] });
      set({ panes: [], ratios: [], focusedPaneKey: null });
    },

    focusPane: (paneKey) => {
      if (get().focusedPaneKey === paneKey) return;
      set({ focusedPaneKey: paneKey });
    },

    setRatios: (ratios) => {
      const totalPanes = get().panes.length + 1;
      const nextRatios = normalizePaneRatios(ratios, totalPanes);
      writePersistedSplitViewState({ panes: get().panes, ratios: nextRatios });
      set({ ratios: nextRatios });
    },

    resetRatios: () => {
      const totalPanes = get().panes.length + 1;
      const nextRatios = equalPaneRatios(totalPanes);
      writePersistedSplitViewState({ panes: get().panes, ratios: nextRatios });
      set({ ratios: nextRatios });
    },

    promoteSplitPane: (targetInput, previousPrimaryInput = null) => {
      const target = toSplitPaneTarget(targetInput);
      if (!target) return;
      const previousPrimary = toSplitPaneTarget(previousPrimaryInput);
      const targetKey = splitPaneKey(target);
      const prevKey = previousPrimary ? splitPaneKey(previousPrimary) : null;
      const current = get().panes;
      const targetIndex = current.findIndex((pane) => splitPaneKey(pane) === targetKey);
      if (targetIndex === -1) return;
      const nextPanes = [...current];
      if (
        previousPrimary !== null &&
        prevKey !== null &&
        prevKey !== targetKey &&
        !current.some((pane) => splitPaneKey(pane) === prevKey)
      ) {
        nextPanes[targetIndex] = previousPrimary;
      } else {
        nextPanes.splice(targetIndex, 1);
      }
      const nextRatios =
        nextPanes.length === current.length
          ? normalizePaneRatios(get().ratios, nextPanes.length + 1)
          : equalPaneRatios(nextPanes.length + 1);
      writePersistedSplitViewState({ panes: nextPanes, ratios: nextRatios });
      set({ panes: nextPanes, ratios: nextRatios, focusedPaneKey: null });
    },
  };
});
