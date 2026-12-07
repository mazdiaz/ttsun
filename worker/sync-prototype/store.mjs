import { FIXTURE, MAX_OPERATIONS, validWrite } from './protocol.mjs';

// Synchronous SQLite transaction provided by the Durable Object runtime.
// One test object, at most 32 tiny fixed-format receipts. No real library.
export class SampleStore {
	constructor(sql, transaction) {
		this.sql = sql;
		this.transaction = transaction;
		sql.exec('CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, base INTEGER NOT NULL, revision INTEGER NOT NULL UNIQUE)');
	}
	read() {
		const { revision } = this.sql.exec('SELECT COALESCE(MAX(revision),0) AS revision FROM receipts').one();
		return {revision, fixture:revision ? FIXTURE : null};
	}
	write(input) {
		if (!validWrite(input)) return {status:400, code:'invalid-sample'};
		return this.transaction(() => {
			const prior = this.sql.exec('SELECT base, revision FROM receipts WHERE id = ?', input.operationId).toArray()[0];
			const current = this.read();
			if (prior) return prior.base === input.revision
				? {status:200, ...current, acceptedRevision:prior.revision, replay:true}
				: {status:409, code:'operation-conflict'};
			if (input.revision !== current.revision) return {status:409, code:'stale-revision', revision:current.revision};
			if (current.revision >= MAX_OPERATIONS) return {status:507, code:'prototype-full'};
			const revision = current.revision + 1;
			this.sql.exec('INSERT INTO receipts (id,base,revision) VALUES (?,?,?)',input.operationId,input.revision,revision);
			return {status:200, revision, fixture:FIXTURE, acceptedRevision:revision, replay:false};
		});
	}
}
