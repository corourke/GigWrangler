import React from 'react';
import { entryTypeBadge } from '../../utils/scheduleEntryTypes';
import {
  Check,
  Clock,
  Download,
  FileText,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  Share2,
  Star,
  Users,
  X,
} from 'lucide-react';
import MarkdownContent from '../MarkdownContent';
import { Card, CardContent } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';
import { toast } from 'sonner';
import { useCrewArrivals, useDayOfShowDocuments, useKeepDayOfShowSheet, useMyArrival } from './useDayOfShowData';
import { getSavedDocument, SAVE_REFUSAL } from '../../services/mobile/dayOfShowFiles.service';
import type { DayOfShowFile } from '../../utils/idb/store';
import { addressLines, mapsHref, smsHref, telHref } from '../../utils/contactLinks';
import { formatFileSize } from '../../utils/fileSize';
import { formatDateTimeDisplay, formatForDateTimeInput, formatInTimeZone, formatTimeDisplay, isGigAllDay, parseLocalToUTC } from '../../utils/dateUtils';
import { arrivalTimeLabel, arrivalWindowOpen } from '../../utils/crewArrival';
import { GIG_STATUS_CONFIG, ORG_ROLE_CONFIG, SCHEDULE_ACTIVITY_CONFIG } from '../../utils/supabase/constants';
import { getAttachmentUrl } from '../../services/attachment.service';
import type { DayOfShowDocument, DayOfShowParticipant, DayOfShowPerson, DayOfShowSheet } from '../../services/mobile/dayOfShow.service';
import type { GigStatus, OrganizationRole } from '../../utils/supabase/types';


const SECTION_TITLE = 'text-[11px] font-semibold flex items-center gap-1.5 text-muted-foreground mb-2 uppercase tracking-wide';
const ACTION = 'inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-md border border-border text-xs font-medium bg-background active:bg-muted';

/**
 * A gig's day-of-show sheet (§3e): schedule, venue, contacts, crew and documents. Shown on the
 * Today tab and, for any gig, at /gigs/:id/day-sheet (#445).
 */
export default function DaySheet({ sheet, isOffline, onViewGigDetail }: { sheet: DayOfShowSheet; isOffline: boolean; onViewGigDetail: (id: string) => void }) {
  const { gig } = sheet;
  const tz = gig.timezone || undefined;
  const status = GIG_STATUS_CONFIG[gig.status as GigStatus];
  const savedAt = formatInTimeZone(new Date(sheet.saved_at), tz, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });

  return (
    <>
      <Card style={{ gap: 0 }}>
        <CardContent className="p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-lg font-bold leading-tight">{gig.title}</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {formatDateTimeDisplay(gig.start, gig.end ?? gig.start, tz, isGigAllDay(gig))}
              </p>
            </div>
            {status && (
              <Badge variant="outline" className={cn('text-[10px] shrink-0', status.color)}>{status.label}</Badge>
            )}
          </div>
          <KeepRow sheet={sheet} isOffline={isOffline} />
          <ArrivalRow sheet={sheet} />
          <div className="flex items-center justify-between mt-2">
            <span className="text-[10px] text-muted-foreground">{sheet.kept ? `Saved on this phone · ${savedAt}` : `Updated ${savedAt}`}</span>
            {!isOffline && (
              <button type="button" className="text-xs text-primary font-medium" onClick={() => onViewGigDetail(gig.id)}>
                Open gig
              </button>
            )}
          </div>
        </CardContent>
      </Card>

      <ScheduleSection sheet={sheet} />
      <VenueSection sheet={sheet} />
      <NotesSection sheet={sheet} />
      {sheet.participants ? (
        <ParticipantsSection participants={sheet.participants} />
      ) : (
        // A sheet saved before Participants existed keeps its Contacts until it refreshes.
        <PeopleSection title="Contacts" people={sheet.contacts} />
      )}
      <CrewSection sheet={sheet} isOffline={isOffline} />
      <DocumentsSection sheet={sheet} isOffline={isOffline} />
    </>
  );
}

/**
 * "I've arrived" for a crew member with a Confirmed or Invited assignment, from 12 hours before the
 * gig starts to 12 hours after it ends (#458). Once recorded: the time, with Undo, unless a Manager
 * or Admin set it. Offline, a change says it will send when the phone is online.
 */
function ArrivalRow({ sheet }: { sheet: DayOfShowSheet }) {
  const { canCheckIn, arrival, record, undo } = useMyArrival(sheet);
  if (!canCheckIn) return null;
  if (!arrival) {
    if (!arrivalWindowOpen(sheet.gig)) return null;
    return (
      <div className="mt-2">
        <Button className="w-full" disabled={record.isPending} onClick={() => record.mutate()}>
          {record.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : null}
          I've arrived
        </Button>
      </div>
    );
  }
  const time = arrivalTimeLabel(arrival.arrived_at, sheet.gig.timezone);
  return (
    <div className="mt-2 rounded-md border px-2 py-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium">{arrival.pending ? `Arrived ${time} · will send when you're online` : `Arrived ${time}`}</span>
        {!arrival.by_manager && (
          <button type="button" className="text-xs font-medium underline disabled:opacity-50" disabled={undo.isPending} onClick={() => undo.mutate()}>
            Undo
          </button>
        )}
      </div>
      {arrival.by_manager && <p className="text-[10px] text-muted-foreground mt-0.5">A manager set your arrival time.</p>}
    </div>
  );
}

/** Save on this phone, or Saved on this phone · Remove (#445). Saving needs a connection. */
function KeepRow({ sheet, isOffline }: { sheet: DayOfShowSheet; isOffline: boolean }) {
  const { keep, forget } = useKeepDayOfShowSheet(sheet.gig_id);
  if (sheet.kept) {
    return (
      <div className="flex items-center justify-between mt-2 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-1.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
          <Check className="w-3.5 h-3.5" aria-hidden="true" />
          Saved on this phone
        </span>
        <button
          type="button"
          className="text-xs font-medium text-emerald-900 underline disabled:opacity-50"
          disabled={forget.isPending}
          onClick={() => forget.mutate(undefined, { onError: () => toast.error("Couldn't remove it. Try again.") })}
        >
          Remove
        </button>
      </div>
    );
  }
  if (isOffline) return null;
  return (
    <button
      type="button"
      className={cn(ACTION, 'w-full mt-2')}
      disabled={keep.isPending}
      onClick={() =>
        keep.mutate(undefined, {
          onSuccess: ({ roomShort }) => {
            if (roomShort) toast.error("Not enough room on this phone for this gig's documents. Remove a saved gig first.");
            else toast.success('Saved on this phone');
          },
          onError: () => toast.error("Couldn't save it. Try again."),
        })
      }
    >
      {keep.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
      Save on this phone
    </button>
  );
}

function ScheduleSection({ sheet }: { sheet: DayOfShowSheet }) {
  const tz = sheet.gig.timezone || undefined;
  const dayOf = (iso: string) => formatInTimeZone(iso, tz, { weekday: 'short', month: 'short', day: 'numeric' });
  const multiDay = new Set(sheet.schedule.map((e) => dayOf(e.start_time))).size > 1;
  return (
    <Card style={{ gap: 0 }}>
      <CardContent className="p-3">
        <p className={SECTION_TITLE}><Clock className="w-3.5 h-3.5" />Schedule</p>
        {sheet.schedule.length === 0 ? (
          <p className="text-sm text-muted-foreground">No schedule yet.</p>
        ) : (
          <div className="divide-y divide-border/50">
            {sheet.schedule.map((e, i) => {
              const config = SCHEDULE_ACTIVITY_CONFIG[e.activity_type];
              const showDay = multiDay && (i === 0 || dayOf(sheet.schedule[i - 1].start_time) !== dayOf(e.start_time));
              return (
                <div key={e.id}>
                  {showDay && <p className="text-[10px] font-semibold text-muted-foreground pt-2">{dayOf(e.start_time)}</p>}
                  <div className="py-2 flex items-center gap-3">
                    <span className="w-20 shrink-0 text-right text-sm font-semibold tabular-nums">{formatTimeDisplay(e.start_time, tz)}</span>
                    <span className={cn('text-xs font-semibold px-1.5 py-0.5 rounded', config?.color || 'bg-gray-100 text-gray-700')}>
                      {e.label || config?.label || e.activity_type}
                    </span>
                    {(() => {
                      const badge = entryTypeBadge(e.entry_type, e.label || config?.label || e.activity_type);
                      return badge ? <span className="text-[10px] font-medium text-muted-foreground border rounded px-1">{badge}</span> : null;
                    })()}
                    {e.act_name && <span className="text-xs text-muted-foreground truncate">{e.act_name}</span>}
                    {e.end_time && <span className="ml-auto text-[10px] text-muted-foreground tabular-nums">to {formatTimeDisplay(e.end_time, tz)}</span>}
                  </div>
                  {e.notes && (
                    <p className="text-xs text-muted-foreground pb-2 pl-[92px] whitespace-pre-wrap break-words">
                      {e.notes}{e.notes_truncated ? ' Shortened on this phone.' : ''}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function VenueSection({ sheet }: { sheet: DayOfShowSheet }) {
  const venue = sheet.venue;
  if (!venue) return null;
  const directions = mapsHref(venue);
  const call = telHref(venue.phone_number);
  return (
    <Card style={{ gap: 0 }}>
      <CardContent className="p-3">
        <p className={SECTION_TITLE}><MapPin className="w-3.5 h-3.5" />Venue</p>
        <p className="text-sm font-semibold">{venue.name}</p>
        <div className="text-sm text-muted-foreground select-text">
          {addressLines(venue).map((line) => <div key={line}>{line}</div>)}
        </div>
        {venue.phone_number && <p className="text-sm select-text mt-1 tabular-nums">{venue.phone_number}</p>}
        <div className="flex gap-2 mt-2">
          {directions && (
            <a className={ACTION} href={directions} target="_blank" rel="noopener noreferrer">
              <Navigation className="w-4 h-4" />Directions
            </a>
          )}
          {call && (
            <a className={ACTION} href={call} aria-label={`Call ${venue.name}`}>
              <Phone className="w-4 h-4" />Call
            </a>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function PeopleSection({ title, people }: { title: string; people: DayOfShowPerson[] }) {
  if (people.length === 0) return null;
  return (
    <Card style={{ gap: 0 }}>
      <CardContent className="p-3">
        <p className={SECTION_TITLE}><Users className="w-3.5 h-3.5" />{title}</p>
        <div className="divide-y divide-border/50">
          {people.map((p) => <PersonRow key={p.key} person={p} />)}
        </div>
      </CardContent>
    </Card>
  );
}

/** The gig's notes, as Markdown, collapsed when long (#470). */
const NOTES_COLLAPSE_CHARS = 600;
const NOTES_COLLAPSE_LINES = 8;
function NotesSection({ sheet }: { sheet: DayOfShowSheet }) {
  const notes = sheet.gig.notes;
  const [open, setOpen] = React.useState(false);
  if (!notes) return null;
  const long = notes.length > NOTES_COLLAPSE_CHARS || notes.split('\n').length > NOTES_COLLAPSE_LINES;
  return (
    <Card style={{ gap: 0 }}>
      <CardContent className="p-3">
        <p className={SECTION_TITLE}><FileText className="w-3.5 h-3.5" />Notes</p>
        <div
          className={cn('text-sm break-words [&_p:last-child]:mb-0', long && !open && 'max-h-44 overflow-hidden')}
        >
          <MarkdownContent>{notes}</MarkdownContent>
        </div>
        {long && (
          <button type="button" className="text-xs font-medium underline mt-1" onClick={() => setOpen((v) => !v)}>
            {open ? 'Show less' : 'Show more'}
          </button>
        )}
        {sheet.gig.notes_truncated && (
          <p className="text-[10px] text-muted-foreground mt-1">Shortened on this phone. Open the full gig page online for the rest.</p>
        )}
      </CardContent>
    </Card>
  );
}

/** Every organization on the gig with its role and contacts, the client starred (#470). */
function ParticipantsSection({ participants }: { participants: DayOfShowParticipant[] }) {
  if (participants.length === 0) return null;
  return (
    <Card style={{ gap: 0 }}>
      <CardContent className="p-3">
        <p className={SECTION_TITLE}><Users className="w-3.5 h-3.5" />Participants</p>
        <div className="divide-y divide-border/50">
          {participants.map((p) => {
            const roleColor = ORG_ROLE_CONFIG[p.role as OrganizationRole]?.color ?? 'bg-gray-100 text-gray-700';
            const orgCall = !p.contacts[0]?.phone ? telHref(p.org_phone) : null;
            const orgText = !p.contacts[0]?.phone ? smsHref(p.org_phone) : null;
            return (
              <div key={p.key} className="py-2">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold">{p.org_name}</p>
                  {p.is_client && <Star aria-label="Client" className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />}
                  <Badge className={cn('text-[10px] border-0', roleColor)}>{p.role}</Badge>
                </div>
                {orgCall && (
                  <div className="flex gap-2 mt-1.5">
                    <a className={ACTION} href={orgCall} aria-label={`Call ${p.org_name}`}><Phone className="w-4 h-4" />Call</a>
                    {orgText && <a className={ACTION} href={orgText} aria-label={`Text ${p.org_name}`}><MessageSquare className="w-4 h-4" />Text</a>}
                    <span className="self-center text-xs text-muted-foreground tabular-nums">{p.org_phone}</span>
                  </div>
                )}
                {p.contacts.map((c) => <PersonRow key={c.key} person={c} />)}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function PersonRow({ person, children }: { person: DayOfShowPerson; children?: React.ReactNode }) {
  const call = telHref(person.phone);
  const text = smsHref(person.phone);
  const detail = [person.title, person.is_primary ? 'Primary' : null, person.org_name && `${person.org_name}${person.org_role ? ` (${person.org_role})` : ''}`]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="py-2">
      <p className="text-sm font-medium">{person.name}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      {person.phone && <p className="text-sm select-text tabular-nums mt-0.5">{person.phone}</p>}
      {person.email && <p className="text-xs select-text text-muted-foreground break-all">{person.email}</p>}
      {(call || person.email) && (
        <div className="flex gap-2 mt-1.5">
          {call && <a className={ACTION} href={call} aria-label={`Call ${person.name}`}><Phone className="w-4 h-4" />Call</a>}
          {text && <a className={ACTION} href={text} aria-label={`Text ${person.name}`}><MessageSquare className="w-4 h-4" />Text</a>}
          {person.email && (
            <a className={ACTION} href={`mailto:${person.email}`} aria-label={`Email ${person.name}`}><Mail className="w-4 h-4" />Email</a>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

/** The crew list; for Admins and Managers who manage a person, with their arrival time (#458). */
function CrewSection({ sheet, isOffline }: { sheet: DayOfShowSheet; isOffline: boolean }) {
  const crew = useCrewArrivals(sheet);
  const all = [...sheet.crew, ...(sheet.crew_others ?? [])];
  if (all.length === 0) return null;
  // A person on two slots is two lines; their arrival (and its controls) shows once, on the first.
  const linesOf = new Map<string, DayOfShowSheet['crew']>();
  for (const p of all) if (p.user_id) linesOf.set(p.user_id, [...(linesOf.get(p.user_id) ?? []), p]);
  // Admins and Managers of any organization on the gig get other organizations' crew from the server (#466): they see times.
  const viewsRoster = (sheet.crew_others ?? []).length > 0;
  const shown = new Set<string>();
  return (
    <Card style={{ gap: 0 }}>
      <CardContent className="p-3">
        <p className={SECTION_TITLE}><Users className="w-3.5 h-3.5" />Crew</p>
        <div className="divide-y divide-border/50">
          {all.map((p) => {
            const lines = p.user_id ? (linesOf.get(p.user_id) ?? [p]) : [p];
            const first = !p.user_id || !shown.has(p.user_id);
            if (p.user_id) shown.add(p.user_id);
            const manages = lines.some((l) => crew.canManage(l));
            return (
              <PersonRow key={p.key} person={p}>
                {first && p.user_id && (manages || (viewsRoster && !crew.isOwn(p.user_id))) && (
                  <CrewArrivalLine
                    sheet={sheet}
                    person={p}
                    mayCheckIn={lines.some((l) => l.status === 'Confirmed' || l.status === 'Invited')}
                    mayChange={manages}
                    crew={crew}
                    isOffline={isOffline}
                  />
                )}
              </PersonRow>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function CrewArrivalLine({ sheet, person, mayCheckIn, mayChange, crew, isOffline }: {
  sheet: DayOfShowSheet;
  person: DayOfShowSheet['crew'][number];
  mayCheckIn: boolean;
  /** False: the time is shown read-only (an Admin or Manager of another organization). */
  mayChange: boolean;
  crew: ReturnType<typeof useCrewArrivals>;
  isOffline: boolean;
}) {
  const tz = sheet.gig.timezone;
  const userId = person.user_id as string;
  const arrival = crew.arrivalOf(userId);
  const [editing, setEditing] = React.useState<string | null>(null);
  const busy = crew.set.isPending || crew.clear.isPending;
  const smallButton = 'text-xs font-medium underline disabled:opacity-50';

  return (
    <div className="mt-1.5">
      <p className="text-xs font-medium">{arrival ? `Arrived ${arrivalTimeLabel(arrival.arrived_at, tz)}` : 'Not arrived yet'}</p>
      {editing !== null ? (
        <div className="flex items-center gap-2 mt-1">
          <input
            type="datetime-local"
            aria-label={`Arrival time for ${person.name}`}
            className="text-xs border rounded px-1 py-0.5"
            value={editing}
            onChange={(e) => setEditing(e.target.value)}
          />
          <button
            type="button"
            className={smallButton}
            disabled={busy || !editing}
            onClick={() =>
              crew.set.mutate(
                { userId, at: new Date(parseLocalToUTC(editing, tz || undefined)) },
                { onSuccess: () => setEditing(null) },
              )
            }
          >
            Save
          </button>
          <button type="button" className={smallButton} onClick={() => setEditing(null)}>Cancel</button>
        </div>
      ) : (
        mayChange && !isOffline && (
          <div className="flex items-center gap-3 mt-1">
            {arrival ? (
              <>
                <button type="button" className={smallButton} aria-label={`Edit time for ${person.name}`} disabled={busy}
                  onClick={() => setEditing(formatForDateTimeInput(arrival.arrived_at, tz || undefined))}>
                  Edit time
                </button>
                <button type="button" className={smallButton} aria-label={`Clear ${person.name}`} disabled={busy}
                  onClick={() => crew.clear.mutate({ userId })}>
                  Clear
                </button>
              </>
            ) : (
              mayCheckIn && (
                <button type="button" className={smallButton} aria-label={`Check in ${person.name}`} disabled={busy}
                  onClick={() => crew.set.mutate({ userId, at: new Date() })}>
                  Check in
                </button>
              )
            )}
          </div>
        )
      )}
    </div>
  );
}

function DocumentsSection({ sheet, isOffline }: { sheet: DayOfShowSheet; isOffline: boolean }) {
  const { saved, save } = useDayOfShowDocuments(sheet);
  const [viewing, setViewing] = React.useState<DayOfShowFile | null>(null);
  const documents = sheet.documents;
  if (documents.length === 0) return null;

  // Not saved: as AttachmentManager, open the tab inside the tap, then send it to the signed link.
  const openOnline = async (doc: DayOfShowDocument) => {
    const tab = window.open('about:blank', '_blank');
    try {
      const url = await getAttachmentUrl(doc.file_path);
      if (tab) {
        tab.opener = null;
        tab.location.replace(url);
      } else {
        window.location.assign(url);
      }
    } catch {
      tab?.close();
      toast.error('Failed to open document');
    }
  };

  // Saved: open the phone's copy in the app (works offline and in the installed app).
  const openSaved = async (doc: DayOfShowDocument) => {
    const file = await getSavedDocument(doc.id).catch(() => undefined);
    if (file) setViewing(file);
    else if (!isOffline) void openOnline(doc);
    else toast.error('Not saved on this phone');
  };

  const saveForOffline = async (doc: DayOfShowDocument) => {
    const result = await save.mutateAsync(doc).catch(() => ({ saved: false as const, reason: 'error' as const }));
    if (!result.saved) toast.error(SAVE_REFUSAL[result.reason]);
  };

  return (
    <Card style={{ gap: 0 }}>
      <CardContent className="p-3">
        <p className={SECTION_TITLE}><FileText className="w-3.5 h-3.5" />Documents</p>
        <div className="divide-y divide-border/50">
          {documents.map((doc) => {
            const copy = saved[doc.id];
            const saving = save.isPending && save.variables?.id === doc.id;
            return (
              <div key={doc.id} className="py-2">
                <button
                  type="button"
                  disabled={isOffline && !copy}
                  onClick={() => (copy ? openSaved(doc) : openOnline(doc))}
                  className="w-full text-left text-sm font-medium text-primary disabled:text-muted-foreground flex items-center gap-2"
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  <span className="truncate">{doc.file_name}</span>
                </button>
                {copy ? (
                  <p className="text-[10px] text-muted-foreground mt-0.5">Saved on this phone · {formatFileSize(copy.size)}</p>
                ) : isOffline ? (
                  <p className="text-[10px] text-muted-foreground mt-0.5">Not saved on this phone – connect to open</p>
                ) : (
                  <button
                    type="button"
                    className="text-[11px] text-primary font-medium mt-1 inline-flex items-center gap-1 disabled:opacity-60"
                    aria-label={`Save ${doc.file_name} for offline`}
                    disabled={saving}
                    onClick={() => saveForOffline(doc)}
                  >
                    {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                    Save for offline
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
      {viewing && <DocumentViewer file={viewing} onClose={() => setViewing(null)} />}
    </Card>
  );
}

/** A saved document, full screen in the app: an image, a PDF, or (other types) Share to open it elsewhere. */
function DocumentViewer({ file, onClose }: { file: DayOfShowFile; onClose: () => void }) {
  const [url] = React.useState(() => URL.createObjectURL(file.blob));
  React.useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const shareable = React.useMemo(() => {
    if (typeof navigator === 'undefined' || !navigator.canShare || typeof File === 'undefined') return null;
    const f = new File([file.blob], file.file_name, { type: file.type });
    return navigator.canShare({ files: [f] }) ? f : null;
  }, [file]);
  const share = () => {
    if (shareable) void navigator.share({ files: [shareable], title: file.file_name }).catch(() => {});
  };

  const isImage = file.type.startsWith('image/');
  const isPdf = file.type === 'application/pdf';
  return (
    <div role="dialog" aria-modal="true" aria-label={file.file_name} className="fixed inset-0 z-50 bg-background flex flex-col">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
        <span className="flex-1 min-w-0 truncate text-sm font-semibold">{file.file_name}</span>
        {shareable && (
          <Button variant="ghost" size="sm" onClick={share} className="h-9 gap-1"><Share2 className="w-4 h-4" />Share</Button>
        )}
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose} className="h-9 w-9"><X className="w-5 h-5" /></Button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto">
        {isImage ? (
          <img src={url} alt={file.file_name} className="w-full h-auto" />
        ) : isPdf ? (
          <iframe src={url} title={file.file_name} className="w-full h-full border-0" />
        ) : (
          <p className="p-6 text-sm text-muted-foreground text-center">
            This file can't be shown here.{shareable ? ' Use Share to open it in another app.' : ''}
          </p>
        )}
      </div>
    </div>
  );
}
