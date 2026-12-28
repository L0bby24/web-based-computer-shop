import initSqlJs, { type Database } from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { duration } from './format';
import { checkPin, goodPin, makePin } from './pin';
import * as shop from './shop';

const PIN = { salt: 'salt', hash: 'hash' };

const NOW = new Date(2026, 11, 28, 15).getTime();
const { MINUTE, DAY } = shop;
let db: Database;

const balance = (account: string) => shop.balanceOf(db, account);
const load = (id: number) => shop.one<shop.Member>(db, 'SELECT * FROM members WHERE id = ?', [id])!.balance;
const totals = () => shop.one<{ d: number; c: number }>(db, 'SELECT SUM(debit) d, SUM(credit) c FROM lines')!;

beforeEach(async () => {
	const SQL = await initSqlJs();
	db = new SQL.Database();
	shop.createShop(db);
	db.run("INSERT INTO pcs (id, name, cost, bought_at, useful_months, in_repair) VALUES (1,'PC 1',2400000,?,48,0), (2,'PC 2',2400000,?,48,0)", [NOW, NOW]);
	db.run("INSERT INTO products VALUES (1,'Chips','snack',1200,800,5,NULL), (2,'Printing','printing',500,0,NULL,NULL)");
	shop.post(db, NOW, 'Opening', [
		{ account: 'Cash', debit: 100000 },
		{ account: 'Inventory', debit: 4000 },
		{ account: "Owner's capital", credit: 104000 }
	]);
	shop.addAccount(db, 'Ana', 'ana', PIN);
	shop.openShift(db, 'Lisa', NOW);
});

describe('calculations', () => {
	it('charges ₱20 an hour, rounded up to a whole peso', () => {
		expect(shop.costOf(60, 2000)).toBe(2000);
		expect(shop.costOf(30, 2000)).toBe(1000);
		expect(shop.costOf(31, 2000)).toBe(1100);
		expect(shop.costOf(30, 1500)).toBe(800);
	});
	it('depreciates evenly and stops at the full cost', () => {
		const pc = { cost: 2400000, bought_at: 0, useful_months: 48 };
		expect(shop.depreciated(pc, 0)).toBe(0);
		expect(shop.depreciated(pc, 1461 * DAY)).toBe(2400000);
		expect(shop.depreciated(pc, 9999 * DAY)).toBe(2400000);
	});
});

describe('sessions', () => {
	it('records walk-in time as cash income', () => {
		shop.startSession(db, 1, 60, null, NOW);
		expect(balance('Cash')).toBe(102000);
		expect(balance('PC rental')).toBe(-2000);
	});
	it('refuses a PC that is in use or under repair', () => {
		shop.startSession(db, 1, 60, null, NOW);
		expect(() => shop.startSession(db, 1, 60, null, NOW)).toThrow('already in use');
		shop.setRepair(db, 2, true);
		expect(() => shop.startSession(db, 2, 60, null, NOW)).toThrow('under repair');
		expect(balance('Cash')).toBe(102000);
	});
	it('starts added time from now when time has already run out', () => {
		shop.startSession(db, 1, 30, null, NOW);
		shop.extendSession(db, 1, 60, NOW + 45 * MINUTE);
		expect(shop.endsAt(shop.runningSessions(db)[0])).toBe(NOW + 105 * MINUTE);
	});
	it('moves a session to another PC', () => {
		shop.startSession(db, 1, 60, null, NOW);
		shop.transferSession(db, 1, 2);
		expect(shop.runningSessions(db)[0].pc_id).toBe(2);
	});
});

describe('typed time', () => {
	it('sells any length, such as 7 hours and 30 minutes', () => {
		shop.startSession(db, 1, 450, null, NOW);
		expect(balance('Cash')).toBe(115000);
		expect(shop.endsAt(shop.runningSessions(db)[0])).toBe(NOW + 450 * MINUTE);
		expect(duration(450)).toBe('7 hr 30 min');
		expect([duration(45), duration(120), duration(0)]).toEqual(['45 min', '2 hr', '0 min']);
	});
	it('refuses nothing, less than nothing and more than a day', () => {
		for (const minutes of [0, -30, 1.5, NaN]) expect(() => shop.startSession(db, 1, minutes, null, NOW)).toThrow('how much time');
		expect(() => shop.startSession(db, 1, 1441, null, NOW)).toThrow('at once');
		expect(balance('Cash')).toBe(100000);
	});
});

describe('open time', () => {
	it('is paid in cash at the end, by the minute', () => {
		shop.startSession(db, 1, null, null, NOW);
		expect(balance('Cash')).toBe(100000);
		expect(shop.endSession(db, 1, NOW + 135 * MINUTE)).toEqual({ refund: 0, load: 0, cash: 4500 });
		expect(balance('Cash')).toBe(104500);
		expect(balance('PC rental')).toBe(-4500);
		expect(shop.one(db, 'SELECT minutes, amount FROM sessions')).toEqual({ minutes: 135, amount: 4500 });
	});
	it('keeps the rate it started with and never runs out', () => {
		shop.startSession(db, 1, null, null, NOW);
		shop.setRate(db, 5000, NOW);
		expect(shop.endsAt(shop.runningSessions(db)[0])).toBe(Infinity);
		expect(() => shop.extendSession(db, 1, 60, NOW)).toThrow('no limit');
		expect(shop.endSession(db, 1, NOW + 60 * MINUTE).cash).toBe(2000);
	});
	it('charges at least one minute', () => {
		shop.startSession(db, 1, null, null, NOW);
		expect(shop.endSession(db, 1, NOW).cash).toBe(100);
	});
	it('uses a member’s load first, then cash', () => {
		shop.addLoad(db, 1, 3000, NOW);
		shop.startSession(db, 1, null, 1, NOW);
		expect(() => shop.endSession(db, 1, NOW + 120 * MINUTE, true)).toThrow('counter');
		expect(load(1)).toBe(3000);
		expect(shop.endSession(db, 1, NOW + 120 * MINUTE)).toEqual({ refund: 0, load: 3000, cash: 1000 });
		expect(load(1)).toBe(0);
		expect(balance('Member load')).toBe(0);
		expect(balance('PC rental')).toBe(-4000);
		expect(totals().d).toBe(totals().c);
	});
});

describe('the hourly rate', () => {
	it('applies to new time and leaves paid time alone', () => {
		shop.startSession(db, 1, 60, null, NOW);
		shop.setRate(db, 1500, NOW);
		shop.startSession(db, 2, 60, null, NOW);
		expect(shop.runningSessions(db).map((s) => s.amount)).toEqual([2000, 1500]);
		shop.extendSession(db, 1, 60, NOW);
		expect(shop.runningSessions(db)[0].amount).toBe(3500);
	});
	it('refuses a rate of zero', () => {
		expect(() => shop.setRate(db, 0, NOW)).toThrow('more than zero');
		expect(shop.rateOf(db)).toBe(2000);
	});
	it('is added to a shop saved by an earlier version', () => {
		db.run('DROP TABLE rates; ALTER TABLE products DROP COLUMN picture; ALTER TABLE sessions DROP COLUMN open_rate; PRAGMA user_version = 0');
		for (const part of ['cpu', 'gpu', 'ram', 'psu']) db.run(`ALTER TABLE pcs DROP COLUMN ${part}`);
		shop.upgradeShop(db);
		shop.upgradeShop(db);
		expect(shop.rateOf(db)).toBe(2000);
		shop.startSession(db, 1, null, null, NOW);
		expect(shop.runningSessions(db)[0].open_rate).toBe(2000);
		expect(shop.one<shop.Product>(db, 'SELECT * FROM products WHERE id = 1')).toMatchObject({ name: 'Chips', stock: 5, picture: null });
		expect(shop.one<shop.Pc>(db, 'SELECT * FROM pcs WHERE id = 1')).toMatchObject({ name: 'PC 1', cost: 2400000, cpu: 'Ryzen 5 5600', psu: '650W' });
		expect(shop.all<shop.Product>(db, 'SELECT * FROM products ORDER BY id').map((p) => p.name)).toEqual(['Chips', 'Printing', 'Xerox, per page', 'Laminating']);
	});
});

describe('new PCs', () => {
	const pc = { cpu: 'Ryzen 5 5600', gpu: 'RTX 3050', ram: '16GB', psu: '650W', cost: 90000 };
	beforeEach(() => shop.post(db, NOW, 'Deposit', [{ account: 'Bank', debit: 100000 }, { account: "Owner's capital", credit: 100000 }]));
	it('become equipment, not an expense, and can be used right away', () => {
		expect(shop.addPc(db, pc, NOW)).toBe('PC 3');
		expect(balance('Equipment')).toBe(90000);
		expect(balance('Bank')).toBe(10000);
		expect(balance('Cash')).toBe(100000);
		expect(shop.results(db, 0)).toEqual([]);
		shop.startSession(db, 3, 60, null, NOW);
		expect(shop.runningSessions(db)).toHaveLength(1);
	});
	it('are refused when the money is short or a spec is missing', () => {
		expect(() => shop.addPc(db, { ...pc, cost: 100001 }, NOW)).toThrow('in the bank');
		expect(() => shop.addPc(db, { ...pc, gpu: ' ' }, NOW)).toThrow('all four');
		expect(shop.all(db, 'SELECT * FROM pcs')).toHaveLength(2);
	});
});

describe('member load', () => {
	it('is owed to the member until it is used', () => {
		shop.addLoad(db, 1, 10000, NOW);
		expect(balance('Member load')).toBe(-10000);
		expect(balance('PC rental')).toBe(0);
		shop.startSession(db, 1, 60, 1, NOW);
		expect(balance('Member load')).toBe(-8000);
		expect(balance('PC rental')).toBe(-2000);
	});
	it('returns unused time', () => {
		shop.addLoad(db, 1, 10000, NOW);
		shop.startSession(db, 1, 60, 1, NOW);
		expect(shop.endSession(db, 1, NOW + 30 * MINUTE).refund).toBe(1000);
		expect(load(1)).toBe(9000);
	});
	it('changes nothing when the load is too low', () => {
		shop.addLoad(db, 1, 1000, NOW);
		expect(() => shop.startSession(db, 1, 60, 1, NOW)).toThrow('enough load');
		expect(load(1)).toBe(1000);
		expect(shop.runningSessions(db)).toHaveLength(0);
	});
});

describe('counter', () => {
	it('lowers stock and records the cost', () => {
		shop.sell(db, [{ productId: 1, qty: 2 }, { productId: 2, qty: 3 }], NOW);
		expect(balance('Counter sales')).toBe(-3900);
		expect(balance('Cost of goods sold')).toBe(1600);
		expect(balance('Inventory')).toBe(2400);
	});
	it('cancels the whole sale when one item is short', () => {
		expect(() => shop.sell(db, [{ productId: 2, qty: 1 }, { productId: 1, qty: 9 }], NOW)).toThrow('Only 5');
		expect(balance('Cash')).toBe(100000);
		expect(shop.all(db, 'SELECT * FROM sales')).toHaveLength(0);
	});
});

describe('new items', () => {
	const candy = { name: 'Candy', kind: 'snack', price: 200, cost: 100, stock: 50, picture: null } as const;
	it('pays for the first stock from the drawer', () => {
		shop.addProduct(db, candy, NOW);
		expect(balance('Cash')).toBe(95000);
		expect(balance('Inventory')).toBe(9000);
	});
	it('gives a service no stock', () => {
		shop.addProduct(db, { ...candy, name: 'Scanning', kind: 'printing' }, NOW);
		expect(shop.one<shop.Product>(db, "SELECT * FROM products WHERE name = 'Scanning'")).toMatchObject({ stock: null, cost: 0 });
		expect(balance('Cash')).toBe(100000);
	});
	it('adds nothing when the name is taken or the drawer is short', () => {
		expect(() => shop.addProduct(db, { ...candy, name: 'CHIPS' }, NOW)).toThrow('already');
		expect(() => shop.addProduct(db, { ...candy, stock: 5000 }, NOW)).toThrow('enough cash');
		expect(shop.all(db, 'SELECT * FROM products')).toHaveLength(2);
	});
	it('counts the sales of each item since a moment', () => {
		shop.sell(db, [{ productId: 1, qty: 2 }], NOW - DAY);
		shop.sell(db, [{ productId: 1, qty: 1 }, { productId: 2, qty: 3 }], NOW);
		expect(shop.salesPerItem(db, NOW).map((i) => [i.name, i.qty, i.amount])).toEqual([['Printing', 3, 1500], ['Chips', 1, 1200]]);
	});
});

describe('shifts', () => {
	it('records a shortage and moves the rest to the bank', () => {
		expect(shop.closeShift(db, 99000, 50000, NOW)).toBe(-1000);
		expect(balance('Cash short or over')).toBe(1000);
		expect(balance('Cash')).toBe(50000);
		expect(balance('Bank')).toBe(49000);
	});
	it('stops sales while no shift is open', () => {
		shop.closeShift(db, 100000, 50000, NOW);
		expect(() => shop.sell(db, [{ productId: 1, qty: 1 }], NOW)).toThrow('Open a shift');
	});
});

describe('customer accounts', () => {
	it('checks PINs without storing them', async () => {
		const pin = await makePin('4821');
		expect(JSON.stringify(pin)).not.toContain('"4821"');
		expect(await checkPin('4821', pin)).toBe(true);
		expect(await checkPin('4822', pin)).toBe(false);
		expect(goodPin('12a4')).toBe(false);
	});
	it('refuses a username that is taken, whatever the capitals', () => {
		expect(() => shop.addAccount(db, 'Another Ana', 'ANA', PIN)).toThrow('taken');
	});
	it('adds a top-up only once the cashier accepts it', () => {
		shop.requestTopUp(db, 1, 5000, NOW);
		expect(load(1)).toBe(0);
		expect(balance('Cash')).toBe(100000);
		expect(() => shop.requestTopUp(db, 1, 5000, NOW)).toThrow('already have');
		const [t] = shop.waitingTopUps(db);
		shop.acceptTopUp(db, t.id, NOW);
		expect(load(1)).toBe(5000);
		expect(balance('Cash')).toBe(105000);
		expect(() => shop.acceptTopUp(db, t.id, NOW)).toThrow('no longer waiting');
		expect(load(1)).toBe(5000);
	});
	it('adds nothing when the cashier declines', () => {
		shop.requestTopUp(db, 1, 5000, NOW);
		shop.declineTopUp(db, shop.waitingTopUps(db)[0].id, NOW);
		expect(load(1)).toBe(0);
		expect(shop.waitingTopUps(db)).toHaveLength(0);
	});
	it('uses one PC at a time', () => {
		shop.addLoad(db, 1, 10000, NOW);
		shop.startSession(db, 1, 60, 1, NOW);
		expect(() => shop.startSession(db, 2, 60, 1, NOW)).toThrow('already using PC 1');
		expect(load(1)).toBe(8000);
	});
});

describe('receipts', () => {
	it('records the bill as an expense', () => {
		shop.addReceipt(db, { kind: 'Water', amount: 35000, paid_from: 'Cash', note: '', picture: 'key' }, NOW);
		expect(balance('Water')).toBe(35000);
		expect(balance('Cash')).toBe(65000);
	});
	it('cannot be more than the money there is', () => {
		expect(() => shop.addReceipt(db, { kind: 'Water', amount: 35000, paid_from: 'Bank', note: '', picture: null }, NOW)).toThrow('bank');
		expect(shop.all(db, 'SELECT * FROM receipts')).toHaveLength(0);
	});
});

describe('the books', () => {
	it('rejects an entry that does not balance', () => {
		expect(() => shop.post(db, NOW, 'Bad', [{ account: 'Cash', debit: 100 }, { account: 'Bank', credit: 90 }])).toThrow('does not balance');
	});
	it('agree with every other record in the sample data, which starts in August 2026', async () => {
		const SQL = await initSqlJs();
		db = new SQL.Database();
		shop.createShop(db);
		shop.addSampleData(db, NOW, PIN);
		const sum = (sql: string) => shop.one<{ v: number }>(db, sql)!.v;
		expect(totals().d).toBe(totals().c);
		expect(-balance('Member load')).toBe(sum('SELECT SUM(balance) v FROM members'));
		expect(balance('Inventory')).toBe(sum('SELECT SUM(cost * stock) v FROM products WHERE stock IS NOT NULL'));
		expect(-balance('PC rental')).toBe(sum('SELECT SUM(amount) v FROM sessions'));
		expect(-balance('Counter sales')).toBe(sum('SELECT SUM(amount) v FROM sales'));
		expect(balance('Repairs')).toBe(sum('SELECT SUM(cost) v FROM repairs'));
		expect(shop.runningSessions(db)).toHaveLength(9);
		expect(sum("SELECT SUM(amount) v FROM topups WHERE status = 'paid'")).toBe(sum("SELECT SUM(l.credit) v FROM lines l JOIN entries e ON e.id = l.entry_id WHERE l.account = 'Member load' AND e.memo LIKE 'Top-up%'"));
		const first = new Date(sum('SELECT MIN(opened_at) v FROM shifts'));
		expect([first.getFullYear(), first.getMonth(), first.getDate()]).toEqual([2026, 7, 1]);
		const months = [7, 8, 9, 10, 11].map((m) => shop.monthRecord(db, 2026, m));
		for (const m of months) expect(m.total.total).toBeGreaterThan(0);
		expect(months.reduce((t, m) => t + m.total.rent, 0)).toBe(-balance('PC rental'));
		expect(months.reduce((t, m) => t + m.total.snack + m.total.drink + m.total.printing, 0)).toBe(-balance('Counter sales'));
		for (const m of months) expect([...m.days.values()].reduce((t, d) => t + d.total, 0)).toBe(m.total.total);
		const tb = shop.trialBalance(db);
		expect(tb.reduce((t, r) => t + r.debit - r.credit, 0)).toBe(0);
		const profit = shop.results(db, 0).reduce((t, r) => t + (r.type === 'income' ? r.amount : -r.amount), 0);
		expect(profit).toBeGreaterThan(0);
	});
});
