import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';
import {
  AllHistoryResponse,
  GuestHistoryResponse,
  GuestRecord,
  RsvpApi,
} from '../../services/rsvp-api';
import { Admin } from './admin';

const SAMPLE_GUESTS: GuestRecord[] = [
  {
    id: 1,
    name: 'Carlos Mendoza',
    joyfullyAccept: true,
    message: 'Excited to celebrate!',
    companionCount: 2,
    dateResponded: '2026-11-10T10:00:00.000Z',
    dateAdded: '2026-11-01T08:00:00.000Z',
    dateUpdated: '2026-11-12T10:00:00.000Z',
    updateCount: 2,
    companions: [
      { id: 10, name: 'Ana Mendoza' },
      { id: 11, name: 'Leo Mendoza' },
    ],
  },
  {
    id: 2,
    name: 'Bea Santos',
    joyfullyAccept: false,
    message: 'Sorry we cannot make it',
    companionCount: 1,
    dateResponded: '2026-11-11T09:00:00.000Z',
    dateAdded: '2026-11-02T08:00:00.000Z',
    dateUpdated: '2026-11-11T09:00:00.000Z',
    updateCount: 1,
    companions: [],
  },
  {
    id: 3,
    name: 'Alvin Cruz',
    joyfullyAccept: null,
    message: null,
    companionCount: 3,
    dateResponded: null,
    dateAdded: '2026-11-03T08:00:00.000Z',
    dateUpdated: '2026-11-03T08:00:00.000Z',
    updateCount: 0,
    companions: [],
  },
];

const GUEST_HISTORY_RESPONSE: GuestHistoryResponse = {
  guest: {
    id: 1,
    name: 'Carlos Mendoza',
    dateAdded: '2026-11-01T08:00:00.000Z',
    dateUpdated: '2026-11-12T10:00:00.000Z',
  },
  updateCount: 2,
  totalEntries: 3,
  history: [
    {
      id: 30,
      guestId: 1,
      guestName: 'Carlos Mendoza',
      action: 'rsvp_updated',
      actorType: 'guest',
      actorName: 'Carlos Mendoza',
      summary: 'Updated RSVP: Companion Names',
      changes: [
        {
          field: 'companions',
          label: 'Companion Names',
          oldValue: 'Ana Mendoza',
          newValue: 'Ana Mendoza, Leo Mendoza',
        },
      ],
      dateAdded: '2026-11-12T10:00:00.000Z',
    },
    {
      id: 20,
      guestId: 1,
      guestName: 'Carlos Mendoza',
      action: 'rsvp_submitted',
      actorType: 'guest',
      actorName: 'Carlos Mendoza',
      summary: 'Submitted RSVP (Accepting)',
      changes: [
        {
          field: 'joyfullyAccept',
          label: 'RSVP Status',
          oldValue: 'Awaiting',
          newValue: 'Accepting',
        },
      ],
      dateAdded: '2026-11-10T10:00:00.000Z',
    },
    {
      id: 10,
      guestId: 1,
      guestName: 'Carlos Mendoza',
      action: 'created',
      actorType: 'admin',
      actorName: 'admin000',
      summary: 'Added guest to invite list',
      changes: [
        {
          field: 'name',
          label: 'Guest Name',
          oldValue: null,
          newValue: 'Carlos Mendoza',
        },
      ],
      dateAdded: '2026-11-01T08:00:00.000Z',
    },
  ],
};

const ALL_HISTORY_RESPONSE: AllHistoryResponse = {
  totalCount: 4,
  updateCount: 3,
  guestUpdateCount: 3,
  adminUpdateCount: 0,
  history: GUEST_HISTORY_RESPONSE.history,
};

describe('Admin component', () => {
  let apiMock: {
    adminMe: ReturnType<typeof vi.fn>;
    listGuests: ReturnType<typeof vi.fn>;
    createGuest: ReturnType<typeof vi.fn>;
    updateGuest: ReturnType<typeof vi.fn>;
    deleteGuest: ReturnType<typeof vi.fn>;
    getGuestHistory: ReturnType<typeof vi.fn>;
    getAllHistory: ReturnType<typeof vi.fn>;
    adminLogin: ReturnType<typeof vi.fn>;
    adminLogout: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    apiMock = {
      adminMe: vi.fn().mockReturnValue(of({ username: 'admin000' })),
      listGuests: vi.fn().mockReturnValue(
        of({
          guests: SAMPLE_GUESTS,
          historySummary: { totalLogs: 4, totalUpdates: 3 },
        }),
      ),
      createGuest: vi.fn().mockReturnValue(of({ guest: SAMPLE_GUESTS[0] })),
      updateGuest: vi.fn().mockReturnValue(of({ guest: SAMPLE_GUESTS[0] })),
      deleteGuest: vi.fn().mockReturnValue(of({ ok: true })),
      getGuestHistory: vi.fn().mockReturnValue(of(GUEST_HISTORY_RESPONSE)),
      getAllHistory: vi.fn().mockReturnValue(of(ALL_HISTORY_RESPONSE)),
      adminLogin: vi.fn().mockReturnValue(of({ ok: true, username: 'admin000' })),
      adminLogout: vi.fn().mockReturnValue(of({ ok: true })),
    };

    await TestBed.configureTestingModule({
      imports: [Admin],
      providers: [provideRouter([]), { provide: RsvpApi, useValue: apiMock }],
    }).compileComponents();
  });

  it('computes total, accepting, declining, and awaiting guest counts including companions', async () => {
    const fixture = TestBed.createComponent(Admin);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const kpiValues = Array.from(el.querySelectorAll('.kpi-card__value')).map((n) =>
      n.textContent?.trim(),
    );

    // Total = (1+2) + (1+1) + (1+3) = 9
    // Accepting = 1+2 = 3
    // Declining = 1+1 = 2
    // Awaiting = 1+3 = 4
    expect(kpiValues).toEqual(['9', '3', '2', '4']);
    expect(el.querySelector('.foot-summary')?.textContent).toContain('9 total');
    expect(el.querySelector('.foot-summary')?.textContent).toContain('3 primary + 6 companions');
  });

  it('sorts rows when clicking column headers and filters across views', async () => {
    const fixture = TestBed.createComponent(Admin);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const rowNames = () =>
      Array.from(el.querySelectorAll('.guest-cell__name')).map((n) => n.textContent?.trim());

    // Default sort: newest first (dateUpdated desc: Carlos Nov 12, Bea Nov 11, Alvin Nov 3)
    expect(rowNames()).toEqual(['Carlos Mendoza', 'Bea Santos', 'Alvin Cruz']);

    // Click "Name" header -> ascending A-Z
    const sortButtons = Array.from(el.querySelectorAll<HTMLButtonElement>('.sort-btn'));
    const nameBtn = sortButtons.find((b) => b.textContent?.includes('Name'))!;
    nameBtn.click();
    fixture.detectChanges();
    expect(rowNames()).toEqual(['Alvin Cruz', 'Bea Santos', 'Carlos Mendoza']);

    // Click "Total" header -> defaults to descending (Alvin 4, Carlos 3, Bea 2)
    const totalBtn = sortButtons.find((b) => b.textContent?.includes('Total'))!;
    totalBtn.click();
    fixture.detectChanges();
    expect(rowNames()).toEqual(['Alvin Cruz', 'Carlos Mendoza', 'Bea Santos']);

    // Click "Total" again -> ascending (Bea 2, Carlos 3, Alvin 4)
    totalBtn.click();
    fixture.detectChanges();
    expect(rowNames()).toEqual(['Bea Santos', 'Carlos Mendoza', 'Alvin Cruz']);

    // Click "Updates" header -> defaults to descending (Carlos 2, Bea 1, Alvin 0)
    const updatesBtn = sortButtons.find((b) => b.textContent?.includes('Updates'))!;
    updatesBtn.click();
    fixture.detectChanges();
    expect(rowNames()).toEqual(['Carlos Mendoza', 'Bea Santos', 'Alvin Cruz']);

    // Click "Accepting" tab -> only Carlos Mendoza
    const acceptingTab = Array.from(
      el.querySelectorAll<HTMLButtonElement>('.segmented-tabs__btn'),
    ).find((b) => b.textContent?.includes('Accepting'))!;
    acceptingTab.click();
    fixture.detectChanges();
    expect(rowNames()).toEqual(['Carlos Mendoza']);
  });

  it('opens per-guest update history modal showing update count and field diffs', async () => {
    const fixture = TestBed.createComponent(Admin);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Carlos Mendoza is the 1st row under default newest-first sort
    const historyPills = Array.from(el.querySelectorAll<HTMLButtonElement>('.history-pill'));
    expect(historyPills[0].textContent?.trim()).toBe('2');

    historyPills[0].click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(apiMock.getGuestHistory).toHaveBeenCalledWith(1);
    const modal = el.querySelector('.modal--history')!;
    expect(modal).toBeTruthy();
    expect(modal.querySelector('.update-count-badge')?.textContent?.trim()).toBe('2 updates');
    expect(modal.textContent).toContain('Ana Mendoza, Leo Mendoza');
    expect(modal.textContent).toContain('Added to invite list on');
    // Only the 2 update entries render as timeline cards (creation is shown in the origin footer)
    expect(modal.querySelectorAll('.timeline__item').length).toBe(2);
  });

  it('opens global update history modal from header button with total update count', async () => {
    const fixture = TestBed.createComponent(Admin);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const headerHistoryBtn = el.querySelector<HTMLButtonElement>('.btn--history')!;
    expect(headerHistoryBtn.textContent).toContain('3');

    headerHistoryBtn.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(apiMock.getAllHistory).toHaveBeenCalled();
    const modal = el.querySelector('.modal--history')!;
    expect(modal).toBeTruthy();
    expect(modal.querySelector('.update-count-badge')?.textContent?.trim()).toBe('3 updates');
  });

  it('shows skeleton loader while fetching initial records and sync overlay while refreshing', async () => {
    const initial$ = new Subject<{ guests: GuestRecord[]; historySummary: { totalLogs: number; totalUpdates: number } }>();
    const refresh$ = new Subject<{ guests: GuestRecord[]; historySummary: { totalLogs: number; totalUpdates: number } }>();
    apiMock.listGuests
      .mockReturnValueOnce(initial$.asObservable())
      .mockReturnValueOnce(refresh$.asObservable());

    const fixture = TestBed.createComponent(Admin);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Initial loading state: loader bar, skeleton rows, no premature empty state
    expect(el.querySelector('.table-loader-bar')).toBeTruthy();
    expect(el.querySelector('.table-loading-status')?.textContent).toContain('Loading guest records');
    expect(el.querySelectorAll('.skeleton-row').length).toBeGreaterThan(0);
    expect(el.textContent).not.toContain('Your guest list is empty');

    // Emit initial records
    initial$.next({ guests: SAMPLE_GUESTS, historySummary: { totalLogs: 4, totalUpdates: 3 } });
    initial$.complete();
    fixture.detectChanges();

    expect(el.querySelector('.table-loading-status')).toBeNull();
    expect(el.querySelectorAll('.guest-cell__name').length).toBe(3);

    // Trigger refresh -> sync overlay shown while existing rows stay mounted
    const refreshBtn = el.querySelector<HTMLButtonElement>('.btn--icon-text')!;
    refreshBtn.click();
    fixture.detectChanges();

    expect(el.querySelector('.table-sync-overlay')?.textContent).toContain('Updating records');
    expect(el.querySelectorAll('.guest-cell__name').length).toBe(3);

    refresh$.next({ guests: SAMPLE_GUESTS, historySummary: { totalLogs: 4, totalUpdates: 3 } });
    refresh$.complete();
    fixture.detectChanges();

    expect(el.querySelector('.table-sync-overlay')).toBeNull();
  });

  it('shows warning confirmation dialogs when clicking Edit, Clear, and Delete buttons', async () => {
    const fixture = TestBed.createComponent(Admin);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const rows = Array.from(el.querySelectorAll('tbody tr'));
    // Row 0 is Carlos Mendoza under default newest-first sort (accepted -> has Edit, Clear, Delete)
    const carlosRow = rows[0];

    // 1. Clicking Edit shows warning dialog first, then Proceed opens Edit modal
    const editBtn = Array.from(carlosRow.querySelectorAll<HTMLButtonElement>('.row-btn')).find((b) =>
      b.textContent?.includes('Edit'),
    )!;
    editBtn.click();
    fixture.detectChanges();

    const editWarn = el.querySelector('.modal--confirm')!;
    expect(editWarn).toBeTruthy();
    expect(editWarn.textContent).toContain('Warning:');
    expect(editWarn.textContent).toContain('Carlos Mendoza');

    const proceedBtn = editWarn.querySelector<HTMLButtonElement>('.btn--primary')!;
    proceedBtn.click();
    fixture.detectChanges();

    expect(el.querySelector('.modal--confirm')).toBeNull();
    const editForm = el.querySelector('.modal--form')!;
    expect(editForm).toBeTruthy();
    expect(editForm.querySelector('.warning-callout')?.textContent).toContain('Update History');
    editForm.querySelector<HTMLButtonElement>('.modal__close')!.click();
    fixture.detectChanges();

    // 2. Clicking Clear shows warning dialog before calling updateGuest
    const clearBtn = Array.from(carlosRow.querySelectorAll<HTMLButtonElement>('.row-btn')).find((b) =>
      b.textContent?.includes('Clear'),
    )!;
    clearBtn.click();
    fixture.detectChanges();

    const clearWarn = el.querySelector('.modal--confirm')!;
    expect(clearWarn).toBeTruthy();
    expect(clearWarn.textContent).toContain('Warning:');
    expect(clearWarn.textContent).toContain('Clear RSVP for Carlos Mendoza?');
    expect(apiMock.updateGuest).not.toHaveBeenCalled();
    clearWarn.querySelector<HTMLButtonElement>('.btn--subtle')!.click();
    fixture.detectChanges();

    // 3. Clicking Delete shows permanent deletion warning dialog before calling deleteGuest
    const deleteBtn = carlosRow.querySelector<HTMLButtonElement>('.row-btn--danger')!;
    deleteBtn.click();
    fixture.detectChanges();

    const delWarn = el.querySelector('.modal--confirm')!;
    expect(delWarn).toBeTruthy();
    expect(delWarn.textContent).toContain('Warning: This cannot be undone');
    expect(apiMock.deleteGuest).not.toHaveBeenCalled();
  });

  it('auto-scrolls when clicking KPI tiles, switches between Table and Grid views, and opens full Guest Details modal', async () => {
    const fixture = TestBed.createComponent(Admin);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const workspace = el.querySelector('#admin-guest-workspace') as HTMLElement;
    const scrollSpy = vi.fn();
    workspace.scrollIntoView = scrollSpy;
    vi.spyOn(document, 'getElementById').mockImplementation((id) =>
      id === 'admin-guest-workspace' ? workspace : null,
    );

    // Clicking "Accepting" KPI tile filters and auto-scrolls to guest workspace
    const acceptingTile = el.querySelector<HTMLButtonElement>('.kpi-card--yes')!;
    acceptingTile.click();
    fixture.detectChanges();
    await Promise.resolve();

    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(el.querySelectorAll('tbody tr').length).toBe(1);

    // Click "Details" button in Table view -> opens full Guest Details modal
    const detailsBtn = el.querySelector<HTMLButtonElement>('.row-btn--detail')!;
    detailsBtn.click();
    fixture.detectChanges();

    const detailModal = el.querySelector('.modal--detail')!;
    expect(detailModal).toBeTruthy();
    expect(detailModal.textContent).toContain('Carlos Mendoza');
    expect(detailModal.textContent).toContain('Ana Mendoza');
    expect(detailModal.textContent).toContain('Excited to celebrate!');
    detailModal.querySelector<HTMLButtonElement>('.modal__close')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.modal--detail')).toBeNull();

    // Switch to Grid view -> renders guest cards
    const gridBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('.view-toggle__btn')).find((b) =>
      b.textContent?.includes('Grid'),
    )!;
    gridBtn.click();
    fixture.detectChanges();

    expect(el.querySelector('table.data-table')).toBeNull();
    expect(el.querySelectorAll('.guest-card').length).toBe(1);
    expect(el.querySelector('.guest-card')?.textContent).toContain('Carlos Mendoza');
  });
});
