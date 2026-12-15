const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

/**
 * Database-per-service: every microservice opens ITS OWN SQLite file.
 * No service ever reads another service's file; data crosses service borders
 * only through REST calls or RabbitMQ events.
 */
function createDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new sqlite3.Database(file);
  db.configure('busyTimeout', 5000);

  const run = (sql, params = []) =>
    new Promise((resolve, reject) => {
      db.run(sql, params, function onRun(err) {
        if (err) return reject(err);
        resolve({ id: this.lastID, changes: this.changes });
      });
    });

  const get = (sql, params = []) =>
    new Promise((resolve, reject) => {
      db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
    });

  const all = (sql, params = []) =>
    new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
    });

  const exec = sql =>
    new Promise((resolve, reject) => {
      db.exec(sql, err => (err ? reject(err) : resolve()));
    });

  const close = () => new Promise(resolve => db.close(() => resolve()));

  return { db, run, get, all, exec, close, file };
}

/** Default location of a service database: <service>/data/<name>.db (overridable with DB_PATH). */
function databasePath(serviceDir, name) {
  return process.env.DB_PATH || path.join(serviceDir, 'data', `${name}.db`);
}

module.exports = { createDatabase, databasePath };
