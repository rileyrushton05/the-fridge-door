import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "@/App";
import { ApiError, api } from "@/api/client";
import { clearLastVisit, restoreLastVisit } from "@/api/persistence";
import { createQueryClient } from "@/api/queryClient";
import { SLOW_LOAD_MS } from "@/components/PageSkeleton";
import { addDays, mondayOf } from "@/lib/dates";
import { forgetSampleWeek, noteSampleWeek } from "@/lib/sampleWeek";
import { makeMeal, makeState } from "@/test/factories";
import { saveLastVisit } from "@/test/lastVisit";

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: {
    getState: vi.fn(),
    getPlan: vi.fn(),
    getGroceries: vi.fn(),
    clearSamples: vi.fn(),
    me: vi.fn(),
    signUp: vi.fn(),
    logIn: vi.fn(),
    logOut: vi.fn(),
    recover: vi.fn(),
    deleteAccount: vi.fn(),
    exportAccount: vi.fn(),
  },
}));

const mocked = vi.mocked(api);

beforeEach(() => {
  vi.clearAllMocks();
  forgetSampleWeek();
  window.history.replaceState(null, "", "/");
  mocked.getState.mockImplementation(async (week: string) =>
    makeState({ week_start: week, meals: [makeMeal({ id: 1, name: "Spaghetti" })] }),
  );
  mocked.me.mockResolvedValue({ email: null, is_guest: true, has_recovery_code: false });
  mocked.getGroceries.mockImplementation(async (week: string) => ({
    week_start: week,
    lines: [],
    usuals: [],
    aisle_order: ["produce", "meat", "dairy", "bakery", "pantry", "frozen"],
  }));
});

async function renderApp(path = "/") {
  window.history.replaceState(null, "", path);
  render(
    <QueryClientProvider client={createQueryClient({ retry: false })}>
      <App />
    </QueryClientProvider>,
  );
  // Wait for the first load, so assertions see the loaded app.
  await waitFor(() => expect(screen.queryByText("Loading…")).not.toBeInTheDocument());
}

const heading = () => screen.getByRole("heading", { level: 1 });

/** The row at the foot of the sidebar that says who you are. */
const whoAmI = (name: "Guest Not signed in" | "Account Signed in") =>
  screen.findByRole("button", { name });

/** Open the account menu from that row, and return it. */
async function openAccountMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /signed in$/i }));
  return screen.findByRole("menu");
}
const currentLink = () =>
  within(screen.getByRole("navigation", { name: "Pages" }))
    .getAllByRole("link")
    .find((link) => link.getAttribute("aria-current") === "page");

describe("pages", () => {
  it("opens on this week", async () => {
    await renderApp();

    expect(heading()).toHaveTextContent("This week");
    expect(currentLink()).toHaveTextContent("This week");
    expect(document.title).toBe("This week · The Fridge Door");
  });

  it("names home for the week it shows", async () => {
    const user = userEvent.setup();
    await renderApp();

    await user.click(screen.getByRole("button", { name: "Next week" }));
    expect(heading()).toHaveTextContent("Next week");
    expect(document.title).toBe("Next week · The Fridge Door");
    // Other pages keep their own names in any week.
    await user.click(screen.getByRole("link", { name: "Plan" }));
    expect(heading()).toHaveTextContent("Weekly plan");
  });

  it("loads the grocery list only on the pages that show it", async () => {
    const user = userEvent.setup();
    await renderApp("/meals");
    await user.click(screen.getByRole("link", { name: "Plan" }));
    expect(mocked.getGroceries).not.toHaveBeenCalled();

    await user.click(screen.getByRole("link", { name: "Groceries" }));
    await waitFor(() => expect(mocked.getGroceries).toHaveBeenCalledTimes(1));
    // Home's count is the same list, already in memory.
    await user.click(screen.getByRole("link", { name: "This week" }));
    expect(mocked.getGroceries).toHaveBeenCalledTimes(1);
  });

  it("opens the page in the link", async () => {
    await renderApp("/groceries");

    expect(heading()).toHaveTextContent("Groceries");
    expect(currentLink()).toHaveTextContent("Groceries");
  });

  it("sends a path it does not know home", async () => {
    await renderApp("/settings");

    expect(heading()).toHaveTextContent("This week");
  });

  it("changes page in place, keeping the week, with the back button working", async () => {
    const user = userEvent.setup();
    await renderApp("/plan?week=2026-08-03");

    await user.click(screen.getByRole("link", { name: "Meals" }));

    expect(window.location.pathname).toBe("/meals");
    expect(new URLSearchParams(window.location.search).get("week")).toBe("2026-08-03");
    expect(heading()).toHaveTextContent("Meals");
    // Not a reload: the first load was the only one.
    expect(mocked.getState).toHaveBeenCalledTimes(1);

    window.history.back();
    await waitFor(() => expect(heading()).toHaveTextContent("Weekly plan"));
  });

  it("links carry the week, so one opened in a new tab shows it too", async () => {
    await renderApp("/plan?week=2026-08-03");

    expect(screen.getByRole("link", { name: "Groceries" })).toHaveAttribute(
      "href",
      "/groceries?week=2026-08-03",
    );
  });

  it("shows the week picker only where the week matters", async () => {
    await renderApp("/meals");
    expect(screen.queryByLabelText("Week starting")).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("link", { name: "Groceries" }));
    expect(screen.getByLabelText("Week starting")).toBeInTheDocument();
  });
});

describe("loading", () => {
  it("shows the week from the link once loaded", async () => {
    await renderApp("/?week=2026-08-05");

    expect(mocked.getState).toHaveBeenCalledWith("2026-08-03");
    expect(screen.getByLabelText("Week starting")).toHaveValue("2026-08-03");
  });

  it("shows the page's outline until there is something to show", async () => {
    window.history.replaceState(null, "", "/meals");
    render(
      <QueryClientProvider client={createQueryClient({ retry: false })}>
        <App />
      </QueryClientProvider>,
    );

    expect(screen.getByText("Loading…").closest("[role=status]")).toHaveAttribute("aria-busy", "true");
    expect(await screen.findByText("Pick a meal to see its ingredients")).toBeInTheDocument();
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  });

  it("says why, when the server is slow to wake", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocked.getState.mockReturnValue(new Promise(() => {}));
    try {
      render(
        <QueryClientProvider client={createQueryClient({ retry: false })}>
          <App />
        </QueryClientProvider>,
      );
      expect(screen.queryByText(/waking the server up/i)).not.toBeInTheDocument();

      await act(() => vi.advanceTimersByTimeAsync(SLOW_LOAD_MS));

      expect(screen.getByText(/waking the server up/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers to try again when the first load fails", async () => {
    const user = userEvent.setup();
    mocked.getState.mockRejectedValueOnce(
      new ApiError(0, "Couldn't reach the server. Check your connection and try again."),
    );
    render(
      <QueryClientProvider client={createQueryClient({ retry: false })}>
        <App />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Your planner didn't load")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't reach the server.");
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Spaghetti")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("opening on the last visit's data", () => {
  const meal = makeMeal({ id: 1, name: "Spaghetti" });

  beforeEach(() => {
    localStorage.clear();
    saveLastVisit({
      account: { email: null, is_guest: true, has_recovery_code: false },
      state: makeState({ week_start: mondayOf(new Date()), meals: [meal] }),
    });
  });

  afterEach(() => {
    clearLastVisit();
    localStorage.clear();
  });

  function renderRestored(path: string) {
    window.history.replaceState(null, "", path);
    const client = createQueryClient({ retry: false });
    restoreLastVisit(client);
    render(
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>,
    );
  }

  /** The page's content, below the header and any notices. */
  const content = () => screen.getByRole("article", { name: "Spaghetti" }).closest("[aria-busy]");

  it("shows it at once, read-only, while it is brought up to date", async () => {
    let answer!: (state: ReturnType<typeof makeState>) => void;
    mocked.getState.mockReturnValue(new Promise((resolve) => (answer = resolve)));

    renderRestored("/meals");

    // No outline, no waiting: the meals are there on the first render.
    expect(screen.getByRole("article", { name: "Spaghetti" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Updating…");
    expect(content()).toHaveAttribute("inert");

    await act(async () =>
      answer(makeState({ week_start: mondayOf(new Date()), meals: [meal, makeMeal({ id: 2, name: "Tacos" })] })),
    );

    expect(await screen.findByRole("article", { name: "Tacos" })).toBeInTheDocument();
    expect(screen.queryByText("Updating…")).not.toBeInTheDocument();
    expect(content()).not.toHaveAttribute("inert");
  });

  it("keeps showing it when the server cannot be reached, and says so", async () => {
    const user = userEvent.setup();
    mocked.getState.mockRejectedValueOnce(
      new ApiError(0, "Couldn't reach the server. Check your connection and try again."),
    );

    renderRestored("/meals");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You're seeing what you had last time; changes are off until it loads.",
    );
    expect(screen.getByText("Last visit's copy")).toBeInTheDocument();
    expect(content()).toHaveAttribute("inert");

    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(content()).not.toHaveAttribute("inert"));
    expect(screen.queryByText("Last visit's copy")).not.toBeInTheDocument();
  });
});

describe("the account", () => {
  it("invites a guest to sign up, and keeps their meals when they do", async () => {
    const user = userEvent.setup();
    mocked.signUp.mockResolvedValue({
      email: "cook@example.com",
      is_guest: false,
      has_recovery_code: true,
      recovery_code: "K7QM-3XRD-9PWT-HB2F",
    });
    await renderApp("/meals");

    await user.click(await screen.findByRole("button", { name: "Sign up to keep your meals" }));
    const dialog = screen.getByRole("dialog", { name: "Create an account" });
    await user.type(within(dialog).getByLabelText("Email"), "cook@example.com");
    await user.type(within(dialog).getByLabelText("Password"), "lettuce harbour spoon");
    await user.click(within(dialog).getByRole("button", { name: "Create account" }));

    expect(mocked.signUp).toHaveBeenCalledWith("cook@example.com", "lettuce harbour spoon");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // The recovery code, shown once, and not dismissed until it is saved.
    const saveCode = await screen.findByRole("alertdialog", { name: "Save your recovery code" });
    expect(within(saveCode).getByLabelText("Recovery code")).toHaveTextContent(
      "K7QM-3XRD-9PWT-HB2F",
    );
    const done = within(saveCode).getByRole("button", { name: "Done" });
    expect(done).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await user.click(within(saveCode).getByLabelText(/I've saved it/));
    await user.click(done);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    // Kept out of the cache, so it is nowhere in the app once shown.
    expect(document.body).not.toHaveTextContent("K7QM-3XRD-9PWT-HB2F");
    // The email is not on show, but the row that says "Signed in" has it.
    expect(await whoAmI("Account Signed in")).toHaveAttribute("title", "cook@example.com");

    // Same account, same meals: nothing is refetched.
    expect(mocked.getState).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("article", { name: "Spaghetti" })).toBeInTheDocument();
  });

  it("shows the server's reason when signing up fails, and stays open", async () => {
    const user = userEvent.setup();
    mocked.signUp.mockRejectedValue(
      new ApiError(422, "That password is one of the most common."),
    );
    await renderApp();

    await user.click(await screen.findByRole("button", { name: "Sign up to keep your meals" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Email"), "cook@example.com");
    await user.type(within(dialog).getByLabelText("Password"), "password1");
    await user.click(within(dialog).getByRole("button", { name: "Create account" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "That password is one of the most common.",
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("loads the account's own meals after logging in", async () => {
    const user = userEvent.setup();
    mocked.logIn.mockImplementation(async () => {
      const account = { email: "cook@example.com", is_guest: false, has_recovery_code: true };
      mocked.me.mockResolvedValue(account);
      mocked.getState.mockImplementation(async (week: string) =>
        makeState({ week_start: week, meals: [makeMeal({ id: 9, name: "Their Curry" })] }),
      );
      return account;
    });
    await renderApp("/meals");

    await user.click(await screen.findByRole("button", { name: "Log in" }));
    const dialog = screen.getByRole("dialog", { name: "Log in" });
    await user.type(within(dialog).getByLabelText("Email"), "cook@example.com");
    await user.type(within(dialog).getByLabelText("Password"), "lettuce harbour spoon");
    await user.click(within(dialog).getByRole("button", { name: "Log in" }));

    expect(await screen.findByRole("article", { name: "Their Curry" })).toBeInTheDocument();
    expect(screen.queryByRole("article", { name: "Spaghetti" })).not.toBeInTheDocument();
    expect(await whoAmI("Account Signed in")).toHaveAttribute("title", "cook@example.com");
  });

  it("starts over as a guest after logging out", async () => {
    const user = userEvent.setup();
    mocked.me.mockResolvedValue({ email: "cook@example.com", is_guest: false, has_recovery_code: true });
    mocked.logOut.mockImplementation(async () => {
      mocked.me.mockResolvedValue({ email: null, is_guest: true, has_recovery_code: false });
    });
    await renderApp();

    const menu = await openAccountMenu(user);
    await user.click(within(menu).getByRole("menuitem", { name: "Log out" }));

    expect(
      await screen.findByRole("button", { name: "Sign up to keep your meals" }),
    ).toBeInTheDocument();
    expect(mocked.getState).toHaveBeenCalledTimes(2);
  });

  it("gives a guest's menu the account, privacy and logging in", async () => {
    const user = userEvent.setup();
    await renderApp();

    await whoAmI("Guest Not signed in");
    const menu = await openAccountMenu(user);
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Account",
      "Privacy",
      "Log in",
    ]);

    await user.click(within(menu).getByRole("menuitem", { name: "Log in" }));
    expect(await screen.findByRole("dialog", { name: "Log in" })).toBeInTheDocument();
  });
});

describe("the privacy page", () => {
  it("is linked from the account menu and the account page, and named in the tab", async () => {
    const user = userEvent.setup();
    await renderApp("/account");

    await user.click(screen.getByRole("link", { name: "How The Fridge Door handles your data" }));
    expect(heading()).toHaveTextContent("Privacy");
    expect(document.title).toBe("Privacy · The Fridge Door");
    const menu = await openAccountMenu(user);
    expect(within(menu).getByRole("menuitem", { name: "Privacy" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    const nav = screen.getByRole("navigation", { name: "Pages" });
    expect(within(nav).queryByRole("link", { name: "Privacy" })).not.toBeInTheDocument();
  });

  it("shows even when the app's data cannot load", async () => {
    mocked.getState.mockRejectedValue(new Error("Database unavailable."));
    window.history.replaceState(null, "", "/privacy");
    render(
      <QueryClientProvider client={createQueryClient({ retry: false })}>
        <App />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("region", { name: "What's stored" })).toBeInTheDocument();
  });
});

describe("the account page", () => {
  it("is reached from the account menu, not the main navigation", async () => {
    const user = userEvent.setup();
    await renderApp("/meals");

    const nav = screen.getByRole("navigation", { name: "Pages" });
    expect(within(nav).queryByRole("link", { name: "Account" })).not.toBeInTheDocument();

    await user.click(within(await openAccountMenu(user)).getByRole("menuitem", { name: "Account" }));
    expect(heading()).toHaveTextContent("Account");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    const menu = await openAccountMenu(user);
    expect(within(menu).getByRole("menuitem", { name: "Account" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("after deleting, lands home in a fresh session with nothing of the old account", async () => {
    const user = userEvent.setup();
    mocked.me.mockResolvedValue({ email: "cook@example.com", is_guest: false, has_recovery_code: true });
    mocked.deleteAccount.mockImplementation(async () => {
      mocked.me.mockResolvedValue({ email: null, is_guest: true, has_recovery_code: false });
      mocked.getState.mockImplementation(async (week: string) =>
        makeState({ week_start: week, meals: [] }),
      );
    });
    await renderApp("/account");

    await user.click(await screen.findByRole("button", { name: "Delete account" }));
    await user.type(screen.getByLabelText("Password"), "lettuce harbour spoon{Enter}");

    expect(mocked.deleteAccount).toHaveBeenCalledWith("lettuce harbour spoon");
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(await screen.findByText(/everything in it have been deleted/)).toBeInTheDocument();
    await waitFor(() => expect(mocked.getState).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByRole("button", { name: "Sign up to keep your meals" }),
    ).toBeInTheDocument();
  });
});

describe("a forgotten password", () => {
  it("is reset with the recovery code, signing in and showing the next code", async () => {
    const user = userEvent.setup();
    mocked.recover.mockImplementation(async () => {
      const account = { email: "cook@example.com", is_guest: false, has_recovery_code: true };
      mocked.me.mockResolvedValue(account);
      return { ...account, recovery_code: "NEXT-CODE-2345-6789" };
    });
    await renderApp("/meals");

    await user.click(await screen.findByRole("button", { name: "Log in" }));
    await user.click(screen.getByRole("button", { name: "Forgot your password?" }));
    const dialog = screen.getByRole("dialog", { name: "Reset your password" });
    await user.type(within(dialog).getByLabelText("Email"), "cook@example.com");
    await user.type(within(dialog).getByLabelText("Recovery code"), "k7qm 3xrd 9pwt hb2f");
    await user.type(within(dialog).getByLabelText("New password"), "copper kettle meadow");
    await user.click(within(dialog).getByRole("button", { name: "Reset password" }));

    expect(mocked.recover).toHaveBeenCalledWith(
      "cook@example.com",
      "k7qm 3xrd 9pwt hb2f",
      "copper kettle meadow",
    );
    const saveCode = await screen.findByRole("alertdialog", { name: "Save your recovery code" });
    expect(saveCode).toHaveTextContent("NEXT-CODE-2345-6789");
    expect(saveCode).toHaveTextContent("the code you used no longer works");
    // Possibly a different account: everything is fetched again.
    await waitFor(() => expect(mocked.getState).toHaveBeenCalledTimes(2));
  });

  it("shows the server's refusal and stays open", async () => {
    const user = userEvent.setup();
    mocked.recover.mockRejectedValue(
      new ApiError(401, "That email and recovery code don't match an account."),
    );
    await renderApp("/meals");

    await user.click(await screen.findByRole("button", { name: "Log in" }));
    await user.click(screen.getByRole("button", { name: "Forgot your password?" }));
    const dialog = screen.getByRole("dialog", { name: "Reset your password" });
    await user.type(within(dialog).getByLabelText("Email"), "cook@example.com");
    await user.type(within(dialog).getByLabelText("Recovery code"), "WRONG-CODE");
    await user.type(within(dialog).getByLabelText("New password"), "copper kettle meadow");
    await user.click(within(dialog).getByRole("button", { name: "Reset password" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "That email and recovery code don't match an account.",
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

describe("the sample week notice", () => {
  const thisWeek = mondayOf(new Date());
  const notice = () => screen.queryByRole("region", { name: "This is a sample week" });
  const chooseTonight = () => screen.findByRole("button", { name: "Choose a meal for tonight" });

  it("greets a new guest, and says who can see it", async () => {
    noteSampleWeek(thisWeek);
    await renderApp();

    await waitFor(() => expect(notice()).toHaveTextContent("Only you can see this planner."));
  });

  it("is not there for a guest who has been told, nor for an account", async () => {
    await renderApp();
    await whoAmI("Guest Not signed in");
    expect(notice()).not.toBeInTheDocument();
    cleanup();

    noteSampleWeek(thisWeek);
    mocked.me.mockResolvedValue({ email: "a@b.co", is_guest: false, has_recovery_code: true });
    await renderApp();
    await whoAmI("Account Signed in");
    expect(notice()).not.toBeInTheDocument();
  });

  it("is only about the sample week, and changing week leaves focus alone", async () => {
    const user = userEvent.setup();
    noteSampleWeek(thisWeek);
    mocked.getPlan.mockImplementation(async (week: string) => ({ week_start: week, days: [] }));
    await renderApp();
    await waitFor(() => expect(notice()).toBeInTheDocument());

    const next = screen.getByRole("button", { name: "Next week" });
    await user.click(next);
    await waitFor(() => expect(notice()).not.toBeInTheDocument());
    expect(mocked.getPlan).toHaveBeenCalledWith(addDays(thisWeek, 7));
    expect(await screen.findByRole("region", { name: /^Monday/ })).not.toContainElement(
      document.activeElement as HTMLElement,
    );
  });

  it("dismissed, stays away and keeps the meals", async () => {
    const user = userEvent.setup();
    noteSampleWeek(thisWeek);
    await renderApp();
    await user.click(
      await screen.findByRole("button", { name: "Dismiss the sample week notice" }),
    );

    expect(notice()).not.toBeInTheDocument();
    expect(mocked.clearSamples).not.toHaveBeenCalled();
    expect(await chooseTonight()).toHaveFocus();
    cleanup();

    await renderApp();
    await whoAmI("Guest Not signed in");
    expect(notice()).not.toBeInTheDocument();
  });

  const sampled = async (week: string) =>
    makeState({
      week_start: week,
      meals: [makeMeal({ id: 1, name: "Tacos" }), makeMeal({ id: 2, name: "Laksa" })],
      plan: [
        { day: "Monday", slot: "dinner", meal_id: 1, servings: 4 },
        { day: "Tuesday", slot: "dinner", meal_id: 2, servings: 4 },
      ],
    });
  const strip = () => screen.getByRole("region", { name: "The week" });

  it("clears the samples once confirmed, and keeps the rest", async () => {
    const user = userEvent.setup();
    noteSampleWeek(thisWeek);
    mocked.getState.mockImplementation(sampled);
    mocked.clearSamples.mockResolvedValue([1]);
    await renderApp();

    await user.click(await screen.findByRole("button", { name: "Start with an empty week" }));
    expect(mocked.clearSamples).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "Delete the samples" }));

    await waitFor(() => expect(notice()).not.toBeInTheDocument());
    expect(strip()).not.toHaveTextContent("Tacos");
    expect(strip()).toHaveTextContent("Laksa");
  });

  it("says so if clearing failed, and can be tried again", async () => {
    const user = userEvent.setup();
    noteSampleWeek(thisWeek);
    mocked.getState.mockImplementation(sampled);
    mocked.clearSamples.mockRejectedValue(new ApiError(503, "The database is unavailable."));
    await renderApp();

    await user.click(await screen.findByRole("button", { name: "Start with an empty week" }));
    await user.click(await screen.findByRole("button", { name: "Delete the samples" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The database is unavailable.");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(notice()).toBeInTheDocument();
    expect(strip()).toHaveTextContent("Tacos");
  });
});
