import { createApp } from './app.js';
import { config } from './config.js';
import { query } from './db.js';
import { syncStore } from './services/integrations/index.js';

createApp().listen(config.port, () => console.log(`Ofoq running on ${config.appUrl}`));

if (config.syncMinutes > 0) {
  setInterval(async () => {
    try {
      for (const s of await query('SELECT s.id FROM stores s JOIN api_settings a ON a.store_id=s.id WHERE s.is_active'))
        await syncStore(s.id).catch((e) => console.error(`sync store ${s.id}: ${e.message}`));
    } catch (e) { console.error('sync cycle failed:', e.message); }
  }, config.syncMinutes * 60_000);
}
