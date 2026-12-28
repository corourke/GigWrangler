import { Link } from 'react-router';
import { ShieldAlert } from 'lucide-react';
import { daysLeft } from './daysLeft';

/**
 * For a person the sign-in rule covers, in the grace period without an authenticator: how long they have (#361). The rule
 * names the roles (Admins, or Admins and Managers), so this speaks to the person, not a role.
 */
export default function TwoFactorReminder({ requiredAfter }: { requiredAfter: string }) {
  const days = daysLeft(requiredAfter);
  return (
    <div role="status" className="bg-amber-50 border-b border-amber-200 text-amber-900 text-sm px-4 py-2 flex items-center justify-center gap-2">
      <ShieldAlert className="h-4 w-4 shrink-0" />
      <span>
        Two-factor sign-in will be required for you in {days} {days === 1 ? 'day' : 'days'}.{' '}
        <Link to="/settings/security" className="underline font-medium">Set it up</Link>
      </span>
    </div>
  );
}
