/** OWNER: NET. Placeholder. */
import { createServer } from 'node:http';
createServer((_q, r) => r.end('ok')).listen(Number(process.env.PORT ?? 8787));
