/**
 * Service discovery by configuration (zero cost: no Consul / Eureka).
 * In Docker Compose the URLs point to the container names; on a laptop to localhost.
 */
const env = (name, fallback) => process.env[name] || fallback;

const DEFAULT_PORTS = {
  auth: 3001, donor: 3002, inventory: 3003, request: 3004,
  matching: 3005, notification: 3006, reward: 3007, audit: 3008
};

// Read at call time so tests and launch scripts can change them.
const urls = {};
for (const [name, port] of Object.entries(DEFAULT_PORTS)) {
  Object.defineProperty(urls, name, {
    enumerable: true,
    get: () => env(`${name.toUpperCase()}_URL`, `http://localhost:${port}`)
  });
}

module.exports = {
  urls,
  DEFAULT_PORTS,
  get INTERNAL_TOKEN() {
    return env('INTERNAL_TOKEN', 'bloodlink-internal-dev-token');
  },
  get RABBITMQ_URL() {
    return env('RABBITMQ_URL', 'amqp://bloodlink:bloodlink@localhost:5672');
  },
  get BUS_DRIVER() {
    // 'amqp' (RabbitMQ, default) or 'memory' (single process: tests)
    return env('BUS_DRIVER', 'amqp');
  },
  isTest: () => process.env.NODE_ENV === 'test'
};
