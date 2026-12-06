// Workers with Static Assets do not receive ctx.access from the internal
// asset router. Verify the Access assertion against the pinned team JWKS.
// Do not trust a browser cookie, unverified email header or token-supplied key.
function decode(value) {
	if(!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid base64url');
	const padded=value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4);
	return Uint8Array.from(atob(padded),c=>c.charCodeAt(0));
}
function parse(value) {
	return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decode(value)));
}
async function boundedKeys(response) {
	if(!response.ok || !response.body || Number(response.headers.get('Content-Length'))>65536) throw new Error('Signing keys unavailable');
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
export async function verifyAccess(request,env,ctx,keyFetch=fetch) {
	if(!env.POLICY_AUD) return false;
	try {
		// Native context is already authenticated by Cloudflare when present.
		if(ctx?.access) {
			if(ctx.access.aud!==env.POLICY_AUD) return false;
			const identity=await ctx.access.getIdentity();
			return typeof identity?.email==='string' && !!identity.email.trim();
		}
		// Static Assets fallback: validate the original signed assertion.
		const issuer=env.ACCESS_ISSUER;
		if(typeof issuer!=='string' || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)) return false;
		const token=request.headers.get('Cf-Access-Jwt-Assertion');
		if(!token || token.length>16384) return false;
		const parts=token.split('.');
		if(parts.length!==3) return false;
		const [h,p,s]=parts;
		const header=parse(h), claims=parse(p);
		const now=Math.floor(Date.now()/1000);
		if(header?.alg!=='RS256' || typeof header.kid!=='string' || !header.kid || header.kid.length>200 || header.crit!==undefined ||
			claims?.iss!==issuer || !Array.isArray(claims.aud) || !claims.aud.includes(env.POLICY_AUD) ||
			!Number.isSafeInteger(claims.exp) || claims.exp<=now ||
			!Number.isSafeInteger(claims.iat) || claims.iat>now+30 || claims.iat>=claims.exp ||
			(claims.nbf!==undefined && (!Number.isSafeInteger(claims.nbf)||claims.nbf>now)) ||
			typeof claims.email!=='string' || !claims.email.trim() || typeof claims.sub!=='string' || !claims.sub ||
			(claims.type!==undefined && claims.type!=='app')) return false;
		const signature=decode(s);
		const response=await keyFetch(issuer+'/cdn-cgi/access/certs',{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
		const jwks=await boundedKeys(response);
		const matching=Array.isArray(jwks?.keys)?jwks.keys.filter(key=>key?.kid===header.kid && key.kty==='RSA' && (!key.alg||key.alg==='RS256') && (!key.use||key.use==='sig')):[];
		if(matching.length!==1) return false;
		const key=await crypto.subtle.importKey('jwk',matching[0],{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
		if(key.algorithm.modulusLength<2048) return false;
		return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,signature,new TextEncoder().encode(h+'.'+p));
	} catch {return false;}
}
