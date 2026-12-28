-- All money is stored in centavos (whole numbers), so totals never pick up
-- decimal rounding errors. All times are milliseconds since 1970.

PRAGMA user_version = 5;

CREATE TABLE accounts (
  name TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('asset','liability','equity','income','expense'))
);

CREATE TABLE shifts (
  id           INTEGER PRIMARY KEY,
  cashier      TEXT    NOT NULL,
  opened_at    INTEGER NOT NULL,
  opening_cash INTEGER NOT NULL,
  closed_at    INTEGER,
  expected     INTEGER,
  counted      INTEGER,
  remitted     INTEGER
);
-- Only one shift can be open at a time.
CREATE UNIQUE INDEX one_open_shift ON shifts ((closed_at IS NULL)) WHERE closed_at IS NULL;

-- Every peso movement is one entry with two or more lines. Debits must equal credits.
CREATE TABLE entries (
  id       INTEGER PRIMARY KEY,
  shift_id INTEGER REFERENCES shifts(id),
  at       INTEGER NOT NULL,
  memo     TEXT    NOT NULL
);
CREATE TABLE lines (
  entry_id INTEGER NOT NULL REFERENCES entries(id),
  account  TEXT    NOT NULL REFERENCES accounts(name),
  debit    INTEGER NOT NULL DEFAULT 0 CHECK (debit  >= 0),
  credit   INTEGER NOT NULL DEFAULT 0 CHECK (credit >= 0),
  CHECK ((debit = 0) <> (credit = 0))
);
CREATE INDEX lines_entry ON lines(entry_id);
-- Holds everything an account's balance needs, so balances stay quick as the books grow.
CREATE INDEX lines_account ON lines(account, debit, credit);

CREATE TABLE pcs (
  id            INTEGER PRIMARY KEY,
  name          TEXT    NOT NULL UNIQUE,
  cost          INTEGER NOT NULL,
  bought_at     INTEGER NOT NULL,
  useful_months INTEGER NOT NULL CHECK (useful_months > 0),
  in_repair     INTEGER NOT NULL DEFAULT 0,
  cpu           TEXT    NOT NULL DEFAULT '',
  gpu           TEXT    NOT NULL DEFAULT '',
  ram           TEXT    NOT NULL DEFAULT '',
  psu           TEXT    NOT NULL DEFAULT ''
);
CREATE TABLE repairs (
  id    INTEGER PRIMARY KEY,
  pc_id INTEGER NOT NULL REFERENCES pcs(id),
  at    INTEGER NOT NULL,
  note  TEXT    NOT NULL,
  cost  INTEGER NOT NULL CHECK (cost > 0)
);

-- Customer accounts. The PIN itself is never stored, only a salted hash of it.
CREATE TABLE members (
  id       INTEGER PRIMARY KEY,
  name     TEXT    NOT NULL,
  username TEXT    NOT NULL UNIQUE,
  pin_salt TEXT    NOT NULL,
  pin_hash TEXT    NOT NULL,
  balance  INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0)
);

-- A customer asks for a top-up; the cashier takes the cash and accepts it.
CREATE TABLE topups (
  id           INTEGER PRIMARY KEY,
  member_id    INTEGER NOT NULL REFERENCES members(id),
  amount       INTEGER NOT NULL CHECK (amount > 0),
  requested_at INTEGER NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','paid','declined')),
  done_at      INTEGER
);
CREATE UNIQUE INDEX one_waiting_topup ON topups (member_id) WHERE status = 'waiting';

-- Every price per hour the shop has used. The newest one applies.
CREATE TABLE rates (
  id       INTEGER PRIMARY KEY,
  at       INTEGER NOT NULL,
  per_hour INTEGER NOT NULL CHECK (per_hour > 0)
);

CREATE TABLE sessions (
  id         INTEGER PRIMARY KEY,
  pc_id      INTEGER NOT NULL REFERENCES pcs(id),
  member_id  INTEGER REFERENCES members(id),
  started_at INTEGER NOT NULL,
  minutes    INTEGER NOT NULL CHECK (minutes >= 0),
  amount     INTEGER NOT NULL CHECK (amount  >= 0),
  ended_at   INTEGER,
  -- Set only for open time: the price per hour when it started. It is paid at the end,
  -- so minutes and amount stay 0 until then.
  open_rate  INTEGER
);
-- A PC can only have one running session.
CREATE UNIQUE INDEX one_session_per_pc ON sessions (pc_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX one_session_per_member ON sessions (member_id) WHERE ended_at IS NULL AND member_id IS NOT NULL;

CREATE TABLE products (
  id    INTEGER PRIMARY KEY,
  name  TEXT    NOT NULL UNIQUE,
  kind  TEXT    NOT NULL CHECK (kind IN ('snack','drink','printing')),
  price INTEGER NOT NULL,
  cost  INTEGER NOT NULL,
  stock INTEGER CHECK (stock >= 0), -- NULL means a service, such as printing
  picture TEXT                      -- the key of an uploaded photo, kept like receipt photos
);
CREATE TABLE sales (
  id         INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  at         INTEGER NOT NULL,
  qty        INTEGER NOT NULL CHECK (qty > 0),
  amount     INTEGER NOT NULL
);

-- Bills, with a photo of the receipt. The photo is kept in the browser's own
-- storage under this key, so the database stays small and quick to save.
CREATE TABLE receipts (
  id        INTEGER PRIMARY KEY,
  at        INTEGER NOT NULL,
  kind      TEXT    NOT NULL,
  amount    INTEGER NOT NULL CHECK (amount > 0),
  paid_from TEXT    NOT NULL CHECK (paid_from IN ('Cash','Bank')),
  note      TEXT    NOT NULL DEFAULT '',
  picture   TEXT
);
