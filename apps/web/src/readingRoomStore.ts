import { create } from "zustand";

export const READING_ROOM_STORAGE_KEY = "sandbox:reading-room:v1";

export type ReadingRoomView = "shelf" | "reading" | "highlights" | "wishlist";
export type BookStatus = "reading" | "to-read" | "finished";

export interface BookEntry {
  readonly id: string;
  readonly title: string;
  readonly author: string;
  readonly status: BookStatus;
  readonly pagesRead: number;
  readonly totalPages: number;
  readonly coverUrl?: string | undefined;
  readonly accentColor: string;
  readonly rating?: number | undefined;
  readonly notes?: string | undefined;
  readonly updatedAt: string;
}

export interface BookHighlight {
  readonly id: string;
  readonly bookId: string;
  readonly bookTitle: string;
  readonly text: string;
  readonly page?: number | undefined;
  readonly createdAt: string;
}

export interface ReadingRoomState {
  readonly activeView: ReadingRoomView;
  readonly yearlyGoal: number;
  readonly books: readonly BookEntry[];
  readonly highlights: readonly BookHighlight[];
}

const BOOK_ACCENT_SWATCHES = [
  "#c26d4a",
  "#6d7fa3",
  "#5a8a74",
  "#9b6b8e",
  "#b88a44",
  "#4c7c8a",
] as const;

function pickBookAccent(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  return BOOK_ACCENT_SWATCHES[Math.abs(hash) % BOOK_ACCENT_SWATCHES.length]!;
}

function createInitialReadingRoomState(): ReadingRoomState {
  const nowIso = new Date().toISOString();
  // oxlint-disable t3code/no-untranslated-copy -- user-editable starter book library persisted to localStorage
  return {
    activeView: "shelf",
    yearlyGoal: 24,
    books: [
      {
        id: "book-creative-act",
        title: "The Creative Act",
        author: "Rick Rubin",
        status: "reading",
        pagesRead: 184,
        totalPages: 432,
        accentColor: "#c26d4a",
        updatedAt: nowIso,
      },
      {
        id: "book-tomorrow",
        title: "Tomorrow, and Tomorrow, and Tomorrow",
        author: "Gabrielle Zevin",
        status: "reading",
        pagesRead: 92,
        totalPages: 416,
        accentColor: "#6d7fa3",
        updatedAt: nowIso,
      },
      {
        id: "book-design-everyday",
        title: "The Design of Everyday Things",
        author: "Don Norman",
        status: "to-read",
        pagesRead: 0,
        totalPages: 368,
        accentColor: "#5a8a74",
        updatedAt: nowIso,
      },
      {
        id: "book-deep-work",
        title: "Deep Work",
        author: "Cal Newport",
        status: "to-read",
        pagesRead: 0,
        totalPages: 296,
        accentColor: "#4c7c8a",
        updatedAt: nowIso,
      },
      {
        id: "book-meditations",
        title: "Meditations",
        author: "Marcus Aurelius",
        status: "finished",
        pagesRead: 254,
        totalPages: 254,
        accentColor: "#b88a44",
        rating: 5,
        updatedAt: nowIso,
      },
    ],
    highlights: [
      {
        id: "hl-1",
        bookId: "book-creative-act",
        bookTitle: "The Creative Act",
        text: "Notice what you notice.",
        page: 112,
        createdAt: nowIso,
      },
    ],
  };
  // oxlint-enable t3code/no-untranslated-copy
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function loadReadingRoomState(): ReadingRoomState {
  if (typeof window === "undefined") return createInitialReadingRoomState();
  try {
    const raw = window.localStorage.getItem(READING_ROOM_STORAGE_KEY);
    if (!raw) return createInitialReadingRoomState();
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return createInitialReadingRoomState();
    const fallback = createInitialReadingRoomState();
    const view = parsed.activeView;
    const activeView: ReadingRoomView =
      view === "shelf" || view === "reading" || view === "highlights" || view === "wishlist"
        ? view
        : "shelf";
    return {
      activeView,
      yearlyGoal:
        typeof parsed.yearlyGoal === "number" && parsed.yearlyGoal > 0
          ? Math.round(parsed.yearlyGoal)
          : fallback.yearlyGoal,
      books: Array.isArray(parsed.books) ? (parsed.books as BookEntry[]) : fallback.books,
      highlights: Array.isArray(parsed.highlights)
        ? (parsed.highlights as BookHighlight[])
        : fallback.highlights,
    };
  } catch {
    return createInitialReadingRoomState();
  }
}

export const useReadingRoomStore = create<ReadingRoomState>(() => loadReadingRoomState());

useReadingRoomStore.subscribe((state) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(READING_ROOM_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
});

export function setReadingRoomView(view: ReadingRoomView): void {
  useReadingRoomStore.setState({ activeView: view });
}

export function setReadingYearlyGoal(goal: number): void {
  useReadingRoomStore.setState({ yearlyGoal: Math.max(1, Math.round(goal)) });
}

export function addBookEntry(input: {
  readonly title: string;
  readonly author?: string;
  readonly status?: BookStatus;
  readonly totalPages?: number;
  readonly coverUrl?: string;
}): BookEntry | null {
  const trimmedTitle = input.title.trim();
  if (!trimmedTitle) return null;
  const book: BookEntry = {
    id: `book-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: trimmedTitle,
    author: input.author?.trim() || "Unknown author",
    status: input.status ?? "to-read",
    pagesRead: 0,
    totalPages: Math.max(1, Math.round(input.totalPages ?? 250)),
    ...(input.coverUrl ? { coverUrl: input.coverUrl } : {}),
    accentColor: pickBookAccent(trimmedTitle),
    updatedAt: new Date().toISOString(),
  };
  useReadingRoomStore.setState((state) => ({
    books: [book, ...state.books],
  }));
  return book;
}

export function updateBookProgress(bookId: string, pagesRead: number): void {
  useReadingRoomStore.setState((state) => ({
    books: state.books.map((book) => {
      if (book.id !== bookId) return book;
      const clamped = Math.max(0, Math.min(Math.round(pagesRead), book.totalPages));
      const finished = clamped >= book.totalPages;
      return {
        ...book,
        pagesRead: clamped,
        status: finished ? "finished" : book.status === "to-read" ? "reading" : book.status,
        updatedAt: new Date().toISOString(),
      };
    }),
  }));
}

export function setBookStatus(bookId: string, status: BookStatus): void {
  useReadingRoomStore.setState((state) => ({
    books: state.books.map((book) =>
      book.id === bookId
        ? {
            ...book,
            status,
            pagesRead: status === "finished" ? book.totalPages : book.pagesRead,
            updatedAt: new Date().toISOString(),
          }
        : book,
    ),
  }));
}

export function setBookRating(bookId: string, rating: number): void {
  useReadingRoomStore.setState((state) => ({
    books: state.books.map((book) =>
      book.id === bookId ? { ...book, rating: Math.max(1, Math.min(5, Math.round(rating))) } : book,
    ),
  }));
}

export function deleteBookEntry(bookId: string): void {
  useReadingRoomStore.setState((state) => ({
    books: state.books.filter((book) => book.id !== bookId),
    highlights: state.highlights.filter((highlight) => highlight.bookId !== bookId),
  }));
}

export function addBookHighlight(input: {
  readonly bookId: string;
  readonly text: string;
  readonly page?: number;
}): BookHighlight | null {
  const trimmed = input.text.trim();
  if (!trimmed) return null;
  const book = useReadingRoomStore.getState().books.find((entry) => entry.id === input.bookId);
  if (!book) return null;
  const highlight: BookHighlight = {
    id: `hl-${Date.now().toString(36)}`,
    bookId: book.id,
    bookTitle: book.title,
    text: trimmed,
    ...(typeof input.page === "number" && input.page > 0 ? { page: Math.round(input.page) } : {}),
    createdAt: new Date().toISOString(),
  };
  useReadingRoomStore.setState((state) => ({
    highlights: [highlight, ...state.highlights],
  }));
  return highlight;
}

export function deleteBookHighlight(highlightId: string): void {
  useReadingRoomStore.setState((state) => ({
    highlights: state.highlights.filter((highlight) => highlight.id !== highlightId),
  }));
}

export interface OpenLibraryBookCandidate {
  readonly key: string;
  readonly title: string;
  readonly author: string;
  readonly totalPages: number;
  readonly coverUrl?: string | undefined;
}

export async function lookupOpenLibraryBooks(
  query: string,
): Promise<ReadonlyArray<OpenLibraryBookCandidate>> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  try {
    const response = await fetch(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(trimmed)}&limit=5&fields=key,title,author_name,number_of_pages_median,cover_i`,
    );
    if (!response.ok) return [];
    const data: unknown = await response.json();
    if (!isRecord(data) || !Array.isArray(data.docs)) return [];
    const results: OpenLibraryBookCandidate[] = [];
    for (const doc of data.docs) {
      if (!isRecord(doc) || typeof doc.title !== "string") continue;
      const author =
        Array.isArray(doc.author_name) && typeof doc.author_name[0] === "string"
          ? doc.author_name[0]
          : "Unknown author";
      const pages =
        typeof doc.number_of_pages_median === "number" && doc.number_of_pages_median > 0
          ? doc.number_of_pages_median
          : 250;
      const coverId = typeof doc.cover_i === "number" ? doc.cover_i : undefined;
      results.push({
        key: typeof doc.key === "string" ? doc.key : `${doc.title}-${results.length}`,
        title: doc.title,
        author,
        totalPages: pages,
        ...(coverId ? { coverUrl: `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` } : {}),
      });
    }
    return results;
  } catch {
    return [];
  }
}
