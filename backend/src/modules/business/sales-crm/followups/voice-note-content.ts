/**
 * Server-side audio recognition for follow-up voice notes. The stored type is derived from the bytes (container
 * signature plus a codec/doctype marker), never from the browser's filename or MIME. This proves the file is a
 * WebM/Ogg/MP4/MP3 container; it does not decode the audio.
 */
export type VoiceNoteType = { mimeType: 'audio/webm' | 'audio/ogg' | 'audio/mp4' | 'audio/mpeg'; extension: 'webm' | 'ogg' | 'm4a' | 'mp3' };

export function sniffVoiceNote(buffer: Buffer): VoiceNoteType | null {
  if (!buffer || buffer.length < 16) return null;
  const head = buffer.toString('latin1', 0, Math.min(buffer.length, 64));
  // EBML header with the "webm" DocType (a Matroska .mkv shares the EBML magic but says "matroska").
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3 && head.includes('webm')) return { mimeType: 'audio/webm', extension: 'webm' };
  // Ogg page whose first packet is an Opus or Vorbis identification header.
  if (head.startsWith('OggS') && (head.includes('OpusHead') || head.includes('\u0001vorbis'))) return { mimeType: 'audio/ogg', extension: 'ogg' };
  // ISO base media file (audio-in-MP4 / M4A).
  if (head.slice(4, 8) === 'ftyp') return { mimeType: 'audio/mp4', extension: 'm4a' };
  // ID3-tagged MP3, or a bare MPEG audio frame (sync + valid layer bits).
  if (head.startsWith('ID3') || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0 && (buffer[1] & 0x06) !== 0)) return { mimeType: 'audio/mpeg', extension: 'mp3' };
  return null;
}
