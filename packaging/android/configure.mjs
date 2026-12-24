import {loadEnv} from 'vite';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {X509Certificate,createHash} from 'node:crypto';
import {isIP} from 'node:net';
const root=resolve('../..');
const env=loadEnv('production',root,['ANDROID_POS_','DESKTOP_']);
const url=new URL(env.ANDROID_POS_URL || env.DESKTOP_BACKEND_URL);
if(url.protocol!=='https:' || url.href!==url.origin+'/') throw Error('Provide the POS HTTPS origin');
const config=JSON.parse(readFileSync(process.argv[2]));
const client=config.client.find(c=>c.client_info.android_client_info.package_name==='com.myownresto.mobile');
const values={pos_origin:url.origin,google_app_id:client.client_info.mobilesdk_app_id,
  project_id:config.project_info.project_id,gcm_defaultSenderId:config.project_info.project_number,
  google_api_key:client.api_key[0].current_key};
const out='generated/res';
for (const dir of ['values','drawable-nodpi','raw','xml']) mkdirSync(out+'/'+dir,{recursive:true});
copyFileSync('../../public/pos-512.png',out+'/drawable-nodpi/logo.png');
const strings=Object.entries(values).map(([name,value])=>{
 if(!value||/[<>&"']/.test(value)) throw Error('Invalid value for '+name);
 return '<string translatable="false" name="'+name+'">'+value+'</string>';
});
writeFileSync(out+'/values/config.xml','<resources>'+strings.join('\n')+'</resources>');
let domain='';
if(isIP(url.hostname)){
 const ca=readFileSync(resolve(root,env.ANDROID_POS_CA||'.pos-tls/local-ca.crt'));
 const cert=new X509Certificate(readFileSync(resolve(root,env.ANDROID_POS_CERT||env.DESKTOP_SERVER_CERT)));
 if(!cert.verify(new X509Certificate(ca).publicKey)||cert.checkIP(url.hostname)!==url.hostname||
     Date.now()<Date.parse(cert.validFrom)||Date.now()>=Date.parse(cert.validTo)) throw Error('Wrong LAN certificate');
 writeFileSync(out+'/raw/pos_ca.crt',ca);
 const digest=createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64');
 domain='<domain-config><domain includeSubdomains="false">'+url.hostname+'</domain><trust-anchors><certificates src="@raw/pos_ca"/></trust-anchors><pin-set><pin digest="SHA-256">'+digest+'</pin></pin-set></domain-config>';
}
writeFileSync(out+'/xml/network_security_config.xml','<network-security-config><base-config cleartextTrafficPermitted="false"/>'+domain+'</network-security-config>');
