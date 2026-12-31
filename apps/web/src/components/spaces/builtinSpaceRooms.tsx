import { useGT } from "gt-react";
import { useEffect, useRef } from "react";

import {
  addDailyEvent,
  addDailyTask,
  captureDailyInbox,
  toggleDailyHabitToday,
  toggleDailyTask,
  todayIsoDate,
  useDailyFocusStore,
} from "../../dailyFocusStore";
import {
  registerExtensionAppAction,
  registerExtensionSlot,
} from "../../extensions/extensionRuntime";
import {
  addBookEntry,
  addBookHighlight,
  setBookStatus,
  setReadingYearlyGoal,
  updateBookProgress,
  useReadingRoomStore,
} from "../../readingRoomStore";
import { DailyFocusCanvas, DailyFocusHomeCard, DailyFocusSidebarNav } from "./DailyFocusSpace";
import { ReadingRoomCanvas, ReadingRoomHomeCard, ReadingRoomSidebarNav } from "./ReadingRoomSpace";

export const BUILTIN_SPACE_ROOM_IDS = new Set(["daily-focus", "reading-room"]);
export const BUILTIN_SPACE_ROOM_EXTENSION_IDS = new Set([
  "sandbox.daily-focus",
  "sandbox.reading-room",
]);

export function BuiltinSpaceRoomsHost() {
  const gtLatest = useGT();
  const gtRef = useRef(gtLatest);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps latest translator ref without re-registering built-in Space slots
  useEffect(() => {
    gtRef.current = gtLatest;
  }, [gtLatest]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers built-in Daily Focus and Reading Room companion Space Rooms and their sdk.actions once on mount
  useEffect(() => {
    const gt = gtRef.current;
    const cleanups: Array<() => void> = [
      // Daily Focus slots
      registerExtensionSlot("sandbox.daily-focus", {
        kind: "workspace-mode",
        id: "daily-focus",
        label: gt`Daily Focus`,
        description: gt`Tasks, habits, notes, and quick capture inbox.`,
        render: () => null,
      }),
      registerExtensionSlot("sandbox.daily-focus", {
        kind: "main-canvas",
        id: "daily-focus",
        label: gt`Daily Focus`,
        render: () => <DailyFocusCanvas />,
      }),
      registerExtensionSlot("sandbox.daily-focus", {
        kind: "sidebar",
        id: "daily-focus",
        label: gt`Daily Focus`,
        render: (props) => {
          const openPrimaryApp =
            props && typeof props === "object" && "openPrimaryApp" in props
              ? (props as { openPrimaryApp?: () => void }).openPrimaryApp
              : undefined;
          return (
            <DailyFocusSidebarNav {...(openPrimaryApp ? { onOpenApp: openPrimaryApp } : {})} />
          );
        },
      }),
      registerExtensionSlot("sandbox.daily-focus", {
        kind: "home-card",
        id: "daily-focus",
        label: gt`Daily Focus`,
        render: (props) => {
          const open =
            props && typeof props === "object" && "openPrimaryApp" in props
              ? (props as { openPrimaryApp?: () => void }).openPrimaryApp
              : undefined;
          return <DailyFocusHomeCard onOpen={() => open?.()} />;
        },
      }),

      // Reading Room slots
      registerExtensionSlot("sandbox.reading-room", {
        kind: "workspace-mode",
        id: "reading-room",
        label: gt`Reading Room`,
        description: gt`Bookshelf, progress tracker, highlights, and yearly goal.`,
        render: () => null,
      }),
      registerExtensionSlot("sandbox.reading-room", {
        kind: "main-canvas",
        id: "reading-room",
        label: gt`Reading Room`,
        render: () => <ReadingRoomCanvas />,
      }),
      registerExtensionSlot("sandbox.reading-room", {
        kind: "sidebar",
        id: "reading-room",
        label: gt`Reading Room`,
        render: (props) => {
          const openPrimaryApp =
            props && typeof props === "object" && "openPrimaryApp" in props
              ? (props as { openPrimaryApp?: () => void }).openPrimaryApp
              : undefined;
          return (
            <ReadingRoomSidebarNav {...(openPrimaryApp ? { onOpenApp: openPrimaryApp } : {})} />
          );
        },
      }),
      registerExtensionSlot("sandbox.reading-room", {
        kind: "home-card",
        id: "reading-room",
        label: gt`Reading Room`,
        render: (props) => {
          const open =
            props && typeof props === "object" && "openPrimaryApp" in props
              ? (props as { openPrimaryApp?: () => void }).openPrimaryApp
              : undefined;
          return <ReadingRoomHomeCard onOpen={() => open?.()} />;
        },
      }),

      // Daily Focus AI actions
      registerExtensionAppAction("sandbox.daily-focus", {
        id: "summary",
        title: gt`Get Daily Focus summary`,
        description: gt`Read tasks, habits, inbox count, notes, and upcoming events.`,
        readOnly: true,
        run: () => {
          const s = useDailyFocusStore.getState();
          const today = todayIsoDate();
          return {
            tasks: s.tasks,
            habits: s.habits.map((h) => ({
              ...h,
              doneToday: h.completedDates.includes(today),
            })),
            inbox: s.inbox,
            events: s.events,
            notesCount: s.notes.length,
          };
        },
      }),
      registerExtensionAppAction("sandbox.daily-focus", {
        id: "add_task",
        title: gt`Add Daily Focus task`,
        description: gt`Add a task (optionally pinned to Today's Top 3).`,
        run: (rawInput) => {
          const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
            title?: string;
            top3?: boolean;
          };
          if (!input.title) throw new Error("title is required");
          return addDailyTask({ title: input.title, top3: Boolean(input.top3) });
        },
      }),
      registerExtensionAppAction("sandbox.daily-focus", {
        id: "toggle_task",
        title: gt`Toggle Daily Focus task`,
        description: gt`Mark a task done or undone by id.`,
        run: (rawInput) => {
          const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
            id?: string;
          };
          if (!input.id) throw new Error("id is required");
          toggleDailyTask(input.id);
          return { ok: true, id: input.id };
        },
      }),
      registerExtensionAppAction("sandbox.daily-focus", {
        id: "log_habit",
        title: gt`Toggle habit for today`,
        description: gt`Check or uncheck a habit for today by id.`,
        run: (rawInput) => {
          const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
            id?: string;
          };
          if (!input.id) throw new Error("id is required");
          toggleDailyHabitToday(input.id);
          return { ok: true, id: input.id };
        },
      }),
      registerExtensionAppAction("sandbox.daily-focus", {
        id: "capture_inbox",
        title: gt`Capture to Daily Focus inbox`,
        description: gt`Add a quick note, link, or thought to the Inbox.`,
        run: (rawInput) => {
          const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
            text?: string;
          };
          if (!input.text) throw new Error("text is required");
          return captureDailyInbox(input.text);
        },
      }),
      registerExtensionAppAction("sandbox.daily-focus", {
        id: "add_event",
        title: gt`Add upcoming event`,
        description: gt`Add an event or call to Upcoming in Daily Focus.`,
        run: (rawInput) => {
          const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
            whenLabel?: string;
            title?: string;
          };
          if (!input.title) throw new Error("title is required");
          return addDailyEvent(input.whenLabel ?? "Upcoming", input.title);
        },
      }),

      // Reading Room AI actions
      registerExtensionAppAction("sandbox.reading-room", {
        id: "list_books",
        title: gt`List Reading Room books`,
        description: gt`Read the shelf, reading progress, yearly goal, and highlights.`,
        readOnly: true,
        run: () => {
          const s = useReadingRoomStore.getState();
          return {
            yearlyGoal: s.yearlyGoal,
            finishedCount: s.books.filter((book) => book.status === "finished").length,
            books: s.books,
            highlights: s.highlights,
          };
        },
      }),
      registerExtensionAppAction("sandbox.reading-room", {
        id: "add_book",
        title: gt`Add book to Reading Room`,
        description: gt`Add a book to Reading Now or Wishlist.`,
        run: (rawInput) => {
          const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
            title?: string;
            author?: string;
            totalPages?: number;
            status?: "reading" | "to-read" | "finished";
          };
          if (!input.title) throw new Error("title is required");
          return addBookEntry({
            title: input.title,
            ...(input.author ? { author: input.author } : {}),
            ...(input.totalPages ? { totalPages: input.totalPages } : {}),
            ...(input.status ? { status: input.status } : {}),
          });
        },
      }),
      registerExtensionAppAction("sandbox.reading-room", {
        id: "log_pages",
        title: gt`Log pages read`,
        description: gt`Update pagesRead for a book by id.`,
        run: (rawInput) => {
          const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
            bookId?: string;
            pagesRead?: number;
          };
          if (!input.bookId || typeof input.pagesRead !== "number") {
            throw new Error("bookId and pagesRead are required");
          }
          updateBookProgress(input.bookId, input.pagesRead);
          return { ok: true, bookId: input.bookId, pagesRead: input.pagesRead };
        },
      }),
      registerExtensionAppAction("sandbox.reading-room", {
        id: "finish_book",
        title: gt`Mark book finished`,
        description: gt`Mark a book finished by id.`,
        run: (rawInput) => {
          const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
            bookId?: string;
          };
          if (!input.bookId) throw new Error("bookId is required");
          setBookStatus(input.bookId, "finished");
          return { ok: true, bookId: input.bookId };
        },
      }),
      registerExtensionAppAction("sandbox.reading-room", {
        id: "add_highlight",
        title: gt`Save book highlight`,
        description: gt`Save a quote or takeaway for a book.`,
        run: (rawInput) => {
          const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
            bookId?: string;
            text?: string;
            page?: number;
          };
          if (!input.bookId || !input.text) throw new Error("bookId and text are required");
          return addBookHighlight({
            bookId: input.bookId,
            text: input.text,
            ...(input.page ? { page: input.page } : {}),
          });
        },
      }),
      registerExtensionAppAction("sandbox.reading-room", {
        id: "set_goal",
        title: gt`Set yearly reading goal`,
        description: gt`Update the yearly reading goal count.`,
        run: (rawInput) => {
          const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as {
            goal?: number;
          };
          if (typeof input.goal !== "number") throw new Error("goal number is required");
          setReadingYearlyGoal(input.goal);
          return { ok: true, yearlyGoal: Math.max(1, Math.round(input.goal)) };
        },
      }),
    ];

    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, []);

  return null;
}
