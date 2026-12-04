import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  GuestRecord,
  HashtagPostRecord,
  HistoryAction,
  HistoryRecord,
  HistorySummary,
  RsvpApi,
} from '../../services/rsvp-api';

export type GuestView = 'all' | 'accepted' | 'declined' | 'awaiting';
export type ViewMode = 'table' | 'grid';
export type SortColumn =
  | 'name'
  | 'partySize'
  | 'companionCount'
  | 'status'
  | 'message'
  | 'dateResponded'
  | 'dateUpdated'
  | 'updateCount';
export type SortDirection = 'asc' | 'desc';
export type HistoryFilter = 'all' | 'updates' | 'guest' | 'admin';

export interface ConfirmDialogState {
  kind: 'delete' | 'clear' | 'edit';
  guest: GuestRecord;
  kicker: string;
  title: string;
  warningText: string;
  body: string;
  confirmLabel: string;
}

@Component({
  selector: 'app-admin',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, DatePipe],
  templateUrl: './admin.html',
  styleUrl: './admin.scss',
})
export class Admin implements OnInit {
  private readonly api = inject(RsvpApi);
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly guestsLoaded = signal(false);
  protected readonly username = signal<string | null>(null);
  protected readonly error = signal('');
  protected readonly notice = signal('');

  protected readonly skeletonRows = [1, 2, 3, 4, 5, 6];
  protected readonly historySkeletonItems = [1, 2, 3];
  protected readonly initialLoading = computed(() => this.busy() && !this.guestsLoaded());
  protected readonly refreshing = computed(() => this.busy() && this.guestsLoaded());

  protected readonly loginUser = signal('');
  protected readonly loginPass = signal('');

  protected readonly guests = signal<GuestRecord[]>([]);
  protected readonly historySummary = signal<HistorySummary>({ totalLogs: 0, totalUpdates: 0 });

  protected readonly activeView = signal<GuestView>('all');
  protected readonly viewMode = signal<ViewMode>('table');
  protected readonly guestQuery = signal('');
  protected readonly sortColumn = signal<SortColumn>('dateUpdated');
  protected readonly sortDirection = signal<SortDirection>('desc');

  // Guest full-details modal state
  protected readonly detailGuestId = signal<number | null>(null);
  protected readonly detailGuest = computed<GuestRecord | null>(() => {
    const id = this.detailGuestId();
    if (id == null) return null;
    return this.guests().find((g) => g.id === id) ?? null;
  });

  // Add / Edit guest modal state
  protected readonly guestModalOpen = signal(false);
  protected readonly guestModalMode = signal<'add' | 'edit'>('add');
  protected readonly editingGuest = signal<GuestRecord | null>(null);
  protected readonly formName = signal('');
  protected readonly formCompanionsAllowed = signal(0);
  protected readonly formStatus = signal<'awaiting' | 'accepted' | 'declined'>('awaiting');
  protected readonly formMessage = signal('');
  protected readonly formCompanionNames = signal<string[]>([]);
  protected readonly formCompanionsTouched = signal(false);
  protected readonly keepAdding = signal(false);
  protected readonly modalSaving = signal(false);
  protected readonly modalError = signal('');

  // Update history modal state
  protected readonly historyModalOpen = signal(false);
  protected readonly historyModalScope = signal<'all' | 'guest'>('all');
  protected readonly historyTargetGuest = signal<GuestRecord | null>(null);
  protected readonly historyLoading = signal(false);
  protected readonly historyError = signal('');
  protected readonly historyEntries = signal<HistoryRecord[]>([]);
  protected readonly historyUpdateCount = signal(0);
  protected readonly historyTotalCount = signal(0);
  protected readonly historyGuestUpdateCount = signal(0);
  protected readonly historyAdminUpdateCount = signal(0);
  protected readonly historyFilter = signal<HistoryFilter>('all');
  protected readonly historySearch = signal('');

  // Confirm modal state (clear RSVP / delete guest)
  protected readonly confirmDialog = signal<ConfirmDialogState | null>(null);
  protected readonly confirmBusy = signal(false);

  // Hashtag posts manager modal state
  protected readonly postsModalOpen = signal(false);
  protected readonly postsLoading = signal(false);
  protected readonly postsSaving = signal(false);
  protected readonly postsError = signal('');
  protected readonly hashtagPosts = signal<HashtagPostRecord[]>([]);
  protected readonly postUrlInput = signal('');
  protected readonly postAuthorInput = signal('');
  protected readonly postCaptionInput = signal('');
  protected readonly postHashtagInput = signal('#EDWARDmazingDayWithROWIE');
  protected readonly deletingPostId = signal<number | null>(null);

  protected readonly formPartySize = computed(
    () => 1 + Math.max(0, Math.min(20, Math.floor(Number(this.formCompanionsAllowed()) || 0))),
  );

  protected readonly stats = computed(() => {
    const list = this.guests();
    let totalPeople = 0;
    let totalCompanions = 0;

    let acceptedPeople = 0;
    let acceptedInvites = 0;
    let acceptedCompanions = 0;

    let declinedPeople = 0;
    let declinedInvites = 0;
    let declinedCompanions = 0;

    let awaitingPeople = 0;
    let awaitingInvites = 0;
    let awaitingCompanions = 0;

    let guestUpdatesSum = 0;

    for (const g of list) {
      const companions = Math.max(0, g.companionCount || 0);
      const people = 1 + companions;
      totalPeople += people;
      totalCompanions += companions;
      guestUpdatesSum += Math.max(0, g.updateCount || 0);

      if (g.joyfullyAccept === true) {
        acceptedInvites += 1;
        acceptedCompanions += companions;
        acceptedPeople += people;
      } else if (g.joyfullyAccept === false) {
        declinedInvites += 1;
        declinedCompanions += companions;
        declinedPeople += people;
      } else {
        awaitingInvites += 1;
        awaitingCompanions += companions;
        awaitingPeople += people;
      }
    }

    const respondedPeople = acceptedPeople + declinedPeople;
    const respondedInvites = acceptedInvites + declinedInvites;
    const pct = (part: number) => (totalPeople > 0 ? Math.round((part / totalPeople) * 100) : 0);
    const summary = this.historySummary();

    return {
      totalPeople,
      totalInvites: list.length,
      totalCompanions,

      acceptedPeople,
      acceptedInvites,
      acceptedCompanions,
      acceptedPercent: pct(acceptedPeople),

      declinedPeople,
      declinedInvites,
      declinedCompanions,
      declinedPercent: pct(declinedPeople),

      awaitingPeople,
      awaitingInvites,
      awaitingCompanions,
      awaitingPercent: pct(awaitingPeople),

      respondedPeople,
      respondedInvites,
      responsePercent: pct(respondedPeople),

      totalUpdates: Math.max(summary.totalUpdates, guestUpdatesSum),
      totalHistoryLogs: summary.totalLogs,
    };
  });

  protected readonly visibleGuests = computed(() => {
    const q = this.guestQuery().trim().toLowerCase();
    const view = this.activeView();
    const col = this.sortColumn();
    const dir = this.sortDirection();

    const filtered = this.guests().filter((g) => {
      if (view === 'awaiting' && g.joyfullyAccept != null) return false;
      if (view === 'accepted' && g.joyfullyAccept !== true) return false;
      if (view === 'declined' && g.joyfullyAccept !== false) return false;
      if (!q) return true;
      if (g.name.toLowerCase().includes(q)) return true;
      if (g.message && g.message.toLowerCase().includes(q)) return true;
      return g.companions.some((c) => (c.name || '').toLowerCase().includes(q));
    });

    const factor = dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => this.compareGuests(a, b, col, factor));
  });

  protected readonly visibleSummary = computed(() => {
    const rows = this.visibleGuests();
    let companions = 0;
    let people = 0;
    for (const g of rows) {
      const c = Math.max(0, g.companionCount || 0);
      companions += c;
      people += 1 + c;
    }
    return {
      invites: rows.length,
      companions,
      people,
    };
  });

  protected readonly guestOriginEntry = computed(() => {
    if (this.historyModalScope() !== 'guest') return null;
    return this.historyEntries().find((e) => e.action === 'created') ?? null;
  });

  protected readonly displayedHistory = computed(() => {
    const entries = this.historyEntries();
    const scope = this.historyModalScope();
    const filter = this.historyFilter();
    const q = this.historySearch().trim().toLowerCase();

    const base =
      scope === 'guest'
        ? entries.filter((e) => e.action !== 'created')
        : entries.filter((e) => {
            if (filter === 'updates' && e.action === 'created') return false;
            if (filter === 'guest' && e.actorType !== 'guest') return false;
            if (filter === 'admin' && e.actorType !== 'admin') return false;
            return true;
          });

    const filtered = !q
      ? base
      : base.filter((e) => {
          if (e.guestName.toLowerCase().includes(q)) return true;
          if (e.actorName.toLowerCase().includes(q)) return true;
          if (e.summary.toLowerCase().includes(q)) return true;
          return e.changes.some(
            (c) =>
              c.label.toLowerCase().includes(q) ||
              (c.oldValue || '').toLowerCase().includes(q) ||
              (c.newValue || '').toLowerCase().includes(q),
          );
        });

    const total = filtered.length;
    return filtered.map((entry, idx) => ({
      entry,
      sequence: total - idx,
    }));
  });

  protected readonly mobileSortValue = computed(() => `${this.sortColumn()}:${this.sortDirection()}`);

  ngOnInit(): void {
    this.api.adminMe().subscribe({
      next: (me) => {
        this.username.set(me.username);
        this.loading.set(false);
        this.refresh();
      },
      error: () => {
        this.username.set(null);
        this.loading.set(false);
      },
    });
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.confirmDialog()) {
      this.closeConfirm();
      return;
    }
    if (this.guestModalOpen() && !this.modalSaving()) {
      this.closeGuestModal();
      return;
    }
    if (this.historyModalOpen()) {
      this.closeHistoryModal();
      return;
    }
    if (this.postsModalOpen() && !this.postsSaving()) {
      this.closePostsModal();
      return;
    }
    if (this.detailGuestId() !== null) {
      this.closeDetailModal();
    }
  }

  protected login(event: Event): void {
    event.preventDefault();
    this.error.set('');
    this.busy.set(true);
    this.api.adminLogin(this.loginUser().trim(), this.loginPass()).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.guestsLoaded.set(false);
        this.username.set(res.username);
        this.loginPass.set('');
        this.refresh();
      },
      error: (err) => {
        this.busy.set(false);
        const apiError = err?.error?.error;
        const apiDetail = err?.error?.detail;
        if (apiError) {
          this.error.set(apiDetail ? `${apiError}: ${apiDetail}` : apiError);
          return;
        }
        const status = Number(err?.status) || 0;
        const isLocal =
          typeof window !== 'undefined' &&
          (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
        if (isLocal && (status === 0 || status >= 500)) {
          this.error.set(
            `Cannot reach the local API server on port 8787 (HTTP ${status || 'network error'}). Run "npm run dev" or start "npm run api" alongside "npm start".`,
          );
          return;
        }
        this.error.set('Login failed');
      },
    });
  }

  protected logout(): void {
    this.api.adminLogout().subscribe({
      next: () => {
        this.username.set(null);
        this.guests.set([]);
        this.guestsLoaded.set(false);
        this.historySummary.set({ totalLogs: 0, totalUpdates: 0 });
      },
      error: () => {
        this.username.set(null);
        this.guestsLoaded.set(false);
      },
    });
  }

  protected setView(view: GuestView): void {
    this.activeView.set(view);
  }

  protected selectKpiTile(view: GuestView): void {
    this.activeView.set(view);
    if (typeof document === 'undefined') return;
    queueMicrotask(() => {
      document.getElementById('admin-guest-workspace')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
  }

  protected setViewMode(mode: ViewMode): void {
    this.viewMode.set(mode);
  }

  protected openDetailModal(guest: GuestRecord): void {
    this.detailGuestId.set(guest.id);
  }

  protected closeDetailModal(): void {
    this.detailGuestId.set(null);
  }

  protected toggleSort(column: SortColumn): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update((d) => (d === 'asc' ? 'desc' : 'asc'));
      return;
    }
    this.sortColumn.set(column);
    const descByDefault: SortColumn[] = [
      'partySize',
      'companionCount',
      'dateResponded',
      'dateUpdated',
      'updateCount',
    ];
    this.sortDirection.set(descByDefault.includes(column) ? 'desc' : 'asc');
  }

  protected onMobileSortChange(value: string): void {
    const [col, dir] = value.split(':') as [SortColumn, SortDirection];
    if (col && (dir === 'asc' || dir === 'desc')) {
      this.sortColumn.set(col);
      this.sortDirection.set(dir);
    }
  }

  protected ariaSort(column: SortColumn): 'ascending' | 'descending' | 'none' {
    if (this.sortColumn() !== column) return 'none';
    return this.sortDirection() === 'asc' ? 'ascending' : 'descending';
  }

  protected sortLabel(): string {
    const labels: Record<SortColumn, string> = {
      name: 'Guest Name',
      partySize: 'Total Guests',
      companionCount: 'Companions',
      status: 'Status',
      message: 'Message',
      dateResponded: 'Responded Date',
      dateUpdated: 'Last Updated',
      updateCount: 'Updates',
    };
    const dirText = this.sortDirection() === 'asc' ? 'Ascending' : 'Descending';
    return `${labels[this.sortColumn()]} (${dirText})`;
  }

  protected refresh(): void {
    if (!this.username()) return;
    this.error.set('');
    this.busy.set(true);
    this.api.listGuests().subscribe({
      next: (res) => {
        this.guests.set(res.guests);
        if (res.historySummary) {
          this.historySummary.set(res.historySummary);
        }
        this.guestsLoaded.set(true);
        this.busy.set(false);
      },
      error: (err) => {
        this.guestsLoaded.set(true);
        this.busy.set(false);
        this.error.set(err?.error?.error || 'Failed to load guests');
      },
    });
  }

  protected openAddModal(): void {
    this.guestModalMode.set('add');
    this.editingGuest.set(null);
    this.formName.set('');
    this.formCompanionsAllowed.set(0);
    this.formStatus.set('awaiting');
    this.formMessage.set('');
    this.formCompanionNames.set([]);
    this.formCompanionsTouched.set(false);
    this.modalError.set('');
    this.guestModalOpen.set(true);
  }

  protected openEditModal(guest: GuestRecord): void {
    const allowed = Math.max(0, guest.companionCount || 0);
    const names = Array.from({ length: allowed }, (_, i) => guest.companions[i]?.name || '');
    this.guestModalMode.set('edit');
    this.editingGuest.set(guest);
    this.formName.set(guest.name);
    this.formCompanionsAllowed.set(allowed);
    this.formStatus.set(
      guest.joyfullyAccept === true ? 'accepted' : guest.joyfullyAccept === false ? 'declined' : 'awaiting',
    );
    this.formMessage.set(guest.message || '');
    this.formCompanionNames.set(names);
    this.formCompanionsTouched.set(false);
    this.modalError.set('');
    this.guestModalOpen.set(true);
  }

  protected closeGuestModal(): void {
    if (this.modalSaving()) return;
    this.guestModalOpen.set(false);
    this.modalError.set('');
  }

  protected onFormCompanionsAllowedChange(raw: number | string): void {
    const count = Math.max(0, Math.min(20, Math.floor(Number(raw) || 0)));
    this.formCompanionsAllowed.set(count);
    this.formCompanionNames.update((prev) =>
      Array.from({ length: count }, (_, i) => prev[i] ?? ''),
    );
  }

  protected onFormCompanionNameInput(index: number, value: string): void {
    this.formCompanionsTouched.set(true);
    this.formCompanionNames.update((prev) => {
      const next = prev.slice();
      next[index] = value;
      return next;
    });
  }

  protected submitGuestModal(event: Event): void {
    event.preventDefault();
    const name = this.formName().trim();
    if (!name) {
      this.modalError.set('Guest name is required.');
      return;
    }

    const companionCount = Math.max(0, Math.min(20, Math.floor(Number(this.formCompanionsAllowed()) || 0)));
    this.modalSaving.set(true);
    this.modalError.set('');

    if (this.guestModalMode() === 'add') {
      this.api.createGuest(name, companionCount).subscribe({
        next: () => {
          this.modalSaving.set(false);
          this.flash(`Added ${name} (${1 + companionCount} ${1 + companionCount === 1 ? 'guest' : 'guests'})`);
          this.refresh();
          if (this.keepAdding()) {
            this.formName.set('');
            this.formCompanionsAllowed.set(0);
          } else {
            this.guestModalOpen.set(false);
          }
        },
        error: (err) => {
          this.modalSaving.set(false);
          this.modalError.set(err?.error?.error || 'Could not add guest');
        },
      });
      return;
    }

    const guest = this.editingGuest();
    if (!guest) {
      this.modalSaving.set(false);
      return;
    }

    const status = this.formStatus();
    const joyfullyAccept = status === 'accepted' ? true : status === 'declined' ? false : null;
    const payload: {
      name: string;
      companionCount: number;
      joyfullyAccept: boolean | null;
      message: string | null;
      companions?: Array<{ name?: string | null }>;
    } = {
      name,
      companionCount,
      joyfullyAccept,
      message: this.formMessage().trim() || null,
    };

    if (this.formCompanionsTouched()) {
      payload.companions = this.formCompanionNames()
        .slice(0, companionCount)
        .map((n) => ({ name: n.trim() || null }));
    }

    this.api.updateGuest(guest.id, payload).subscribe({
      next: () => {
        this.modalSaving.set(false);
        this.guestModalOpen.set(false);
        this.flash(`Saved changes for ${name}`);
        this.refresh();
      },
      error: (err) => {
        this.modalSaving.set(false);
        this.modalError.set(err?.error?.error || 'Update failed');
      },
    });
  }

  protected requestEditGuest(guest: GuestRecord): void {
    const seats = this.partySize(guest);
    const status = this.statusLabel(guest);
    this.confirmDialog.set({
      kind: 'edit',
      guest,
      kicker: 'Warning · Edit Guest',
      title: `Edit ${guest.name}?`,
      warningText: `Warning: You are about to modify ${guest.name}'s record (${seats} ${seats === 1 ? 'guest' : 'guests'} total · currently ${status}).`,
      body: 'Any changes you save to their name, companion allowance, RSVP status, companion names, or message will update the live guest list immediately and be logged in Update History.',
      confirmLabel: 'Proceed to Edit',
    });
  }

  protected requestClearResponse(guest: GuestRecord): void {
    const status = this.statusLabel(guest);
    this.confirmDialog.set({
      kind: 'clear',
      guest,
      kicker: 'Warning · Clear RSVP',
      title: `Clear RSVP for ${guest.name}?`,
      warningText: `Warning: This will erase ${guest.name}'s current "${status}" reply, message, and saved companion names.`,
      body: 'Their status will be reset back to Awaiting so they can submit a new RSVP. This action will be recorded in Update History.',
      confirmLabel: 'Yes, Clear RSVP',
    });
  }

  protected requestDeleteGuest(guest: GuestRecord): void {
    const seats = this.partySize(guest);
    this.confirmDialog.set({
      kind: 'delete',
      guest,
      kicker: 'Warning · Permanent Deletion',
      title: `Delete ${guest.name}?`,
      warningText: `Warning: This cannot be undone. ${guest.name} (${seats} ${seats === 1 ? 'guest' : 'guests'} total, including companions) will be permanently removed.`,
      body: 'They will no longer appear in the invitation RSVP search. A record of this deletion will stay saved in Update History.',
      confirmLabel: 'Yes, Delete Guest',
    });
  }

  protected closeConfirm(): void {
    if (this.confirmBusy()) return;
    this.confirmDialog.set(null);
  }

  protected runConfirm(): void {
    const dialog = this.confirmDialog();
    if (!dialog) return;

    if (dialog.kind === 'edit') {
      this.confirmDialog.set(null);
      this.openEditModal(dialog.guest);
      return;
    }

    this.confirmBusy.set(true);
    this.error.set('');

    if (dialog.kind === 'clear') {
      this.api.updateGuest(dialog.guest.id, { clearResponse: true }).subscribe({
        next: () => {
          this.confirmBusy.set(false);
          this.confirmDialog.set(null);
          this.flash(`Cleared RSVP for ${dialog.guest.name}`);
          this.refresh();
        },
        error: (err) => {
          this.confirmBusy.set(false);
          this.confirmDialog.set(null);
          this.error.set(err?.error?.error || 'Failed to clear RSVP');
        },
      });
      return;
    }

    this.api.deleteGuest(dialog.guest.id).subscribe({
      next: () => {
        this.confirmBusy.set(false);
        this.confirmDialog.set(null);
        this.flash(`Deleted ${dialog.guest.name}`);
        this.refresh();
      },
      error: (err) => {
        this.confirmBusy.set(false);
        this.confirmDialog.set(null);
        this.error.set(err?.error?.error || 'Failed to delete guest');
      },
    });
  }

  protected openGuestHistory(guest: GuestRecord): void {
    this.historyModalScope.set('guest');
    this.historyTargetGuest.set(guest);
    this.historyFilter.set('all');
    this.historySearch.set('');
    this.historyEntries.set([]);
    this.historyUpdateCount.set(guest.updateCount ?? 0);
    this.historyTotalCount.set(guest.updateCount ?? 0);
    this.historyError.set('');
    this.historyLoading.set(true);
    this.historyModalOpen.set(true);

    this.api.getGuestHistory(guest.id).subscribe({
      next: (res) => {
        this.historyEntries.set(res.history);
        this.historyUpdateCount.set(res.updateCount);
        this.historyTotalCount.set(res.totalEntries);
        this.historyLoading.set(false);
      },
      error: (err) => {
        this.historyLoading.set(false);
        this.historyError.set(err?.error?.error || 'Failed to load update history');
      },
    });
  }

  protected openAllHistory(): void {
    this.historyModalScope.set('all');
    this.historyTargetGuest.set(null);
    this.historyFilter.set('all');
    this.historySearch.set('');
    this.historyEntries.set([]);
    this.historyError.set('');
    this.historyLoading.set(true);
    this.historyModalOpen.set(true);

    this.api.getAllHistory({ limit: 300 }).subscribe({
      next: (res) => {
        this.historyEntries.set(res.history);
        this.historyUpdateCount.set(res.updateCount);
        this.historyTotalCount.set(res.totalCount);
        this.historyGuestUpdateCount.set(res.guestUpdateCount);
        this.historyAdminUpdateCount.set(res.adminUpdateCount);
        this.historyLoading.set(false);
      },
      error: (err) => {
        this.historyLoading.set(false);
        this.historyError.set(err?.error?.error || 'Failed to load update history');
      },
    });
  }

  protected closeHistoryModal(): void {
    this.historyModalOpen.set(false);
    this.historyError.set('');
  }

  protected openPostsModal(): void {
    this.postsModalOpen.set(true);
    this.postsError.set('');
    this.loadHashtagPosts();
  }

  protected closePostsModal(): void {
    if (this.postsSaving()) return;
    this.postsModalOpen.set(false);
    this.postsError.set('');
  }

  protected loadHashtagPosts(): void {
    this.postsLoading.set(true);
    this.postsError.set('');
    this.api.listAdminHashtagPosts().subscribe({
      next: (res) => {
        this.hashtagPosts.set(res.posts || []);
        this.postsLoading.set(false);
      },
      error: (err) => {
        this.postsLoading.set(false);
        this.postsError.set(err?.error?.error || 'Failed to load hashtag posts');
      },
    });
  }

  protected addHashtagPost(event: Event): void {
    event.preventDefault();
    const postUrl = this.postUrlInput().trim();
    if (!postUrl) {
      this.postsError.set('Please paste a Facebook, Instagram, or TikTok post/reel URL.');
      return;
    }
    this.postsSaving.set(true);
    this.postsError.set('');
    this.api
      .createHashtagPost({
        postUrl,
        authorName: this.postAuthorInput().trim() || undefined,
        caption: this.postCaptionInput().trim() || undefined,
        hashtag: this.postHashtagInput().trim() || '#EDWARDmazingDayWithROWIE',
      })
      .subscribe({
        next: (res) => {
          this.postsSaving.set(false);
          this.hashtagPosts.update((list) => [res.post, ...list]);
          this.postUrlInput.set('');
          this.postAuthorInput.set('');
          this.postCaptionInput.set('');
          this.flash('Post added to the invitation hashtag wall');
        },
        error: (err) => {
          this.postsSaving.set(false);
          this.postsError.set(err?.error?.error || 'Could not add post');
        },
      });
  }

  protected removeHashtagPost(post: HashtagPostRecord): void {
    this.deletingPostId.set(post.id);
    this.postsError.set('');
    this.api.deleteHashtagPost(post.id).subscribe({
      next: () => {
        this.deletingPostId.set(null);
        this.hashtagPosts.update((list) => list.filter((p) => p.id !== post.id));
        this.flash('Removed post from hashtag wall');
      },
      error: (err) => {
        this.deletingPostId.set(null);
        this.postsError.set(err?.error?.error || 'Could not delete post');
      },
    });
  }

  protected partySize(guest: GuestRecord): number {
    return 1 + Math.max(0, guest.companionCount || 0);
  }

  protected namedCompanions(guest: GuestRecord): string[] {
    return guest.companions
      .map((c) => (c.name || '').trim())
      .filter((n) => n.length > 0);
  }

  protected unnamedCompanionCount(guest: GuestRecord): number {
    const allowed = Math.max(0, guest.companionCount || 0);
    const named = this.namedCompanions(guest).length;
    return Math.max(0, allowed - named);
  }

  protected initials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  protected statusLabel(guest: GuestRecord): string {
    if (guest.joyfullyAccept === true) return 'Accepting';
    if (guest.joyfullyAccept === false) return 'Declining';
    return 'Awaiting';
  }

  protected statusClass(guest: GuestRecord): string {
    if (guest.joyfullyAccept === true) return 'is-yes';
    if (guest.joyfullyAccept === false) return 'is-no';
    return 'is-wait';
  }

  protected actionLabel(action: HistoryAction): string {
    switch (action) {
      case 'created':
        return 'Added';
      case 'updated':
        return 'Admin Edit';
      case 'rsvp_submitted':
        return 'RSVP Submitted';
      case 'rsvp_updated':
        return 'RSVP Updated';
      case 'rsvp_cleared':
        return 'RSVP Cleared';
      case 'deleted':
        return 'Deleted';
    }
  }

  protected actionClass(action: HistoryAction): string {
    switch (action) {
      case 'rsvp_submitted':
        return 'is-rsvp';
      case 'rsvp_updated':
        return 'is-rsvp-edit';
      case 'updated':
        return 'is-edit';
      case 'rsvp_cleared':
        return 'is-clear';
      case 'deleted':
        return 'is-delete';
      case 'created':
        return 'is-create';
    }
  }

  private compareGuests(a: GuestRecord, b: GuestRecord, col: SortColumn, factor: number): number {
    const byName = () => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

    switch (col) {
      case 'name':
        return byName() * factor;

      case 'partySize': {
        const diff = this.partySize(a) - this.partySize(b);
        return diff !== 0 ? diff * factor : byName();
      }

      case 'companionCount': {
        const diff = Math.max(0, a.companionCount || 0) - Math.max(0, b.companionCount || 0);
        return diff !== 0 ? diff * factor : byName();
      }

      case 'status': {
        const rank = (g: GuestRecord) => (g.joyfullyAccept === true ? 1 : g.joyfullyAccept === false ? 2 : 3);
        const diff = rank(a) - rank(b);
        return diff !== 0 ? diff * factor : byName();
      }

      case 'message': {
        const ma = (a.message || '').trim();
        const mb = (b.message || '').trim();
        if (!ma && !mb) return byName();
        if (!ma) return 1;
        if (!mb) return -1;
        const diff = ma.localeCompare(mb, undefined, { sensitivity: 'base' });
        return diff !== 0 ? diff * factor : byName();
      }

      case 'dateResponded': {
        const ta = a.dateResponded ? Date.parse(a.dateResponded) : Number.NaN;
        const tb = b.dateResponded ? Date.parse(b.dateResponded) : Number.NaN;
        const aMissing = Number.isNaN(ta);
        const bMissing = Number.isNaN(tb);
        if (aMissing && bMissing) return byName();
        if (aMissing) return 1;
        if (bMissing) return -1;
        const diff = ta - tb;
        return diff !== 0 ? diff * factor : byName();
      }

      case 'dateUpdated': {
        const ta = Date.parse(a.dateUpdated) || 0;
        const tb = Date.parse(b.dateUpdated) || 0;
        const diff = ta - tb;
        if (diff !== 0) return diff * factor;
        return (a.id - b.id) * factor;
      }

      case 'updateCount': {
        const diff = (a.updateCount ?? 0) - (b.updateCount ?? 0);
        if (diff !== 0) return diff * factor;
        const ta = Date.parse(a.dateUpdated) || 0;
        const tb = Date.parse(b.dateUpdated) || 0;
        return tb !== ta ? tb - ta : byName();
      }
    }
  }

  private flash(message: string): void {
    this.notice.set(message);
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(''), 3400);
  }
}
