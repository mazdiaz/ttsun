import { createServer } from 'node:http';
import { localPage } from './pages.mjs';
const server=createServer(async(req,res)=>{
	if(req.headers.host!=='localhost:5173'||req.url!=='/'||req.method!=='GET'){
		res.writeHead(404).end();return;
	}
	const response=localPage();
	res.writeHead(response.status,Object.fromEntries(response.headers));
	res.end(await response.text());
});
server.on('error',()=>{console.error('Cannot start diagnostic. Stop local Ttsun first; port 5173 must remain unchanged.');process.exitCode=1;});
server.listen(5173,'localhost',()=>console.log('Open http://localhost:5173/ for the synthetic diagnostic. Ctrl+C stops it.'));
