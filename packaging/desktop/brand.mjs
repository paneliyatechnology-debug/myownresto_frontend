import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import pngToIco from 'png-to-ico';
import { NtExecutable, NtExecutableResource, Data, Resource } from 'resedit';
import assert from 'node:assert/strict';

const {productName, version} = JSON.parse(readFileSync(new URL('./app/package.json',import.meta.url)));
const sizes = [16,20,24,32,40,48,64,128,256];
const svg = readFileSync('app/ui/myownresto.svg');
const render = width => new Resvg(svg,{fitTo:{mode:'width',value:width}}).render().asPng();

function chunk(type,data) {
  const header = Buffer.alloc(8);
  header.write(type);
  header.writeUInt32BE(data.length+8,4);
  return Buffer.concat([header,data]);
}
if (!process.argv[2]) {
  const images = sizes.map(render);
  writeFileSync('MyOwnResto.ico',await pngToIco(images));
  const mac = {icp4:16,icp5:32,icp6:64,ic07:128,ic08:256,ic09:512,ic10:1024,ic11:32,ic12:64,ic13:256,ic14:512};
  writeFileSync('MyOwnResto.icns',chunk('icns',Buffer.concat(Object.entries(mac).map(([id,size])=>chunk(id,render(size))))));
  for(const size of [16,24,32,48,64,128,256,512]) writeFileSync('icon-'+size+'.png',render(size));
} else {
  const file = process.argv[2];
  const exe = NtExecutable.from(readFileSync(file),{ignoreCert:true});
  const resources = NtExecutableResource.from(exe);
  const icons = Data.IconFile.from(readFileSync('MyOwnResto.ico')).icons.map(icon=>icon.data);
  const [group] = Resource.IconGroupEntry.fromEntries(resources.entries);
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries,group.id,group.lang,icons);
  const [info] = Resource.VersionInfo.fromEntries(resources.entries);
  for (const lang of info.getAllLanguagesForStringValues()) {
    info.setFileVersion(version,lang.lang);
    info.setProductVersion(version,lang.lang);
    info.setStringValues(lang,{
      ProductName:productName,CompanyName:productName,FileDescription:productName+' POS',
      InternalName:productName,OriginalFilename:productName+'.exe',LegalCopyright:'© '+productName
    });
  }
  info.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  writeFileSync(file,Buffer.from(exe.generate()));
  const {entries} = NtExecutableResource.from(NtExecutable.from(readFileSync(file)));
  assert.equal(Resource.IconGroupEntry.fromEntries(entries)[0].icons.length,sizes.length);
  assert.equal(Resource.VersionInfo.fromEntries(entries)[0].getStringValues({lang:1033,codepage:1200}).ProductName,productName);
}
