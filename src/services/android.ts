interface Channel {
  postMessage(data: string): void;
  onmessage: (event: MessageEvent<string>) => void;
}
declare global { interface Window { PosAndroid?: Channel } }

export const androidApp = typeof navigator !== 'undefined' && /MyOwnRestoAndroid\//.test(navigator.userAgent);
let serial = 0;
const pending = new Map<number,(value:string)=>void>();
export function android(action:'permission'|'token'|'bind'|'endpoint'|'status',scope=''):Promise<string> {
  return new Promise((resolve,reject)=>{
    const channel = window.PosAndroid;
    if(!channel) return reject(new Error('Update Android System WebView to enable device alerts.'));
    const id = ++serial;
    const timer=setTimeout(()=>{
      pending.delete(id);
      reject(new Error('Android device registration timed out. Check your internet connection.'));
    },60000);
    pending.set(id,value=>{clearTimeout(timer);resolve(value)});
    channel.onmessage=event=>{
      const reply=JSON.parse(event.data);
      pending.get(reply.id)?.(reply.value);
      pending.delete(reply.id);
    };
    channel.postMessage(JSON.stringify({action,id,scope}));
  });
}
