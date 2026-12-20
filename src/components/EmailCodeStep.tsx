import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Mail } from 'lucide-react';
import { Input } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { isEmail } from '@/lib/validation';
import { isReservedEmail } from '@/lib/phoneLogin';
import { emailCodeErrorMessage, sendEmailCode, verifyEmailCode } from '@/lib/socialAuth';
import { useT } from '@/i18n/I18nProvider';
import { tx } from '@/i18n/locale';

const RESEND_SECONDS = 60;

interface Props {
  /** Address to send the code to (pre-filled; the person may change it unless `lockedEmail`). */
  initialEmail: string | null;
  lockedEmail?: boolean;
  /** Label of the final button, e.g. "Doğrula ve bağla". */
  submitLabel: string;
  /** The code was right: the session now belongs to that account (JWT amr "otp"). */
  onVerified: () => Promise<void> | void;
  /** True from the moment the code is checked until onVerified has finished. */
  onBusyChange?: (busy: boolean) => void;
  onCancel?: () => void;
}

/**
 * Proves the person owns the account's e-mail address before a Google / Apple account is linked to it:
 * a one-time code is e-mailed (signInWithOtp, never creates an account) and checked (verifyOtp).
 * Supabase's code length is configurable (6 by default), so 6–8 digits are accepted.
 */
export function EmailCodeStep({ initialEmail, lockedEmail = false, submitLabel, onVerified, onBusyChange, onCancel }: Props) {
  const t = useT();
  const [email, setEmail] = useState(initialEmail ?? '');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (sending) return;
    const address = email.trim().toLowerCase();
    if (!isEmail(address) || isReservedEmail(address)) {
      setError(t.validation.email);
      return;
    }
    setSending(true);
    setError('');
    try {
      await sendEmailCode(address);
      setSentTo(address);
      setCode('');
      setWait(RESEND_SECONDS);
    } catch (err) {
      setError(emailCodeErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    if (!sentTo || verifying) return;
    const token = code.replace(/\s+/g, '');
    if (!/^\d{6,8}$/.test(token)) {
      setError(tx('E-postanıza gelen kodu girin.', 'Enter the code from your email.'));
      return;
    }
    setVerifying(true);
    onBusyChange?.(true);
    setError('');
    try {
      await verifyEmailCode(sentTo, token);
    } catch (err) {
      setError(emailCodeErrorMessage(err));
      setVerifying(false);
      onBusyChange?.(false);
      return;
    }
    try {
      await onVerified();
    } finally {
      setVerifying(false);
      onBusyChange?.(false);
    }
  };

  if (!sentTo) {
    return (
      <form onSubmit={send} className="space-y-3" noValidate>
        {lockedEmail ? (
          <p className="text-sm text-mist">
            {tx('Kod şu adrese gönderilecek:', 'The code will be sent to:')} <span className="font-semibold text-white">{email}</span>
          </p>
        ) : (
          <Input
            label={tx('E-posta', 'Email')}
            name="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            icon={<Mail className="h-4 w-4" />}
          />
        )}
        {error && <p className="text-sm text-error-300">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" loading={sending}>{tx('Kod gönder', 'Send code')}</Button>
          {onCancel && (
            // Centred on the 44px button beside it: the padding makes it a 44px touch target, the negative margin keeps the row as it was.
            <button type="button" onClick={onCancel} className="-mx-1 -my-3.5 px-1 py-3.5 text-xs font-semibold text-gold-400 hover:text-gold-300">
              {tx('Vazgeç', 'Cancel')}
            </button>
          )}
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={verify} className="space-y-3" noValidate>
      <p className="text-sm text-mist">
        {tx(`${sentTo} adresine bir doğrulama kodu gönderdik. Gelen kutunuzu (ve gereksiz klasörünü) kontrol edin.`, `We sent a verification code to ${sentTo}. Check your inbox (and spam folder).`)}
      </p>
      <Input
        label={tx('Doğrulama kodu', 'Verification code')}
        name="one-time-code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        minLength={6}
        maxLength={8}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
        icon={<KeyRound className="h-4 w-4" />}
        placeholder="••••••"
      />
      {error && <p className="text-sm text-error-300">{error}</p>}
      <Button type="submit" full loading={verifying}>{submitLabel}</Button>
      {/* 16px text buttons with 44px touch targets: they reach up to the button above (the 12px gap) and 16px down,
          and the negative margins keep the row 16px tall. */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <button type="button" onClick={() => void send()} disabled={wait > 0 || sending || verifying} className="-mb-4 -mt-3 pb-4 pt-3 font-semibold text-gold-400 hover:text-gold-300 disabled:cursor-not-allowed disabled:text-mist-2">
          {wait > 0 ? tx(`Kodu tekrar gönder (${wait} sn)`, `Resend code (${wait}s)`) : tx('Kodu tekrar gönder', 'Resend code')}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={verifying} className="-mx-1 -mb-4 -mt-3 px-1 pb-4 pt-3 font-semibold text-mist hover:text-white">
            {tx('Vazgeç', 'Cancel')}
          </button>
        )}
      </div>
    </form>
  );
}
