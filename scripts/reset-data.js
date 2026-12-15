// Deletes every service database (services/*/data): the next start re-creates the demo data.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', 'services');
for (const name of fs.readdirSync(root)) {
  const dir = path.join(root, name, 'data');
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(`reset ${name}`);
  }
}
