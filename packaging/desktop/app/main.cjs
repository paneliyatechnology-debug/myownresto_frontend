const lan = require('./lan.cjs');
const {app, BrowserWindow, Menu, session, net} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {localFile} = require('./routes.cjs');

app.setName('MyOwnResto');
if (process.platform === 'win32') app.setAppUserModelId('com.myownresto.desktop');
if (process.platform === 'linux') {
  app.setDesktopName('myownresto.desktop');
  app.commandLine.appendSwitch('class','MyOwnResto');
}

const root = path.join(__dirname, 'ui');
const config = require('./server.json');
let win;
function createWindow() {
  const w = new BrowserWindow({
    title:'MyOwnResto', autoHideMenuBar:true,
    width:1350, height:880, minWidth:760, minHeight:560,
    backgroundColor:'#fff8e9', icon:path.join(__dirname,'icon-512.png'),
    webPreferences:{sandbox:true, contextIsolation:true, nodeIntegration:false}
  });
  w.webContents.setWindowOpenHandler(({url}) => {
    if (url === 'about:blank' || url.startsWith('blob:')) {
      return {action:'allow', overrideBrowserWindowOptions:{webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}}};
    }
    return {action:'deny'};
  });
  return w;
}

function connect(origin) {
  // Serve only the packaged renderer; IndexedDB and credentials stay scoped to this origin.
  const ses = session.defaultSession;
  if (config.fingerprint) ses.setCertificateVerifyProc(lan.verifier(config));
  const scheme = new URL(origin).protocol.slice(0,-1);
  ses.protocol.handle(scheme, async request => {
    const url = new URL(request.url);
    try {
      const file = localFile(root, origin, url, request.method,
        request.mode === 'navigate' || request.destination === 'document' || request.headers.get('accept')?.includes('text/html'));
      if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return net.fetch(pathToFileURL(file).href);
      }
      if (file && /\.(js|css|html|mjs)$/i.test(url.pathname)) return new Response(null,{status:404});
      const body = ['GET','HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
      return await ses.fetch(request.url, {method:request.method, headers:request.headers, body,
        signal: ['/api/v1/health','/api/v1/saas/access','/api/v1/auth/refresh'].includes(url.pathname)
          ? AbortSignal.any([request.signal,AbortSignal.timeout(8000)]) : request.signal,
        bypassCustomProtocolHandlers:true});
    } catch {
      return Response.error();
    }
  });
  ses.setPermissionRequestHandler((wc, permission, callback) => {
    callback(['notifications','clipboard-sanitized-write','fullscreen'].includes(permission)
      && new URL(wc.getURL()).origin === origin);
  });
  const next = createWindow();
  next.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin || /^\/(api|uploads|downloads)\//.test(new URL(url).pathname)) event.preventDefault();
  });
  win = next;
  // The POS router resolves a cold start without a session to /login.
  win.loadURL(origin+'/pos');
}

function start() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'MyOwnResto', submenu:[{role:'quit'}]},
    {role:'editMenu'},
    {label:'View',submenu:[{role:'reload'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]}
  ]));
  connect(config.origin);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance',()=>{win?.restore();win?.focus()});
  app.on('window-all-closed',()=>app.quit());
  app.whenReady().then(start);
}
