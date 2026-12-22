# The Fridge Door

[![Tests](https://github.com/rileyrushton05/the-fridge-door/actions/workflows/tests.yml/badge.svg)](https://github.com/rileyrushton05/the-fridge-door/actions/workflows/tests.yml)

Plan a week of meals and get one grocery list for all of it. A React and
TypeScript frontend over a FastAPI backend, on Postgres.

**[Try it: the-fridge-door-app.vercel.app](https://the-fridge-door-app.vercel.app/)**,
with no sign-up: a first visit opens as a guest with a few meals already
planned.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/this-week-light.png">
  <img alt="The This week page: tonight's meal with what it needs, the week's numbers, and a strip of the seven days, each with its meal" src="docs/images/this-week-dark.png">
</picture>

<table>
  <tr>
    <td width="50%"><img alt="The Meals page: the list of meals beside the open one, Pad Thai, with its ingredients and a row to add another" src="docs/images/meals.png"></td>
    <td width="50%"><img alt="The grocery list for the week, with three items ticked off and moved to the basket" src="docs/images/groceries.png"></td>
  </tr>
</table>

## Engineering highlights

- **Recipe import from any link, safely.** The server fetches a page a
  stranger chose, so it is held to server-side request forgery guards, reads
  hostile input in linear time, and parses ingredient lines with rules
  checked against live recipe sites. ([how it works](#import-a-recipe-from-a-link))
- **Two walls around everyone's data.** Every query is scoped to the person
  asking, and Postgres row-level security filters again underneath, so a
  query that forgot its filter still returns nothing of anyone else's. The
  tests prove it connected as the app's own restricted role.
  ([security](docs/security.md#data))
- **No route ships open.** A test reads the API's own route table and checks
  that every data route refuses a request without a session, so a new
  endpoint that forgets the check fails the build.
- **3.4 s to 0.11 s** to change week, by measuring first: colocating the
  functions with the database and cutting round trips, not tuning queries.
  ([latency](#latency))
- **Opens at once, even on a cold server.** A return visit shows the last
  one's data from the browser on the first paint and refreshes it behind,
  read-only until it has, so a sleeping database costs a moment of
  "Updating…" rather than an empty page. ([cold starts](#cold-starts))
- **Types from the API, not by hand.** The TypeScript the frontend uses is
  generated from the OpenAPI document, and CI fails if either is stale, so a
  renamed field breaks the build rather than the page.
- **Schema changes that cannot drift.** CI fails a model change that has no
  migration, proves every migration reversible, and runs the whole suite on
  SQLite and on Postgres. Production migrations wait for approval.
  ([operations](docs/operations.md#migrations))
- **Accounts done carefully:** argon2id, hashed session tokens, throttled
  logins that answer identically whether the email exists or not, recovery
  codes instead of email, a strict Content-Security-Policy checked in every
  browser test, and error reports that never say who.
  ([security](docs/security.md))
- **Accessibility checked on every pull request.** axe-core runs the WCAG
  2.2 AA rules over the pages and the dialogs, menus and forms they open, at
  desktop and phone widths, in both themes. Keyboard tests cover what it
  cannot see: that focus lands somewhere sensible after each action.
  ([tests](#tests))
- **Decisions written down.** Each one that shaped the app has a short
  record of what forced it, what was turned down and what it costs.
  ([decision records](docs/adr/README.md))

## Import a recipe from a link

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/import-light.png">
  <img align="right" width="360" alt="Checking an imported recipe: Weeknight Beef Ragu, serves 6, with seven ingredient rows. Each shows the line as the page wrote it above how it was read, such as 2 x 400 g cans diced tomatoes read as 800 g of Diced Tomatoes. Salt and pepper, to taste, is flagged for having no amount." src="docs/images/import-dark.png">
</picture>

Paste a recipe page's link and the app reads its name, servings and every
ingredient. You check each line, then the meal is created in one request.

**How it works**

1. **The page describes itself.** Recipe sites publish a machine-readable
   copy of each recipe for search engines: schema.org `Recipe` data, as
   JSON-LD inside the page. The server fetches the page and reads that, so
   one reader works across sites and survives a redesign.
2. **Each line is read by rules.** "2 x 400 g cans diced tomatoes" is 800 g
   of Diced Tomatoes; "1 lb / 500g beef mince" keeps the metric 500 g;
   "2 garlic cloves, crushed" is 2 cloves of Garlic, with "crushed" set
   aside. Names are matched to the ingredient catalogue, so the grocery list
   adds them up with every other meal.
3. **You check before anything is saved.** Each row shows the line as the
   page wrote it above how it was read, with a note on anything doubtful: no
   amount, a range resolved, a name the app does not know.

**The engineering in it**

- **Fetching a URL someone else chose.** Only public addresses: private,
  loopback, link-local, cloud metadata and IPv4-mapped forms are refused.
  The server connects to the exact address it checked, sending the name as
  Host and as the TLS server name, so DNS rebinding cannot swap in an
  internal address while the certificate is still verified. Every redirect
  is checked again; 5 seconds, 2 MB and HTML only; 20 imports an hour per
  person, failures included. Each refusal is tested without the network.
  ([security](docs/security.md#requests))
- **Linear on hostile input.** Python's `html.parser` took minutes on a page
  of two megabytes of `<`, which anyone could host. It was replaced with a
  single-pass scan, and a timed test holds every hostile shape found, at the
  full 2 MB, to under a second.
- **Rules, not a language model.** Free to run, the same answer every time,
  and nothing on a page can talk it into anything. 109 table-driven example
  lines pin its behaviour, and 14 of its rules were broken on purpose, one
  at a time: the table caught every one.
- **Checked against live sites.** Real pages exposed lines the hand-written
  fixtures had not: notes in nested brackets, one amount in two units,
  preparation with no comma before it. Each became a failing test line, then
  a fix. Sites that turn away non-browser clients get a plain message
  suggesting paste, not a disguised User-Agent.

<br clear="right">

## Features

<img align="right" width="230" alt="The grocery list on a phone, with the tab bar along the bottom" src="docs/images/groceries-phone.png">

- **Start straight away.** A first visit opens as a guest with a sample
  week planned around today: a meal for tonight, a grocery list with
  something to add up, and two empty days to fill. A notice says it is a
  sample, and can swap it for an empty week. Signing up keeps everything;
  logging in on another device brings it back.
- **This week** opens on tonight's meal and what it needs, the day's
  breakfast and lunch if there are any, tomorrow's dinner, and how much of
  the week is planned.
- **Meals** with a serving size and ingredients, three ways in: import a
  recipe from its link ([above](#import-a-recipe-from-a-link)), paste a
  recipe's ingredient list to be read the same way, or add them one at a
  time with autocomplete that fills in the usual unit. Names match ignoring
  case and units are stored one way ("clove", "Cloves"), so "Eggs" and
  "eggs" stay one item rather than splitting the shopping list. Duplicate a
  meal to make a version of it (the veggie one, the one for guests): the
  copy opens with "(copy)" selected, ready to be typed over.
- **About 50 templates** of common breakfasts, lunches and dinners,
  ingredients filled in, added in one click.
- **Weekly plan:** pick a meal and servings for each day of any week; it
  saves as you go, with undo. "Fill empty days" plans the meals you haven't
  cooked for longest in one click (one Undo puts them back), and "copy last
  week" carries a week forward.
- **Breakfast and lunch, if you want them.** Add either to any day and
  repeat it across the week in a click. A day without them never counts as
  unplanned. Each starts at one serving, so a soup for four planned for four
  lunches is bought once, not four times. Breakfast offers breakfasts and
  lunch offers lunches, learned from the templates and from what you've had
  before, with nothing to label.
- **Grocery list:** everything planned for the week, totalled and grouped
  by aisle, in the order of your own shop (set once, with up and down
  buttons). Metric mass and volume (mg/g/kg, ml/L) convert to a common unit
  before merging, quantities scale when a day cooks for more or fewer than
  the recipe, and counted things round up to whole ones once totalled (half
  a lettuce on two nights is one lettuce). Add extras no meal needs by
  typing them as you'd say them ("2 L milk"), keep the ones you buy every
  week as usuals and add them all in one click, and set aside what's
  already in the cupboard. Ticks are saved to your account, so the phone in
  the shop and the laptop at home show the same list, and two people
  shopping see each other's. Copy what's left, or download the whole list.
- **An ingredient catalogue** links ingredients to about 140 common grocery
  items by name or alias, which is how the list knows each one's aisle and
  the ingredient field knows to offer a teaspoon of cumin and a bunch of
  coriander. Its gaps were found by running real recipe lines through the
  parser and listing what it did not recognise.
- **Your data is yours:** download all of it as JSON, or delete the account
  and everything in it, from the Account page.
- **Phone and desktop, light and dark.**

<br clear="right">

## Privacy

What the app keeps, in plain terms (also in the app, at `/privacy`):

- **An account** is an email, used only as a login name and never sent
  anything, plus a password and a recovery code stored only as one-way
  hashes (argon2id and SHA-256). Then the meals, ingredients and planned
  days you add.
- **A session** is a cookie; the database holds only its hash, and it ends
  after 30 days without a visit, or a year after login, and the Account
  page signs out every other device. A second cookie marks a browser
  you've signed in from, so guesses at your password elsewhere can't lock
  it out; it holds no email and nothing about it is stored. **A guest** has
  no email or password at all, and a guest unused for 30 days is deleted
  with everything in it by a nightly job.
- **In the browser:** the light or dark choice, and a copy of what you last
  saw (meals, recent plans and grocery lists, the signed-in email) so the
  next visit opens at once. Logging out, logging in as someone else or
  deleting the account clears it; a copy over two weeks old is ignored.
- **Logs** never record email addresses, passwords, tokens or IP addresses.
  Login throttling counts keyed hashes of the email and network, never the
  values, and forgets them after a day. **Error reports** (Sentry, EU) carry
  what broke, never who.
- **Where:** Vercel and Neon in Sydney; Sentry in the EU. No ads, analytics
  or third-party scripts.
- **Leaving:** the Account page downloads everything as JSON and deletes the
  account, and everything it owns, at once, signing out every device.

## Architecture

Three layers, each ignorant of the ones around it:

```
web/ (React)  →  server/ (FastAPI)  →  app/ (domain)  →  Postgres / SQLite
```

- **`app/`** owns the domain and knows nothing about HTTP. `Database` holds the
  engine and opens transactions; the repositories work inside whichever one
  they are handed and never commit, so each API request lands completely or
  rolls back as a whole, and the commit finishes before the response is sent.
- **`server/`** translates HTTP to repository calls and contains no SQL. Domain
  errors map to status codes and RFC 9457 problem responses, so messages
  written for users surface verbatim.
- **`web/`** renders, and holds server state in TanStack Query. It loads a
  week in a single request and works from memory afterwards: mutations patch
  the cache from the API's response rather than refetching. Each page has
  its own address (`/meals`, `/plan`, `/groceries`) and the week is in the
  query string, so a refresh, the back button or a shared link opens the same
  view. The theme, light or dark, is applied before first paint. Built on
  shadcn/ui over Base UI primitives, so dialogs and selects are accessible
  without hand-rolling them.

Nothing above `Database` knows which backend is in use: swapping SQLite for
Postgres is one environment variable.

**Stack:** React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query and
shadcn/ui; FastAPI, SQLModel and Alembic on Python; Postgres on Neon;
Vercel, in Sydney. Tested with pytest, Vitest and Playwright; errors to
Sentry.

### Latency

Most of the design here is a response to one measurement: a round trip to a
database on another continent cost **325 ms**, so what mattered was the number
of round trips, not the speed of any query.

| | Before | After |
|---|---|---|
| Grocery list for a week | 48 queries | 1 |
| Saving a week's plan | 14 statements | 2 |
| One HTTP request | up to 4 transactions | 1 |
| Changing week | 3.4 s | 0.11 s |

Four changes, in order of how much they bought:

1. **Colocation.** Functions run in `syd1`, next to the `ap-southeast-2`
   database and the person using it. Previously the request crossed the
   Pacific twice. A round trip fell from 325 ms to 41 ms.
2. **Fetch only what changed.** Meals, templates and ingredient suggestions do not
   vary by week, so changing week asks for the plan alone. Weeks already
   visited are served from memory and issue no request at all.
3. **One transaction per request.** Each repository used to open its own
   session, so a request touching three of them paid three BEGIN/COMMIT
   pairs: 1.5 s of the original 3.4 s was transaction overhead alone.
4. **One query, not N.** The grocery list is a single five-table join rather
   than a query per meal and per ingredient.

The frontend loads a week in one request and works from memory afterwards, so
changing page or opening a dropdown touches no network at all. Only changes
hit the API.

### Cold starts

All of that assumes something is awake to answer. On free tiers, after a
quiet spell nothing is: the serverless function has to start and import the
app, and Neon has suspended the database (it does after five idle minutes).
Neon's own log put a wake-up at **0.45 s** median, up to 2.2 s. So the first
visit of the day waited one to three seconds on a blank page.

Keeping things awake was tried first and is not the answer. A scheduled ping
every five minutes was in fact run by GitHub every eight hours or so
(scheduled workflows are best-effort), and a database kept up all day would
use more compute than the free plan allows. So the app makes waiting cheap
instead:

1. **Open on the last visit.** The browser keeps a copy of the cache (meals,
   recent plans and grocery lists) and the next visit renders it before the
   first paint, then fetches the real data with the same single request. The
   page is inert until it lands, with "Updating…" by the title: a change made
   to an old plan would otherwise save that old week over one edited since on
   another device. If the server cannot be reached the copy stays readable,
   which is the grocery list in a shop with no signal. The copy is versioned
   by a hash of the API's generated types, so a deploy that changes a shape
   discards it instead of handing a page data it cannot read; it belongs to
   the session and is cleared with it. (`web/src/api/persistence.ts`)
2. **Show the page's outline, and say why.** With nothing kept (a first
   visit), each page shows a skeleton of its own layout, and after 2.5 s a
   line explaining that the server is waking up.
3. **Import less on a cold start.** Alembic, the scheduled jobs and the
   recipe fetcher (httpx) were imported by every function start and used by
   almost none: deferring them took the import from 640 ms to 480 ms
   locally, and a test fails if one creeps back. Each cold start logs its
   import time (`"event": "cold_start"`), so the real figure is in Vercel's
   logs rather than estimated.

### Data model

Everything a person creates belongs to one row in `users`: their `meals`,
their `ingredients` (each person's own, so the autocomplete never suggests a
stranger's), the `meal_ingredients` pairing them with quantities, and their
`weekly_plans`, one row per meal of the day. Ingredients may
link to the shared ingredient catalogue. Names are unique per person ignoring
case, quantities and servings are positive, and days are weekdays, all
enforced by the database rather than only in Python.

The full schema, an ER diagram, and what happens on delete are in
[docs/database-schema.md](docs/database-schema.md).

### Repository layout

```
the-fridge-door/
├── app/                    # Domain layer: no HTTP
│   ├── db.py               #   Database: owns the engine, one transaction per request
│   ├── models.py           #   SQLModel tables and enums
│   ├── repositories.py     #   Data access, always for one user
│   ├── auth.py             #   Guests, signup, login, sessions
│   ├── security.py         #   Password hashing and session tokens
│   ├── ratelimit.py        #   Login and signup throttling
│   ├── planner.py          #   A week's plan → one grocery list
│   ├── suggest.py          #   Meals for empty days: not cooked lately
│   ├── units.py            #   Unit conversion and quantity formatting
│   ├── catalog.py          #   Ingredient catalogue: loading, matching, syncing
│   ├── catalog.csv         #   The catalogue itself: items, aisles, aliases
│   ├── parsing.py          #   Reading a typed line: "1 x 400 g can tomatoes"
│   ├── suggestions.py      #   Ingredient autocomplete, with the usual unit
│   ├── fetch.py            #   Fetching a linked page, safely (SSRF guards)
│   ├── recipes.py          #   Finding the schema.org Recipe in a page
│   ├── importing.py        #   Recipe import: limit, fetch, read, parse
│   ├── templates.py        #   Starter meals
│   ├── samples.py          #   What a new guest starts with
│   ├── readiness.py        #   The database checks behind /health/ready
│   ├── events.py           #   Security events, logged without personal data
│   ├── jobs.py             #   Scheduled maintenance (purge-guests, sync-catalog)
│   └── cli.py              #   Owner commands (set-password, claim-account)
├── server/                 # FastAPI: HTTP in, repository calls out, no SQL
│   ├── main.py             #   App setup and middleware order
│   ├── deps.py             #   The request's transaction and who is asking
│   ├── schemas.py          #   Request and response shapes
│   ├── problems.py         #   RFC 9457 error responses
│   ├── origin.py           #   Refusing writes sent by other websites
│   ├── headers.py          #   Security headers on API responses
│   ├── observability.py    #   Request ids and structured logs
│   ├── monitoring.py       #   Error reports to Sentry, scrubbed
│   └── routers/            #   auth, account, meals, plans, groceries, samples, state, health, monitoring
├── api/index.py            # Vercel serverless entry point
├── web/                    # React + TypeScript + Tailwind
│   ├── src/
│   │   ├── api/            #   Typed client; schema.ts is generated from the API
│   │   ├── components/     #   Pages and parts; ui/ holds the shadcn primitives
│   │   ├── hooks/          #   Server state (TanStack Query), theme
│   │   └── lib/            #   Dates, the URL as state, quantities, focus, monitoring
│   ├── e2e/                #   Playwright specs
│   └── screenshots/        #   The images in this README (npm run screenshots)
├── migrations/             # Alembic revision history
├── tests/                  # Python suite, run against SQLite and Postgres
├── scripts/                # OpenAPI export, database report, password list
├── docs/                   # Security, operations, schema, conventions, decisions (adr/)
└── vercel.json             # Region, build and the page's security headers
```

## Running it locally

```bash
git clone https://github.com/rileyrushton05/the-fridge-door.git && cd the-fridge-door
python3 -m venv venv && source venv/bin/activate
pip install -e ".[dev]"
cd web && npm install && cd ..
```

Two processes. The Vite dev server proxies `/api` to the backend, so the
frontend uses the same relative URLs it will in production.

```bash
uvicorn server.main:app --reload --no-access-log --port 8000   # terminal 1
cd web && npm run dev                                           # terminal 2
```

The frontend runs on `http://localhost:5173`, and interactive API docs are at
`http://localhost:8000/docs`.

The database is chosen entirely by `MEAL_PLANNER_DB_URL`:

| Environment | Value | Result |
|---|---|---|
| Local | unset | SQLite at `data/data.db`, migrated at startup |
| Deployment | `postgresql+psycopg://…` | Neon Postgres |
| Tests | set per test | Temporary SQLite, or `TEST_DATABASE_URL` |

Note the `postgresql+psycopg://` prefix: Neon gives you a URL starting
`postgresql://`, and SQLAlchemy needs the driver named explicitly. Copy
`.env.example` to `.env` to point local development at Postgres; `.env` is
gitignored.

## Tests

```bash
pytest                         # Python: domain, repositories, API, security
ruff check . && ruff format --check .
cd web && npm test             # Frontend: components, hooks, client, dates
cd web && npm run lint
cd web && npm run test:e2e     # Playwright: the production build in Chromium
```

About 890 Python tests, 320 frontend tests and 55 Playwright flows run on
every pull request. The Python suite runs against SQLite and again against
Postgres. Running both is what proves the data layer is genuinely portable
rather than accidentally SQLite-shaped: it caught a handler returning 500
instead of 404, because SQLite does not enforce foreign keys by default and
Postgres does.

Among the Playwright flows, 14 check accessibility with axe-core
(`web/e2e/accessibility.spec.ts`) and 6 check keyboard use
(`web/e2e/keyboard.spec.ts`). Writing them found real problems, such as
delete buttons with too little contrast and focus lost after removing an
item.

The frontend's types are generated, not hand-written. The OpenAPI document is
exported to [`docs/openapi.json`](docs/openapi.json) and the TypeScript in
`web/src/api/schema.ts` is generated from it with `openapi-typescript`. A test
fails if the committed document no longer matches the API, and CI fails if the
generated TypeScript is stale. After changing a model or route:

```bash
python scripts/export_openapi.py
cd web && npm run generate:api
```

## Known limits, and what I would do next

- **No prices yet.** The plan is to compare Coles and Woolworths, but both
  stores' terms restrict automated collection, so how prices are sourced is
  an open decision rather than a scraper waiting to be written. Entering
  them by hand is ruled out.
- **Every planned meal is a recipe.** There is no way yet to say "eating
  out", or that Tuesday's lunch is what is left of Monday's dinner. Both are
  next.
- **Accessibility is not finished.** Automated rules find only part of it,
  and the app has not yet been through a full screen-reader pass. The browser
  tests run in Chromium only.
- **One person per account.** Households sharing a plan would need
  memberships and roles on top of the current ownership model.
- **Edits need a connection.** The last visit stays readable offline, but
  changes are not queued; doing that safely means merging edits made on two
  devices, not just replaying them.
- **No email at all**, by choice (no domain to send from). Recovery codes
  cover forgotten passwords; verifying addresses would need a provider.
- **Free tiers.** A visit after a quiet spell still waits a second or two
  for the database behind the restored page.

## Further reading

- [Decision records](docs/adr/README.md): why row-level security, guest
  accounts, recovery codes, a rule-based parser, address-pinned fetching and
  the restored last visit, and what each costs.
- [Security](docs/security.md): accounts, sessions, throttling, row-level
  security, headers, logs and error reports, and the tests behind each.
- [Operations](docs/operations.md): deploying, migrating, scheduled jobs,
  health checks and owner commands.
- [Database schema](docs/database-schema.md): tables, constraints, what
  happens on delete, and the row-level security policies.
- [Conventions](docs/conventions.md): the rules the code follows, and the
  test that enforces each.
