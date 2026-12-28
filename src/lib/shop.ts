// Everything the shop can do, as plain functions over a SQLite database.
// The screens call these, and so do the tests.
import type { Database, SqlValue } from 'sql.js';
import { duration } from './format';
import type { Pin } from './pin';
import schema from './schema.sql?raw';

const FIRST_RATE = 2000; // centavos per hour: ₱20.00
const USEFUL_MONTHS = 48; // how long a PC is expected to last
const SAMPLE_SERVICES = [['Xerox, per page', 300], ['Laminating', 3000]] as const; // names and prices
const SAMPLE_SPECS: Specs = { cpu: 'Ryzen 5 5600', gpu: 'RTX 3050', ram: '16GB', psu: '650W' };
export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;
export const MOST_MINUTES = 24 * 60; // the longest time sold at once

const ACCOUNTS: Record<string, string> = {
	Cash: 'asset',
	Bank: 'asset',
	Inventory: 'asset',
	Equipment: 'asset',
	'Accumulated depreciation': 'asset',
	'Member load': 'liability',
	"Owner's capital": 'equity',
	'PC rental': 'income',
	'Counter sales': 'income',
	'Cost of goods sold': 'expense',
	Repairs: 'expense',
	Electricity: 'expense',
	Internet: 'expense',
	Water: 'expense',
	Supplies: 'expense',
	'Other bills': 'expense',
	Depreciation: 'expense',
	'Cash short or over': 'expense'
};

export const BILLS = ['Electricity', 'Internet', 'Water', 'Supplies', 'Other bills'] as const;
export type Bill = (typeof BILLS)[number];

export type Specs = { cpu: string; gpu: string; ram: string; psu: string };
export type Pc = Specs & { id: number; name: string; cost: number; bought_at: number; useful_months: number; in_repair: number };
export type Session = { id: number; pc_id: number; member_id: number | null; member: string | null; started_at: number; minutes: number; amount: number; open_rate: number | null };
/** What happened to the money when a session ended. Open time is paid from load, then in cash. */
export type Ending = { refund: number; load: number; cash: number };
export type Member = { id: number; name: string; username: string; pin_salt: string; pin_hash: string; balance: number };
export type TopUp = { id: number; member_id: number; member: string; amount: number; requested_at: number; status: 'waiting' | 'paid' | 'declined'; done_at: number | null };
export type Receipt = { id: number; at: number; kind: Bill; amount: number; paid_from: 'Cash' | 'Bank'; note: string; picture: string | null };
export type Product = { id: number; name: string; kind: 'snack' | 'drink' | 'printing'; price: number; cost: number; stock: number | null; picture: string | null };
export type Rate = { id: number; at: number; per_hour: number };
export type Shift = { id: number; cashier: string; opened_at: number; opening_cash: number; closed_at: number | null; expected: number | null; counted: number | null; remitted: number | null };
type Line = { account: string; debit?: number; credit?: number };

/** A problem the cashier can fix. Its message is shown on screen. */
export class ShopError extends Error {}

// ---------- small helpers ----------

export function all<T>(db: Database, sql: string, params: SqlValue[] = []): T[] {
	const stmt = db.prepare(sql);
	try {
		stmt.bind(params);
		const rows: T[] = [];
		while (stmt.step()) rows.push(stmt.getAsObject() as T);
		return rows;
	} finally {
		stmt.free();
	}
}
export const one = <T>(db: Database, sql: string, params: SqlValue[] = []): T | undefined => all<T>(db, sql, params)[0];
const lastId = (db: Database) => one<{ id: number }>(db, 'SELECT last_insert_rowid() AS id')!.id;

/** Runs every step or none of them. A savepoint is a transaction that can also sit inside another one. */
function transaction<T>(db: Database, work: () => T): T {
	db.run('SAVEPOINT work');
	try {
		const result = work();
		db.run('RELEASE work');
		return result;
	} catch (e) {
		db.run('ROLLBACK TO work');
		db.run('RELEASE work');
		throw e;
	}
}

function wholeCentavos(amount: number, what: string) {
	if (!Number.isInteger(amount) || amount <= 0) throw new ShopError(`${what} must be more than zero.`);
}

// ---------- calculations ----------

/** Cost of a number of minutes, rounded up to the next whole peso. */
export const costOf = (minutes: number, perHour: number) => Math.ceil((minutes * perHour) / 60 / 100) * 100;

/** Open time has no end. */
export const endsAt = (s: Pick<Session, 'started_at' | 'minutes' | 'open_rate'>) => (s.open_rate === null ? s.started_at + s.minutes * MINUTE : Infinity);

/** What open time costs so far. A minute that has started counts as a full one. */
export function openBill(s: Pick<Session, 'started_at' | 'open_rate'>, at: number) {
	const minutes = Math.max(1, Math.ceil((at - s.started_at) / MINUTE));
	return { minutes, amount: costOf(minutes, s.open_rate ?? 0) };
}

/** Straight-line depreciation so far: the same amount each day until the cost is used up. */
export function depreciated(pc: Pick<Pc, 'cost' | 'bought_at' | 'useful_months'>, at: number) {
	const days = Math.max(0, Math.floor((at - pc.bought_at) / DAY));
	return Math.min(pc.cost, Math.floor((pc.cost * days) / (pc.useful_months * 30.4375)));
}

// ---------- the books ----------

export function post(db: Database, at: number, memo: string, lines: Line[]) {
	const used = lines.filter((l) => l.debit || l.credit);
	const debit = used.reduce((t, l) => t + (l.debit ?? 0), 0);
	const credit = used.reduce((t, l) => t + (l.credit ?? 0), 0);
	if (debit !== credit) throw new Error(`Entry does not balance: ${memo} (${debit} against ${credit})`);
	if (!used.length) return;
	const shift = openShiftOf(db)?.id ?? null;
	db.run('INSERT INTO entries (shift_id, at, memo) VALUES (?, ?, ?)', [shift, at, memo]);
	const id = lastId(db);
	for (const l of used)
		db.run('INSERT INTO lines (entry_id, account, debit, credit) VALUES (?, ?, ?, ?)', [id, l.account, l.debit ?? 0, l.credit ?? 0]);
}

/** Debits minus credits for one account. */
export const balanceOf = (db: Database, account: string) =>
	one<{ b: number }>(db, 'SELECT COALESCE(SUM(debit - credit), 0) AS b FROM lines WHERE account = ?', [account])!.b;

function takeFrom(db: Database, account: 'Cash' | 'Bank', amount: number) {
	if (balanceOf(db, account) < amount)
		throw new ShopError(account === 'Cash' ? 'There is not enough cash in the drawer.' : 'There is not enough money in the bank.');
}

// ---------- shifts ----------

export const openShiftOf = (db: Database) => one<Shift>(db, 'SELECT * FROM shifts WHERE closed_at IS NULL');

function needShift(db: Database) {
	if (!openShiftOf(db)) throw new ShopError('Open a shift first.');
}

export function openShift(db: Database, cashier: string, at: number) {
	if (!cashier.trim()) throw new ShopError('Enter the cashier’s name.');
	if (openShiftOf(db)) throw new ShopError('A shift is already open.');
	db.run('INSERT INTO shifts (cashier, opened_at, opening_cash) VALUES (?, ?, ?)', [cashier.trim(), at, balanceOf(db, 'Cash')]);
}

export function closeShift(db: Database, counted: number, keep: number, at: number) {
	return transaction(db, () => {
		const shift = openShiftOf(db);
		if (!shift) throw new ShopError('There is no open shift.');
		if (!Number.isInteger(counted) || counted < 0) throw new ShopError('Enter the cash you counted.');
		if (!Number.isInteger(keep) || keep < 0 || keep > counted) throw new ShopError('The change fund cannot be more than the cash counted.');
		const expected = balanceOf(db, 'Cash');
		const difference = counted - expected;
		if (difference < 0)
			post(db, at, 'Cash shortage at closing', [{ account: 'Cash short or over', debit: -difference }, { account: 'Cash', credit: -difference }]);
		else if (difference > 0)
			post(db, at, 'Cash overage at closing', [{ account: 'Cash', debit: difference }, { account: 'Cash short or over', credit: difference }]);
		const remitted = counted - keep;
		post(db, at, 'Cash moved to bank', [{ account: 'Bank', debit: remitted }, { account: 'Cash', credit: remitted }]);
		recordDepreciation(db, at);
		db.run('UPDATE shifts SET closed_at = ?, expected = ?, counted = ?, remitted = ? WHERE id = ?', [at, expected, counted, remitted, shift.id]);
		return difference;
	});
}

function recordDepreciation(db: Database, at: number) {
	const due = all<Pc>(db, 'SELECT * FROM pcs').reduce((t, pc) => t + depreciated(pc, at), 0) + balanceOf(db, 'Accumulated depreciation');
	if (due > 0) post(db, at, 'PC depreciation', [{ account: 'Depreciation', debit: due }, { account: 'Accumulated depreciation', credit: due }]);
}

// ---------- the hourly rate ----------

export const rateOf = (db: Database) => one<Rate>(db, 'SELECT * FROM rates ORDER BY id DESC LIMIT 1')!.per_hour;

/** Applies to time sold from now on. Time that is already paid for keeps its price. */
export function setRate(db: Database, perHour: number, at: number) {
	wholeCentavos(perHour, 'The rate');
	if (perHour > 100_000) throw new ShopError('The rate cannot be more than ₱1,000 an hour.');
	if (perHour === rateOf(db)) throw new ShopError('That is already the rate.');
	db.run('INSERT INTO rates (at, per_hour) VALUES (?, ?)', [at, perHour]);
}

// ---------- PC sessions ----------

export const runningSessions = (db: Database) =>
	all<Session>(db, 'SELECT s.*, m.name AS member FROM sessions s LEFT JOIN members m ON m.id = s.member_id WHERE s.ended_at IS NULL');

function running(db: Database, pcId: number) {
	const s = one<Session>(db, 'SELECT * FROM sessions WHERE pc_id = ? AND ended_at IS NULL', [pcId]);
	if (!s) throw new ShopError('That PC has no running session.');
	return s;
}

/** Takes payment for PC time, from the member's load if there is a member, otherwise in cash. */
function payForTime(db: Database, amount: number, memberId: number | null, memo: string, at: number) {
	if (memberId !== null) {
		const m = one<Member>(db, 'SELECT * FROM members WHERE id = ?', [memberId]);
		if (!m) throw new ShopError('That member does not exist.');
		if (m.balance < amount) throw new ShopError(`${m.name} does not have enough load.`);
		db.run('UPDATE members SET balance = balance - ? WHERE id = ?', [amount, memberId]);
	}
	post(db, at, memo, [{ account: memberId === null ? 'Cash' : 'Member load', debit: amount }, { account: 'PC rental', credit: amount }]);
}

function checkMinutes(minutes: number) {
	if (!Number.isInteger(minutes) || minutes <= 0) throw new ShopError('Enter how much time.');
	if (minutes > MOST_MINUTES) throw new ShopError(`The most is ${duration(MOST_MINUTES)} at once.`);
}

/** Starts a PC. Without minutes it is open time, which is paid at the end. */
function begin(db: Database, pcId: number, minutes: number | null, memberId: number | null, at: number) {
	needShift(db);
	if (minutes !== null) checkMinutes(minutes);
	const pc = one<Pc>(db, 'SELECT * FROM pcs WHERE id = ?', [pcId]);
	if (!pc) throw new ShopError('That PC does not exist.');
	if (pc.in_repair) throw new ShopError(`${pc.name} is under repair.`);
	if (one(db, 'SELECT id FROM sessions WHERE pc_id = ? AND ended_at IS NULL', [pcId])) throw new ShopError(`${pc.name} is already in use.`);
	const other = memberId === null ? undefined : one<{ name: string }>(db, 'SELECT p.name FROM sessions s JOIN pcs p ON p.id = s.pc_id WHERE s.member_id = ? AND s.ended_at IS NULL', [memberId]);
	if (other) throw new ShopError(`This account is already using ${other.name}.`);
	if (minutes === null) {
		if (memberId !== null && !one(db, 'SELECT id FROM members WHERE id = ?', [memberId])) throw new ShopError('That member does not exist.');
		db.run('INSERT INTO sessions (pc_id, member_id, started_at, minutes, amount, open_rate) VALUES (?, ?, ?, 0, 0, ?)', [pcId, memberId, at, rateOf(db)]);
		return;
	}
	const amount = costOf(minutes, rateOf(db));
	payForTime(db, amount, memberId, `${pc.name}, ${duration(minutes)}`, at);
	db.run('INSERT INTO sessions (pc_id, member_id, started_at, minutes, amount) VALUES (?, ?, ?, ?, ?)', [pcId, memberId, at, minutes, amount]);
}

export const startSession = (db: Database, pcId: number, minutes: number | null, memberId: number | null, at: number) =>
	transaction(db, () => begin(db, pcId, minutes, memberId, at));

export function extendSession(db: Database, pcId: number, minutes: number, at: number) {
	transaction(db, () => {
		needShift(db);
		checkMinutes(minutes);
		const s = running(db, pcId);
		if (s.open_rate !== null) throw new ShopError('Open time has no limit, so there is nothing to add.');
		if (endsAt(s) <= at) {
			// Time already ran out, so the new minutes start now.
			finish(db, s, at);
			begin(db, pcId, minutes, s.member_id, at);
			return;
		}
		const amount = costOf(minutes, rateOf(db));
		payForTime(db, amount, s.member_id, `Added ${duration(minutes)}`, at);
		db.run('UPDATE sessions SET minutes = minutes + ?, amount = amount + ? WHERE id = ?', [minutes, amount, s.id]);
	});
}

export function transferSession(db: Database, fromPc: number, toPc: number) {
	transaction(db, () => {
		const s = running(db, fromPc);
		const free = one(db, 'SELECT id FROM pcs WHERE id = ? AND in_repair = 0 AND id NOT IN (SELECT pc_id FROM sessions WHERE ended_at IS NULL)', [toPc]);
		if (!free) throw new ShopError('Choose a PC that is free.');
		db.run('UPDATE sessions SET pc_id = ? WHERE id = ?', [toPc, s.id]);
	});
}

function finishOpen(db: Database, s: Session, at: number, loadOnly: boolean): Ending {
	const { minutes, amount } = openBill(s, at);
	const { name } = one<{ name: string }>(db, 'SELECT name FROM pcs WHERE id = ?', [s.pc_id])!;
	const balance = s.member_id === null ? 0 : one<Member>(db, 'SELECT * FROM members WHERE id = ?', [s.member_id])!.balance;
	const load = Math.min(balance, amount);
	const cash = amount - load;
	if (cash && loadOnly) throw new ShopError('Your load is not enough. Pay the rest at the counter, and the cashier will end your time.');
	const memo = `${name}, open time, ${duration(minutes)}`;
	if (load) payForTime(db, load, s.member_id, memo, at);
	if (cash) payForTime(db, cash, null, memo, at);
	db.run('UPDATE sessions SET ended_at = ?, minutes = ?, amount = ? WHERE id = ?', [at, minutes, amount, s.id]);
	return { refund: 0, load, cash };
}

function finish(db: Database, s: Session, at: number, loadOnly = false): Ending {
	if (s.open_rate !== null) return finishOpen(db, s, at, loadOnly);
	const unused = Math.max(0, Math.floor((endsAt(s) - at) / MINUTE));
	// Members get unused time back as load. Walk-in time is not refunded.
	const refund = s.member_id === null || !unused ? 0 : Math.floor((s.amount * unused) / s.minutes / 100) * 100;
	if (refund) {
		db.run('UPDATE members SET balance = balance + ? WHERE id = ?', [refund, s.member_id]);
		post(db, at, 'Unused time returned to load', [{ account: 'PC rental', debit: refund }, { account: 'Member load', credit: refund }]);
	}
	db.run('UPDATE sessions SET ended_at = ?, minutes = ?, amount = ? WHERE id = ?', [Math.min(at, endsAt(s)), s.minutes - unused, s.amount - refund, s.id]);
	return { refund, load: 0, cash: 0 };
}

/** With loadOnly, open time is refused if the member's load does not cover it. The customer screen cannot take cash. */
export const endSession = (db: Database, pcId: number, at: number, loadOnly = false) =>
	transaction(db, () => {
		needShift(db);
		return finish(db, running(db, pcId), at, loadOnly);
	});

// ---------- customer accounts ----------

export const findAccount = (db: Database, username: string) => one<Member>(db, 'SELECT * FROM members WHERE username = ?', [username.trim().toLowerCase()]);

export function addAccount(db: Database, name: string, username: string, pin: Pin): number {
	const login = username.trim().toLowerCase();
	if (!name.trim()) throw new ShopError('Enter a name.');
	if (!/^[a-z0-9._-]{3,20}$/.test(login)) throw new ShopError('A username needs 3 to 20 letters or numbers, with no spaces.');
	if (findAccount(db, login)) throw new ShopError('That username is taken.');
	db.run('INSERT INTO members (name, username, pin_salt, pin_hash) VALUES (?, ?, ?, ?)', [name.trim(), login, pin.salt, pin.hash]);
	return lastId(db);
}

export const changePin = (db: Database, memberId: number, pin: Pin) => {
	db.run('UPDATE members SET pin_salt = ?, pin_hash = ? WHERE id = ?', [pin.salt, pin.hash, memberId]);
};

/** The shop has the cash but still owes the time, so this is a liability and not income. */
function load(db: Database, memberId: number, amount: number, at: number) {
	needShift(db);
	checkTopUp(amount);
	const m = one<Member>(db, 'SELECT * FROM members WHERE id = ?', [memberId]);
	if (!m) throw new ShopError('That account does not exist.');
	db.run('UPDATE members SET balance = balance + ? WHERE id = ?', [amount, memberId]);
	post(db, at, `Top-up for ${m.name}`, [{ account: 'Cash', debit: amount }, { account: 'Member load', credit: amount }]);
}

function checkTopUp(amount: number) {
	wholeCentavos(amount, 'The top-up');
	if (amount % 100) throw new ShopError('Use whole pesos.');
	if (amount > 500_000) throw new ShopError('The most you can top up at once is ₱5,000.');
}

/** A top-up made directly at the counter. */
export const addLoad = (db: Database, memberId: number, amount: number, at: number) =>
	transaction(db, () => {
		load(db, memberId, amount, at);
		db.run("INSERT INTO topups (member_id, amount, requested_at, status, done_at) VALUES (?, ?, ?, 'paid', ?)", [memberId, amount, at, at]);
	});

/** The customer asks. Nothing is added until the cashier has the cash. */
export function requestTopUp(db: Database, memberId: number, amount: number, at: number) {
	checkTopUp(amount);
	if (one(db, "SELECT id FROM topups WHERE member_id = ? AND status = 'waiting'", [memberId])) throw new ShopError('You already have a top-up waiting at the counter.');
	db.run('INSERT INTO topups (member_id, amount, requested_at) VALUES (?, ?, ?)', [memberId, amount, at]);
}

export const waitingTopUps = (db: Database) =>
	all<TopUp>(db, "SELECT t.*, m.name AS member FROM topups t JOIN members m ON m.id = t.member_id WHERE t.status = 'waiting' ORDER BY t.requested_at");

function waiting(db: Database, id: number) {
	const t = one<TopUp>(db, "SELECT * FROM topups WHERE id = ? AND status = 'waiting'", [id]);
	if (!t) throw new ShopError('That top-up is no longer waiting.');
	return t;
}

export const acceptTopUp = (db: Database, id: number, at: number) =>
	transaction(db, () => {
		const t = waiting(db, id);
		load(db, t.member_id, t.amount, at);
		db.run("UPDATE topups SET status = 'paid', done_at = ? WHERE id = ?", [at, id]);
	});

export function declineTopUp(db: Database, id: number, at: number) {
	waiting(db, id);
	db.run("UPDATE topups SET status = 'declined', done_at = ? WHERE id = ?", [at, id]);
}
// ---------- counter ----------

export function sell(db: Database, cart: { productId: number; qty: number }[], at: number) {
	transaction(db, () => {
		needShift(db);
		if (!cart.length) throw new ShopError('Add an item first.');
		let total = 0;
		let cost = 0;
		for (const { productId, qty } of cart) {
			const p = one<Product>(db, 'SELECT * FROM products WHERE id = ?', [productId]);
			if (!p) throw new ShopError('That item does not exist.');
			if (!Number.isInteger(qty) || qty <= 0) throw new ShopError('Enter a quantity.');
			if (p.stock !== null) {
				if (p.stock < qty) throw new ShopError(`Only ${p.stock} ${p.name} left.`);
				db.run('UPDATE products SET stock = stock - ? WHERE id = ?', [qty, productId]);
				cost += p.cost * qty;
			}
			total += p.price * qty;
			db.run('INSERT INTO sales (product_id, at, qty, amount) VALUES (?, ?, ?, ?)', [productId, at, qty, p.price * qty]);
		}
		post(db, at, 'Counter sale', [
			{ account: 'Cash', debit: total },
			{ account: 'Counter sales', credit: total },
			{ account: 'Cost of goods sold', debit: cost },
			{ account: 'Inventory', credit: cost }
		]);
	});
}

/** Adds something new to sell. Stock bought with it is paid for from the drawer. */
export function addProduct(db: Database, p: Pick<Product, 'name' | 'kind' | 'price' | 'cost' | 'stock' | 'picture'>, at: number) {
	transaction(db, () => {
		const name = p.name.trim();
		if (!name) throw new ShopError('Enter a name.');
		if (one(db, 'SELECT id FROM products WHERE LOWER(name) = LOWER(?)', [name])) throw new ShopError(`${name} is already on the counter.`);
		wholeCentavos(p.price, 'The price');
		const service = p.kind === 'printing';
		if (!service) {
			wholeCentavos(p.cost, 'The cost');
			if (!Number.isInteger(p.stock) || p.stock! < 0) throw new ShopError('Enter how many you have bought, or 0.');
		}
		db.run('INSERT INTO products (name, kind, price, cost, stock, picture) VALUES (?, ?, ?, ?, ?, ?)', [name, p.kind, p.price, service ? 0 : p.cost, service ? null : 0, p.picture]);
		if (!service && p.stock) restock(db, lastId(db), p.stock, at);
	});
}

export type ItemSales = { id: number; name: string; kind: Product['kind']; qty: number; amount: number };
/** How much of each item was sold since a moment, best seller first. */
export const salesPerItem = (db: Database, since: number) =>
	all<ItemSales>(
		db,
		`SELECT p.id, p.name, p.kind,
		        COALESCE(SUM(s.qty), 0)    AS qty,
		        COALESCE(SUM(s.amount), 0) AS amount
		 FROM products p
		 LEFT JOIN sales s ON s.product_id = p.id AND s.at >= ?
		 GROUP BY p.id
		 ORDER BY amount DESC, p.id`,
		[since]
	);

export function restock(db: Database, productId: number, qty: number, at: number) {
	transaction(db, () => {
		needShift(db);
		if (!Number.isInteger(qty) || qty <= 0) throw new ShopError('Enter a quantity.');
		const p = one<Product>(db, 'SELECT * FROM products WHERE id = ? AND stock IS NOT NULL', [productId]);
		if (!p) throw new ShopError('That item has no stock to refill.');
		const total = p.cost * qty;
		takeFrom(db, 'Cash', total);
		db.run('UPDATE products SET stock = stock + ? WHERE id = ?', [qty, productId]);
		post(db, at, `Bought ${qty} ${p.name}`, [{ account: 'Inventory', debit: total }, { account: 'Cash', credit: total }]);
	});
}

// ---------- PC records and bills ----------

function checkSpecs(s: Specs) {
	const specs = [s.cpu, s.gpu, s.ram, s.psu].map((part) => part.trim());
	if (specs.some((part) => !part)) throw new ShopError('Fill in all four specs.');
	return specs;
}

/** Buys a PC with money from the bank. It is something the shop owns, so its cost becomes an expense bit by bit as it wears out. */
export const addPc = (db: Database, pc: Specs & { cost: number }, at: number): string =>
	transaction(db, () => {
		needShift(db);
		const specs = checkSpecs(pc);
		wholeCentavos(pc.cost, 'The cost');
		takeFrom(db, 'Bank', pc.cost);
		const id = one<{ next: number }>(db, 'SELECT COALESCE(MAX(id), 0) + 1 AS next FROM pcs')!.next;
		const name = `PC ${id}`;
		db.run('INSERT INTO pcs (id, name, cost, bought_at, useful_months, cpu, gpu, ram, psu) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, name, pc.cost, at, USEFUL_MONTHS, ...specs]);
		post(db, at, `Bought ${name}`, [{ account: 'Equipment', debit: pc.cost }, { account: 'Bank', credit: pc.cost }]);
		return name;
	});

export const changeSpecs = (db: Database, pcId: number, specs: Specs) => {
	db.run('UPDATE pcs SET cpu = ?, gpu = ?, ram = ?, psu = ? WHERE id = ?', [...checkSpecs(specs), pcId]);
};

export function setRepair(db: Database, pcId: number, inRepair: boolean) {
	if (inRepair && one(db, 'SELECT id FROM sessions WHERE pc_id = ? AND ended_at IS NULL', [pcId])) throw new ShopError('End the session on that PC first.');
	db.run('UPDATE pcs SET in_repair = ? WHERE id = ?', [inRepair ? 1 : 0, pcId]);
}

export function addRepair(db: Database, pcId: number, note: string, cost: number, at: number) {
	transaction(db, () => {
		needShift(db);
		if (!note.trim()) throw new ShopError('Say what was repaired.');
		wholeCentavos(cost, 'The repair cost');
		const pc = one<Pc>(db, 'SELECT * FROM pcs WHERE id = ?', [pcId]);
		if (!pc) throw new ShopError('That PC does not exist.');
		takeFrom(db, 'Cash', cost);
		db.run('INSERT INTO repairs (pc_id, at, note, cost) VALUES (?, ?, ?, ?)', [pcId, at, note.trim(), cost]);
		post(db, at, `${pc.name}: ${note.trim()}`, [{ account: 'Repairs', debit: cost }, { account: 'Cash', credit: cost }]);
	});
}

/** Records a bill the shop paid, with the key of its receipt photo. */
export const addReceipt = (db: Database, r: Pick<Receipt, 'kind' | 'amount' | 'paid_from' | 'note' | 'picture'>, at: number) =>
	transaction(db, () => {
		needShift(db);
		wholeCentavos(r.amount, 'The amount');
		if (!BILLS.includes(r.kind)) throw new ShopError('Choose what the receipt is for.');
		takeFrom(db, r.paid_from, r.amount);
		db.run('INSERT INTO receipts (at, kind, amount, paid_from, note, picture) VALUES (?, ?, ?, ?, ?, ?)', [at, r.kind, r.amount, r.paid_from, r.note.trim(), r.picture]);
		post(db, at, `${r.kind} receipt`, [{ account: r.kind, debit: r.amount }, { account: r.paid_from, credit: r.amount }]);
	});

export const addPicture = (db: Database, receiptId: number, picture: string) => {
	db.run('UPDATE receipts SET picture = ? WHERE id = ?', [picture, receiptId]);
};
// ---------- reports ----------

export const SQL = {
	incomePerPc: `SELECT p.name,
       COUNT(s.id)                AS sessions,
       COALESCE(SUM(s.amount), 0) AS income
FROM pcs p
LEFT JOIN sessions s ON s.pc_id = p.id AND s.started_at >= ?
GROUP BY p.id
ORDER BY income DESC, p.id`,
	results: `SELECT a.name, a.type,
       SUM(CASE a.type WHEN 'income' THEN l.credit - l.debit
                       ELSE l.debit - l.credit END) AS amount
FROM lines l
JOIN entries  e ON e.id = l.entry_id
JOIN accounts a ON a.name = l.account
WHERE a.type IN ('income', 'expense') AND e.at >= ?
GROUP BY a.name
ORDER BY a.type DESC, amount DESC`,
	trialBalance: `SELECT a.name, a.type,
       MAX(SUM(l.debit - l.credit), 0) AS debit,
       MAX(SUM(l.credit - l.debit), 0) AS credit
FROM accounts a
JOIN lines l ON l.account = a.name
GROUP BY a.name
ORDER BY a.rowid`,
	incomePerShift: `SELECT s.id, s.opened_at,
       SUM(l.credit - l.debit) AS income
FROM shifts s
JOIN entries  e ON e.shift_id = s.id
JOIN lines    l ON l.entry_id = e.id
JOIN accounts a ON a.name = l.account AND a.type = 'income'
WHERE s.opened_at >= ?
GROUP BY s.id
ORDER BY s.id`
};

export type Result = { name: string; type: 'income' | 'expense'; amount: number };
export const results = (db: Database, since: number) => all<Result>(db, SQL.results, [since]);
export const incomePerPc = (db: Database, since: number) => all<{ name: string; sessions: number; income: number }>(db, SQL.incomePerPc, [since]);
export const incomePerShift = (db: Database, since: number) => all<{ id: number; opened_at: number; income: number }>(db, SQL.incomePerShift, [since]);
export const trialBalance = (db: Database) => all<{ name: string; type: string; debit: number; credit: number }>(db, SQL.trialBalance);

export type Day = { rent: number; snack: number; drink: number; printing: number; total: number };

/** What the shop took in on each day of a month. The keys are days of the month. */
export function monthRecord(db: Database, year: number, month: number) {
	const range = [new Date(year, month, 1).getTime(), new Date(year, month + 1, 1).getTime()];
	const rows = all<{ at: number; kind: Exclude<keyof Day, 'total'>; amount: number }>(
		db,
		`SELECT e.at, 'rent' AS kind, l.credit - l.debit AS amount
		 FROM lines l JOIN entries e ON e.id = l.entry_id
		 WHERE l.account = 'PC rental' AND e.at >= ? AND e.at < ?
		 UNION ALL
		 SELECT s.at, p.kind, s.amount
		 FROM sales s JOIN products p ON p.id = s.product_id
		 WHERE s.at >= ? AND s.at < ?`,
		[...range, ...range]
	);
	const days = new Map<number, Day>();
	const total: Day = { rent: 0, snack: 0, drink: 0, printing: 0, total: 0 };
	for (const { at, kind, amount } of rows) {
		const date = new Date(at).getDate();
		const day = days.get(date) ?? { rent: 0, snack: 0, drink: 0, printing: 0, total: 0 };
		for (const d of [day, total]) {
			d[kind] += amount;
			d.total += amount;
		}
		days.set(date, day);
	}
	return { days, total };
}

// ---------- new shop with sample data ----------

export function createShop(db: Database) {
	db.run('PRAGMA foreign_keys = ON');
	db.exec(schema);
	for (const [name, type] of Object.entries(ACCOUNTS)) db.run('INSERT INTO accounts VALUES (?, ?)', [name, type]);
	db.run('INSERT INTO rates (at, per_hour) VALUES (0, ?)', [FIRST_RATE]);
}

/** Brings a shop saved by an earlier version up to date, keeping its records. */
export function upgradeShop(db: Database) {
	const version = one<{ user_version: number }>(db, 'PRAGMA user_version')!.user_version;
	if (version < 2) addRatesAndPictures(db);
	if (version < 3) addSpecs(db);
	if (version < 4) addServices(db);
	if (version < 5) addOpenTime(db);
}

function addOpenTime(db: Database) {
	transaction(db, () => {
		db.run('ALTER TABLE sessions ADD COLUMN open_rate INTEGER');
		db.run('PRAGMA user_version = 5');
	});
}

function addServices(db: Database) {
	transaction(db, () => {
		for (const [name, price] of SAMPLE_SERVICES)
			if (!one(db, 'SELECT id FROM products WHERE LOWER(name) = LOWER(?)', [name])) db.run("INSERT INTO products (name, kind, price, cost) VALUES (?, 'printing', ?, 0)", [name, price]);
		db.run('PRAGMA user_version = 4');
	});
}

function addRatesAndPictures(db: Database) {
	transaction(db, () => {
		db.run('CREATE TABLE rates (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, per_hour INTEGER NOT NULL CHECK (per_hour > 0))');
		db.run('INSERT INTO rates (at, per_hour) VALUES (0, ?)', [FIRST_RATE]);
		db.run('ALTER TABLE products ADD COLUMN picture TEXT');
		db.run('PRAGMA user_version = 2');
	});
}

function addSpecs(db: Database) {
	transaction(db, () => {
		for (const part of ['cpu', 'gpu', 'ram', 'psu']) db.run(`ALTER TABLE pcs ADD COLUMN ${part} TEXT NOT NULL DEFAULT ''`);
		db.run('UPDATE pcs SET cpu = ?, gpu = ?, ram = ?, psu = ?', Object.values(SAMPLE_SPECS));
		db.run('PRAGMA user_version = 3');
	});
}

const SAMPLE_START = new Date(2026, 7, 1).getTime(); // August 1, 2026

/** Fills the shop with made-up days from August 2026 until `now`, up to a year of them. Every sample account uses the same PIN. */
// One transaction for all of it is much faster than thousands of small ones.
export const addSampleData = (db: Database, now: number, pin: Pin) => transaction(db, () => fillSample(db, now, pin));

function fillSample(db: Database, now: number, pin: Pin) {
	let seed = 7;
	const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
	const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
	const between = (a: number, b: number) => a + Math.floor(random() * (b - a + 1));
	const today = now - 5 * 60 * MINUTE; // when today's shift opened
	const days = Math.min(365, Math.max(0, Math.floor((today - SAMPLE_START) / DAY)));
	const start = today - days * DAY;

	for (let i = 1; i <= 14; i++)
		db.run('INSERT INTO pcs (id, name, cost, bought_at, useful_months, cpu, gpu, ram, psu) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [i, `PC ${i}`, i <= 8 ? 1850000 : 2400000, start - (i <= 8 ? 500 : 150) * DAY, USEFUL_MONTHS, ...Object.values(SAMPLE_SPECS)]);
	for (const [name, kind, price, cost, stock] of [
		['Pancit canton', 'snack', 2500, 1500, 60],
		['Soft drink', 'drink', 2000, 1400, 72],
		['Bottled water', 'drink', 1500, 800, 60],
		['Chips', 'snack', 1200, 800, 80],
		['Biscuit', 'snack', 1000, 650, 90],
		['Printing, per page', 'printing', 500, 0, null],
		...SAMPLE_SERVICES.map(([name, price]) => [name, 'printing', price, 0, null] as const)
	] as const)
		db.run('INSERT INTO products (name, kind, price, cost, stock) VALUES (?, ?, ?, ?, ?)', [name, kind, price, cost, stock]);
	for (const name of ['Paolo', 'Rica', 'Jun-jun', 'Mika', 'Bong', 'Aira', 'Dencio', 'Joy', 'Leo', 'Migs', 'Tess', 'Kring']) addAccount(db, name, name, pin);

	const pcs = all<Pc>(db, 'SELECT * FROM pcs');
	const equipment = pcs.reduce((t, p) => t + p.cost, 0);
	const worn = pcs.reduce((t, p) => t + depreciated(p, start), 0);
	const goods = one<{ v: number }>(db, 'SELECT SUM(cost * stock) AS v FROM products WHERE stock IS NOT NULL')!.v;
	post(db, start, 'Opening balances', [
		{ account: 'Cash', debit: 150000 },
		{ account: 'Bank', debit: 1000000 },
		{ account: 'Inventory', debit: goods },
		{ account: 'Equipment', debit: equipment },
		{ account: 'Accumulated depreciation', credit: worn },
		{ account: "Owner's capital", credit: 1150000 + goods + equipment - worn }
	]);

	const members = all<Member>(db, 'SELECT * FROM members');
	const topUp = (id: number, at: number) => {
		if (one<Member>(db, 'SELECT * FROM members WHERE id = ?', [id])!.balance < 6000) addLoad(db, id, pick([5000, 10000, 10000]) + 5000, at);
	};
	// Keyed by how many days ago each repair was.
	const repairs: Record<number, [number, string, number]> = {
		139: [7, 'New mouse', 35000],
		112: [2, 'Memory upgrade', 98000],
		83: [5, 'Cleaning and thermal paste', 25000],
		51: [14, 'Headset replaced', 55000],
		24: [3, 'New keyboard', 45000],
		13: [11, 'Power supply', 95000],
		6: [6, 'Cleaning and thermal paste', 25000]
	};

	// Leaves enough in the drawer for the ₱1,500 change fund and a small shortage.
	const canSpend = (amount: number) => balanceOf(db, 'Cash') - amount >= 160000;

	for (let day = days; day >= 1; day--) {
		const opened = today - day * DAY;
		openShift(db, day % 2 ? 'Lisa' : 'Marco', opened);
		for (const pc of pcs) {
			let t = opened + between(0, 150) * MINUTE;
			while (true) {
				const minutes = pick([30, 60, 60, 120, 120, 180]);
				if (t + minutes * MINUTE > opened + 12 * 60 * MINUTE) break;
				const member = random() < 0.3 ? pick(members).id : null;
				if (member) topUp(member, t);
				startSession(db, pc.id, minutes, member, t);
				endSession(db, pc.id, t + minutes * MINUTE);
				t += (minutes + between(20, 200)) * MINUTE;
			}
		}
		for (let i = between(9, 16); i > 0; i--) {
			const p = pick(all<Product>(db, 'SELECT * FROM products WHERE stock IS NULL OR stock > 3'));
			sell(db, [{ productId: p.id, qty: p.stock === null && p.price < 1000 ? between(1, 8) : between(1, 3) }], opened + between(10, 700) * MINUTE);
		}
		const late = opened + 11 * 60 * MINUTE;
		if (repairs[day] && canSpend(repairs[day][2])) addRepair(db, ...repairs[day], late);
		const date = new Date(opened).getDate();
		if (date === 10) addReceipt(db, { kind: 'Internet', amount: 189900, paid_from: 'Bank', note: 'Monthly plan', picture: null }, late);
		if (date === 16) addReceipt(db, { kind: 'Electricity', amount: between(6300, 7200) * 100, paid_from: 'Bank', note: '', picture: null }, late);
		if (date === 22 && canSpend(32000)) addReceipt(db, { kind: 'Supplies', amount: 32000, paid_from: 'Cash', note: 'Bond paper and ink', picture: null }, late);
		for (const p of all<Product>(db, 'SELECT * FROM products WHERE stock < 20')) if (day > 2 && canSpend(p.cost * 48)) restock(db, p.id, 48, late);
		const slip = day % 9 === 0 ? -2000 : day % 11 === 0 ? 500 : 0;
		closeShift(db, balanceOf(db, 'Cash') + slip, 150000, opened + 12 * 60 * MINUTE);
	}

	// Today, part-way through a busy shift.
	openShift(db, 'Lisa', today);
	for (const m of members) topUp(m.id, now - 280 * MINUTE);
	for (const pc of [1, 2, 4, 5, 8, 10, 12, 13]) {
		startSession(db, pc, 60, null, now - 270 * MINUTE);
		endSession(db, pc, now - 210 * MINUTE);
	}
	for (const [productId, qty] of [[1, 2], [2, 3], [6, 12], [4, 2], [3, 1]])
		if (one(db, 'SELECT id FROM products WHERE id = ? AND (stock IS NULL OR stock >= ?)', [productId, qty])) sell(db, [{ productId, qty }], now - between(20, 250) * MINUTE);
	for (const [pc, minutes, ago, member] of [
		[1, 120, 41, 1],
		[2, 60, 57, null],
		[4, null, 65, null], // open time
		[5, 60, 22, 4],
		[7, 60, 63, null],
		[8, 120, 15, null],
		[10, 60, 38, 2],
		[12, 30, 26, null],
		[13, 180, 132, 5]
	] as const) {
		if (member) topUp(member, now - ago * MINUTE);
		startSession(db, pc, minutes, member, now - ago * MINUTE);
	}
	requestTopUp(db, 6, 5000, now - 2 * MINUTE);
	setRepair(db, 9, true);
}
