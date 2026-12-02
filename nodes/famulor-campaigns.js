'use strict';

const famulor = require('../lib/famulor');
const { handleInput, envelope, pick } = require('../lib/node-utils');

module.exports = function (RED) {
    function FamulorCampaignsNode(config) {
        RED.nodes.createNode(this, config);
        this.famulorConfig = RED.nodes.getNode(config.famulor);
        const node = this;
        node.on('input', function (msg, send, done) {
            handleInput(RED, node, msg, send, done, async (opts) => {
                const payload = await famulor.listCampaigns(opts, {
                    limit: pick(msg.limit, config.limit),
                    offset: pick(msg.offset, config.offset),
                    status: pick(msg.status, config.status),
                });
                return envelope(payload);
            });
        });
    }
    RED.nodes.registerType('famulor-campaigns', FamulorCampaignsNode);
};
