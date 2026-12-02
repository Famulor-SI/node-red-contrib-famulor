'use strict';

/**
 * Minimal client for the Famulor public API v1 (https://app.famulor.io/api/v1).
 * Uses the global fetch available in Node.js >= 18. Never logs or returns the API key.
 */

const DEFAULT_BASE_URL = 'https://app.famulor.io/api/v1';
const DEFAULT_TIMEOUT_MS = 30000;
const MAX_LIMIT = 200; // OpenAPI: limit 1-200, default 50
const MAX_BULK_LEADS = 1000; // OpenAPI: POST /campaigns/{id}/leads maxItems 1000
const VERSION = require('../package.json').version;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const E164_RE = /^\+[1-9]\d{1,14}$/;
const VAR_KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;
const KEY_LIKE_RE = /fam_[A-Za-z0-9_-]+/g;
const FORBIDDEN_VAR_KEYS = new Set(['constructor', 'prototype', '__proto__']);

const CALL_STATUSES = ['queued', 'ringing', 'in_progress', 'completed', 'failed', 'no_answer', 'busy'];
const CALL_DIRECTIONS = ['inbound', 'outbound', 'web'];
const CAMPAIGN_STATUSES = ['draft', 'running', 'paused', 'completed', 'archived'];

class FamulorError extends Error {
    constructor(message, statusCode, code) {
        super(scrub(message));
        this.name = 'FamulorError';
        if (statusCode !== undefined) this.statusCode = statusCode;
        if (code) this.code = code;
    }
}

function scrub(text) {
    return String(text === undefined || text === null ? '' : text).replace(KEY_LIKE_RE, 'fam_***');
}

function isBlank(v) {
    return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
}

function firstDefined(...values) {
    for (const v of values) if (!isBlank(v)) return v;
    return undefined;
}

function uuid(value, label) {
    const v = typeof value === 'string' ? value.trim() : '';
    if (!UUID_RE.test(v)) throw new FamulorError(`${label} must be a UUID.`);
    return v;
}

function e164(value, label) {
    let v = typeof value === 'string' ? value.replace(/[\s\-()/]/g, '') : '';
    if (v.startsWith('00')) v = '+' + v.slice(2);
    if (!E164_RE.test(v)) {
        throw new FamulorError(`${label || 'phone number'} must be in E.164 format, e.g. +4915123456789.`);
    }
    return v;
}

function parseObject(value, label) {
    if (isBlank(value)) return undefined;
    let v = value;
    if (typeof v === 'string') {
        try {
            v = JSON.parse(v);
        } catch (e) {
            throw new FamulorError(`${label} must be a JSON object.`);
        }
    }
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
        throw new FamulorError(`${label} must be an object.`);
    }
    return v;
}

/** Validates per-call variables (OpenAPI schema CallInputVariables). */
function variables(value) {
    const obj = parseObject(value, 'variables');
    if (!obj) return undefined;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
        if (!VAR_KEY_RE.test(k) || FORBIDDEN_VAR_KEYS.has(k)) {
            throw new FamulorError(
                `Variable key "${k}" must start with a lowercase letter and contain only lowercase letters, digits and underscores (max 64).`
            );
        }
        if (v === null || v === undefined || v === '') continue;
        if (!['string', 'number', 'boolean'].includes(typeof v)) {
            throw new FamulorError(`Variable "${k}" must be text, a number or true/false.`);
        }
        if (typeof v === 'string' && v.length > 2000) {
            throw new FamulorError(`Variable "${k}" exceeds 2000 characters.`);
        }
        out[k] = v;
    }
    return Object.keys(out).length ? out : undefined;
}

function limit(value, fallback) {
    const n = parseInt(value, 10);
    if (Number.isNaN(n)) return fallback === undefined ? 50 : fallback;
    return Math.max(1, Math.min(MAX_LIMIT, n));
}

function offset(value) {
    const n = parseInt(value, 10);
    return Number.isNaN(n) || n < 0 ? 0 : n;
}

function enumValue(value, allowed, label) {
    if (isBlank(value)) return undefined;
    const v = String(value).trim();
    if (!allowed.includes(v)) throw new FamulorError(`${label} must be one of: ${allowed.join(', ')}.`);
    return v;
}

function httpErrorMessage(status, body) {
    let detail = '';
    let code;
    if (body && typeof body === 'object' && body.error) {
        const err = body.error;
        if (typeof err === 'object') {
            detail = err.message || err.code || '';
            code = err.code;
        } else if (typeof err === 'string') {
            detail = err;
        }
    }
    detail = scrub(detail).slice(0, 300);
    let msg;
    if (status === 401) msg = 'Famulor API key is invalid or expired (401). Check the Famulor config node.';
    else if (status === 403) msg = 'The Famulor API key has no permission for this action (403).';
    else if (status === 404) msg = 'Not found (404). Check the ID.';
    else if (status === 409) msg = 'Conflict (409).';
    else if (status === 422) msg = 'Famulor rejected the input (422).';
    else if (status === 429) msg = 'Famulor rate limit reached (429). Please wait and try again.';
    else if (status >= 500) msg = `Famulor server error (${status}). Please try again later.`;
    else msg = `Famulor API error (${status}).`;
    return { message: detail ? `${msg} ${detail}` : msg, code };
}

/**
 * Performs one request. Returns the parsed JSON envelope ({data, meta}) or null for empty bodies.
 * @param {{apiKey:string, baseUrl?:string, timeout?:number}} opts
 */
async function request(opts, method, path, { query, body } = {}) {
    const key = (opts.apiKey || '').trim();
    if (!key) throw new FamulorError('Famulor API key is missing. Set it in the Famulor config node.');
    const base = String(opts.baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
    const url = new URL(base + path);
    if (query) {
        for (const [k, v] of Object.entries(query)) {
            if (!isBlank(v)) url.searchParams.set(k, String(v));
        }
    }
    const headers = {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
        'User-Agent': `node-red-contrib-famulor/${VERSION}`,
    };
    const init = { method, headers };
    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
    }
    const timeoutMs = Number(opts.timeout) > 0 ? Number(opts.timeout) : DEFAULT_TIMEOUT_MS;
    init.signal = AbortSignal.timeout(timeoutMs);

    let res;
    try {
        res = await fetch(url, init);
    } catch (err) {
        if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
            throw new FamulorError(`Famulor API timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`);
        }
        throw new FamulorError(`Could not reach the Famulor API (${(err && err.cause && err.cause.code) || (err && err.name) || 'network error'}).`);
    }
    const text = await res.text();
    let payload = null;
    if (text) {
        try {
            payload = JSON.parse(text);
        } catch (e) {
            if (res.ok) throw new FamulorError('Famulor API returned a non-JSON response.', res.status);
        }
    }
    if (!res.ok) {
        const { message, code } = httpErrorMessage(res.status, payload);
        throw new FamulorError(message, res.status, code);
    }
    return payload;
}

function unwrap(payload) {
    if (payload && typeof payload === 'object' && !Array.isArray(payload) && 'data' in payload) {
        return payload.data;
    }
    return payload;
}

// ---------------------------------------------------------------- operations (public API v1 only)

async function listAssistants(opts, { limit: l, offset: o } = {}) {
    return request(opts, 'GET', '/assistants', { query: { limit: limit(l), offset: offset(o) } });
}

async function listCampaigns(opts, { limit: l, offset: o, status } = {}) {
    return request(opts, 'GET', '/campaigns', {
        query: { limit: limit(l), offset: offset(o), status: enumValue(status, CAMPAIGN_STATUSES, 'status') },
    });
}

async function listCalls(opts, f = {}) {
    const query = {
        limit: limit(f.limit),
        offset: offset(f.offset),
        assistant_id: isBlank(f.assistant_id) ? undefined : uuid(f.assistant_id, 'assistant_id'),
        campaign_id: isBlank(f.campaign_id) ? undefined : uuid(f.campaign_id, 'campaign_id'),
        status: enumValue(f.status, CALL_STATUSES, 'status'),
        direction: enumValue(f.direction, CALL_DIRECTIONS, 'direction'),
    };
    return request(opts, 'GET', '/calls', { query });
}

async function getCall(opts, callId) {
    const id = uuid(callId, 'call_id');
    return request(opts, 'GET', `/calls/${encodeURIComponent(id)}`);
}

/** ACTION: places a real outbound phone call (POST /calls). */
async function startOutboundCall(opts, input = {}) {
    const body = {
        assistant_id: uuid(input.assistant_id, 'assistant_id'),
        to_number: e164(input.to_number, 'to_number'),
    };
    if (!isBlank(input.phone_number_id)) body.phone_number_id = uuid(input.phone_number_id, 'phone_number_id');
    const lead = parseObject(input.lead, 'lead');
    if (lead && Object.keys(lead).length) body.lead = lead;
    const vars = variables(input.variables);
    if (vars) body.variables = vars;
    return request(opts, 'POST', '/calls', { body });
}

function leadInput(raw, idx) {
    const label = idx === undefined ? '' : ` (lead #${idx})`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new FamulorError(`Lead${label} must be an object.`);
    const out = { phone: e164(raw.phone, `phone${label}`) };
    if (!isBlank(raw.name)) out.name = String(raw.name).trim();
    if (!isBlank(raw.email)) out.email = String(raw.email).trim();
    const cf = parseObject(raw.custom_fields, `custom_fields${label}`);
    if (cf && Object.keys(cf).length) out.custom_fields = cf;
    return out;
}

/** ACTION: adds one lead (object) or up to 1000 leads (array) to a campaign (POST /campaigns/{id}/leads). */
async function addLeads(opts, campaignId, leads) {
    const id = uuid(campaignId, 'campaign_id');
    let body;
    if (Array.isArray(leads)) {
        if (!leads.length) throw new FamulorError('No leads given.');
        if (leads.length > MAX_BULK_LEADS) throw new FamulorError(`At most ${MAX_BULK_LEADS} leads per request.`);
        body = leads.map((l, i) => leadInput(l, i));
    } else {
        body = leadInput(leads);
    }
    return request(opts, 'POST', `/campaigns/${encodeURIComponent(id)}/leads`, { body });
}

module.exports = {
    DEFAULT_BASE_URL,
    MAX_LIMIT,
    CALL_STATUSES,
    CALL_DIRECTIONS,
    CAMPAIGN_STATUSES,
    FamulorError,
    scrub,
    isBlank,
    firstDefined,
    uuid,
    e164,
    variables,
    limit,
    offset,
    unwrap,
    request,
    listAssistants,
    listCampaigns,
    listCalls,
    getCall,
    startOutboundCall,
    addLeads,
};
