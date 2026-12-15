/**
 * Runs the 9 BloodLink processes on this PC (no Docker needed except for RabbitMQ):
 *   npm run rabbitmq   # once: starts RabbitMQ in Docker (or install it natively)
 *   npm start          # gateway on http://localhost:3000 + 8 services on 3001-3008
 *   npm run dev        # same, restarting a service when its files change
 * Each service is a separate Node.js process with its own port and its own database file.
 */
const { spawn } = require('child_process');
const path = require('path');
const net = require('net');

const watch = process.argv.includes('--watch');
const SERVICES = [
  ['auth-service', 3001, 36], ['donor-service', 3002, 32], ['inventory-service', 3003, 33],
  ['request-service', 3004, 35], ['matching-service', 3005, 34], ['notification-service', 3006, 95],
  ['reward-service', 3007, 93], ['audit-service', 3008, 94], ['api-gateway', 3000, 31]
];

function rabbitReachable() {
  const url = new URL(process.env.RABBITMQ_URL || 'amqp://localhost:5672');
  return new Promise(resolve => {
    const s = net.connect(Number(url.port) || 5672, url.hostname);
    s.setTimeout(1000);
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.on('timeout', () => { s.destroy(); resolve(false); });
  });
}

(async () => {
  if (!(await rabbitReachable())) {
    console.warn('\x1b[33m[start] RabbitMQ is not reachable on localhost:5672.');
    console.warn('        Start it with:  npm run rabbitmq   (Docker Desktop must be running)');
    console.warn('        The services start anyway: events wait in each outbox and are sent when RabbitMQ is up.\x1b[0m');
  }
  const children = [];
  for (const [name, port, color] of SERVICES) {
    const entry = path.join(__dirname, '..', 'services', name, 'src', 'server.js');
    const child = spawn(process.execPath, [...(watch ? ['--watch'] : []), entry], {
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const tag = `\x1b[${color}m${name.padEnd(20)}\x1b[0m│ `;
    const pipe = stream => stream.on('data', d => d.toString().split(/\r?\n/).filter(Boolean).forEach(l => console.log(tag + l)));
    pipe(child.stdout);
    pipe(child.stderr);
    child.on('exit', code => console.log(`${tag}exited (${code})`));
    children.push(child);
  }
  console.log('\n  BloodLink (microservices) → http://localhost:3000   ·   health: http://localhost:3000/api/health\n');
  const stop = () => {
    children.forEach(c => c.kill('SIGTERM'));
    setTimeout(() => process.exit(0), 500);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})();
