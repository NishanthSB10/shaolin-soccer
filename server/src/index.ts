// Render runs `npm start` -> node server/dist/index.js and provides PORT.
import { startServer } from './server';
startServer({ port: Number(process.env.PORT) || 8787 }).then(srv => {
  const bye = () => { srv.close().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on('SIGTERM', bye); process.on('SIGINT', bye);
}).catch(e => { console.error('failed to start', e); process.exit(1); });
