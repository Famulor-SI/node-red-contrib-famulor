'use strict';

const { DEFAULT_BASE_URL } = require('../lib/famulor');

module.exports = function (RED) {
    function FamulorConfigNode(config) {
        RED.nodes.createNode(this, config);
        this.name = config.name;
        this.baseUrl = (config.baseUrl || DEFAULT_BASE_URL).trim();
        const t = parseInt(config.timeout, 10);
        this.timeout = Number.isNaN(t) || t < 1 ? 30 : Math.min(t, 120);
        const node = this;
        this.clientOptions = function () {
            const apiKey = (node.credentials && node.credentials.apiKey) || '';
            return { apiKey, baseUrl: node.baseUrl, timeout: node.timeout * 1000 };
        };
    }

    RED.nodes.registerType('famulor-config', FamulorConfigNode, {
        credentials: {
            apiKey: { type: 'password' },
        },
    });
};
