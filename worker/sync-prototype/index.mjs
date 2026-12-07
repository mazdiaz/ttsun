import { DurableObject } from 'cloudflare:workers';
import { SampleStore } from './store.mjs';
import { handleSample } from './handler.mjs';
export class SyncSample extends DurableObject {
	constructor(ctx,env) {
		super(ctx,env);
		this.store=new SampleStore(ctx.storage.sql,fn=>ctx.storage.transactionSync(fn));
	}
	read(){return this.store.read();}
	write(input){return this.store.write(input);}
}
export default {fetch:handleSample};
// Runtime passes three arguments. The fourth handler argument is test-only
// dependency injection and is never set by a deployed caller.
