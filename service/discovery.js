'use strict';

var dgram = require('dgram');

var DISCOVERY_PORT = 7359;
var DISCOVERY_ADDRESS = '255.255.255.255';
var DISCOVERY_MESSAGE = 'Who is JellyfinServer?';

function parseServer(message) {
    try {
        var server = JSON.parse(message.toString('utf8'));

        if (server && typeof server.Id === 'string' && typeof server.Address === 'string') {
            return server;
        }
    } catch (e) {
        console.log('Ignoring discovery response', e.message);
    }

    return null;
}

function discover(timeoutMs, callback) {
    var servers = {};
    var socket = dgram.createSocket('udp4');
    var timer;
    var finished = false;

    function finish() {
        if (finished) {
            return;
        }

        finished = true;
        clearTimeout(timer);

        try {
            socket.close();
        } catch (e) {
            console.log('Failed to close discovery socket', e.message);
        }

        callback(Object.keys(servers).map(function (id) {
            return servers[id];
        }));
    }

    socket.on('error', function (e) {
        console.log('Discovery failed', e.message);
        finish();
    });

    socket.on('message', function (message) {
        var server = parseServer(message);

        if (server) {
            servers[server.Id] = server;
        }
    });

    socket.on('listening', function () {
        var message = new Buffer(DISCOVERY_MESSAGE);

        socket.setBroadcast(true);
        socket.send(message, 0, message.length, DISCOVERY_PORT, DISCOVERY_ADDRESS);

        timer = setTimeout(finish, timeoutMs);
    });

    socket.bind();
}

module.exports.discover = discover;
