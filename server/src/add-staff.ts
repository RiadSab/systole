// Usage: npm run <institution>:add-staff -- "Full name" role
// Prints the new staff member's token once; only its hash is stored.

import { hashToken, newToken } from "./auth.js";
import { closeDb, connectDb, staff } from "./db.js";

const [name, role] = process.argv.slice(2);
if (!name || !role) {
  console.error('Usage: npm run <institution>:add-staff -- "Full name" role');
  process.exit(1);
}

await connectDb();
const token = newToken();
await staff.insertOne({ name, role, tokenHash: hashToken(token) });
console.log(`Added ${name} (${role}). Token: ${token}`);
await closeDb();
