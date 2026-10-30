import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const root=new URL('../',import.meta.url);
const content=fs.readFileSync(new URL('docker-compose.vps.yml',root),'utf8');
fs.writeFileSync(fileURLToPath(new URL('cf-shared/vpsCompose.ts',root)),
  '// Generated from docker-compose.vps.yml; checked by native tests.\nexport const VPS_COMPOSE = '+JSON.stringify(content)+';\n');
