'use strict';

var dgram = require('dgram');

var DISCOVERY_PORT = 7359;
var DISCOVERY_ADDRESS = '255.255.255.255';
var DISCOVERY_MESSAGE = 'Who is JellyfinServer?';
var DEFAULT_TIMEOUT = 1000;

var MESSAGE_PORT = 'JELLYFIN_DISCOVERY';

var pending = 0;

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
        socket.setBroadcast(true);
        socket.send(DISCOVERY_MESSAGE, 0, DISCOVERY_MESSAGE.length, DISCOVERY_PORT, DISCOVERY_ADDRESS);

        timer = setTimeout(finish, timeoutMs);
    });

    socket.bind();
}

function getRequestData() {
    var data = {};
    var request = tizen.application.getCurrentApplication().getRequestedAppControl();

    if (request) {
        var items = request.appControl.data;

        for (var i = 0; i < items.length; i++) {
            data[items[i].key] = items[i].value[0];
        }
    }

    return data;
}

function sendServers(appId, servers) {
    try {
        var port = tizen.messageport.requestRemoteMessagePort(appId, MESSAGE_PORT);
        port.sendMessage([{ key: 'servers', value: JSON.stringify(servers) }]);
    } catch (e) {
        console.log('Failed to send discovered servers', e.message);
    }
}

function exitWhenIdle() {
    if (!pending) {
        tizen.application.getCurrentApplication().exit();
    }
}

module.exports.onStart = function () {
    console.log('Discovery service started');
};

module.exports.onRequest = function () {
    var data = getRequestData();

    if (!data.appId) {
        exitWhenIdle();
        return;
    }

    pending++;

    discover(parseInt(data.timeout, 10) || DEFAULT_TIMEOUT, function (servers) {
        sendServers(data.appId, servers);
        pending--;
        exitWhenIdle();
    });
};

module.exports.onExit = function () {
    console.log('Discovery service exited');
};
