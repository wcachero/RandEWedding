import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AudioService } from '../../services/audio';
import { HashtagPostRecord, RsvpApi } from '../../services/rsvp-api';
import { HashtagFeed } from './hashtag-feed';

const SAMPLE_POSTS: HashtagPostRecord[] = [
  {
    id: 1,
    platform: 'facebook',
    postUrl: 'https://www.facebook.com/reel/1636837810738674/',
    postType: 'reel',
    authorName: 'Official Photographer',
    caption: 'Prenup teaser reel',
    hashtag: '#EDWARDmazingDayWithROWIE',
    dateAdded: '2026-12-05T00:10:00.000Z',
  },
];

describe('HashtagFeed', () => {
  let playingSig: ReturnType<typeof signal<boolean>>;
  let audioMock: {
    playing: ReturnType<typeof signal<boolean>>;
    pause: ReturnType<typeof vi.fn>;
  };
  let apiMock: { listHashtagPosts: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    playingSig = signal(true);
    audioMock = {
      playing: playingSig,
      pause: vi.fn(() => playingSig.set(false)),
    };
    apiMock = {
      listHashtagPosts: vi.fn().mockReturnValue(of({ posts: SAMPLE_POSTS })),
    };

    await TestBed.configureTestingModule({
      imports: [HashtagFeed],
      providers: [
        { provide: AudioService, useValue: audioMock },
        { provide: RsvpApi, useValue: apiMock },
      ],
    }).compileComponents();
  });

  it('renders live hashtag platform links and pauses music when playing an embedded post reel', async () => {
    const fixture = TestBed.createComponent(HashtagFeed);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.tag-wall__platform')).map((a) =>
      a.getAttribute('href'),
    );
    expect(links).toEqual([
      'https://www.facebook.com/hashtag/EDWARDmazingDayWithROWIE',
      'https://www.instagram.com/explore/tags/edwardmazingdaywithrowie/',
      'https://www.tiktok.com/tag/edwardmazingdaywithrowie',
    ]);

    expect(el.textContent).toContain('Official Photographer');
    expect(el.textContent).toContain('Prenup teaser reel');

    const playBtn = el.querySelector<HTMLButtonElement>('.post-card__video-cover')!;
    playBtn.click();
    fixture.detectChanges();

    expect(audioMock.pause).toHaveBeenCalledTimes(1);
    expect(el.querySelector('iframe.post-card__iframe--video')).toBeTruthy();
  });
});
