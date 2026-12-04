import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { AudioService } from '../../services/audio';
import { HashtagPostRecord, RsvpApi } from '../../services/rsvp-api';

/**
 * Displays live hashtag exploration links (#EDWARDmazingDayWithROWIE on Facebook,
 * Instagram, and TikTok) alongside curated related posts added via the admin panel.
 * Embedded Facebook videos/reels automatically pause the invitation music on play.
 */
@Component({
  selector: 'app-hashtag-feed',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  template: `
    <div class="tag-wall">
      <div class="tag-wall__explore">
        <p class="tag-wall__explore-label">Browse live {{ primaryHashtag() }} posts</p>
        <div class="tag-wall__platforms">
          <a
            class="tag-wall__platform"
            [href]="facebookHashtagUrl()"
            target="_blank"
            rel="noopener noreferrer"
            (click)="pauseMusicOnExternal()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
              <path d="M13.5 21v-8.2h2.75l.41-3.2H13.5V7.55c0-.93.26-1.56 1.6-1.56h1.7V3.13c-.3-.04-1.3-.13-2.48-.13-2.46 0-4.14 1.5-4.14 4.25V9.6H7.4v3.2h2.78V21h3.32Z" />
            </svg>
            <span>Facebook</span>
          </a>

          <a
            class="tag-wall__platform"
            [href]="instagramHashtagUrl()"
            target="_blank"
            rel="noopener noreferrer"
            (click)="pauseMusicOnExternal()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="5" />
              <circle cx="12" cy="12" r="4" />
              <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
            </svg>
            <span>Instagram</span>
          </a>

          <a
            class="tag-wall__platform"
            [href]="tiktokHashtagUrl()"
            target="_blank"
            rel="noopener noreferrer"
            (click)="pauseMusicOnExternal()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
              <path d="M16.6 5.8A4.4 4.4 0 0 1 15.2 3h-2.9v11.8a2.35 2.35 0 1 1-1.7-2.25V9.6a5.25 5.25 0 1 0 4.6 5.2V8.9a7.1 7.1 0 0 0 4.1 1.3V7.35a4.3 4.3 0 0 1-2.7-1.55Z" />
            </svg>
            <span>TikTok</span>
          </a>
        </div>
      </div>

      @if (loading()) {
        <div class="tag-wall__loading" role="status">
          <span class="tag-wall__spinner" aria-hidden="true"></span>
          <span>Loading related posts…</span>
        </div>
      } @else if (posts().length > 0) {
        <div class="tag-wall__header">
          <p class="tag-wall__kicker">Featured Community Posts</p>
          <span class="tag-wall__count">{{ posts().length }} {{ posts().length === 1 ? 'post' : 'posts' }}</span>
        </div>

        <div class="tag-wall__grid">
          @for (post of posts(); track post.id) {
            <article class="post-card">
              <header class="post-card__top">
                <div class="post-card__meta">
                  <span class="post-card__platform">{{ platformLabel(post.platform) }}</span>
                  @if (post.authorName) {
                    <strong class="post-card__author">{{ post.authorName }}</strong>
                  }
                </div>
                <span class="post-card__tag">{{ post.hashtag }}</span>
              </header>

              @if (post.caption) {
                <p class="post-card__caption">{{ post.caption }}</p>
              }

              @if (post.platform === 'facebook' && (post.postType === 'video' || post.postType === 'reel')) {
                <div class="post-card__media post-card__media--video">
                  @if (activeVideoId() === post.id) {
                    <iframe
                      class="post-card__iframe post-card__iframe--video"
                      [attr.data-post-id]="post.id"
                      [src]="facebookEmbedUrl(post, true)"
                      [title]="(post.authorName || 'Wedding') + ' video post'"
                      scrolling="no"
                      frameborder="0"
                      allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
                      allowfullscreen>
                    </iframe>
                  } @else {
                    <button
                      type="button"
                      class="post-card__video-cover"
                      (click)="playPostVideo(post.id)"
                      [attr.aria-label]="'Play ' + (post.authorName || 'featured') + ' video'">
                      <span class="post-card__play" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                          <path d="M8 5.5v13l11-6.5-11-6.5Z" />
                        </svg>
                      </span>
                      <span class="post-card__cover-label">
                        Play {{ post.postType === 'reel' ? 'Facebook Reel' : 'Facebook Video' }}
                      </span>
                      <span class="post-card__cover-hint">Pauses invitation music automatically</span>
                    </button>
                  }
                </div>
              } @else if (post.platform === 'facebook') {
                <div class="post-card__media post-card__media--post">
                  <iframe
                    class="post-card__iframe post-card__iframe--post"
                    [src]="facebookEmbedUrl(post, false)"
                    [title]="(post.authorName || 'Wedding') + ' Facebook post'"
                    scrolling="no"
                    frameborder="0"
                    allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
                    allowfullscreen>
                  </iframe>
                </div>
              } @else {
                <div class="post-card__external">
                  <p class="post-card__external-note">
                    Shared on {{ platformLabel(post.platform) }} with {{ post.hashtag }}
                  </p>
                  <a
                    class="post-card__open-btn"
                    [href]="post.postUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    (click)="pauseMusicOnExternal()">
                    View on {{ platformLabel(post.platform) }} ↗
                  </a>
                </div>
              }

              <footer class="post-card__foot">
                <time class="post-card__date">{{ post.dateAdded | date: 'MMM d, y' }}</time>
                <a
                  class="post-card__link"
                  [href]="post.postUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  (click)="pauseMusicOnExternal()">
                  Open original post ↗
                </a>
              </footer>
            </article>
          }
        </div>
      } @else {
        <p class="tag-wall__empty">
          Tag your wedding photos and reels with <strong>{{ primaryHashtag() }}</strong> — featured posts and highlights will appear right here as the celebration unfolds.
        </p>
      }
    </div>
  `,
  styleUrl: './hashtag-feed.scss',
})
export class HashtagFeed implements OnInit {
  private readonly api = inject(RsvpApi);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly audio = inject(AudioService);

  readonly hashtags = input<readonly string[]>(['#EDWARDmazingDayWithROWIE']);

  protected readonly loading = signal(true);
  protected readonly posts = signal<HashtagPostRecord[]>([]);
  protected readonly activeVideoId = signal<number | null>(null);

  protected readonly primaryHashtag = computed(
    () => this.hashtags()[0] || '#EDWARDmazingDayWithROWIE',
  );

  private readonly cleanTag = computed(() =>
    this.primaryHashtag().replace(/^#/, '').trim(),
  );

  protected readonly facebookHashtagUrl = computed(
    () => `https://www.facebook.com/hashtag/${encodeURIComponent(this.cleanTag())}`,
  );

  protected readonly instagramHashtagUrl = computed(
    () => `https://www.instagram.com/explore/tags/${encodeURIComponent(this.cleanTag().toLowerCase())}/`,
  );

  protected readonly tiktokHashtagUrl = computed(
    () => `https://www.tiktok.com/tag/${encodeURIComponent(this.cleanTag().toLowerCase())}`,
  );

  constructor() {
    effect(() => {
      if (this.audio.playing() && this.activeVideoId() !== null) {
        this.activeVideoId.set(null);
      }
    });
  }

  ngOnInit(): void {
    this.api.listHashtagPosts().subscribe({
      next: (res) => {
        this.posts.set(res.posts || []);
        this.loading.set(false);
      },
      error: () => {
        this.posts.set([]);
        this.loading.set(false);
      },
    });
  }

  protected playPostVideo(postId: number): void {
    this.audio.pause();
    this.activeVideoId.set(postId);
  }

  protected pauseMusicOnExternal(): void {
    if (this.audio.playing()) {
      this.audio.pause();
    }
  }

  protected facebookEmbedUrl(post: HashtagPostRecord, autoplay: boolean): SafeResourceUrl {
    const encoded = encodeURIComponent(post.postUrl);
    const isVideo = post.postType === 'video' || post.postType === 'reel';
    const url = isVideo
      ? `https://www.facebook.com/plugins/video.php?href=${encoded}&show_text=false&width=560${autoplay ? '&autoplay=true' : ''}`
      : `https://www.facebook.com/plugins/post.php?href=${encoded}&show_text=true&width=500`;
    return this.sanitizer.bypassSecurityTrustResourceUrl(url);
  }

  protected platformLabel(platform: HashtagPostRecord['platform']): string {
    switch (platform) {
      case 'facebook':
        return 'Facebook';
      case 'instagram':
        return 'Instagram';
      case 'tiktok':
        return 'TikTok';
      default:
        return 'Social Post';
    }
  }

  @HostListener('window:blur')
  protected onWindowBlur(): void {
    const active = document.activeElement;
    if (
      active instanceof HTMLIFrameElement &&
      active.classList.contains('post-card__iframe') &&
      this.audio.playing()
    ) {
      this.audio.pause();
    }
  }
}
