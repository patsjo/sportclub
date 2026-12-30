import { describe, expect, it } from 'vitest';
import { youtubeEmbedUrl } from './youtube';

const embed = 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ';

describe('youtubeEmbedUrl', () => {
  it.each([
    'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    'https://m.youtube.com/watch?app=desktop&v=aqz-KE-bpKQ&list=PL1',
    ' https://youtu.be/aqz-KE-bpKQ?si=abc ',
    'https://www.youtube.com/shorts/aqz-KE-bpKQ',
    'https://youtube.com/live/aqz-KE-bpKQ?feature=share',
    embed
  ])('embeds %s', link => expect(youtubeEmbedUrl(link)).toBe(embed));

  it.each([
    ['t=90', 90],
    ['t=1h2m3s', 3723],
    ['t=2m', 120],
    ['start=15', 15]
  ])('starts at %s', (time, seconds) =>
    expect(youtubeEmbedUrl(`https://youtu.be/aqz-KE-bpKQ?${time}`)).toBe(`${embed}?start=${seconds}`)
  );

  it.each([
    undefined,
    '',
    'aqz-KE-bpKQ',
    'https://www.youtube.com/@orienteering',
    'https://www.youtube.com/watch?v=short',
    'https://youtube.com.example.se/watch?v=aqz-KE-bpKQ',
    'https://example.se/watch?v=aqz-KE-bpKQ',
    'javascript://youtu.be/aqz-KE-bpKQ'
  ])('does not embed %s', link => expect(youtubeEmbedUrl(link)).toBeUndefined());
});
