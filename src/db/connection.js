import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { config } from '../config.js';
import { SCHEMA_SQL } from './schema.js';

let db = null;

export function getDb() {
  if (!db) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    db = new DatabaseSync(config.dbPath);
    db.exec('PRAGMA foreign_keys = ON');
    db.exec(SCHEMA_SQL);
  }
  return db;
}

/** Для тестов: изолированная БД в памяти. */
export function openMemoryDb() {
  const mem = new DatabaseSync(':memory:');
  mem.exec('PRAGMA foreign_keys = ON');
  mem.exec(SCHEMA_SQL);
  return mem;
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}
