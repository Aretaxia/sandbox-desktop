import { useNavigate } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  BookmarkIcon,
  BookOpenIcon,
  CheckIcon,
  CompassIcon,
  ListPlusIcon,
  MinusIcon,
  PlusIcon,
  QuoteIcon,
  SearchIcon,
  SendIcon,
  SlidersHorizontalIcon,
  StarIcon,
  Trash2Icon,
} from "lucide-react";
import { T, useGT, Var } from "gt-react";
import { type FormEvent, useId, useState } from "react";

import { isElectron } from "../../env";
import { useStartGeneralChat } from "../../hooks/useStartGeneralChat";
import { cn } from "../../lib/utils";
import { getActiveSpace, openCustomizeSpaceDialog, useSpacesStore } from "../../spacesStore";
import {
  addBookEntry,
  addBookHighlight,
  deleteBookEntry,
  deleteBookHighlight,
  lookupOpenLibraryBooks,
  setBookRating,
  setBookStatus,
  setReadingRoomView,
  setReadingYearlyGoal,
  updateBookProgress,
  useReadingRoomStore,
  type BookEntry,
  type OpenLibraryBookCandidate,
  type ReadingRoomView,
} from "../../readingRoomStore";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";

export function ReadingRoomSidebarNav({ onOpenApp }: { readonly onOpenApp?: () => void }) {
  const gt = useGT();
  const activeView = useReadingRoomStore((state) => state.activeView);
  const readingCount = useReadingRoomStore(
    (state) => state.books.filter((book) => book.status === "reading").length,
  );
  const finishedCount = useReadingRoomStore(
    (state) => state.books.filter((book) => book.status === "finished").length,
  );
  const yearlyGoal = useReadingRoomStore((state) => state.yearlyGoal);
  const pct = yearlyGoal > 0 ? Math.min(100, Math.round((finishedCount / yearlyGoal) * 100)) : 0;

  const items: ReadonlyArray<{
    readonly id: ReadingRoomView;
    readonly label: string;
    readonly Icon: typeof BookOpenIcon;
    readonly count?: number;
  }> = [
    { id: "shelf", label: gt`Shelf`, Icon: BookOpenIcon },
    { id: "reading", label: gt`Reading Now`, Icon: BookmarkIcon, count: readingCount },
    { id: "highlights", label: gt`Highlights`, Icon: QuoteIcon },
    { id: "wishlist", label: gt`Wishlist`, Icon: ListPlusIcon },
  ];

  return (
    <div className="flex flex-col gap-3">
      <nav aria-label={gt`Reading Room views`} className="flex flex-col gap-0.5">
        {items.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => {
                setReadingRoomView(item.id);
                onOpenApp?.();
              }}
              className={cn(
                "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-medium transition-colors",
                isActive
                  ? "bg-sidebar-row-hover text-sidebar-foreground shadow-xs"
                  : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover/60 hover:text-sidebar-foreground",
              )}
            >
              <item.Icon className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.count !== undefined && item.count > 0 ? (
                <span className="shrink-0 tabular-nums text-2xs text-sidebar-muted-foreground">
                  {item.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="flex flex-col gap-1.5 px-2.5">
        <div className="flex items-center justify-between text-2xs">
          <span className="font-medium text-sidebar-muted-foreground">
            <T>2026 Goal</T>
          </span>
          <span className="tabular-nums text-sidebar-foreground/90">
            {finishedCount} / {yearlyGoal}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-sidebar-border/60">
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    </div>
  );
}

export function ReadingRoomHomeCard({ onOpen }: { readonly onOpen: () => void }) {
  const readingCount = useReadingRoomStore(
    (state) => state.books.filter((book) => book.status === "reading").length,
  );
  const finishedCount = useReadingRoomStore(
    (state) => state.books.filter((book) => book.status === "finished").length,
  );
  const yearlyGoal = useReadingRoomStore((state) => state.yearlyGoal);

  return (
    <button
      type="button"
      onClick={() => {
        setReadingRoomView("shelf");
        onOpen();
      }}
      className="flex w-full cursor-pointer flex-col gap-2 rounded-2xl border border-border/75 bg-card/65 p-4 text-left transition-colors hover:border-border"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <BookOpenIcon className="size-4 text-primary" />
          <T>Reading Room</T>
        </span>
        <span className="text-2xs tabular-nums text-muted-foreground">
          {finishedCount} / {yearlyGoal}
        </span>
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        <T>
          <Var>{readingCount}</Var> books currently in progress
        </T>
      </p>
    </button>
  );
}

function BookCover({
  book,
  size = "md",
}: {
  readonly book: BookEntry;
  readonly size?: "sm" | "md";
}) {
  const dimensions = size === "sm" ? "h-26 w-[76px] rounded-md" : "h-32 w-22 rounded-lg";
  if (book.coverUrl) {
    return (
      <img
        src={book.coverUrl}
        alt={book.title}
        className={cn(
          dimensions,
          "shrink-0 object-cover shadow-xs ring-1 ring-inset ring-white/10",
        )}
      />
    );
  }
  return (
    <div
      aria-hidden
      className={cn(
        dimensions,
        "flex shrink-0 flex-col justify-end p-2 text-white shadow-xs ring-1 ring-inset ring-white/15",
      )}
      style={{
        background: `linear-gradient(155deg, ${book.accentColor}, color-mix(in srgb, ${book.accentColor} 58%, black))`,
      }}
    >
      <span className="line-clamp-3 font-serif text-3xs font-semibold leading-tight">
        {book.title}
      </span>
    </div>
  );
}

export function ReadingRoomCanvas() {
  const gt = useGT();
  const navigate = useNavigate();
  const startGeneralChat = useStartGeneralChat();
  const activeSpace = useSpacesStore(getActiveSpace);
  const activeView = useReadingRoomStore((state) => state.activeView);
  const books = useReadingRoomStore((state) => state.books);
  const highlights = useReadingRoomStore((state) => state.highlights);
  const yearlyGoal = useReadingRoomStore((state) => state.yearlyGoal);

  const manualBookFormId = useId();
  const [intent, setIntent] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [lookupQuery, setLookupQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<ReadonlyArray<OpenLibraryBookCandidate>>([]);
  const [manualTitle, setManualTitle] = useState("");
  const [manualAuthor, setManualAuthor] = useState("");
  const [manualPages, setManualPages] = useState("250");
  const [highlightDraftByBook, setHighlightDraftByBook] = useState<Record<string, string>>({});

  const readingBooks = books.filter((book) => book.status === "reading");
  const wishlistBooks = books.filter((book) => book.status === "to-read");
  const finishedBooks = books.filter((book) => book.status === "finished");
  const goalPct =
    yearlyGoal > 0 ? Math.min(100, Math.round((finishedBooks.length / yearlyGoal) * 100)) : 0;
  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (goalPct / 100) * circumference;

  const handleSearchOpenLibrary = async (event: FormEvent) => {
    event.preventDefault();
    if (!lookupQuery.trim()) return;
    setSearching(true);
    const results = await lookupOpenLibraryBooks(lookupQuery);
    setCandidates(results);
    setSearching(false);
  };

  const handleIntentSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = intent.trim();
    if (!trimmed) return;
    if (/^add\s+/i.test(trimmed)) {
      addBookEntry({ title: trimmed.replace(/^add\s+/i, "").trim(), status: "to-read" });
      setIntent("");
      return;
    }
    void startGeneralChat({ prompt: trimmed }).then((opened) => {
      if (opened) setIntent("");
    });
  };

  const handleAddManual = (event: FormEvent) => {
    event.preventDefault();
    if (!manualTitle.trim()) return;
    addBookEntry({
      title: manualTitle,
      author: manualAuthor,
      totalPages: Number(manualPages) || 250,
      status: activeView === "reading" ? "reading" : "to-read",
    });
    setManualTitle("");
    setManualAuthor("");
    setManualPages("250");
    setAddOpen(false);
  };

  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <WorkspacePageHeader
          electron={isElectron}
          className={cn(!isElectron && "border-b border-border/50")}
        >
          <div className="flex w-full min-w-0 items-center justify-between gap-2">
            <span className="truncate text-sm font-medium text-foreground">
              {activeView === "shelf" ? (
                <T>Reading Room</T>
              ) : activeView === "reading" ? (
                <T>Reading Now</T>
              ) : activeView === "highlights" ? (
                <T>Highlights</T>
              ) : (
                <T>Wishlist</T>
              )}
            </span>
            <div className="flex items-center gap-1.5 [-webkit-app-region:no-drag]">
              <Button type="button" size="xs" variant="outline" onClick={() => setAddOpen(true)}>
                <PlusIcon className="size-3.5" />
                <T>Add book</T>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => openCustomizeSpaceDialog(activeSpace.id)}
              >
                <SlidersHorizontalIcon className="size-3.5" />
                <T>Customize</T>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => void navigate({ to: "/discover" })}
              >
                <CompassIcon className="size-3.5" />
                <T>Discover</T>
              </Button>
            </div>
          </div>
        </WorkspacePageHeader>

        <div className="flex-1 overflow-y-auto px-6 py-7 scrollbar-gutter-both sm:px-10">
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            {activeView === "shelf" ? (
              <>
                <header className="flex flex-col gap-1">
                  <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                    <T>Reading Room</T>
                  </h1>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    <T>
                      <Var>{readingBooks.length}</Var> books in progress ·{" "}
                      <Var>{finishedBooks.length}</Var> finished this year
                    </T>
                  </p>
                </header>

                <form
                  onSubmit={handleIntentSubmit}
                  className="flex h-12 items-center gap-2 rounded-2xl border border-border/80 bg-card/75 px-3.5 shadow-xs transition-colors focus-within:border-ring/60"
                >
                  <SendIcon className="size-4 shrink-0 text-muted-foreground" />
                  <input
                    type="text"
                    value={intent}
                    onChange={(event) => setIntent(event.target.value)}
                    placeholder={gt`Add a book with "add Title", or ask about your highlights...`}
                    className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-hidden placeholder:text-muted-foreground/75"
                  />
                  <Button type="submit" size="icon-sm" disabled={!intent.trim()}>
                    <ArrowRightIcon className="size-3.5" />
                  </Button>
                </form>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
                  <div className="flex min-w-0 flex-col gap-4">
                    <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-5">
                      <h2 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                        <T>Currently Reading</T>
                      </h2>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {readingBooks.map((book) => {
                          const pct =
                            book.totalPages > 0
                              ? Math.min(100, Math.round((book.pagesRead / book.totalPages) * 100))
                              : 0;
                          return (
                            <div
                              key={book.id}
                              className="flex gap-3.5 rounded-xl border border-border/60 bg-background/40 p-3"
                            >
                              <BookCover book={book} />
                              <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                                <div>
                                  <h3 className="line-clamp-2 font-serif text-sm font-semibold text-foreground">
                                    {book.title}
                                  </h3>
                                  <p className="truncate text-2xs text-muted-foreground">
                                    {book.author}
                                  </p>
                                </div>
                                <div className="flex flex-col gap-1.5">
                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                    <div
                                      className="h-full rounded-full bg-primary transition-[width]"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <div className="flex items-center justify-between gap-1 text-2xs tabular-nums text-muted-foreground">
                                    <span>
                                      p. {book.pagesRead} / {book.totalPages}
                                    </span>
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="ghost"
                                      onClick={() =>
                                        updateBookProgress(book.id, book.pagesRead + 10)
                                      }
                                    >
                                      +10p
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        {readingBooks.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            <T>No books in progress. Start one from your Wishlist.</T>
                          </p>
                        ) : null}
                      </div>
                    </section>

                    <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-5">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                          <T>Up Next · To Read</T>
                        </h2>
                        <button
                          type="button"
                          onClick={() => setReadingRoomView("wishlist")}
                          className="cursor-pointer text-2xs text-muted-foreground hover:text-foreground"
                        >
                          <T>View all</T>
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-3">
                        {wishlistBooks.slice(0, 6).map((book) => (
                          <button
                            key={book.id}
                            type="button"
                            onClick={() => setBookStatus(book.id, "reading")}
                            className="group flex w-[76px] cursor-pointer flex-col gap-1.5 text-left"
                          >
                            <BookCover book={book} size="sm" />
                            <span className="line-clamp-2 text-3xs font-medium text-muted-foreground group-hover:text-foreground">
                              {book.title}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  </div>

                  <div className="flex min-w-0 flex-col gap-4">
                    <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-5">
                      <h2 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                        <T>2026 Reading Goal</T>
                      </h2>
                      <div className="flex items-center gap-4">
                        <div className="relative flex size-20 shrink-0 items-center justify-center">
                          <svg viewBox="0 0 80 80" className="size-20 -rotate-90" aria-hidden>
                            <circle
                              cx="40"
                              cy="40"
                              r={radius}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="6"
                              className="text-muted/70"
                            />
                            <circle
                              cx="40"
                              cy="40"
                              r={radius}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="6"
                              strokeLinecap="round"
                              strokeDasharray={circumference}
                              strokeDashoffset={dashOffset}
                              className="text-primary transition-[stroke-dashoffset]"
                            />
                          </svg>
                          <span className="absolute text-sm font-semibold tabular-nums text-foreground">
                            {goalPct}%
                          </span>
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <span className="text-lg font-semibold tabular-nums text-foreground">
                            {finishedBooks.length} / {yearlyGoal}
                          </span>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="icon-micro"
                              variant="outline"
                              aria-label={gt`Decrease yearly goal`}
                              onClick={() => setReadingYearlyGoal(yearlyGoal - 1)}
                            >
                              <MinusIcon className="size-3" />
                            </Button>
                            <Button
                              type="button"
                              size="icon-micro"
                              variant="outline"
                              aria-label={gt`Increase yearly goal`}
                              onClick={() => setReadingYearlyGoal(yearlyGoal + 1)}
                            >
                              <PlusIcon className="size-3" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </section>

                    <section className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-5">
                      <h2 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                        <T>Recent Highlight</T>
                      </h2>
                      {highlights[0] ? (
                        <blockquote className="border-l-2 border-primary/60 pl-3">
                          <p className="font-serif text-sm italic text-foreground">
                            <T>
                              &ldquo;<Var>{highlights[0].text}</Var>&rdquo;
                            </T>
                          </p>
                          <footer className="mt-1.5 text-2xs text-muted-foreground">
                            {highlights[0].bookTitle}
                            {highlights[0].page ? `, p. ${highlights[0].page}` : ""}
                          </footer>
                        </blockquote>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          <T>No highlights saved yet.</T>
                        </p>
                      )}
                    </section>
                  </div>
                </div>
              </>
            ) : null}

            {activeView === "reading" ? (
              <div className="flex flex-col gap-4">
                {readingBooks.map((book) => (
                  <section
                    key={book.id}
                    className="flex flex-col gap-3 rounded-2xl border border-border/75 bg-card/65 p-5"
                  >
                    <div className="flex flex-wrap gap-4">
                      <BookCover book={book} />
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-serif text-lg font-semibold text-foreground">
                              {book.title}
                            </h3>
                            <p className="text-xs text-muted-foreground">{book.author}</p>
                          </div>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => setBookStatus(book.id, "finished")}
                          >
                            <CheckIcon className="size-3" />
                            <T>Mark finished</T>
                          </Button>
                        </div>
                        <div className="flex items-center gap-3 text-xs tabular-nums">
                          <input
                            type="range"
                            min={0}
                            max={book.totalPages}
                            value={book.pagesRead}
                            onChange={(event) =>
                              updateBookProgress(book.id, Number(event.target.value))
                            }
                            className="flex-1 accent-primary"
                          />
                          <span>
                            {book.pagesRead} / {book.totalPages}
                          </span>
                        </div>
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            const draft = (highlightDraftByBook[book.id] ?? "").trim();
                            if (!draft) return;
                            addBookHighlight({
                              bookId: book.id,
                              text: draft,
                              page: book.pagesRead,
                            });
                            setHighlightDraftByBook((prev) => ({ ...prev, [book.id]: "" }));
                          }}
                          className="flex gap-2 pt-1"
                        >
                          <Input
                            size="sm"
                            value={highlightDraftByBook[book.id] ?? ""}
                            onChange={(event) => {
                              const value = event.target.value;
                              setHighlightDraftByBook((prev) => ({ ...prev, [book.id]: value }));
                            }}
                            placeholder={gt`Save a highlight or quote...`}
                            className="flex-1"
                          />
                          <Button type="submit" size="xs" variant="outline">
                            <T>Save quote</T>
                          </Button>
                        </form>
                      </div>
                    </div>
                  </section>
                ))}
              </div>
            ) : null}

            {activeView === "highlights" ? (
              <div className="flex flex-col gap-3">
                {highlights.map((highlight) => (
                  <div
                    key={highlight.id}
                    className="flex items-start justify-between gap-3 rounded-2xl border border-border/75 bg-card/60 p-4"
                  >
                    <blockquote className="border-l-2 border-primary/60 pl-3">
                      <p className="font-serif text-sm italic text-foreground">
                        <T>
                          &ldquo;<Var>{highlight.text}</Var>&rdquo;
                        </T>
                      </p>
                      <footer className="mt-1 text-2xs text-muted-foreground">
                        {highlight.bookTitle}
                        {highlight.page ? `, p. ${highlight.page}` : ""}
                      </footer>
                    </blockquote>
                    <Button
                      type="button"
                      size="icon-micro"
                      variant="ghost"
                      aria-label={gt`Delete highlight`}
                      onClick={() => deleteBookHighlight(highlight.id)}
                    >
                      <Trash2Icon className="size-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}

            {activeView === "wishlist" ? (
              <div className="flex flex-col gap-3">
                {wishlistBooks.map((book) => (
                  <div
                    key={book.id}
                    className="flex items-center gap-3.5 rounded-2xl border border-border/70 bg-card/60 p-3.5"
                  >
                    <BookCover book={book} size="sm" />
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate font-serif text-sm font-semibold text-foreground">
                        {book.title}
                      </h3>
                      <p className="truncate text-xs text-muted-foreground">
                        {book.author} · {book.totalPages}p
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      onClick={() => setBookStatus(book.id, "reading")}
                    >
                      <T>Start reading</T>
                    </Button>
                    <Button
                      type="button"
                      size="icon-micro"
                      variant="ghost"
                      aria-label={gt`Delete book`}
                      onClick={() => deleteBookEntry(book.id)}
                    >
                      <Trash2Icon className="size-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                ))}
                {finishedBooks.length > 0 ? (
                  <section className="flex flex-col gap-2 pt-4">
                    <h3 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                      <T>Finished</T> ({finishedBooks.length})
                    </h3>
                    {finishedBooks.map((book) => (
                      <div
                        key={book.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border/60 px-3.5 py-2.5 text-xs"
                      >
                        <span className="truncate font-serif font-medium text-foreground">
                          {book.title}
                        </span>
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              aria-label={gt`Rate ${star} stars`}
                              onClick={() => setBookRating(book.id, star)}
                              className="cursor-pointer p-0.5"
                            >
                              <StarIcon
                                className={cn(
                                  "size-3",
                                  (book.rating ?? 0) >= star
                                    ? "fill-warning text-warning"
                                    : "text-muted-foreground/40",
                                )}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </section>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              <T>Add a book</T>
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-4">
              <form
                onSubmit={(event) => void handleSearchOpenLibrary(event)}
                className="flex gap-2"
              >
                <Input
                  size="sm"
                  autoFocus
                  value={lookupQuery}
                  onChange={(event) => setLookupQuery(event.target.value)}
                  placeholder={gt`Search Open Library by title or ISBN...`}
                  className="flex-1"
                />
                <Button type="submit" size="sm" variant="outline" disabled={searching}>
                  <SearchIcon className="size-3.5" />
                  {searching ? <T>Searching...</T> : <T>Lookup</T>}
                </Button>
              </form>
              {candidates.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  {candidates.map((candidate) => (
                    <button
                      key={candidate.key}
                      type="button"
                      onClick={() => {
                        addBookEntry({
                          title: candidate.title,
                          author: candidate.author,
                          totalPages: candidate.totalPages,
                          ...(candidate.coverUrl ? { coverUrl: candidate.coverUrl } : {}),
                          status: activeView === "reading" ? "reading" : "to-read",
                        });
                        setCandidates([]);
                        setLookupQuery("");
                        setAddOpen(false);
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-lg border border-border/60 p-2 text-left text-xs transition-colors hover:bg-accent/50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-foreground">
                          {candidate.title}
                        </div>
                        <div className="truncate text-2xs text-muted-foreground">
                          {candidate.author} · {candidate.totalPages}p
                        </div>
                      </div>
                      <PlusIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              ) : null}
              <form
                id={manualBookFormId}
                onSubmit={handleAddManual}
                className="flex flex-col gap-2 border-t border-border/60 pt-3"
              >
                <span className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  <T>Or add manually</T>
                </span>
                <Input
                  size="sm"
                  value={manualTitle}
                  onChange={(event) => setManualTitle(event.target.value)}
                  placeholder={gt`Book title`}
                />
                <div className="flex items-end gap-2">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <label
                      htmlFor={`${manualBookFormId}-author`}
                      className="text-3xs font-medium text-muted-foreground"
                    >
                      <T>Author</T>
                    </label>
                    <Input
                      id={`${manualBookFormId}-author`}
                      size="sm"
                      value={manualAuthor}
                      onChange={(event) => setManualAuthor(event.target.value)}
                      placeholder={gt`Author`}
                    />
                  </div>
                  <div className="flex w-24 shrink-0 flex-col gap-1">
                    <label
                      htmlFor={`${manualBookFormId}-pages`}
                      className="text-3xs font-medium text-muted-foreground"
                    >
                      <T>Pages</T>
                    </label>
                    <Input
                      id={`${manualBookFormId}-pages`}
                      size="sm"
                      type="number"
                      min={1}
                      value={manualPages}
                      onChange={(event) => setManualPages(event.target.value)}
                      placeholder={gt`Pages`}
                    />
                  </div>
                </div>
              </form>
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAddOpen(false)}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" form={manualBookFormId} size="sm" disabled={!manualTitle.trim()}>
              <T>Add book</T>
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </SidebarInset>
  );
}
