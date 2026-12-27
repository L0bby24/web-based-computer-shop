// Holds the open database, saves it in this browser, and tells the screens when it changes.
import { del, delMany, get, keys, set } from 'idb-keyval';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { shrink } from './picture';
import { makePin } from './pin';
import { addSampleData, all, createShop, endSession, endsAt, one, openShiftOf, runningSessions, ShopError, upgradeShop } from './shop';

export const SHOP = 'Play Ar One Computer Shop';
export const SAMPLE_PIN = '1234';
/** The cashier screens have no sign-in yet, so this person is always signed in. */
export const CASHIER = 'Lisa';
const KEY = 'computer-shop-v3';
const PICTURE = 'receipt-'; // photos of receipts and counter items

let SQL: SqlJsStatic;
let db: Database;
let clearing: ReturnType<typeof setTimeout>;
// Keeps the cashier's tab and the customer's tab on the same data.
let tabs: BroadcastChannel;

class App {
	ready = $state(false);
	failed = $state('');
	now = $state(Date.now());
	notice = $state<{ text: string; bad: boolean } | null>(null);
	dark = $state(false);
	#version = $state(0);

	async start() {
		this.dark = document.documentElement.dataset.theme === 'shop-dark';
		try {
			SQL = await initSqlJs({ locateFile: () => wasmUrl });
			tabs = new BroadcastChannel(KEY);
			tabs.onmessage = (e: MessageEvent<Uint8Array>) => {
				this.#open(e.data);
				this.#version++;
			};
			const saved = await get<Uint8Array>(KEY).catch(() => undefined);
			if (saved) {
				this.#open(saved);
				this.#clearOldSessions();
			} else await this.#fill();
			this.ready = true;
			setInterval(() => (this.now = Date.now()), 1000);
		} catch (e) {
			console.error(e);
			this.failed = 'The shop could not load. Refresh the page to try again.';
		}
	}

	/** Reads from the database, and reads again whenever something changes. */
	read<T>(query: (db: Database) => T): T {
		void this.#version;
		return query(db);
	}

	/** Makes a change. Returns true if it worked; otherwise shows why it did not. */
	do(change: (db: Database, now: number) => unknown, done = ''): boolean {
		try {
			this.now = Date.now();
			change(db, this.now);
			this.#version++;
			this.#save();
			if (done) this.say(done);
			return true;
		} catch (e) {
			if (!(e instanceof ShopError)) console.error(e);
			this.say(e instanceof ShopError ? e.message : 'That did not work, and nothing was changed.', true);
			return false;
		}
	}

	say(text: string, bad = false) {
		this.notice = { text, bad };
		clearTimeout(clearing);
		clearing = setTimeout(() => (this.notice = null), 4000);
	}

	toggleDark() {
		this.dark = !this.dark;
		const theme = this.dark ? 'shop-dark' : 'shop';
		document.documentElement.dataset.theme = theme;
		try {
			localStorage.setItem('theme', theme);
		} catch {
			// The choice still works until the page is closed.
		}
	}

	async reset() {
		const pictures = (await keys().catch(() => [])).filter((k) => String(k).startsWith(PICTURE));
		await delMany(pictures).catch(() => {});
		await this.#fill();
		this.now = Date.now();
		this.#version++;
		this.say('Sample data restored.');
	}

	/** Stores a photo outside the database, then makes the record that uses it. The photo is removed if the record is refused. */
	async withPicture(photo: File, record: (key: string) => boolean) {
		const key = PICTURE + crypto.randomUUID();
		try {
			await set(key, await shrink(photo));
			if (record(key)) return true;
			await del(key);
		} catch (e) {
			this.say(e instanceof ShopError ? e.message : 'This browser could not save the picture.', true);
		}
		return false;
	}
	picture = (key: string) => get<Blob>(key);

	#open(bytes: Uint8Array) {
		db?.close();
		db = new SQL.Database(bytes);
		db.run('PRAGMA foreign_keys = ON');
		upgradeShop(db);
	}

	async #fill() {
		const pin = await makePin(SAMPLE_PIN);
		const fresh = new SQL.Database();
		createShop(fresh);
		addSampleData(fresh, Date.now(), pin);
		db?.close();
		db = fresh;
		this.#save();
	}

	/** After a long break, sessions that ran out over an hour ago are ended. */
	#clearOldSessions() {
		if (!openShiftOf(db)) return;
		const old = runningSessions(db).filter((s) => endsAt(s) < Date.now() - 3_600_000);
		for (const s of old) endSession(db, s.pc_id, Date.now());
		if (old.length) this.#save();
	}

	#save() {
		const bytes = db.export();
		db.run('PRAGMA foreign_keys = ON'); // export() turns this off
		tabs.postMessage(bytes);
		set(KEY, bytes).catch(() => this.say('This browser is not saving your changes.', true));
	}
}

export const app = new App();
export { all, one };
