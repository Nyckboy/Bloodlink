/**
 * @bloodlink/shared — the small toolkit every microservice is built with.
 * It holds NO business data: only plumbing (HTTP, events, database helper)
 * and the national medical reference rules (ABO/Rh compatibility, Moroccan eligibility).
 */
const config = require('./config');
const { createDatabase } = require('./db');
const { createService, handler, runIfMain } = require('./service');
const { createEventBus, memoryHub } = require('./events');
const { createClient, createBreaker, withFallback, ServiceError } = require('./http');
const identity = require('./identity');
const clients = require('./clients');
const RULES = require('./rules/medicalRules');
const eligibility = require('./rules/eligibility');
const geo = require('./rules/geo');

const safeJson = (text, fallback) => {
  try { return text ? JSON.parse(text) : fallback; } catch { return fallback; }
};
const todayStr = () => new Date().toISOString().split('T')[0];
const localDateStr = (d = new Date()) => {
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const isCompatible = (donorType, neededType) =>
  Boolean(donorType) && (eligibility.CAN_RECEIVE_FROM[neededType] || []).includes(donorType);

module.exports = {
  config,
  createDatabase,
  createService,
  handler,
  runIfMain,
  createEventBus,
  memoryHub,
  createClient,
  createBreaker,
  withFallback,
  ServiceError,
  identity,
  requireAuth: identity.requireAuth,
  requireRole: identity.requireRole,
  requireInternal: identity.requireInternal,
  clients,
  RULES,
  ...eligibility,
  ...geo,
  isCompatible,
  safeJson,
  todayStr,
  localDateStr
};
