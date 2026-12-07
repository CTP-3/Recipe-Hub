"use client";

// The cookbook book view, opened by tapping a cookbook card. A modal
// <dialog> over everything:
// 1. Opening: a book (about 270x360 on phones, larger on wider screens) whose
//    emerald cover (the cookbook's icon in a cream circle, its name and
//    recipe count) swings open on its left spine (CSS 3D rotateY), showing
//    the Contents page underneath.
// 2. Pages: a close (X) button, "<name> · page 2 of 6", one large page with a
//    stacked-pages edge and a curled corner, and previous/next buttons with
//    page dots. Page 1 is Contents (recipe names with page numbers, plus Edit
//    and Delete); each recipe has its own page (art, title, time, servings,
//    "5 ingredients · 6 steps", Open recipe).
// Swipe, the buttons and the left/right arrow keys turn pages; Escape, the X
// and the browser back button close it. Only transform and opacity animate;
// with prefers-reduced-motion the cover is skipped and pages simply fade.
// An empty cookbook gets a friendly empty Contents page.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import RecipeCoverImage from "../RecipeCoverImage";
import { DISH_ART } from "../illustrations";
import { BackIcon, ChevronRightIcon, ClockIcon, UserIcon, XIcon } from "../icons";
import type { CookbookSummary } from "./CookbookSheet";
import { cookbookIconFor } from "./cookbook-icons";
import type { BookPage } from "../../lib/cookbook-pages";

// Horizontal drag (px) that turns a page.
const SWIPE_DISTANCE = 50;

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(query.matches);
    const update = () => setReduced(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

const ROUND =
  "flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-line bg-paper text-ink hover:bg-sage-soft disabled:opacity-40";

export default function CookbookBook({
  cookbook,
  onClose,
  onEdit,
  onDelete,
}: {
  cookbook: CookbookSummary;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const reduced = usePrefersReducedMotion();
  const [phase, setPhase] = useState<"opening" | "pages">("opening");
  const [pages, setPages] = useState<BookPage[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<"next" | "prev">("next");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const Icon = cookbookIconFor(cookbook.icon);
  const total = (pages?.length ?? 0) + 1;

  // Load the pages.
  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const response = await fetch(`/api/cookbooks/${encodeURIComponent(cookbook.id)}`, { cache: "no-store" });
      const body = (await response.json().catch(() => null)) as { cookbook?: { pages?: BookPage[] } } | null;
      if (!response.ok || !Array.isArray(body?.cookbook?.pages)) throw new Error("bad response");
      setPages(body.cookbook.pages);
    } catch {
      setLoadError(true);
    }
  }, [cookbook.id]);
  useEffect(() => void load(), [load]);

  // Open as a modal, with one history entry so the back button closes it.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pushed = useRef(false);
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    if (!pushed.current) {
      window.history.pushState({ recipeHubBook: cookbook.id }, "");
      pushed.current = true;
    }
    const onPop = () => onCloseRef.current();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [cookbook.id]);

  // Closing goes back one history entry; the popstate handler closes.
  const close = useCallback(() => window.history.back(), []);

  useEffect(() => {
    if (reduced) setPhase("pages");
  }, [reduced]);

  const turn = useCallback(
    (step: 1 | -1) => {
      setIndex((current) => {
        const next = Math.min(total - 1, Math.max(0, current + step));
        if (next !== current) setDirection(step === 1 ? "next" : "prev");
        return next;
      });
      setConfirmDelete(false);
    },
    [total],
  );

  function goTo(page: number) {
    setDirection(page > index ? "next" : "prev");
    setIndex(page);
    setPhase("pages");
  }

  function onKeyDown(event: React.KeyboardEvent) {
    // Leave arrow keys alone inside a nested sheet (e.g. Edit cookbook).
    if ((event.target as HTMLElement).closest("dialog") !== dialog.current) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (phase === "opening") setPhase("pages");
      else turn(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      turn(-1);
    }
  }

  const page = index > 0 ? pages?.[index - 1] ?? null : null;
  const pageAnimation = reduced ? "motion-fade" : direction === "next" ? "book-page-next" : "book-page-prev";

  const contents = (
    <div className="flex h-full flex-col">
      <h2 className="font-display text-[1.75rem] font-bold">Contents</h2>
      <hr className="mt-3 border-divider" />
      {loadError ? (
        <div role="alert" className="mt-4 text-sm">
          Couldn&apos;t open this cookbook.{" "}
          <button type="button" onClick={() => void load()} className="min-h-11 font-bold text-brand underline">
            Try again
          </button>
        </div>
      ) : !pages ? (
        <p role="status" className="mt-4 text-sm text-ink-soft">
          Loading…
        </p>
      ) : pages.length === 0 ? (
        <div className="mt-6 text-center">
          <p className="font-display text-lg font-bold">Nothing in here yet</p>
          <p className="mt-1 text-sm text-ink-soft">
            Open any recipe, tap Save to cookbook and pick “{cookbook.name}”.
          </p>
        </div>
      ) : (
        <ol className="mt-2 min-h-0 flex-1 overflow-y-auto">
          {pages.map((item, position) => (
            <li key={item.savedId}>
              <button
                type="button"
                onClick={() => goTo(position + 1)}
                className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left text-base hover:text-brand"
              >
                <span className="min-w-0 break-words">{item.title}</span>
                <span className="shrink-0 text-ink-soft">{position + 2}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );

  return (
    <dialog
      ref={dialog}
      aria-label={`${cookbook.name} cookbook`}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={onKeyDown}
      className="decor-bg m-0 h-dvh max-h-none w-full max-w-none p-0 text-ink backdrop:bg-cream"
    >
      <div className="mx-auto flex h-full max-w-[45rem] flex-col px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={close}
            aria-label={phase === "opening" ? "Back to cookbooks" : "Close cookbook"}
            className={ROUND}
          >
            {phase === "opening" ? <BackIcon width={22} height={22} /> : <XIcon width={22} height={22} />}
          </button>
          {phase === "pages" && (
            <p aria-live="polite" className="min-w-0 flex-1 truncate text-center text-base font-bold text-ink-soft">
              {cookbook.name} · page {index + 1} of {total}
            </p>
          )}
          {phase === "pages" && <span className="w-12 shrink-0" aria-hidden="true" />}
        </div>

        {phase === "opening" ? (
          // Frames 1-2: the cover swings open on its spine over the Contents page.
          <div className="flex flex-1 items-center justify-center">
            <div className="relative aspect-[3/4] w-[min(17rem,70vw,calc((100dvh-10rem)*0.75))] [perspective:1400px] sm:w-[min(21rem,calc((100dvh-10rem)*0.75))] lg:w-[min(24rem,calc((100dvh-10rem)*0.75))]">
              <div className="absolute inset-0 rounded-r-[22px] border-[1.5px] border-line bg-paper p-5 shadow-[0_18px_40px_rgb(23_55_42/0.18)]">
                {contents}
              </div>
              <button
                type="button"
                onClick={() => setPhase("pages")}
                onAnimationEnd={() => setPhase("pages")}
                aria-label={`Open ${cookbook.name}`}
                className="book-cover-open absolute inset-0 flex origin-left flex-col items-center justify-center gap-4 rounded-r-[22px] bg-brand px-5 text-center text-paper shadow-[0_18px_40px_rgb(23_55_42/0.25)] [backface-visibility:hidden] [transform-style:preserve-3d]"
              >
                <span className="flex h-20 w-20 items-center justify-center rounded-full bg-cream text-brand">
                  <Icon width={36} height={36} aria-hidden="true" />
                </span>
                <span className="break-words font-display text-[1.75rem] font-bold leading-tight">{cookbook.name}</span>
                <span className="text-sm opacity-80">
                  {cookbook.recipeCount} recipe{cookbook.recipeCount === 1 ? "" : "s"}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Frame 3: one page at a time. */}
            <div
              className="relative mt-4 min-h-0 flex-1 touch-pan-y [perspective:1400px]"
              onPointerDown={(event) => {
                drag.current = { x: event.clientX, y: event.clientY };
              }}
              onPointerUp={(event) => {
                const start = drag.current;
                drag.current = null;
                if (!start) return;
                const dx = event.clientX - start.x;
                const dy = event.clientY - start.y;
                if (Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy)) turn(dx < 0 ? 1 : -1);
              }}
              onPointerCancel={() => {
                drag.current = null;
              }}
            >
              <div
                key={index}
                className={`${pageAnimation} relative flex h-full flex-col overflow-hidden rounded-[24px] rounded-br-[64px] border-[1.5px] border-line bg-paper p-6 shadow-[5px_5px_0_-1px_var(--color-paper),5px_5px_0_0_var(--color-line),10px_10px_0_-1px_var(--color-paper),10px_10px_0_0_var(--color-line),0_18px_40px_rgb(23_55_42/0.12)]`}
              >
                {/* Inner spine shadow and the curled bottom-right corner. */}
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-track/80 to-transparent" />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-0 right-0 h-16 w-16 rounded-tl-[64px] bg-gradient-to-br from-paper via-track to-line"
                />
                {index === 0 ? (
                  <>
                    {contents}
                    {pages && (
                      <div className="relative mt-4 flex flex-wrap gap-2 pr-14">
                        <button
                          type="button"
                          onClick={onEdit}
                          className="min-h-11 rounded-full border-[1.5px] border-brand px-4 text-sm font-bold text-brand hover:bg-sage-soft"
                        >
                          Edit name or icon
                        </button>
                        {confirmDelete ? (
                          <button
                            type="button"
                            onClick={onDelete}
                            className="min-h-11 rounded-full bg-terracotta-dark px-4 text-sm font-bold text-paper"
                          >
                            Yes, delete cookbook
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(true)}
                            className="min-h-11 rounded-full border-[1.5px] border-terracotta-dark px-4 text-sm font-bold text-terracotta-dark"
                          >
                            Delete cookbook
                          </button>
                        )}
                      </div>
                    )}
                  </>
                ) : page ? (
                  <div className="relative flex h-full flex-col items-center overflow-y-auto text-center">
                    <div className="flex aspect-square w-[min(11rem,40dvh)] shrink-0 items-center justify-center overflow-hidden rounded-full bg-sage-soft">
                      <RecipeCoverImage
                        src={page.image}
                        alt=""
                        className="h-full w-full object-cover"
                        fallback={(() => {
                          const Art = DISH_ART[(index - 1) % DISH_ART.length].Art;
                          return <Art className="h-[70%] w-[80%]" />;
                        })()}
                      />
                    </div>
                    <h2 className="mt-5 break-words font-display text-[2rem] font-bold leading-tight">{page.title}</h2>
                    <p className="mt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-base text-ink-soft">
                      {page.minutes ? (
                        <span className="inline-flex items-center gap-1.5">
                          <ClockIcon width={18} height={18} />
                          {page.minutes} min
                        </span>
                      ) : null}
                      {page.servings ? (
                        <span className="inline-flex items-center gap-1.5">
                          <UserIcon width={18} height={18} />
                          {page.servings} serving{page.servings === 1 ? "" : "s"}
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-2 text-base text-ink-soft">
                      {page.ingredientCount} ingredient{page.ingredientCount === 1 ? "" : "s"} · {page.stepCount} step
                      {page.stepCount === 1 ? "" : "s"}
                    </p>
                    <Link
                      href={page.href}
                      className="mb-2 mt-auto flex min-h-[52px] w-full max-w-sm items-center justify-center rounded-full bg-brand px-6 text-base font-bold text-white hover:bg-brand-dark"
                    >
                      Open recipe
                    </Link>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between gap-3">
              <button type="button" onClick={() => turn(-1)} disabled={index === 0} aria-label="Previous page" className={ROUND}>
                <BackIcon width={22} height={22} />
              </button>
              <ol aria-hidden="true" className="flex min-w-0 flex-wrap items-center justify-center gap-1.5">
                {Array.from({ length: total }, (_, dot) => (
                  <li
                    key={dot}
                    className={`h-2.5 rounded-full ${dot === index ? "w-8 bg-brand" : "w-2.5 bg-field"}`}
                  />
                ))}
              </ol>
              <button
                type="button"
                onClick={() => turn(1)}
                disabled={index >= total - 1}
                aria-label="Next page"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-dark disabled:opacity-40"
              >
                <ChevronRightIcon width={22} height={22} />
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
