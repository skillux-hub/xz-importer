import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const db = new DatabaseSync(path.join(__dirname, "..", "data", "mallsync.db"));

const id = "p_mws8lda3_300ywo";
const productId = "1005005012113782";
const url = `https://www.aliexpress.com/item/${productId}.html`;
const title =
  "Light VaneAims 8mm Metal Signal Lamp Waterproof IP67 Light LED Indicator with Wire 3V 6V 12V 24V 220V Red Green Yellow White Blue";

db.prepare(
  `UPDATE products SET source_product_id = ?, source_url = ?, title = ?, updated_at = ? WHERE id = ?`
).run(productId, url, title, new Date().toISOString(), id);

console.log(db.prepare(`SELECT id, source_product_id, source_url, title, stock FROM products WHERE id = ?`).get(id));
