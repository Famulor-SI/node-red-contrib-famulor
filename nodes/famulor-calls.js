'use strict';

const famulor = require('../lib/famulor');
const { handleInput, envelope, pick, payloadObject } = require('../lib/node-utils');

module.exports = function (RED) {
    function FamulorCallsNode(config) {
        RED.nodes.createNode(this, config);
        this.famulorConfig = RED.nodes.getNode(config.famulor);
        const node = this;
        node.on('input', function (msg, send, done) {
            handleInput(RED, node, msg, send, done, async (opts) => {
                const mode = pick(msg.operation, config.operation) || 'list';
                if (mode === 'get') {
                    const p = payloadObject(msg);
                    const id = pick(
                        msg.call_id,
                        p.call_id,
                        p.id,
                        typeof msg.payload === 'string' ? msg.payload : undefined,
                        config.callId
                    );
                    return envelope(await famulor.getCall(opts, id), 'ok');
                }
                if (mode !== 'list') throw new famulor.FamulorError('operation must be "list" or "get".');
                const payload = await famulor.listCalls(opts, {
                    limit: pick(msg.limit, config.limit),
                    offset: pick(msg.offset, config.offset),
                    assistant_id: pick(msg.assistant_id, config.assistantId),
                    campaign_id: pick(msg.campaign_id, config.campaignId),
                    status: pick(msg.status, config.status),
                    direction: pick(msg.direction, config.direction),
                });
                return envelope(payload);
            });
        });
    }
    RED.nodes.registerType('famulor-calls', FamulorCallsNode);
};
