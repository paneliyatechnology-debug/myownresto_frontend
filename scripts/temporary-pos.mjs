// Loopback-only gateway for a time-limited Cloudflare POS test. Use the compiled
// Wi-Fi site, including its service worker, never the development server.
import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { isIPv4 } from 'node:net';

const host = process.argv[2];
if (!isIPv4(host) || !/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) throw Error('Specify the POS LAN address');
const ca = readFileSync('.pos-tls/local-ca.crt');
const attempts = new Map();
setInterval(()=>attempts.clear(), 60000).unref();
function allow(req) {
  const path = req.url.split('?')[0];
  if (!path.startsWith('/') || /\/\/|\\|%|\.\.|;/i.test(path)) return false;
  if (path.startsWith('/socket.io/')) return true;
  if (!/^\/api/i.test(path)) return ['GET','HEAD'].includes(req.method);
  if (path==='/api/v1/health') return req.method==='GET';
  if (path==='/api/v1/auth/phone-pin-login' && req.method==='POST') {
    const ip=req.headers['cf-connecting-ip'] || 'unknown';
    const count=(attempts.get(ip)||0)+1;
    attempts.set(ip,count);
    return count<=6;
  }
  if (path==='/api/v1/auth/refresh') return req.method==='POST';
  if (!/^Bearer \S+$/.test(req.headers.authorization||'')) return false;
  return /^\/api\/v1\/(?!.*admin|public|auth\/(?!me$|logout$)|saas\/(?!access$))/i.test(path);
}
function proxy(req) {
  return https.request({host, port:5443, ca, method:req.method, path:req.url,
    headers:{...req.headers,host:host+':5443'},timeout:60000});
}
const server=http.createServer((req,res)=>{
  if (!allow(req)) return res.writeHead(403).end();
  const upstream=proxy(req);
  upstream.on('response',reply=>{
    reply.headers['cache-control']='private, no-store, no-transform';
    reply.headers['x-robots-tag']='noindex, nofollow';
    res.writeHead(reply.statusCode,reply.headers);
    reply.pipe(res);
  });
  upstream.on('error',()=>res.writeHead(502).end());
  upstream.on('timeout',()=>upstream.destroy());
  req.pipe(upstream);
});
server.on('upgrade',(req,socket,head)=>{
  if (!req.url.startsWith('/socket.io/') || !allow(req)) return socket.destroy();
  const upstream=proxy(req);
  upstream.on('error',()=>socket.destroy());
  upstream.on('response',res=>{res.resume();socket.destroy()});
  upstream.on('upgrade',(res,peer,extra)=>{
    socket.on('error',()=>peer.destroy());
    peer.on('error',()=>socket.destroy());
    socket.write('HTTP/1.1 101 Switching Protocols\r\n');
    for(let i=0;i<res.rawHeaders.length;i+=2)socket.write(res.rawHeaders[i]+': '+res.rawHeaders[i+1]+'\r\n');
    socket.write('\r\n');
    if(head.length)peer.write(head);
    if(extra.length)socket.write(extra);
    socket.pipe(peer).pipe(socket);
  });
  upstream.end();
});
server.listen(0,'127.0.0.1',()=>{
  const origin='http://127.0.0.1:'+server.address().port;
  const child=spawn(process.env.CLOUDFLARED || 'cloudflared',
    ['tunnel','--no-autoupdate','--protocol','http2','--url',origin],{stdio:'inherit'});
  const stop=()=>{server.close();child.kill('SIGTERM')};
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
  child.once('exit',code=>process.exit(code??0));
  console.log('Test access ends',new Date(Date.now()+7200000).toLocaleString());
  setTimeout(stop,7200000).unref();
});
