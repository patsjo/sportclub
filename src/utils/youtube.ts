/** "90", "90s" or "1h2m3s" in seconds */
const startSeconds = (time: string | null): number => {
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time ?? '');
  return parts ? Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0) : 0;
};

/**
 * The address that embeds a video, from any link to it in YouTube (the address field, the share button, a short, a live
 * broadcast), undefined for everything else. The address without cookies until the video is played.
 */
export const youtubeEmbedUrl = (link?: string | null): string | undefined => {
  let url: URL;
  try {
    url = new URL(link?.trim() ?? '');
  } catch {
    return undefined;
  }
  if (!/^https?:$/.test(url.protocol)) return undefined;
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const id =
    host === 'youtu.be'
      ? url.pathname.split('/')[1]
      : host === 'youtube.com' || host === 'youtube-nocookie.com'
        ? url.pathname === '/watch'
          ? url.searchParams.get('v')
          : /^\/(?:embed|shorts|live|v)\/([^/]+)/.exec(url.pathname)?.[1]
        : undefined;
  if (!id || !/^[\w-]{11}$/.test(id)) return undefined;
  const start = startSeconds(url.searchParams.get('t') ?? url.searchParams.get('start'));
  return `https://www.youtube-nocookie.com/embed/${id}${start > 0 ? `?start=${start}` : ''}`;
};
