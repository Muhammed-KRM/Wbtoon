import { beforeEach, describe, expect, it } from 'vitest';
import { buildStableSelectorForElement, detectChapterLinks } from '../src';

describe('Chapter link detector & element picker', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <nav>
        <a href="/comics/crazy-demon/chapter-999">Nav Latest Link</a>
      </nav>
      <ul id="chapters">
        <li><a href="/comics/crazy-demon/chapter-10">Chapter 10</a></li>
        <li><a href="/comics/crazy-demon/chapter-2">Chapter 2</a></li>
        <li><a href="/comics/crazy-demon/chapter-2.5">Chapter 2.5 Bonus</a></li>
        <li><a href="/comics/crazy-demon/chapter-1">Chapter 1</a></li>
        <li><a href="/comics/crazy-demon/chapter-1">Chapter 1 Duplicate</a></li>
        <li><a href="https://discord.gg/abc">Discord</a></li>
      </ul>
      <div class="reader-strip"><img class="panel-img" src="p1.png" /></div>
    `;
  });

  it('extracts deduplicated chapter links sorted numerically ascending and ignores nav links', () => {
    const chapters = detectChapterLinks(document, 'https://site.example/series/crazy-demon');
    expect(chapters.map((c) => c.chapterNumber)).toEqual([1, 2, 2.5, 10]);
    expect(chapters[0].url).toBe('https://site.example/comics/crazy-demon/chapter-1');
  });

  it('builds stable CSS selector for tapped comic panel', () => {
    const img = document.querySelector('.panel-img')!;
    expect(buildStableSelectorForElement(img)).toBe('img.panel-img');
  });
});
