import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  searchInspo,
  authErrorMessages,
  editorRequest,
  type Collection,
  type OwnerSession,
} from "../../lib/inspo";
import { InspoCard, InspoDetail } from "./InspoContent";
import { useBrowserLayoutEffect, useCanvas, useCanvasLayout } from "./canvas";
import type { InspoItem } from "./types";
import { Icon, iconButton, textButton, unavailable } from "./ui";

const InspoAddDialog = lazy(() => import("./InspoAddDialog"));

/** Shown when the page couldn't be given its items. It keeps asking for them,
 * and becomes the board once they arrive. */
export function InspoOutage() {
  const [found, setFound] = useState<Collection | null>(null);
  const [checking, setChecking] = useState(false);
  const request = useRef<AbortController | null>(null);

  const check = async () => {
    // One at a time: a database that is down can take seconds to say so.
    if (document.hidden || request.current) return;
    const controller = (request.current = new AbortController());
    setChecking(true);
    try {
      setFound(
        await editorRequest<Collection>("items", { signal: controller.signal }),
      );
    } catch {
      // Still down: the next check may find it back.
    }
    request.current = null;
    setChecking(false);
  };

  useEffect(() => {
    if (found) return;
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, 15_000);
    return () => {
      request.current?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [found]);

  if (found) return <InspoBoard {...found} />;

  return (
    <main className={unavailable}>
      <div className="grid justify-items-center gap-3 p-6 text-center">
        <h1>Homelab is down</h1>
        <p className="text-[14px] text-inspo-muted">
          The board will appear here once it’s back.
        </p>
        <button
          className={`${textButton} cursor-pointer p-2`}
          onClick={() => void check()}
        >
          {checking ? "Checking…" : "Try again"}
        </button>
      </div>
    </main>
  );
}

export default function InspoBoard({ items, version }: Collection) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<InspoItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [signInError, setSignInError] = useState("");
  const [collection, setCollection] = useState<InspoItem[]>(items);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [owner, setOwner] = useState(false);
  // Cards get their places in the browser. Until then they stay hidden, so none
  // are seen jumping, and no images load for places they won't keep.
  const [placed, setPlaced] = useState(false);
  useBrowserLayoutEffect(() => setPlaced(true), []);
  const searchRef = useRef<HTMLInputElement>(null);
  const knownVersion = useRef(version);
  const mutations = useRef(0);
  const searching = !!query.trim();
  const isCanvas = !searching;
  const results = useMemo(
    () => searchInspo(collection, query),
    [collection, query],
  );
  // The viewport only mounts with results, so the first item starts the camera.
  const { viewportRef, sceneRef, zoomAt, reveal } = useCanvas(
    isCanvas && results.length > 0,
  );
  useCanvasLayout(sceneRef, results, isCanvas && placed);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("editor") !== "1") return;
    setAdding(true);
    const reason = url.searchParams.get("auth_error");
    if (reason)
      setSignInError(
        authErrorMessages[reason] ?? authErrorMessages.failed ?? "",
      );
    url.searchParams.delete("editor");
    url.searchParams.delete("auth_error");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, []);

  // Visitors keep the items the page came with. The owner's board follows what
  // they add or delete elsewhere.
  useEffect(() => {
    if (!owner) return;
    let controller: AbortController | null = null;
    const refresh = () => {
      // A hidden tab catches up on its next focus.
      if (document.hidden) return;
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      // An older snapshot must not undo a local add or delete.
      const before = mutations.current;
      editorRequest<Partial<Collection> & Pick<Collection, "version">>(
        `items?since=${encodeURIComponent(knownVersion.current)}`,
        { signal },
      )
        .then(({ items: next, version: latest }) => {
          // Sent without items when nothing changed.
          if (!next || signal.aborted || before !== mutations.current) return;
          knownVersion.current = latest;
          // Unchanged items keep their identity, sparing a new layout.
          setCollection((current) =>
            JSON.stringify(current) === JSON.stringify(next) ? current : next,
          );
          setSelected((current) =>
            current
              ? (next.find((item) => item.id === current.id) ?? null)
              : null,
          );
        })
        .catch(() => {
          // SSR already supplied a successful snapshot. Keep it visible and
          // retry on the next focus or poll instead of discarding an open form.
        });
    };
    refresh();
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      controller?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [owner]);

  const checkOwner = () =>
    editorRequest<OwnerSession>("session")
      .then((session) => setOwner(session.authenticated))
      .catch(() => setOwner(false));
  useEffect(() => {
    checkOwner();
    window.addEventListener("focus", checkOwner);
    return () => window.removeEventListener("focus", checkOwner);
  }, []);

  const deleteItem = async (item: InspoItem) => {
    if (!window.confirm(`Delete “${item.title}”? This can’t be undone.`))
      return;
    try {
      await editorRequest(`items/${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      mutations.current++;
      setCollection((current) =>
        current.filter((entry) => entry.id !== item.id),
      );
      setSelected((current) => (current?.id === item.id ? null : current));
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "That didn’t work.",
      );
      checkOwner();
    }
  };

  useEffect(() => {
    if (!addedId) return;
    const frame = requestAnimationFrame(() => {
      const card = sceneRef.current?.querySelector<HTMLElement>(
        `[data-inspo-id="${CSS.escape(addedId)}"]`,
      );
      if (card) {
        const focus = () =>
          card
            .querySelector<HTMLButtonElement>("button")
            ?.focus({ preventScroll: true });
        if (isCanvas) {
          reveal(card);
          // Wait for the camera paint before focus can reveal the card again.
          requestAnimationFrame(focus);
        } else {
          card.scrollIntoView({ block: "center" });
          focus();
        }
      }
      setAddedId(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [addedId, isCanvas]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const editing =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          /INPUT|TEXTAREA|SELECT/.test(target.tagName));
      if (
        event.key === "/" &&
        !editing &&
        !selected &&
        !adding &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [selected, adding]);

  return (
    <div
      className={`relative bg-inspo-bg font-print text-[14px] leading-normal text-inspo-ink [-webkit-tap-highlight-color:transparent] [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-5 [&_:focus-visible]:outline-[#c3d6e2] [&_a]:underline-offset-4 [&_a:hover]:underline [&_button]:cursor-pointer [&_button:disabled]:cursor-default [&_button:disabled]:opacity-35 ${
        isCanvas
          ? "flex h-dvh min-h-[540px] flex-col overflow-hidden select-none"
          : "min-h-dvh select-text"
      }`}
    >
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-5 focus:z-10 focus:bg-inspo-ink focus:p-3 focus:text-inspo-bg"
        href="#inspo-collection"
      >
        Skip to collection
      </a>
      <h1 className="sr-only">Inspiration collection</h1>
      <a
        className="absolute top-6 right-6 z-2 flex h-[43px] items-center border border-inspo-line bg-inspo-bg px-3 text-[13px] text-inspo-muted hover:border-inspo-muted hover:text-inspo-ink max-[540px]:top-[80px]"
        href="/"
      >
        ← Portfolio
      </a>
      <div className="absolute top-6 left-6 z-2 flex w-[min(351px,calc(100%-48px))] gap-2">
        <div
          className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 border border-inspo-line bg-inspo-bg px-3 text-inspo-muted focus-within:border-inspo-muted"
          role="search"
        >
          <Icon name="search" className="w-4 shrink-0" />
          <input
            ref={searchRef}
            className="h-[44px] w-full min-w-0 bg-transparent py-2.5 text-[13px] text-inspo-ink outline-none! placeholder:text-inspo-muted [&::-webkit-search-cancel-button]:hidden"
            type="search"
            aria-label="Search collection"
            aria-describedby="inspo-search-help"
            aria-controls="inspo-collection"
            placeholder="Find something…"
            maxLength={200}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setQuery("");
                event.currentTarget.blur();
              }
            }}
          />
          {query ? (
            <button
              className={`${iconButton} h-[44px] w-[44px] min-w-[44px]`}
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          ) : (
            <kbd className="border border-inspo-line px-1.5 font-print text-[12px] leading-[normal]">
              /
            </kbd>
          )}
          <span className="sr-only" id="inspo-search-help">
            Search titles, sources, and text. Small spelling mistakes are okay.
          </span>
        </div>
        <button
          className="grid h-[44px] flex-[0_0_44px] place-items-center border border-inspo-line bg-inspo-bg hover:border-inspo-muted"
          aria-label="Add item"
          aria-haspopup="dialog"
          onClick={() => setAdding(true)}
        >
          <Icon name="plus" />
        </button>
      </div>
      {isCanvas && results.length > 0 && (
        <div className="absolute right-6 bottom-6 z-2 grid border border-inspo-line bg-inspo-bg">
          <button
            className={`${iconButton} size-[44px]`}
            aria-label="Zoom in"
            onClick={() => zoomAt(1.2)}
          >
            <Icon name="plus" />
          </button>
          <button
            className={`${iconButton} size-[44px] border-t border-inspo-line`}
            aria-label="Zoom out"
            onClick={() => zoomAt(1 / 1.2)}
          >
            <Icon name="minus" />
          </button>
        </div>
      )}
      <span
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {results.length}{" "}
        {searching
          ? `match${results.length === 1 ? "" : "es"}`
          : `thing${results.length === 1 ? "" : "s"}`}
      </span>
      <main
        id="inspo-collection"
        className={`relative ${isCanvas ? "min-h-0 flex-1" : "min-h-80"}`}
        aria-label={
          searching ? "Collection search results" : "Inspiration collection"
        }
      >
        {!results.length ? (
          <div className="flex min-h-[50dvh] flex-col items-center justify-center gap-3 p-10 text-center">
            <Icon
              name="search"
              width="28"
              height="28"
              className="mb-2 text-inspo-muted"
            />
            <h2 className="text-[22px] font-normal">
              {collection.length
                ? "Nothing here just yet."
                : "Room for something good."}
            </h2>
            <p className="mb-2.5 text-inspo-muted">
              {collection.length
                ? "Try a different word."
                : "The collection is waiting for its first addition."}
            </p>
            {searching && (
              <button className={textButton} onClick={() => setQuery("")}>
                Show everything
              </button>
            )}
          </div>
        ) : (
          <div
            ref={viewportRef}
            className={`outline-offset-[-5px]! ${
              isCanvas
                ? "absolute inset-0 cursor-grab touch-none overflow-hidden data-dragging:cursor-grabbing"
                : ""
            }`}
            tabIndex={isCanvas ? 0 : -1}
            role={isCanvas ? "region" : undefined}
            aria-label={isCanvas ? "Explorable canvas" : undefined}
            aria-describedby={isCanvas ? "inspo-canvas-help" : undefined}
          >
            <div
              ref={sceneRef}
              hidden={!placed}
              className={
                isCanvas
                  ? "absolute top-0 left-0 m-0 h-[1800px] w-[2400px] max-w-none origin-top-left p-0 will-change-transform"
                  : "columns-[4_250px] gap-x-12 px-10 pt-[145px] pb-10 md:pt-[100px] max-[1001px]:columns-[3_220px] max-[1001px]:gap-x-8 max-md:columns-2 max-md:gap-x-5 max-md:px-5 max-md:pb-7 max-xs:mx-auto max-xs:max-w-[400px] max-xs:columns-1 max-xs:px-[30px] max-xs:pb-[30px] min-[1700px]:[column-count:5]"
              }
            >
              {results.map((item) => (
                <InspoCard
                  key={item.id}
                  item={item}
                  canvas={isCanvas}
                  onOpen={setSelected}
                  onDelete={owner ? deleteItem : undefined}
                />
              ))}
            </div>
          </div>
        )}
      </main>
      <p className="sr-only" id="inspo-canvas-help">
        Drag or scroll to move. Pinch or use the zoom buttons to zoom. When the
        canvas is focused, use arrow keys to move, plus and minus to zoom, and
        Home to reset. Tab to explore individual items.
      </p>
      {selected && (
        <InspoDetail
          key={selected.id}
          item={selected}
          onClose={() => setSelected(null)}
        />
      )}
      {adding && (
        <Suspense>
          <InspoAddDialog
            initialError={signInError}
            onClose={() => {
              setAdding(false);
              setSignInError("");
              checkOwner();
            }}
            onAdded={(item, dismissed) => {
              mutations.current++;
              setCollection((current) => [
                ...current.filter((entry) => entry.id !== item.id),
                item,
              ]);
              if (dismissed) return;
              setQuery("");
              setAdding(false);
              setAddedId(item.id);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
