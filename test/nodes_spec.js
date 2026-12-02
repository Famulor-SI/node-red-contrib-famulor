'use strict';

require('should');
const { helper, nock, BASE, API, KEY, IDS, configNode, creds, waitForError } = require('./_common');

const configN = require('../nodes/famulor-config.js');
const assistantsN = require('../nodes/famulor-assistants.js');
const campaignsN = require('../nodes/famulor-campaigns.js');
const callsN = require('../nodes/famulor-calls.js');
const outboundN = require('../nodes/famulor-outbound-call.js');
const addLeadN = require('../nodes/famulor-add-lead.js');
const ALL = [configN, assistantsN, campaignsN, callsN, outboundN, addLeadN];

const auth = { reqheaders: { authorization: `Bearer ${KEY}` } };

function flow(type, props) {
    return [
        configNode(),
        Object.assign({ id: 'n1', type, famulor: 'cfg', wires: [['out']] }, props || {}),
        { id: 'out', type: 'helper' },
    ];
}

function nextMsg(id) {
    return new Promise((resolve) => helper.getNode(id).on('input', resolve));
}

describe('Famulor Node-RED nodes', function () {
    before(function (done) { nock.disableNetConnect(); nock.enableNetConnect(/(127\.0\.0\.1|localhost)/); helper.startServer(done); });
    after(function (done) { nock.enableNetConnect(); helper.stopServer(done); });
    afterEach(async function () {
        nock.cleanAll();
        await helper.unload();
    });

    describe('famulor-config', function () {
        it('loads with defaults and keeps the API key as credential', async function () {
            await helper.load(configN, [{ id: 'cfg', type: 'famulor-config' }], creds);
            const cfg = helper.getNode('cfg');
            cfg.baseUrl.should.equal('https://app.famulor.io/api/v1');
            cfg.timeout.should.equal(30);
            cfg.credentials.apiKey.should.equal(KEY);
            cfg.clientOptions().should.eql({ apiKey: KEY, baseUrl: 'https://app.famulor.io/api/v1', timeout: 30000 });
        });

        it('clamps the timeout to 120 s', async function () {
            await helper.load(configN, [{ id: 'cfg', type: 'famulor-config', timeout: 999 }], creds);
            helper.getNode('cfg').timeout.should.equal(120);
        });

        it('registers apiKey as a password credential', async function () {
            await helper.load(configN, [{ id: 'cfg', type: 'famulor-config' }], creds);
            const def = helper._RED.nodes.getCredentialDefinition('famulor-config');
            def.should.eql({ apiKey: { type: 'password' } });
        });
    });

    describe('famulor-assistants', function () {
        it('lists assistants with limit/offset and meta', async function () {
            const scope = nock(BASE, auth).get(`${API}/assistants`).query({ limit: 10, offset: 5 })
                .reply(200, { data: [{ id: IDS.assistant, name: 'Support' }], meta: { pagination: { total: 6 } } });
            await helper.load(ALL, flow('famulor-assistants', { limit: 10, offset: 5 }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({ payload: 'go', topic: 't' });
            const msg = await p;
            scope.isDone().should.be.true();
            msg.payload.should.eql([{ id: IDS.assistant, name: 'Support' }]);
            msg.famulor.meta.pagination.total.should.equal(6);
            msg.topic.should.equal('t');
        });

        it('msg.limit overrides the node setting and is clamped to 200', async function () {
            const scope = nock(BASE).get(`${API}/assistants`).query({ limit: 200, offset: 0 }).reply(200, { data: [] });
            await helper.load(ALL, flow('famulor-assistants', { limit: 10 }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({ limit: 1000 });
            await p;
            scope.isDone().should.be.true();
        });

        it('reports 401 to Catch nodes with statusCode and without the key', async function () {
            nock(BASE).get(`${API}/assistants`).query(true).reply(401, { error: { code: 'unauthorized', message: 'Invalid API key' } });
            await helper.load(ALL, flow('famulor-assistants'), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            const msg = { payload: 1 };
            n.receive(msg);
            const call = await e;
            const text = String(call.args[0] && call.args[0].message ? call.args[0].message : call.args[0]);
            text.should.match(/401/);
            text.should.not.containEql(KEY);
            call.args[1].statusCode.should.equal(401);
        });

        it('fails clearly when no API key is configured (no request)', async function () {
            await helper.load(ALL, flow('famulor-assistants'), {});
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({});
            const call = await e;
            String(call.args[0].message || call.args[0]).should.match(/API key is missing/);
        });

        it('fails clearly when no config node is selected', async function () {
            const f = flow('famulor-assistants');
            f[1].famulor = '';
            await helper.load(ALL, f, creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({});
            const call = await e;
            String(call.args[0].message || call.args[0]).should.match(/No Famulor config node/);
        });
    });

    describe('famulor-campaigns', function () {
        it('lists campaigns filtered by status', async function () {
            const scope = nock(BASE, auth).get(`${API}/campaigns`).query({ limit: 50, offset: 0, status: 'running' })
                .reply(200, { data: [{ id: IDS.campaign, name: 'July', status: 'running' }], meta: { pagination: { total: 1 } } });
            await helper.load(ALL, flow('famulor-campaigns', { status: 'running' }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({});
            const msg = await p;
            scope.isDone().should.be.true();
            msg.payload[0].status.should.equal('running');
        });

        it('rejects an invalid status from msg', async function () {
            await helper.load(ALL, flow('famulor-campaigns'), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({ status: 'live' });
            String((await e).args[0].message).should.match(/status must be one of/);
        });

        it('reports 403 api_access_required', async function () {
            nock(BASE).get(`${API}/campaigns`).query(true).reply(403, { error: { code: 'api_access_required', message: 'API Access required' } });
            await helper.load(ALL, flow('famulor-campaigns'), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({});
            const call = await e;
            String(call.args[0].message).should.match(/403.*API Access required/);
            call.args[1].statusCode.should.equal(403);
        });
    });

    describe('famulor-calls', function () {
        it('lists calls with filters from node config', async function () {
            const scope = nock(BASE, auth).get(`${API}/calls`).query({
                limit: 5, offset: 0, assistant_id: IDS.assistant, campaign_id: IDS.campaign, status: 'completed', direction: 'outbound',
            }).reply(200, { data: [{ id: IDS.call }], meta: { pagination: { total: 1 } } });
            await helper.load(ALL, flow('famulor-calls', {
                operation: 'list', limit: 5, assistantId: IDS.assistant, campaignId: IDS.campaign, status: 'completed', direction: 'outbound',
            }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({});
            const msg = await p;
            scope.isDone().should.be.true();
            msg.payload.should.eql([{ id: IDS.call }]);
        });

        it('gets one call by msg.payload.id', async function () {
            const scope = nock(BASE, auth).get(`${API}/calls/${IDS.call}`)
                .reply(200, { data: { id: IDS.call, status: 'completed', summary: 'ok', transcript: 'AI: Hi' } });
            await helper.load(ALL, flow('famulor-calls', { operation: 'get' }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({ payload: { id: IDS.call } });
            const msg = await p;
            scope.isDone().should.be.true();
            msg.payload.id.should.equal(IDS.call);
            msg.payload.transcript.should.equal('AI: Hi');
        });

        it('gets one call by string payload and msg.operation override', async function () {
            const scope = nock(BASE).get(`${API}/calls/${IDS.call}`).reply(200, { data: { id: IDS.call } });
            await helper.load(ALL, flow('famulor-calls', { operation: 'list' }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({ operation: 'get', payload: IDS.call });
            await p;
            scope.isDone().should.be.true();
        });

        it('gets one call by configured callId', async function () {
            const scope = nock(BASE).get(`${API}/calls/${IDS.call}`).reply(200, { data: { id: IDS.call } });
            await helper.load(ALL, flow('famulor-calls', { operation: 'get', callId: IDS.call }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({ payload: 12345 });
            await p;
            scope.isDone().should.be.true();
        });

        it('reports 404 for an unknown call', async function () {
            nock(BASE).get(`${API}/calls/${IDS.call}`).reply(404, { error: { code: 'not_found', message: 'Call not found' } });
            await helper.load(ALL, flow('famulor-calls', { operation: 'get' }), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({ call_id: IDS.call });
            const call = await e;
            String(call.args[0].message).should.match(/404/);
            call.args[1].statusCode.should.equal(404);
        });

        it('rejects a non-UUID call id without a request', async function () {
            await helper.load(ALL, flow('famulor-calls', { operation: 'get' }), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({ payload: '../assistants' });
            String((await e).args[0].message).should.match(/call_id must be a UUID/);
        });

        it('rejects an unknown operation', async function () {
            await helper.load(ALL, flow('famulor-calls'), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({ operation: 'delete' });
            String((await e).args[0].message).should.match(/operation must be/);
        });

        it('reports 429 rate limits', async function () {
            nock(BASE).get(`${API}/calls`).query(true).reply(429, { error: { code: 'rate_limited', message: 'Too many requests' } });
            await helper.load(ALL, flow('famulor-calls'), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({});
            String((await e).args[0].message).should.match(/rate limit/);
        });
    });

    describe('famulor-outbound-call', function () {
        it('does NOT call the API when not armed', async function () {
            const scope = nock(BASE).post(`${API}/calls`).reply(201, { data: {} });
            await helper.load(ALL, flow('famulor-outbound-call', { assistantId: IDS.assistant, toNumber: '+4915123456789', confirm: false }), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({});
            String((await e).args[0].message).should.match(/not armed/);
            scope.isDone().should.be.false();
        });

        it('starts a call with body from msg.payload', async function () {
            let body;
            const scope = nock(BASE, auth).post(`${API}/calls`, (b) => { body = b; return true; })
                .reply(201, { data: { id: IDS.call, status: 'queued', to_number: '+4915123456789' } });
            await helper.load(ALL, flow('famulor-outbound-call', { confirm: true }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({
                payload: {
                    assistant_id: IDS.assistant,
                    to_number: '+49 151 23456789',
                    phone_number_id: IDS.phone,
                    variables: { customer_name: 'Max', skip_me: '' },
                    lead: { name: 'Jane Doe', company: 'Acme' },
                },
            });
            const msg = await p;
            scope.isDone().should.be.true();
            body.should.eql({
                assistant_id: IDS.assistant,
                to_number: '+4915123456789',
                phone_number_id: IDS.phone,
                lead: { name: 'Jane Doe', company: 'Acme' },
                variables: { customer_name: 'Max' },
            });
            msg.payload.status.should.equal('queued');
        });

        it('uses node settings incl. JSON variables and a string payload as number', async function () {
            let body;
            nock(BASE).post(`${API}/calls`, (b) => { body = b; return true; }).reply(201, { data: { id: IDS.call, status: 'queued' } });
            await helper.load(ALL, flow('famulor-outbound-call', {
                confirm: true, assistantId: IDS.assistant, variables: '{"plan":"pro"}', lead: '',
            }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({ payload: '004915123456789' });
            await p;
            body.should.eql({ assistant_id: IDS.assistant, to_number: '+4915123456789', variables: { plan: 'pro' } });
        });

        it('validates number, assistant and variables before calling', async function () {
            const scope = nock(BASE).post(`${API}/calls`).reply(201, { data: {} });
            await helper.load(ALL, flow('famulor-outbound-call', { confirm: true }), creds);
            const n = helper.getNode('n1');
            let e = waitForError(n);
            n.receive({ payload: { assistant_id: IDS.assistant, to_number: '0151' } });
            String((await e).args[0].message).should.match(/to_number must be in E\.164/);
            e = waitForError(n);
            n.receive({ payload: { assistant_id: 'x', to_number: '+4915123456789' } });
            String((await e).args[0].message).should.match(/assistant_id must be a UUID/);
            e = waitForError(n);
            n.receive({ payload: { assistant_id: IDS.assistant, to_number: '+4915123456789', variables: { Bad: 1 } } });
            String((await e).args[0].message).should.match(/Variable key/);
            scope.isDone().should.be.false();
        });

        it('reports 422 with the server message', async function () {
            nock(BASE).post(`${API}/calls`).reply(422, { error: { code: 'assistant_inactive', message: 'Assistant is not active' } });
            await helper.load(ALL, flow('famulor-outbound-call', { confirm: true, assistantId: IDS.assistant, toNumber: '+4915123456789' }), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({});
            const call = await e;
            String(call.args[0].message).should.match(/422.*Assistant is not active/);
            call.args[1].statusCode.should.equal(422);
        });

        it('reports 403 destination_forbidden', async function () {
            nock(BASE).post(`${API}/calls`).reply(403, { error: { code: 'destination_forbidden', message: 'Destination not allowed' } });
            await helper.load(ALL, flow('famulor-outbound-call', { confirm: true, assistantId: IDS.assistant, toNumber: '+4915123456789' }), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({});
            String((await e).args[0].message).should.match(/403.*Destination not allowed/);
        });
    });

    describe('famulor-add-lead', function () {
        it('adds a single lead from msg.payload', async function () {
            let body;
            const scope = nock(BASE, auth).post(`${API}/campaigns/${IDS.campaign}/leads`, (b) => { body = b; return true; })
                .reply(201, { data: { id: 'le1', campaign_id: IDS.campaign, phone: '+4915123456789', status: 'pending' } });
            await helper.load(ALL, flow('famulor-add-lead', { campaignId: IDS.campaign }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({
                payload: { phone: '+4915123456789', name: 'Jane Doe', email: 'jane@example.com', custom_fields: { company: 'Acme' } },
            });
            const msg = await p;
            scope.isDone().should.be.true();
            body.should.eql({ phone: '+4915123456789', name: 'Jane Doe', email: 'jane@example.com', custom_fields: { company: 'Acme' } });
            msg.payload.status.should.equal('pending');
        });

        it('uses msg.campaign_id and node defaults for missing fields', async function () {
            let body;
            nock(BASE).post(`${API}/campaigns/${IDS.campaign}/leads`, (b) => { body = b; return true; }).reply(201, { data: { id: 'le1' } });
            await helper.load(ALL, flow('famulor-add-lead', { leadName: 'Default', customFields: '{"source":"node-red"}' }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({ campaign_id: IDS.campaign, payload: '+4915123456789' });
            await p;
            body.should.eql({ phone: '+4915123456789', name: 'Default', custom_fields: { source: 'node-red' } });
        });

        it('bulk-imports an array and exposes meta', async function () {
            let body;
            nock(BASE).post(`${API}/campaigns/${IDS.campaign}/leads`, (b) => { body = b; return true; })
                .reply(201, { data: [{ id: 'l1' }, { id: 'l2' }], meta: { created: 2, dnc_flagged: 0, invalid: [] } });
            await helper.load(ALL, flow('famulor-add-lead', { campaignId: IDS.campaign }), creds);
            const p = nextMsg('out');
            helper.getNode('n1').receive({ payload: [{ phone: '+4915123456789', name: 'A' }, { phone: '+14155551234' }] });
            const msg = await p;
            body.should.eql([{ phone: '+4915123456789', name: 'A' }, { phone: '+14155551234' }]);
            msg.payload.length.should.equal(2);
            msg.famulor.meta.created.should.equal(2);
        });

        it('requires a campaign UUID (no request)', async function () {
            await helper.load(ALL, flow('famulor-add-lead'), creds);
            const n = helper.getNode('n1');
            const e = waitForError(n);
            n.receive({ payload: { phone: '+4915123456789' } });
            String((await e).args[0].message).should.match(/campaign_id must be a UUID/);
        });

        it('validates the phone and custom_fields', async function () {
            await helper.load(ALL, flow('famulor-add-lead', { campaignId: IDS.campaign }), creds);
            const n = helper.getNode('n1');
            let e = waitForError(n);
            n.receive({ payload: { phone: 'abc' } });
            String((await e).args[0].message).should.match(/phone must be in E\.164/);
            e = waitForError(n);
            n.receive({ payload: { phone: '+4915123456789', custom_fields: '[1,2]' } });
            String((await e).args[0].message).should.match(/custom_fields must be an object/);
        });

        it('reports 409 conflicts and 404 unknown campaigns', async function () {
            nock(BASE).post(`${API}/campaigns/${IDS.campaign}/leads`).reply(409, { error: { code: 'conflict', message: 'Email already exists' } });
            await helper.load(ALL, flow('famulor-add-lead', { campaignId: IDS.campaign }), creds);
            const n = helper.getNode('n1');
            let e = waitForError(n);
            n.receive({ payload: { phone: '+4915123456789', email: 'a@b.de' } });
            String((await e).args[0].message).should.match(/409.*Email already exists/);
            nock(BASE).post(`${API}/campaigns/${IDS.campaign}/leads`).reply(404, { error: { code: 'not_found', message: 'Campaign not found' } });
            e = waitForError(n);
            n.receive({ payload: { phone: '+4915123456789' } });
            const call = await e;
            String(call.args[0].message).should.match(/404/);
            call.args[1].statusCode.should.equal(404);
        });
    });
});
