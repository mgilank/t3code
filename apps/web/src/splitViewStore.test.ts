import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { DraftId } from "./composerDraftStore";
import {
  equalPaneRatios,
  MAX_SPLIT_PANES,
  MIN_SPLIT_PANE_RATIO,
  normalizePaneRatios,
  resizeAdjacentPaneRatios,
  SPLIT_VIEW_STORAGE_KEY,
  splitPaneKey,
  splitPaneRenderKey,
  useSplitViewStore,
} from "./splitViewStore";

const envId = "env-1" as EnvironmentId;
const refOf = (id: string) => scopeThreadRef(envId, id as ThreadId);
const draftOf = (id: string) => id as DraftId;

describe("splitViewStore", () => {
  beforeEach(() => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(SPLIT_VIEW_STORAGE_KEY);
    }
    useSplitViewStore.setState({ panes: [], focusedPaneKey: null, ratios: [] });
  });

  it("opens, focuses, and toggles split panes without duplicating primary or existing panes", () => {
    const primary = refOf("thread-main");
    const second = refOf("thread-2");

    useSplitViewStore.getState().openSplitPane(primary, primary);
    expect(useSplitViewStore.getState().panes).toEqual([]);
    expect(useSplitViewStore.getState().focusedPaneKey).toBeNull();

    useSplitViewStore.getState().openSplitPane(second, primary);
    expect(useSplitViewStore.getState().panes).toEqual([{ kind: "server", threadRef: second }]);
    expect(useSplitViewStore.getState().focusedPaneKey).toBe(scopedThreadKey(second));
    expect(useSplitViewStore.getState().ratios).toEqual([0.5, 0.5]);

    useSplitViewStore.getState().focusPane(null);
    useSplitViewStore.getState().openSplitPane(second, primary);
    expect(useSplitViewStore.getState().panes).toEqual([{ kind: "server", threadRef: second }]);
    expect(useSplitViewStore.getState().focusedPaneKey).toBe(scopedThreadKey(second));

    useSplitViewStore.getState().toggleSplitPane(second, primary);
    expect(useSplitViewStore.getState().panes).toEqual([]);
    expect(useSplitViewStore.getState().focusedPaneKey).toBeNull();
    expect(useSplitViewStore.getState().ratios).toEqual([]);
  });

  it("opens draft split panes and promotes them seamlessly to server panes", () => {
    const draftId = draftOf("draft-1");
    const promotedRef = refOf("thread-promoted");

    useSplitViewStore.getState().openDraftSplitPane(draftId, draftId);
    expect(useSplitViewStore.getState().panes).toEqual([]);

    useSplitViewStore.getState().openDraftSplitPane(draftId);
    expect(useSplitViewStore.getState().panes).toEqual([{ kind: "draft", draftId }]);
    expect(useSplitViewStore.getState().focusedPaneKey).toBe(`draft:${draftId}`);
    expect(useSplitViewStore.getState().ratios).toEqual([0.5, 0.5]);

    useSplitViewStore.getState().setRatios([0.4, 0.6]);
    useSplitViewStore.getState().replaceDraftPaneWithServer(draftId, promotedRef);

    const [promotedPane] = useSplitViewStore.getState().panes;
    expect(promotedPane).toEqual({
      kind: "server",
      threadRef: promotedRef,
      handoffKey: `draft:${draftId}`,
    });
    expect(splitPaneRenderKey(promotedPane!)).toBe(`draft:${draftId}`);
    expect(splitPaneKey(promotedPane!)).toBe(scopedThreadKey(promotedRef));
    expect(useSplitViewStore.getState().focusedPaneKey).toBe(scopedThreadKey(promotedRef));
    expect(useSplitViewStore.getState().ratios[0]).toBeCloseTo(0.4, 5);
    expect(useSplitViewStore.getState().ratios[1]).toBeCloseTo(0.6, 5);
  });

  it("deduplicates when a promoted draft matches an already-open server pane", () => {
    const draftId = draftOf("draft-dup");
    const existingRef = refOf("thread-existing");

    useSplitViewStore.getState().openSplitPane(existingRef);
    useSplitViewStore.getState().openDraftSplitPane(draftId);
    expect(useSplitViewStore.getState().panes).toHaveLength(2);

    useSplitViewStore.getState().replaceDraftPaneWithServer(draftId, existingRef);
    expect(useSplitViewStore.getState().panes).toEqual([
      { kind: "server", threadRef: existingRef },
    ]);
    expect(useSplitViewStore.getState().focusedPaneKey).toBe(scopedThreadKey(existingRef));
  });

  it("caps extra panes at MAX_SPLIT_PANES by replacing the last slot", () => {
    const primary = refOf("thread-0");
    for (let i = 1; i <= MAX_SPLIT_PANES + 1; i += 1) {
      useSplitViewStore.getState().openSplitPane(refOf(`thread-${i}`), primary);
    }
    const panes = useSplitViewStore.getState().panes;
    expect(panes).toHaveLength(MAX_SPLIT_PANES);
    const last = panes.at(-1);
    expect(last?.kind).toBe("server");
    if (last?.kind === "server") {
      expect(last.threadRef.threadId).toBe(`thread-${MAX_SPLIT_PANES + 1}`);
    }
  });

  it("swaps promoted pane with the previous primary pane", () => {
    const primary = refOf("thread-a");
    const second = refOf("thread-b");
    useSplitViewStore.getState().openSplitPane(second, primary);
    useSplitViewStore.getState().promoteSplitPane(second, primary);

    expect(useSplitViewStore.getState().panes).toEqual([{ kind: "server", threadRef: primary }]);
    expect(useSplitViewStore.getState().focusedPaneKey).toBeNull();
  });

  it("normalizes and resizes adjacent pane ratios within min bounds", () => {
    expect(equalPaneRatios(1)).toEqual([]);
    expect(equalPaneRatios(2)).toEqual([0.5, 0.5]);

    const normalized = normalizePaneRatios([2, 6], 2);
    expect(normalized[0]).toBeCloseTo(0.25, 5);
    expect(normalized[1]).toBeCloseTo(0.75, 5);

    const resized = resizeAdjacentPaneRatios([0.5, 0.5], 0, 0.45);
    expect(resized[0]).toBeCloseTo(1 - MIN_SPLIT_PANE_RATIO, 5);
    expect(resized[1]).toBeCloseTo(MIN_SPLIT_PANE_RATIO, 5);
  });
});
