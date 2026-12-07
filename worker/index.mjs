import { DurableObject } from 'cloudflare:workers';
import { handleJiten } from './jiten.mjs';
import { handleLibrarySync } from './sync/handler.mjs';
import { LibraryStore } from './sync/store.mjs';

export class LibrarySync extends DurableObject {
	constructor(ctx,env){super(ctx,env);this.store=new LibraryStore(ctx.storage.sql,fn=>ctx.storage.transactionSync(fn));}
	list(){return this.store.list();}
	begin(manifest){return this.store.begin(manifest);}
	put(id,index,bytes){return this.store.put(id,index,bytes);}
	commit(id){return this.store.commit(id);}
	manifest(id){return this.store.manifest(id);}
	get(id,index){return this.store.get(id,index);}
}

// A single personal user is the coordination atom. Keep only the timestamps
// needed for a rolling minute; no title, CSV, identity or reading data stored.
export class JitenQuota extends DurableObject {
	constructor(ctx,env) {
		super(ctx,env);
		this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS requests (at INTEGER NOT NULL, heavy INTEGER NOT NULL)');
	}
	reserve(heavy) {
		const now=Date.now(), since=now-60000, sql=this.ctx.storage.sql;
		// Synchronous SQL operations have no interleaving await.
		sql.exec('DELETE FROM requests WHERE at <= ?',since);
		const row=sql.exec('SELECT COUNT(*) AS total, COALESCE(SUM(heavy),0) AS downloads FROM requests').one();
		// Conservative anonymous budget; heavy endpoint ceiling is ten/minute.
		if(row.total>=40 || (heavy && row.downloads>=10)) return {allowed:false,retryAfter:60};
		sql.exec('INSERT INTO requests (at,heavy) VALUES (?,?)',now,heavy?1:0);
		return {allowed:true};
	}
}
export default {
	async fetch(request,env,ctx) {
		if(new URL(request.url).pathname.startsWith('/api/jiten/')) return handleJiten(request,env,ctx);
		if(new URL(request.url).pathname.startsWith('/api/sync/')) return handleLibrarySync(request,env,ctx);
		return env.ASSETS.fetch(request);
	}
};
