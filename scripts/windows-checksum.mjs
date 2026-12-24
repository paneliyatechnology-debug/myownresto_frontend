import { createReadStream } from 'node:fs';
import { writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const installer = new URL('../public/downloads/MyOwnResto-Setup.exe', import.meta.url);
const file = await stat(installer);
const hash = createHash('sha256');
for await (const chunk of createReadStream(installer)) hash.update(chunk);
await writeFile(new URL(installer.href + '.json'), JSON.stringify({bytes:file.size,sha256:hash.digest('hex')})+'\n');
