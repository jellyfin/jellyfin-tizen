// Playback profile

// Render PGS/VobSub on the TV (libbitsub) instead of burning them in on the server, which
// transcodes the whole video. Only a default: the subtitle settings can still turn it off.
function applyProfileDefaults(): void {
    if (readStorage('subtitlerenderpgs') === null) {
        writeStorage('subtitlerenderpgs', 'true');
    }
}

// Prefer fMP4-HLS for transcoding (keeps AV1/HEVC in copy), as a per user default:
// Settings > Playback > "Prefer fMP4-HLS Media Container" can still turn it off
function preferFmp4Hls(): void {
    try {
        const credentials = JSON.parse(localStorage.getItem('jellyfin_credentials') ?? '{}') as { Servers?: { UserId?: string }[] };

        for (const server of credentials.Servers ?? []) {
            const key = `${server.UserId}-preferFmp4HlsContainer`;
            if (server.UserId && localStorage.getItem(key) === null) {
                localStorage.setItem(key, 'true');
            }
        }
    } catch (error) {
        console.warn('Cannot read the credentials', error);
    }
}

// Widest video the TV can direct play: the panel resolution (DCI 4K included on a UHD panel), or
// Full HD when the Tizen settings limit the videos to 1080p
function getMaxVideoWidth(): number | undefined {
    const width = systeminfo?.resolutionWidth ?? 1920 * getPanelScale();
    if (isVideoLimitedTo1080p()) return Math.min(width, FULL_HD_WIDTH);
    if (width >= 7680) return undefined; // 8K panel: no limit
    return width >= 3840 ? 4096 : width;
}

// HEVC Main10 is decoded by UHD Samsung TVs, but canPlayType does not always report it:
// without it, 10-bit/HDR HEVC would be transcoded for nothing
function fixHevcProfile(profile: DeviceProfile): void {
    if (getPanelScale() < 2) return;

    const video = document.createElement('video');
    if (video.canPlayType('video/mp4; codecs="hvc1.2.4.L153"').replace(/no/, '')) return;

    for (const codecProfile of profile.CodecProfiles ?? []) {
        if (codecProfile.Type !== 'Video' || codecProfile.Codec !== 'hevc') continue;

        for (const condition of codecProfile.Conditions ?? []) {
            // Value may be missing in a profile: only a list of profiles is completed
            if (condition.Property === 'VideoProfile' && typeof condition.Value === 'string' && !condition.Value.includes('main 10')) {
                console.log('Forcing HEVC Main10 support');
                condition.Value = 'main|main 10';
            }

            // Only raise it: never lower a level the TV reports
            if (condition.Property === 'VideoLevel' && typeof condition.Value === 'string' && Number(condition.Value) < 153) {
                condition.Value = '153';
            }
        }
    }
}

function splitList(list: string | undefined): string[] {
    return (list ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
}

function removeFromList(list: string | undefined, removed: string[]): string {
    return splitList(list).filter((item) => !removed.includes(item)).join(',');
}

// 2025 and later TVs (Tizen 9+) no longer decode WMV, VC-1 and WMA (Samsung media specifications),
// but jellyfin-web still declares them for every Tizen TV: they would fail in direct play
const DROPPED_VIDEO_CODECS = ['vc1', 'wmv1', 'wmv2', 'wmv3'];
const DROPPED_AUDIO_CODECS = ['wma', 'wmav1', 'wmav2', 'wmapro', 'wmalossless'];
const DROPPED_CONTAINERS = ['asf', 'wmv', 'wma'];

function removeWindowsMedia(profile: DeviceProfile): void {
    if (TIZEN_VERSION < 9) return;

    profile.DirectPlayProfiles = (profile.DirectPlayProfiles ?? []).filter((directPlay) => {
        const containers = splitList(directPlay.Container).filter((container) => !DROPPED_CONTAINERS.includes(container));
        // An empty container list would mean "any container": drop the profile instead
        if (!containers.length) return false;
        directPlay.Container = containers.join(',');

        if (directPlay.VideoCodec) {
            directPlay.VideoCodec = removeFromList(directPlay.VideoCodec, DROPPED_VIDEO_CODECS);
            if (!directPlay.VideoCodec) return false;
        }

        if (directPlay.AudioCodec) {
            directPlay.AudioCodec = removeFromList(directPlay.AudioCodec, DROPPED_AUDIO_CODECS);
            if (!directPlay.AudioCodec) return false;
        }

        return true;
    });
}

// HEVC disabled in the Tizen settings: the server converts it to H.264 (or another codec of the
// transcoding profiles). A direct play profile without codec list (any video) is left as it is.
const HEVC_CODECS = ['hevc', 'h265'];

function removeHevc(profile: DeviceProfile): void {
    profile.DirectPlayProfiles = (profile.DirectPlayProfiles ?? []).filter((directPlay) => {
        if (!directPlay.VideoCodec) return true;
        directPlay.VideoCodec = removeFromList(directPlay.VideoCodec, HEVC_CODECS);
        // An empty list would mean "any video": drop the profile instead
        return !!directPlay.VideoCodec;
    });

    for (const transcoding of profile.TranscodingProfiles ?? []) {
        if (transcoding.Type === 'Video' && transcoding.VideoCodec) {
            // An empty list would let the server choose any video: H.264 always plays
            transcoding.VideoCodec = removeFromList(transcoding.VideoCodec, HEVC_CODECS) || 'h264';
        }
    }

    if (profile.CodecProfiles) {
        profile.CodecProfiles = profile.CodecProfiles.filter((codecProfile) => !HEVC_CODECS.includes((codecProfile.Codec ?? '').toLowerCase()));
    }
}

// HLS goes through the Samsung player, which is not known to play Opus in HLS segments:
// let the server encode the audio to AAC/AC3 instead
function removeOpusFromHls(profile: DeviceProfile): void {
    for (const directPlay of profile.DirectPlayProfiles ?? []) {
        if (directPlay.Container === 'hls' && directPlay.AudioCodec) {
            directPlay.AudioCodec = removeFromList(directPlay.AudioCodec, ['opus']);
        }
    }

    for (const transcoding of profile.TranscodingProfiles ?? []) {
        if (transcoding.Protocol === 'hls' && transcoding.Type === 'Video' && transcoding.AudioCodec) {
            // An empty list would let the server choose any audio: AAC always plays in HLS
            transcoding.AudioCodec = removeFromList(transcoding.AudioCodec, ['opus']) || 'aac';
        }
    }

    // A direct play HLS profile left without audio codec would accept any audio
    profile.DirectPlayProfiles = profile.DirectPlayProfiles?.filter((directPlay) => directPlay.Container !== 'hls' || !!directPlay.AudioCodec);
}
