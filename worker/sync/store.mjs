import { validManifest, canonicalManifest, uuid, chunkSize, sha256, MAX_LIVE_BYTES, MAX_TOTAL_BYTES, MAX_COLLECTIONS, MAX_STAGED, STAGE_TTL, CHUNK_BYTES } from './protocol.mjs';
const fail=(status,code)=>({status,code});
const good=(value={})=>({status:200,...value});
export class LibraryStore {
	constructor(sql,transaction,clock=Date.now,limits={live:MAX_LIVE_BYTES,total:MAX_TOTAL_BYTES,count:MAX_COLLECTIONS,staged:MAX_STAGED}){
		this.sql=sql;this.transaction=transaction;this.clock=clock;this.limits=limits;
		sql.exec("CREATE TABLE IF NOT EXISTS transfers (id TEXT PRIMARY KEY, manifest TEXT NOT NULL, bytes INTEGER NOT NULL, committed INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL)");
		sql.exec("CREATE TABLE IF NOT EXISTS chunks (id TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(id,idx))");
	}
	row(id){return this.sql.exec("SELECT * FROM transfers WHERE id=?",id).toArray()[0];}
	usage(){
		const r=this.sql.exec("SELECT COALESCE(SUM(bytes),0) AS total, COALESCE(SUM(CASE WHEN committed=1 THEN bytes ELSE 0 END),0) AS live, COALESCE(SUM(committed),0) AS count, COALESCE(SUM(1-committed),0) AS staged FROM transfers").one();
		return {live:r.live,total:r.total,count:r.count,staged:r.staged};
	}
	// Only expired incomplete uploads can be removed. Completed collections are immutable.
	prune(now){
		this.sql.exec("DELETE FROM chunks WHERE id IN (SELECT id FROM transfers WHERE committed=0 AND expires<=?)",now);
		this.sql.exec("DELETE FROM transfers WHERE committed=0 AND expires<=?",now);
	}
	begin(input){
		if(!validManifest(input))return fail(400,'invalid-manifest');
		const manifest=canonicalManifest(input),now=this.clock();
		return this.transaction(()=>{
			this.prune(now);
			const prior=this.row(input.id);
			if(prior){
				if(prior.manifest!==manifest)return fail(409,'collection-conflict');
				if(!prior.committed)this.sql.exec("UPDATE transfers SET expires=? WHERE id=?",now+STAGE_TTL,input.id);
				return good({committed:!!prior.committed,received:this.indices(input.id)});
			}
			const u=this.usage();
			if(u.total+input.bytes>this.limits.total||u.live+input.bytes>this.limits.live||u.count>=this.limits.count||u.staged>=this.limits.staged)return fail(507,'storage-limit');
			this.sql.exec("INSERT INTO transfers(id,manifest,bytes,expires) VALUES(?,?,?,?)",input.id,manifest,input.bytes,now+STAGE_TTL);
			return good({committed:false,received:[]});
		});
	}
	indices(id){return this.sql.exec("SELECT idx FROM chunks WHERE id=? ORDER BY idx",id).toArray().map(r=>r.idx);}
	async put(id,index,bytes){
		if(!uuid(id)||!Number.isSafeInteger(index)||index<0||!(bytes instanceof ArrayBuffer)||bytes.byteLength>CHUNK_BYTES||!bytes.byteLength)return fail(400,'invalid-chunk');
		const current=this.row(id);
		if(!current)return fail(404,'missing-upload');
		const manifest=JSON.parse(current.manifest);
		if(bytes.byteLength!==chunkSize(manifest,index)||await sha256(bytes)!==manifest.hashes[index])return fail(400,'chunk-mismatch');
		return this.transaction(()=>{
			const row=this.row(id),now=this.clock();
			if(!row||row.manifest!==current.manifest||(!row.committed&&row.expires<=now))return fail(409,'upload-expired');
			if(this.sql.exec("SELECT idx FROM chunks WHERE id=? AND idx=?",id,index).toArray().length)return good({replay:true});
			if(row.committed)return fail(409,'collection-committed');
			this.sql.exec("INSERT INTO chunks(id,idx,data) VALUES(?,?,?)",id,index,bytes);
			this.sql.exec("UPDATE transfers SET expires=? WHERE id=?",now+STAGE_TTL,id);
			return good({replay:false});
		});
	}
	commit(id){
		if(!uuid(id))return fail(400,'invalid-id');
		return this.transaction(()=>{
			const row=this.row(id);
			if(!row)return fail(404,'missing-upload');
			if(row.committed)return good({committed:true,replay:true});
			if(row.expires<=this.clock())return fail(409,'upload-expired');
			const m=JSON.parse(row.manifest),indices=this.indices(id);
			if(indices.length!==m.hashes.length||indices.some((x,i)=>x!==i))return fail(409,'incomplete-upload');
			const u=this.usage();
			if(u.live+row.bytes>this.limits.live||u.count>=this.limits.count)return fail(507,'storage-limit');
			this.sql.exec("UPDATE transfers SET committed=1,expires=0 WHERE id=?",id);
			return good({committed:true,replay:false});
		});
	}
	list(){
		return good({collections:this.sql.exec("SELECT id,bytes FROM transfers WHERE committed=1 ORDER BY id").toArray(),usage:this.usage()});
	}
	manifest(id){
		const row=uuid(id)?this.row(id):null;
		return row?.committed?good({manifest:JSON.parse(row.manifest)}):fail(404,'not-found');
	}
	get(id,index){
		const m=this.manifest(id);
		if(m.status!==200||!chunkSize(m.manifest,index))return fail(404,'not-found');
		const row=this.sql.exec("SELECT data FROM chunks WHERE id=? AND idx=?",id,index).toArray()[0];
		return row?good({bytes:row.data}):fail(503,'missing-chunk');
	}
}
