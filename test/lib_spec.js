'use strict';

const should = require('should');
const { nock, BASE, API, KEY, IDS } = require('./_common');
const f = require('../lib/famulor');

const opts = { apiKey: KEY, baseUrl: 'https://app.famulor.io/api/v1', timeout: 2000 };

describe('lib/famulor', function () {
    afterEach(function () { nock.cleanAll(); });

    it('validates UUIDs', function () {
        f.uuid(IDS.call, 'x').should.equal(IDS.call);
        (() => f.uuid('123', 'call_id')).should.throw(/call_id must be a UUID/);
        (() => f.uuid(undefined, 'call_id')).should.throw(/UUID/);
    });

    it('normalizes E.164 numbers', function () {
        f.e164('+49 151 2345-6789', 'to').should.equal('+4915123456789');
        f.e164('0049 (151) 23456789', 'to').should.equal('+4915123456789');
        (() => f.e164('015123456789', 'to_number')).should.throw(/E\.164/);
        (() => f.e164('+0123', 'to_number')).should.throw(/E\.164/);
    });

    it('validates call variables', function () {
        should(f.variables(undefined)).be.undefined();
        f.variables('{"customer_name":"Max","n":3,"ok":true,"skip":""}').should.eql({ customer_name: 'Max', n: 3, ok: true });
        (() => f.variables({ CustomerName: 'x' })).should.throw(/Variable key/);
        (() => f.variables({ constructor: 'x' })).should.throw(/Variable key/);
        (() => f.variables({ a: { b: 1 } })).should.throw(/text, a number/);
        (() => f.variables({ a: 'x'.repeat(2001) })).should.throw(/2000/);
        (() => f.variables('not json')).should.throw(/JSON object/);
        (() => f.variables('[1]')).should.throw(/must be an object/);
    });

    it('clamps limit and offset', function () {
        f.limit(undefined).should.equal(50);
        f.limit('500').should.equal(200);
        f.limit(0).should.equal(1);
        f.offset(-3).should.equal(0);
        f.offset('7').should.equal(7);
    });

    it('scrubs API keys from text', function () {
        f.scrub('bad key fam_abcDEF_123-x here').should.equal('bad key fam_*** here');
    });

    it('rejects a missing API key without any request', async function () {
        await f.listAssistants({ apiKey: '' }).should.be.rejectedWith(/API key is missing/);
    });

    it('sends Bearer auth, Accept and User-Agent headers', async function () {
        const scope = nock(BASE, {
            reqheaders: {
                authorization: `Bearer ${KEY}`,
                accept: 'application/json',
                'user-agent': /^node-red-contrib-famulor\//,
            },
        }).get(`${API}/assistants`).query({ limit: 50, offset: 0 }).reply(200, { data: [], meta: {} });
        await f.listAssistants(opts);
        scope.isDone().should.be.true();
    });

    it('respects a custom (white-label) base URL with trailing slash', async function () {
        const scope = nock('https://voice.example.com').get('/api/v1/campaigns').query(true).reply(200, { data: [] });
        await f.listCampaigns({ apiKey: KEY, baseUrl: 'https://voice.example.com/api/v1/' });
        scope.isDone().should.be.true();
    });

    it('maps HTTP errors and scrubs keys from server messages', async function () {
        nock(BASE).get(`${API}/calls`).query(true).reply(500, { error: { code: 'x', message: `boom ${KEY}` } });
        const err = await f.listCalls(opts).should.be.rejected();
        err.statusCode.should.equal(500);
        err.message.should.match(/server error \(500\)/);
        err.message.should.not.containEql(KEY);
    });

    it('handles 204 / empty bodies', async function () {
        nock(BASE).get(`${API}/assistants`).query(true).reply(204);
        should(await f.listAssistants(opts)).be.null();
    });

    it('rejects non-JSON success bodies', async function () {
        nock(BASE).get(`${API}/assistants`).query(true).reply(200, '<html>oops</html>');
        await f.listAssistants(opts).should.be.rejectedWith(/non-JSON/);
    });

    it('reports network errors without leaking the key', async function () {
        nock(BASE).get(`${API}/assistants`).query(true).replyWithError({ code: 'ECONNREFUSED', message: `refused ${KEY}` });
        const err = await f.listAssistants(opts).should.be.rejected();
        err.message.should.match(/Could not reach the Famulor API/);
        err.message.should.not.containEql(KEY);
    });

    it('times out', async function () {
        nock(BASE).get(`${API}/assistants`).query(true).delay(500).reply(200, { data: [] });
        await f.listAssistants(Object.assign({}, opts, { timeout: 50 })).should.be.rejectedWith(/timed out/);
    });

    it('rejects invalid enum filters before any request', async function () {
        await f.listCampaigns(opts, { status: 'live' }).should.be.rejectedWith(/status must be one of/);
        await f.listCalls(opts, { direction: 'sideways' }).should.be.rejectedWith(/direction must be one of/);
        await f.listCalls(opts, { assistant_id: 'nope' }).should.be.rejectedWith(/assistant_id must be a UUID/);
    });

    it('rejects bulk lead imports above 1000 and empty arrays', async function () {
        const many = Array.from({ length: 1001 }, () => ({ phone: '+4915123456789' }));
        await f.addLeads(opts, IDS.campaign, many).should.be.rejectedWith(/At most 1000/);
        await f.addLeads(opts, IDS.campaign, []).should.be.rejectedWith(/No leads/);
        await f.addLeads(opts, IDS.campaign, [{ phone: '+4915123456789' }, { phone: '123' }]).should.be.rejectedWith(/lead #1/);
    });
});
