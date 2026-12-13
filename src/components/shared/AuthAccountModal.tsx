import { useState } from 'react';
import { CheckCircle2, KeyRound, MailCheck, ShieldAlert } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import {
  requestPasswordReset,
  resendVerificationEmail,
  signInWithGoogleAccount,
  signOutAccount,
} from '../../services/firebase';
import { useAppStore } from '../../stores/appStore';

export function AuthAccountModal({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { firebaseUser } = useAppStore();
  const [resetEmail, setResetEmail] = useState(firebaseUser?.email || '');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleResend = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await resendVerificationEmail();
      setFeedback('Verification link sent to your Firebase account email.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to send verification email.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      await requestPasswordReset(resetEmail);
      setFeedback('Password reset link sent if an email/password account exists.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not send password reset email.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Account Security, Verification & Recovery</DialogTitle>
        </DialogHeader>

        <div className="mt-4 space-y-4 text-sm">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Firebase Session</span>
              {firebaseUser ? (
                <Badge variant={firebaseUser.emailVerified ? 'success' : 'warning'}>
                  {firebaseUser.emailVerified ? 'Verified Account' : 'Email Unverified'}
                </Badge>
              ) : (
                <Badge variant="default">Sandbox / Guest</Badge>
              )}
            </div>
            {firebaseUser ? (
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <p>Signed in as: <span className="font-semibold">{firebaseUser.displayName || firebaseUser.email}</span></p>
                <p className="font-mono text-[11px] text-slate-500">{firebaseUser.email}</p>
                <div className="flex flex-wrap gap-2 pt-2">
                  {!firebaseUser.emailVerified && (
                    <Button size="sm" variant="outline" onClick={handleResend} disabled={busy}>
                      <MailCheck className="h-3.5 w-3.5" />
                      Resend Verification Email
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => signOutAccount()}>
                    Sign Out
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                <p>Sign in with your verified Google account for persistent Firebase Identity and Cloud rules enforcement.</p>
                <Button size="sm" onClick={() => signInWithGoogleAccount()}>
                  Sign In with Google
                </Button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-xs">
              <ShieldAlert className="h-4 w-4 text-[#0B4D8C]" />
              <span>Multi-Factor Authentication (MFA) Status</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              SMS/TOTP enrollment uses Firebase Identity Platform second-factor enrollment. Privileged admin accounts require verified email and domain-level Identity Platform MFA in production deployments.
            </p>
            <div className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>RS256 Firebase JWT signature validation active on backend APIs</span>
            </div>
          </div>

          <form onSubmit={handleReset} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center gap-2 font-semibold text-xs">
              <KeyRound className="h-4 w-4 text-[#0B4D8C]" />
              <span>Password Recovery Email</span>
            </div>
            <div className="flex gap-2">
              <Input
                type="email"
                placeholder="account@example.com"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                required
              />
              <Button type="submit" size="sm" variant="secondary" disabled={busy}>
                Send Reset
              </Button>
            </div>
          </form>

          {feedback && (
            <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs font-medium text-[#0B4D8C] dark:bg-sky-950/50 dark:text-sky-200">
              {feedback}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
