const config = require('./config');
const { createClient } = require('./http');

/** One resilient client (with its own circuit breaker) per target service. */
const cache = {};
function client(name) {
  if (!cache[name]) cache[name] = createClient(`${name}-service`, () => config.urls[name]);
  return cache[name];
}

module.exports = {
  get auth() { return client('auth'); },
  get donor() { return client('donor'); },
  get inventory() { return client('inventory'); },
  get request() { return client('request'); },
  get matching() { return client('matching'); },
  get notification() { return client('notification'); },
  get reward() { return client('reward'); },
  get audit() { return client('audit'); }
};
