// Minimal typings for the Tizen / Samsung web APIs used by the adapter (src/),
// and for the jellyfin-web NativeShell contract it implements

interface TizenDisplayInfo {
    resolutionWidth: number;
    resolutionHeight: number;
    dotsPerInchWidth: number;
    dotsPerInchHeight: number;
    physicalWidth: number;
    physicalHeight: number;
    brightness: number;
}

interface TizenApplicationControl {
    operation: string;
    uri: string | null;
}

declare const tizen: {
    ApplicationControl: new (operation: string, uri?: string | null, mime?: string | null) => TizenApplicationControl;
    application: {
        getCurrentApplication(): {
            appInfo: { version: string };
            exit(): void;
            hide?(): void;
        };
        launchAppControl(
            appControl: TizenApplicationControl,
            id?: string | null,
            onSuccess?: () => void,
            onError?: (error: Error) => void
        ): void;
    };
    systeminfo: {
        getPropertyValue(property: 'DISPLAY', onSuccess: (result: TizenDisplayInfo) => void, onError?: (error: Error) => void): void;
    };
    tvinputdevice: {
        registerKey(keyName: string): void;
        registerKeyBatch?(keyNames: string[], onSuccess?: () => void, onError?: (error: Error) => void): void;
    };
};

declare const webapis: {
    productinfo?: {
        is8KPanelSupported?: () => boolean;
        isUdPanelSupported?: () => boolean;
        getDuid?: () => string;
        getRealModel?: () => string;
        getModel?: () => string;
    };
    avinfo?: {
        isHdrTvSupport?: () => boolean;
    };
    appcommon?: {
        AppCommonScreenSaverState: { SCREEN_SAVER_OFF: number; SCREEN_SAVER_ON: number };
        setScreenSaver(state: number, onSuccess?: () => void, onError?: (error: Error) => void): void;
    };
} | undefined;

// --- jellyfin-web (12.4) -------------------------------------------------------------------------

/** Values of the jellyfin-web AppFeature enum */
type AppFeature =
    | 'castmenuhashchange' | 'chromecast' | 'clientsettings' | 'displaylanguage' | 'displaymode'
    | 'downloadmanagement' | 'exit' | 'exitmenu' | 'externallinks' | 'externalplayerintent'
    | 'filedownload' | 'fileinput' | 'fullscreenchange' | 'htmlaudioautoplay' | 'htmlvideoautoplay'
    | 'multiserver' | 'nativeblurayplayback' | 'nativedvdplayback' | 'nativeisoplayback'
    | 'physicalvolumecontrol' | 'remoteaudio' | 'remotecontrol' | 'remotevideo' | 'screensaver'
    | 'sharing' | 'subtitleappearancesettings' | 'subtitleburnsettings' | 'targetblank';

/** Options of the jellyfin-web browserDeviceProfile builder */
interface ProfileOptions {
    maxVideoWidth?: number;
    enableSsaRender?: boolean;
    supportsHdr10?: boolean;
    supportsHlg?: boolean;
    supportsDolbyVision?: boolean;
    supportsDts?: boolean;
    supportsTrueHd?: boolean;
    supportsMp2VideoAudio?: boolean;
}

interface ProfileCondition {
    Condition: string;
    Property: string;
    Value?: string | null;
    IsRequired?: boolean;
}

interface DirectPlayProfile {
    Container?: string;
    Type: string;
    VideoCodec?: string;
    AudioCodec?: string;
}

interface TranscodingProfile {
    Container?: string;
    Type: string;
    Protocol?: string;
    VideoCodec?: string;
    AudioCodec?: string;
}

interface DeviceProfile {
    DirectPlayProfiles?: DirectPlayProfile[];
    TranscodingProfiles?: TranscodingProfile[];
    CodecProfiles?: { Type: string; Codec?: string; Conditions?: ProfileCondition[] }[];
}

interface AppInfo {
    deviceId: string;
    deviceName: string;
    appName: string;
    appVersion: string;
}

interface NativeShell {
    AppHost: {
        init(): Promise<AppInfo>;
        appName(): string;
        appVersion(): string;
        deviceId(): string;
        deviceName(): string;
        exit(): void;
        getDefaultLayout(): string;
        getDeviceProfile(profileBuilder: (options: ProfileOptions) => DeviceProfile): DeviceProfile;
        screen(): { width: number; height: number } | null;
        supports(command?: string): boolean;
    };
    enableFullscreen(): void;
    disableFullscreen(): void;
    getPlugins(): string[];
    openUrl(url: string, target?: string): void;
    updateMediaSession(mediaInfo: unknown): void;
    hideMediaSession(): void;
}

/** Playback report of jellyfin-web (the fields the adapter reads) */
interface PlaybackReport {
    ItemId?: string;
    MediaSourceId?: string;
    AudioStreamIndex?: number | null;
    SubtitleStreamIndex?: number | null;
}

/** A session of the server (the fields the adapter reads) */
interface JellyfinSession {
    Id: string;
    NowPlayingItem?: { Id?: string } | null;
    PlayState?: {
        MediaSourceId?: string | null;
        AudioStreamIndex?: number | null;
        SubtitleStreamIndex?: number | null;
    } | null;
}

/** The jellyfin-apiclient instance of jellyfin-web (window.ApiClient) */
interface JellyfinApiClient {
    deviceId(): string;
    serverAddress(): string;
    getSessions(query: Record<string, string>): Promise<JellyfinSession[]>;
    getUrl(name: string, params?: Record<string, string | number>): string;
    ajax(request: { type: string; url: string }): Promise<unknown>;
    reportPlaybackStart(info: PlaybackReport, ...rest: unknown[]): Promise<unknown>;
    reportPlaybackProgress(info: PlaybackReport, ...rest: unknown[]): Promise<unknown>;
}

interface Window {
    NativeShell: NativeShell;
    ApiClient?: JellyfinApiClient;
}
