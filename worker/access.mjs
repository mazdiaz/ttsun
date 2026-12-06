// Workers with Static Assets do not receive ctx.access from the internal
// asset router. Verify the Access assertion against the pinned team JWKS.
// Never trust an unsigned cookie, unverified email header or token-supplied key.
function decode(value) {
	if(!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid base64url');
	const padded=value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4);
	return Uint8Array.from(atob(padded),c=>c.charCodeAt(0));
}
function parse(value) {
	return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decode(value)));
}
async function boundedKeys(response) {
	if(!response.ok || !response.body || Number(response.headers.get('Content-Length'))>65536) {
		await response.body?.cancel().catch(()=>{});
		throw new Error('Signing keys unavailable');
	}
	const reader=response.body.getReader(), decoder=new TextDecoder('utf-8',{fatal:true});
	let text='', total=0;
	try {
		for(;;) {
			const {done,value}=await reader.read();
			if(done) break;
			total+=value.byteLength;
			if(total>65536) throw new Error('Oversized signing keys');
			text+=decoder.decode(value,{stream:true});
		}
		return JSON.parse(text+decoder.decode());
	} catch(error) {
		await reader.cancel().catch(()=>{});
		throw error;
	} finally {reader.releaseLock();}
}
// Access may omit the assertion header behind an internal router. A browser
// application cookie is an alternative signed JWT, not a trusted identity.
function applicationCookie(request) {
	const values=(request.headers.get('Cookie')??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('CF_Authorization='));
	return values.length===1?values[0].slice('CF_Authorization='.length):null;
}
// Return only fixed non-sensitive diagnostics. Never include claim values,
// token material, cookies, keys, upstream error text or personal information.
export async function checkAccess(request,env,ctx,keyFetch=fetch) {
	if(!env.POLICY_AUD) return 'configuration';
	if(ctx?.access) {
		try {
			if(ctx.access.aud===env.POLICY_AUD) {
				const identity=await ctx.access.getIdentity();
				if(typeof identity?.email==='string' && identity.email.trim()) return 'ok';
			}
		} catch { /* Independently verify a signed token if native context is incomplete. */ }
	}
	const issuer=env.ACCESS_ISSUER;
	if(typeof issuer!=='string' || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)) return 'configuration';
	const token=request.headers.get('Cf-Access-Jwt-Assertion') || applicationCookie(request);
	if(!token) return 'missing-token';
	if(token.length>16384) return 'malformed-token';
	let h,p,s,header,claims,signature;
	try {
		const parts=token.split('.');
		if(parts.length!==3) return 'malformed-token';
		[h,p,s]=parts;
		header=parse(h);claims=parse(p);signature=decode(s);
	} catch {return 'malformed-token';}
	if(header?.alg!=='RS256' || typeof header.kid!=='string' || !header.kid || header.kid.length>200 || header.crit!==undefined) return 'invalid-header';
	if(claims?.iss!==issuer) return 'issuer-mismatch';
	if(!Array.isArray(claims.aud) || !claims.aud.includes(env.POLICY_AUD)) return 'audience-mismatch';
	const now=Math.floor(Date.now()/1000);
	if(!Number.isSafeInteger(claims.exp) || claims.exp<=now) return 'expired-token';
	if(!Number.isSafeInteger(claims.iat) || claims.iat>now+30 || claims.iat>=claims.exp ||
		(claims.nbf!==undefined && (!Number.isSafeInteger(claims.nbf)||claims.nbf>now))) return 'invalid-lifetime';
	if(typeof claims.email!=='string' || !claims.email.trim() || typeof claims.sub!=='string' || !claims.sub ||
		(claims.type!==undefined && claims.type!=='app')) return 'invalid-identity';
	let jwks;
	try {
		// Workers without fetch_redirect_error reject redirect:'error' before
		// making a request. Manual mode never follows redirects; boundedKeys
		// rejects every non-2xx response, including all redirect statuses.
		const response=await keyFetch(issuer+'/cdn-cgi/access/certs',{redirect:'manual',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
		jwks=await boundedKeys(response);
	} catch {return 'keys-unavailable';}
	const matching=Array.isArray(jwks?.keys)?jwks.keys.filter(key=>key?.kid===header.kid && key.kty==='RSA' && (!key.alg||key.alg==='RS256') && (!key.use||key.use==='sig')):[];
	if(matching.length!==1) return 'key-not-found';
	try {
		const key=await crypto.subtle.importKey('jwk',matching[0],{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
		if(key.algorithm.modulusLength<2048) return 'invalid-key';
		return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,signature,new TextEncoder().encode(h+'.'+p))?'ok':'invalid-signature';
	} catch {return 'invalid-signature';}
}
