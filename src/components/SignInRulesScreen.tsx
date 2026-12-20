import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import AppHeader from './AppHeader';
import { PageHeader } from './layout/PageHeader';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';
import { RadioGroup, RadioGroupItem } from './ui/radio-group';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';
import {
  getSignInRules,
  listSignInRuleChanges,
  setSignInRules,
  TWO_FACTOR_ROLE_LABELS,
  TWO_FACTOR_ROLE_RANK,
  type TwoFactorRoles,
} from '../services/signInRules.service';
import type { User } from '../utils/supabase/types';

interface SignInRulesScreenProps {
  user: User;
  /** The app navigation is hidden on platform pages, so this is the way out. */
  onBack: () => void;
  onLogout: () => void;
  onEditProfile: () => void;
}

const CHOICES: { value: TwoFactorRoles; hint: string }[] = [
  { value: 'admin', hint: 'Anyone who is an Admin of an organization.' },
  { value: 'admin_manager', hint: 'Anyone who is an Admin or a Manager of an organization.' },
  { value: 'none', hint: 'Nobody is required to; only people who set up an authenticator use it.' },
];

const label = (value: string) => TWO_FACTOR_ROLE_LABELS[value as TwoFactorRoles] ?? value;

/**
 * Platform moderators choose which roles must use two-factor sign-in (#554). Anyone who has set up an
 * authenticator always needs the code. A change that covers fewer people asks for a reason, is recorded,
 * and tells the other platform moderators.
 */
export default function SignInRulesScreen({ user, onBack, onLogout, onEditProfile }: SignInRulesScreenProps) {
  const queryClient = useQueryClient();
  const rulesQuery = useQuery({ queryKey: ['signInRules'], queryFn: getSignInRules });
  const changesQuery = useQuery({ queryKey: ['signInRuleChanges'], queryFn: () => listSignInRuleChanges() });
  const [picked, setPicked] = useState<TwoFactorRoles | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');

  const current = rulesQuery.data?.two_factor_roles;
  const choice = picked ?? current ?? 'admin';
  const loosening = !!current && TWO_FACTOR_ROLE_RANK[choice] < TWO_FACTOR_ROLE_RANK[current];

  const save = useMutation({
    mutationFn: () => setSignInRules(choice, loosening ? reason : undefined),
    onSuccess: () => {
      toast.success('Sign-in rule changed');
      setConfirming(false);
      setReason('');
      setPicked(null);
      void queryClient.invalidateQueries({ queryKey: ['signInRules'] });
      void queryClient.invalidateQueries({ queryKey: ['signInRuleChanges'] });
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Could not change the rule');
      setConfirming(false);
    },
  });

  return (
    <div className="min-h-screen bg-gray-50">
      <AppHeader user={user} currentRoute="dashboard" onLogout={onLogout} onEditProfile={onEditProfile} />

      {/* Opened from the header menu on any page, so Back is a plain "Back" (history). */}
      <PageHeader icon={ShieldCheck} back={{ label: 'Back', onClick: onBack }} title="Sign-in rules" />

      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
        <Card className="p-4 space-y-4">
          <div>
            <h2 className="text-base font-semibold">Two-factor sign-in</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Who must use an authenticator app to sign in. Anyone who has set up an authenticator always needs the code,
              whatever this says. People who become covered have 14 days from the change.
            </p>
          </div>

          {rulesQuery.isLoading ? (
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          ) : rulesQuery.isError ? (
            <p className="text-sm text-destructive">{(rulesQuery.error as Error).message}</p>
          ) : (
            <>
              <RadioGroup value={choice} onValueChange={(v) => setPicked(v as TwoFactorRoles)} className="gap-3">
                {CHOICES.map((c) => (
                  <div key={c.value} className="flex items-start gap-3">
                    <RadioGroupItem value={c.value} id={`two-factor-${c.value}`} aria-label={label(c.value)} className="mt-1" />
                    <Label htmlFor={`two-factor-${c.value}`} className="flex flex-col items-start gap-0.5 font-normal cursor-pointer">
                      <span className="font-medium">{label(c.value)}</span>
                      <span className="text-xs text-muted-foreground">{c.hint}</span>
                    </Label>
                  </div>
                ))}
              </RadioGroup>

              {rulesQuery.data?.updated_by_name && rulesQuery.data.updated_at && (
                <p className="text-xs text-muted-foreground">
                  Last changed by {rulesQuery.data.updated_by_name}, {format(new Date(rulesQuery.data.updated_at), 'd MMM yyyy')}.
                </p>
              )}

              <div className="flex justify-end">
                <Button onClick={() => setConfirming(true)} disabled={!current || choice === current || save.isPending}>
                  Save
                </Button>
              </div>
            </>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="text-base font-semibold">Recent changes</h2>
          {changesQuery.data && changesQuery.data.length > 0 ? (
            <ul className="mt-2 divide-y">
              {changesQuery.data.map((c, i) => (
                <li key={`${c.changed_at}-${i}`} className="py-2 text-sm">
                  <p>
                    {label(c.old_value)} to {label(c.new_value)}, by {c.changed_by_name ?? 'a moderator'},{' '}
                    {format(new Date(c.changed_at), 'd MMM yyyy')}
                  </p>
                  {c.reason && <p className="text-xs text-muted-foreground mt-0.5">{c.reason}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground mt-2">No changes yet.</p>
          )}
        </Card>
      </div>

      <AlertDialog open={confirming} onOpenChange={(open) => { if (!open && !save.isPending) setConfirming(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change the two-factor rule?</AlertDialogTitle>
            <AlertDialogDescription>
              Two-factor sign-in then covers {label(choice)}.
              {loosening && ' This covers fewer people. The other platform moderators are told.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {loosening && (
            <div className="space-y-1">
              <Label htmlFor="sign-in-rule-reason">Reason</Label>
              <Textarea id="sign-in-rule-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={save.isPending}>Go back</AlertDialogCancel>
            <Button onClick={() => save.mutate()} disabled={save.isPending || (loosening && !reason.trim())}>
              {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Change rule
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
