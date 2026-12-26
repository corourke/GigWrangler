import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { TWO_FACTOR_ROLE_LABELS, type TwoFactorRoles } from '../services/signInRules.service';
import { Bell, Check, X, Loader2, AlertTriangle, CalendarClock, CalendarX, UserCheck, UserX, Briefcase, CircleDollarSign, ShieldCheck } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { useAuth } from '../contexts/AuthContext';
import { useNav } from '../routes/useNav';
import { queryKeys, invalidateAfterAssignmentChange } from '../lib/queryKeys';
import { fetchMyAssignmentState, setMyAssignmentStatus } from '../services/mobile/myAssignments.service';
import { useNotifications, useMarkNotificationRead } from '../hooks/useNotifications';
import type {
  SignInRuleLoosenedPayload,
  AccessRequestCreatedPayload,
  AccessRequestOutcomePayload,
  InvitationAcceptedPayload,
  HealthCheckFailurePayload,
  AssignmentNotificationPayload,
  GigChangedPayload,
  PaymentReminderPayload,
  Notification,
} from '../utils/supabase/types';

const HEALTH_CHECK_LABELS: Record<HealthCheckFailurePayload['check'], string> = {
  supabase: 'Supabase',
  google_places: 'Google Places',
  sentry: 'Sentry',
};

/**
 * Generic notification feed (issue #52): every alert type (access-request
 * events today, health-check failures later) is one row in `notifications`,
 * read/unread. Domain tables like access_requests stay the durable,
 * resolvable record — this is purely the "something happened" side-channel,
 * so an event can go stale relative to a request someone else already
 * resolved. Clicking through and resolving it, or dismissing the notice
 * directly, both mark it read.
 */
/** "date", "date and venue", "date, time and venue". */
function listOf(words: string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

const CHANGE_ORDER = ['date', 'time', 'venue'] as const;

/** "2 payments are due today · 1 is overdue" (the push says the same, without the organization). */
function paymentReminderText(due: number, overdue: number): string {
  const are = (n: number) => (n === 1 ? 'A payment is' : `${n} payments are`);
  if (due && overdue) return `${are(due)} due today · ${overdue} ${overdue === 1 ? 'is' : 'are'} overdue`;
  if (due) return `${are(due)} due today`;
  if (overdue) return `${are(overdue)} overdue`;
  return 'Payments need attention';
}

/**
 * Accept and Decline under an invite (#457): while it is open. Once answered (here or elsewhere)
 * it says what was answered; if the gig is cancelled or over, or the spot was taken away, "No
 * longer needed". While the state is unknown (offline, loading) it shows nothing extra.
 */
function InviteReply({ assignmentId, gigId, userId, onReplied }: { assignmentId: string; gigId?: string; userId: string; onReplied: () => void }) {
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: queryKeys.inviteState(userId, assignmentId),
    queryFn: () => fetchMyAssignmentState(assignmentId),
    staleTime: 30_000,
    retry: false,
  });
  const [answered, setAnswered] = useState<'Confirmed' | 'Declined' | null>(null);
  const reply = useMutation({
    mutationFn: (status: 'Confirmed' | 'Declined') => setMyAssignmentStatus(assignmentId, status),
    onSuccess: (_r, status) => {
      setAnswered(status);
      toast.success(status === 'Confirmed' ? 'Accepted' : 'Declined');
      void invalidateAfterAssignmentChange(queryClient, { gigId });
      void queryClient.invalidateQueries({ queryKey: queryKeys.needsYouInvites(userId) });
      onReplied();
    },
    onError: () => toast.error("Couldn't send your reply. Try again."),
  });

  const shown = answered ?? state.data;
  if (!shown) return null;
  const note = 'px-2 pb-2 pl-8 text-xs text-muted-foreground';
  if (shown === 'closed') return <p className={note}>No longer needed</p>;
  if (shown === 'Confirmed') return <p className={note}>You accepted this.</p>;
  if (shown === 'Declined') return <p className={note}>You declined this.</p>;
  return (
    <div className="flex gap-2 px-2 pb-2 pl-8">
      <Button size="sm" className="h-8" disabled={reply.isPending} onClick={() => reply.mutate('Confirmed')}>Accept</Button>
      <Button size="sm" variant="outline" className="h-8" disabled={reply.isPending} onClick={() => reply.mutate('Declined')}>Decline</Button>
    </div>
  );
}

/** A request for Viewer or Staff is a request to join the organization. */
const isJoinRole = (role: string) => role === 'Viewer' || role === 'Staff';

export default function NotificationBell() {
  const { user, organizations, selectOrganization } = useAuth();
  const nav = useNav();

  const notificationsQuery = useNotifications(user?.id);
  const markRead = useMarkNotificationRead(user?.id);

  const notifications = notificationsQuery.data ?? [];
  const totalCount = notifications.length;

  // Admins decide every request and Managers decide requests to join, on the Team screen.
  const decidingMemberships = organizations.filter((m) => m.role === 'Admin' || m.role === 'Manager');

  const goToAccessRequest = (organizationId: string) => {
    const membership = decidingMemberships.find((m) => m.organization.id === organizationId);
    if (membership) {
      selectOrganization(membership.organization);
      nav.toTeam();
    } else {
      nav.toModeratorQueue();
    }
  };

  const goToOrgTeam = (organizationId: string) => {
    const membership = organizations.find((m) => m.organization.id === organizationId);
    if (membership) selectOrganization(membership.organization);
    nav.toTeam();
  };

  const handleCreatedClick = (notification: Notification) => {
    const payload = notification.payload as AccessRequestCreatedPayload;
    markRead.mutate(notification.id);
    goToAccessRequest(payload.organization_id);
  };

  const handleInvitationAcceptedClick = (notification: Notification) => {
    const payload = notification.payload as InvitationAcceptedPayload;
    markRead.mutate(notification.id);
    goToOrgTeam(payload.organization_id);
  };

  // Gig, staffing and payment notifications open their screen in the organization they belong to.
  const openIn = (notification: Notification, organizationId: string, go: () => void) => {
    markRead.mutate(notification.id);
    const membership = organizations.find((m) => m.organization.id === organizationId);
    if (membership) selectOrganization(membership.organization);
    go();
  };

  const handleDismiss = (notification: Notification) => {
    markRead.mutate(notification.id);
  };

  if (!user) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="relative flex items-center justify-center w-10 h-10 rounded-full hover:bg-accent transition-colors" aria-label="Notifications">
          <Bell className="w-5 h-5 text-foreground" />
          {totalCount > 0 && (
            <Badge className="absolute -top-1 -right-1 h-5 min-w-5 px-1 flex items-center justify-center rounded-full bg-destructive text-white text-xs">
              {totalCount > 9 ? '9+' : totalCount}
            </Badge>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        <DropdownMenuSeparator />

        {totalCount === 0 && (
          <div className="px-2 py-4 text-sm text-muted-foreground text-center">You're all caught up.</div>
        )}

        {notifications.map((notification) => {
          const isPending = markRead.isPending && markRead.variables === notification.id;

          if (notification.type === 'access_request.created') {
            const payload = notification.payload as AccessRequestCreatedPayload;
            return (
              <DropdownMenuItem
                key={notification.id}
                onClick={() => handleCreatedClick(notification)}
                className="flex items-start gap-2 whitespace-normal"
              >
                <div className="flex-1">
                  <p className="text-sm">
                    {isJoinRole(payload.requested_role) ? (
                      <>
                        <strong>{payload.requester_name}</strong> asked to join {payload.organization_name} as{' '}
                        <strong>{payload.requested_role}</strong>.
                      </>
                    ) : (
                      <>
                        <strong>{payload.requester_name}</strong> requested <strong>{payload.requested_role}</strong>{' '}
                        on {payload.organization_name}.
                      </>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                  </p>
                </div>
                {isPending && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
              </DropdownMenuItem>
            );
          }

          if (notification.type === 'access_request.outcome') {
            const payload = notification.payload as AccessRequestOutcomePayload;
            return (
              <DropdownMenuItem
                key={notification.id}
                onSelect={(e) => {
                  e.preventDefault();
                  handleDismiss(notification);
                }}
                className="flex items-start gap-2 whitespace-normal"
              >
                {payload.status === 'approved' ? (
                  <Check className="w-4 h-4 text-green-600 mt-0.5 shrink-0" />
                ) : (
                  <X className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
                )}
                <div className="flex-1">
                  <p className="text-sm">
                    {isJoinRole(payload.requested_role) ? (
                      <>Your request to join {payload.organization_name} was {payload.status}.</>
                    ) : (
                      <>
                        Your request for <strong>{payload.requested_role}</strong> on {payload.organization_name} was{' '}
                        {payload.status}.
                      </>
                    )}
                  </p>
                  {payload.response_message && (
                    <p className="text-xs text-muted-foreground mt-1">{payload.response_message}</p>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                  </p>
                </div>
                {isPending && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
              </DropdownMenuItem>
            );
          }

          if (notification.type === 'sign_in_rule.loosened') {
            const payload = notification.payload as SignInRuleLoosenedPayload;
            const roleLabel = (v: string) => TWO_FACTOR_ROLE_LABELS[v as TwoFactorRoles] ?? v;
            return (
              <DropdownMenuItem
                key={notification.id}
                onClick={() => {
                  markRead.mutate(notification.id);
                  nav.toSignInRules();
                }}
                className="flex items-start gap-2 whitespace-normal"
              >
                <ShieldCheck className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm">
                    <strong>{payload.changed_by_name || 'A platform moderator'}</strong> changed the two-factor sign-in rule
                    from {roleLabel(payload.from)} to {roleLabel(payload.to)}.
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                  </p>
                </div>
              </DropdownMenuItem>
            );
          }

          if (notification.type === 'health_check.failure') {
            const payload = notification.payload as HealthCheckFailurePayload;
            return (
              <DropdownMenuItem
                key={notification.id}
                onSelect={(e) => {
                  e.preventDefault();
                  handleDismiss(notification);
                }}
                className="flex items-start gap-2 whitespace-normal"
              >
                <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm">
                    <strong>{HEALTH_CHECK_LABELS[payload.check] ?? payload.check}</strong> health check failed.
                  </p>
                  {payload.detail && <p className="text-xs text-muted-foreground mt-1">{payload.detail}</p>}
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                  </p>
                </div>
                {isPending && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
              </DropdownMenuItem>
            );
          }

          if (notification.type === 'invitation.accepted') {
            const payload = notification.payload as InvitationAcceptedPayload;
            return (
              <DropdownMenuItem
                key={notification.id}
                onClick={() => handleInvitationAcceptedClick(notification)}
                className="flex items-start gap-2 whitespace-normal"
              >
                <Check className="w-4 h-4 text-green-600 mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm">
                    <strong>{payload.accepted_user_name}</strong> accepted your invitation to{' '}
                    {payload.organization_name}.
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                  </p>
                </div>
                {isPending && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
              </DropdownMenuItem>
            );
          }

          if (
            notification.type === 'assignment.requested' ||
            notification.type === 'assignment.accepted' ||
            notification.type === 'assignment.declined'
          ) {
            const payload = notification.payload as AssignmentNotificationPayload;
            const role = payload.role_name || 'a role';
            const Icon = notification.type === 'assignment.requested' ? Briefcase
              : notification.type === 'assignment.accepted' ? UserCheck : UserX;
            return (
              <Fragment key={notification.id}>
              <DropdownMenuItem
                onClick={() => openIn(notification, payload.organization_id, () => nav.viewGig(payload.gig_id))}
                className="flex items-start gap-2 whitespace-normal"
              >
                <Icon className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm">
                    {notification.type === 'assignment.requested' ? (
                      <>
                        You've been asked to work <strong>{role}</strong> on <strong>{payload.gig_title}</strong>
                        {payload.gig_date ? ` (${payload.gig_date})` : ''}.
                      </>
                    ) : (
                      <>
                        <strong>{payload.first_name || 'Someone'}</strong>{' '}
                        {notification.type === 'assignment.accepted' ? 'accepted' : 'declined'} <strong>{role}</strong> on{' '}
                        <strong>{payload.gig_title}</strong>.
                      </>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                  </p>
                </div>
                {isPending && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
              </DropdownMenuItem>
              {notification.type === 'assignment.requested' && payload.assignment_id && user && (
                <InviteReply assignmentId={payload.assignment_id} gigId={payload.gig_id} userId={user.id} onReplied={() => markRead.mutate(notification.id)} />
              )}
              </Fragment>
            );
          }

          if (notification.type === 'gig.changed') {
            const payload = notification.payload as GigChangedPayload;
            const kinds = payload.kinds ?? [];
            const cancelled = kinds.includes('cancelled');
            const changed = CHANGE_ORDER.filter((k) => kinds.includes(k));
            const Icon = cancelled ? CalendarX : CalendarClock;
            return (
              <DropdownMenuItem
                key={notification.id}
                onClick={() => openIn(notification, payload.organization_id, () => nav.viewGig(payload.gig_id))}
                className="flex items-start gap-2 whitespace-normal"
              >
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${cancelled ? 'text-destructive' : 'text-muted-foreground'}`} />
                <div className="flex-1">
                  <p className="text-sm">
                    {cancelled ? (
                      <><strong>{payload.gig_title}</strong> was cancelled.</>
                    ) : (
                      <><strong>{payload.gig_title}</strong>: the {listOf(changed.length ? changed : ['details'])} changed.</>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                  </p>
                </div>
                {isPending && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
              </DropdownMenuItem>
            );
          }

          if (notification.type === 'payment.reminder') {
            const payload = notification.payload as PaymentReminderPayload;
            return (
              <DropdownMenuItem
                key={notification.id}
                onClick={() => openIn(notification, payload.organization_id, () => nav.toFinancials())}
                className="flex items-start gap-2 whitespace-normal"
              >
                <CircleDollarSign className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm">
                    <strong>{payload.organization_name}</strong>: {paymentReminderText(payload.due_count, payload.overdue_count)}.
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true })}
                  </p>
                </div>
                {isPending && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
              </DropdownMenuItem>
            );
          }

          return null;
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
