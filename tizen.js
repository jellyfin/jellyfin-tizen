(function () {
    'use strict';

    console.log('Tizen adapter');

    // Similar to jellyfin-web
    function generateDeviceId() {
        return btoa([navigator.userAgent, new Date().getTime()].join('|')).replace(/=/g, '1');
    }

    function getDeviceId() {
        // Use variable '_deviceId2' to mimic jellyfin-web

        var deviceId = localStorage.getItem('_deviceId2');

        if (!deviceId) {
            deviceId = generateDeviceId();
            localStorage.setItem('_deviceId2', deviceId);
        }

        return deviceId;
    }

    var AppInfo = {
        deviceId: getDeviceId(),
        deviceName: 'Samsung Smart TV',
        appName: 'Jellyfin for Tizen',
        appVersion: tizen.application.getCurrentApplication().appInfo.version
    };

    // List of supported features
    var SupportedFeatures = [
        'exit',
        'exitmenu',
        'externallinkdisplay',
        'htmlaudioautoplay',
        'htmlvideoautoplay',
        'physicalvolumecontrol',
        'displaylanguage',
        'otherapppromotions',
        'targetblank',
        'screensaver',
        'multiserver',
        'subtitleappearancesettings',
        'subtitleburnsettings'
    ];

    var systeminfo;

    function getSystemInfo() {
        if (systeminfo) {
            return Promise.resolve(systeminfo);
        }

        return new Promise(function (resolve) {
            tizen.systeminfo.getPropertyValue('DISPLAY', function (result) {
                var devicePixelRatio = 1;

                if (typeof webapis.productinfo.is8KPanelSupported === 'function' && webapis.productinfo.is8KPanelSupported()){
                    console.log("8K UHD is supported");
                    devicePixelRatio = 4;
                } else if (typeof webapis.productinfo.isUdPanelSupported === 'function' && webapis.productinfo.isUdPanelSupported()){
                    console.log("4K UHD is supported");
                    devicePixelRatio = 2;
                } else {
                    console.log("UHD is not supported");
                }

                systeminfo = Object.assign({}, result, {
                    resolutionWidth: Math.floor(result.resolutionWidth * devicePixelRatio),
                    resolutionHeight: Math.floor(result.resolutionHeight * devicePixelRatio)
                });

                resolve(systeminfo)
            });
        });
    }

    function postMessage() {
        console.log.apply(console, arguments);
    }

    var DiscoveryPort = 'JELLYFIN_DISCOVERY';
    var DiscoveryOperation = 'http://tizen.org/appcontrol/operation/service';
    // Time given to the service to start, on top of the scan itself
    var DiscoveryStartTimeout = 10000;
    // How long the scan started with the application listens for answers, the same as the web client asks for
    var StartupScanTimeout = 1000;

    var discovery;

    function getTizenVersion() {
        return parseFloat(tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version'));
    }

    // Launching a service on a TV that cannot run one breaks the application.
    // Tizen 3 needs a partner certificate for services.
    // The web.service capability is no use here, a Tizen 8 TV that runs the service reports it as false.
    function isDiscoverySupported() {
        try {
            return !!tizen.messageport
                && getTizenVersion() > 3;
        } catch (e) {
            return false;
        }
    }

    function parseServers(data) {
        try {
            for (var i = 0; i < data.length; i++) {
                if (data[i].key === 'servers') {
                    return JSON.parse(data[i].value);
                }
            }
        } catch (e) {
            console.error('Failed to read discovered servers', e.message);
        }

        return [];
    }

    function launchDiscoveryService(timeoutMs, onError) {
        var appInfo = tizen.application.getCurrentApplication().appInfo;

        tizen.application.launchAppControl(
            new tizen.ApplicationControl(DiscoveryOperation, null, null, null, [
                new tizen.ApplicationControlData('appId', [appInfo.id]),
                new tizen.ApplicationControlData('timeout', [String(timeoutMs)])
            ]),
            appInfo.packageId + '.Discovery',
            null,
            onError
        );
    }

    function findServers(timeoutMs) {
        if (discovery) {
            return discovery;
        }

        if (!isDiscoverySupported()) {
            return Promise.resolve([]);
        }

        var scan = new Promise(function (resolve) {
            var port;
            var listener;
            var timer;
            var finished = false;

            function finish(servers) {
                if (finished) {
                    return;
                }

                finished = true;
                clearTimeout(timer);

                if (listener !== undefined) {
                    port.removeMessagePortListener(listener);
                }

                resolve(servers);
            }

            function fail(e) {
                console.error('Failed to launch discovery service', e.message);
                finish([]);
            }

            try {
                port = tizen.messageport.requestLocalMessagePort(DiscoveryPort);
                listener = port.addMessagePortListener(function (data) {
                    finish(parseServers(data));
                });

                launchDiscoveryService(timeoutMs, fail);

                timer = setTimeout(function () {
                    console.warn('Discovery service did not answer');
                    finish([]);
                }, timeoutMs + DiscoveryStartTimeout);
            } catch (e) {
                fail(e);
            }
        });

        discovery = scan;
        scan.then(function () {
            discovery = null;
        });

        return scan;
    }

    // The web client holds its first screen back until its first scan is over.
    // Starting that scan here lets it run while the web client is still loading.
    var startupScan = findServers(StartupScanTimeout);

    window.NativeShell = {
        AppHost: {
            init: function () {
                postMessage('AppHost.init', AppInfo);
                return getSystemInfo().then(function () {
                    return Promise.resolve(AppInfo);
                });
            },

            appName: function () {
                postMessage('AppHost.appName', AppInfo.appName);
                return AppInfo.appName;
            },

            appVersion: function () {
                postMessage('AppHost.appVersion', AppInfo.appVersion);
                return AppInfo.appVersion;
            },

            deviceId: function () {
                postMessage('AppHost.deviceId', AppInfo.deviceId);
                return AppInfo.deviceId;
            },

            deviceName: function () {
                postMessage('AppHost.deviceName', AppInfo.deviceName);
                return AppInfo.deviceName;
            },

            exit: function () {
                postMessage('AppHost.exit');
                tizen.application.getCurrentApplication().exit();
            },

            getDefaultLayout: function () {
                postMessage('AppHost.getDefaultLayout', 'tv');
                return 'tv';
            },

            getDeviceProfile: function (profileBuilder) {
                postMessage('AppHost.getDeviceProfile');
                return profileBuilder({ enableMkvProgressive: false, enableSsaRender: true });
            },

            getSyncProfile: function (profileBuilder) {
                postMessage('AppHost.getSyncProfile');
                return profileBuilder({ enableMkvProgressive: false });
            },

            screen: function () {
                return systeminfo ? {
                    width: systeminfo.resolutionWidth,
                    height: systeminfo.resolutionHeight
                } : null;
            },

            supports: function (command) {
                var isSupported = command && SupportedFeatures.indexOf(command.toLowerCase()) != -1;
                postMessage('AppHost.supports', {
                    command: command,
                    isSupported: isSupported
                });
                return isSupported;
            }
        },

        downloadFile: function (url) {
            postMessage('downloadFile', { url: url });
        },

        enableFullscreen: function () {
            postMessage('enableFullscreen');
        },

        disableFullscreen: function () {
            postMessage('disableFullscreen');
        },

        findServers: function (timeoutMs) {
            postMessage('findServers', { timeoutMs: timeoutMs });

            var scan = startupScan || findServers(timeoutMs);
            startupScan = null;

            return scan;
        },

        getPlugins: function () {
            postMessage('getPlugins');
            return [];
        },

        openUrl: function (url, target) {
            postMessage('openUrl', {
                url: url,
                target: target
            });
        },

        updateMediaSession: function (mediaInfo) {
            postMessage('updateMediaSession', { mediaInfo: mediaInfo });
        },

        hideMediaSession: function () {
            postMessage('hideMediaSession');
        }
    };

    window.addEventListener('load', function () {
        tizen.tvinputdevice.registerKey('MediaPlay');
        tizen.tvinputdevice.registerKey('MediaPause');
        tizen.tvinputdevice.registerKey('MediaStop');
        tizen.tvinputdevice.registerKey('MediaTrackPrevious');
        tizen.tvinputdevice.registerKey('MediaTrackNext');
        tizen.tvinputdevice.registerKey('MediaRewind');
        tizen.tvinputdevice.registerKey('MediaFastForward');
    });

    function updateKeys() {
        if (location.hash.indexOf('/queue') !== -1 || location.hash.indexOf('/video') !== -1) {
            // Disable on-screen playback control, if available on the page
            tizen.tvinputdevice.registerKey('MediaPlayPause');
        } else {
            tizen.tvinputdevice.unregisterKey('MediaPlayPause');
        }
    }

    window.addEventListener('viewshow', updateKeys);
})();
