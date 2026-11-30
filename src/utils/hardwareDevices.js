export const CONFERENCE_KEYWORDS = [
  'poly',
  'logitech',
  'rally',
  'meetup',
  'yealink',
  'jabra',
  'panacast',
  'owl',
  'neat',
  'cisco',
  'brio',
  'speakerphone',
  'conference',
];

export const AVOID_AUDIO_KEYWORDS = [
  'hdmi',
  'nvidia',
  'amd high definition',
  'intel(r) display',
  'display audio',
  'tv',
  'monitor',
];

export function pickBestHardwareDevice(devices, preferredLabel, kind = 'audio') {
  if (!Array.isArray(devices) || devices.length === 0) return null;
  const labelOf = (d) => String(d?.name || d?.label || '').trim();

  if (preferredLabel) {
    const exact = devices.find(
      (d) => labelOf(d).toLowerCase() === preferredLabel.toLowerCase()
    );
    if (exact) return exact;
  }

  const confMatch = devices.find((d) => {
    const lower = labelOf(d).toLowerCase();
    return CONFERENCE_KEYWORDS.some((kw) => lower.includes(kw));
  });
  if (confMatch) return confMatch;

  if (kind === 'audio') {
    const nonHdmi = devices.find((d) => {
      const lower = labelOf(d).toLowerCase();
      return lower && !AVOID_AUDIO_KEYWORDS.some((kw) => lower.includes(kw));
    });
    if (nonHdmi) return nonHdmi;
  }

  return devices[0];
}

export function formatDuration(totalSeconds) {
  const secs = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatMeetingIdDisplay(raw) {
  const digits = raw.replace(/\D/g, '').slice(0, 12);
  return digits.replace(/(\d{3})(?=\d)/g, '$1 ');
}

export function cleanIpcErrorMessage(err) {
  const raw = String(err?.message || err || 'Unknown error');
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim();
}

export function getEmoji(typeString) {
  if (!typeString) return '👍';
  const normalized = typeString.toString().toLowerCase();
  if (normalized.includes('heart')) return '❤️';
  if (normalized.includes('laugh')) return '😂';
  if (normalized.includes('applause') || normalized.includes('clap')) return '👏';
  if (normalized.includes('surprised') || normalized.includes('wow')) return '😮';
  return '👍';
}

export function getInitials(name) {
  if (!name) return 'EM';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export function getRawId(identifier) {
  if (!identifier) return 'unknown';
  if (identifier.microsoftTeamsUser) return identifier.microsoftTeamsUser.userId || 'user';
  if (identifier.communicationUser)
    return identifier.communicationUser.communicationUserId || 'user';
  if (identifier.phoneNumber) return identifier.phoneNumber.phoneNumber || 'phone';
  return identifier.id || 'unknown';
}

export function namesMatch(a, b) {
  const ca = String(a || '').trim().toLowerCase();
  const cb = String(b || '').trim().toLowerCase();
  if (!ca || !cb) return false;
  return ca === cb || ca.includes(cb) || cb.includes(ca);
}
